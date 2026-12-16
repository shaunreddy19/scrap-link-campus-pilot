import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { recordAudit, withTransaction } from "@/lib/db";

const settleSchema = z
  .object({
    settlementReference: z.string().trim().max(120).optional(),
  })
  .optional();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  let reference = "OFFLINE-UPI-SETTLED";
  try {
    const raw = await request.json();
    const parsed = settleSchema.safeParse(raw);
    if (parsed.success && parsed.data?.settlementReference) {
      reference = parsed.data.settlementReference;
    }
  } catch {
    // optional body
  }

  const { id } = await context.params;

  const result = await withTransaction(async (tx) => {
    const res = await tx.query<{ id: string; payment_status: string }>(
      "SELECT id, payment_status FROM transactions WHERE id = $1 AND campus_id = $2 FOR UPDATE",
      [id, auth.user.campusId]
    );
    const txn = res.rows[0];
    if (!txn) return { error: apiError(404, "NOT_FOUND", "Transaction not found.") };

    if (txn.payment_status === "settled") {
      return { id, paymentStatus: "settled", idempotent: true };
    }

    await tx.query(
      `UPDATE transactions
       SET payment_status = 'settled', settled_by = $1, settled_at = NOW(),
           settlement_reference = $2, updated_at = NOW()
       WHERE id = $3`,
      [auth.user.id, reference, id]
    );

    await tx.query(
      "UPDATE ledger_entries SET status = 'settled', updated_at = NOW() WHERE transaction_id = $1",
      [id]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "transaction.settled",
      entityType: "transaction",
      entityId: id,
      payload: { settlementReference: reference },
    });

    return { id, paymentStatus: "settled", settlementReference: reference };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
