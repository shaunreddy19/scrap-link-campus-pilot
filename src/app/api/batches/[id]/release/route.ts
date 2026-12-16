import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { recordAudit, withTransaction } from "@/lib/db";
import { generateOffersForBatch } from "@/lib/matching";
import { parseJsonBody } from "@/lib/validation";

const releaseSchema = z.object({
  reason: z.string().trim().min(5, "Provide a reason (at least 5 characters) for releasing the reservation."),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, releaseSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { id } = await context.params;
  const { reason } = parsed.data;

  const result = await withTransaction(async (tx) => {
    const batchRes = await tx.query<{
      id: string;
      status: string;
      reserved_by_buyer_id: string | null;
    }>(
      "SELECT id, status, reserved_by_buyer_id FROM material_batches WHERE id = $1 AND campus_id = $2 FOR UPDATE",
      [id, auth.user.campusId]
    );
    const batch = batchRes.rows[0];
    if (!batch) return { error: apiError(404, "NOT_FOUND", "Batch not found.") };
    if (batch.status !== "reserved") {
      return {
        error: apiError(
          409,
          "INVALID_TRANSITION",
          `Cannot release reservation when batch status is '${batch.status}'.`
        ),
      };
    }

    // Check if handover is already completed
    const handoverRes = await tx.query<{ id: string; status: string }>(
      "SELECT id, status FROM handovers WHERE batch_id = $1 AND status <> 'cancelled'",
      [id]
    );
    if (handoverRes.rows[0]?.status === "completed") {
      return {
        error: apiError(409, "CONFLICT", "Cannot release a reservation after handover is completed."),
      };
    }

    if (handoverRes.rows[0]) {
      await tx.query(
        "UPDATE handovers SET status = 'cancelled', updated_at = NOW() WHERE id = $1",
        [handoverRes.rows[0].id]
      );
    }

    // Close the previously accepted offer so it can be re-evaluated
    await tx.query(
      "UPDATE offers SET status = 'closed', updated_at = NOW() WHERE batch_id = $1 AND status = 'accepted'",
      [id]
    );

    await tx.query(
      `UPDATE material_batches
       SET status = 'available', reserved_by_buyer_id = NULL, reserved_at = NULL, updated_at = NOW()
       WHERE id = $1`,
      [id]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "batch.reservation_released",
      entityType: "material_batch",
      entityId: id,
      payload: { previousBuyerId: batch.reserved_by_buyer_id, reason },
    });

    const rematched = await generateOffersForBatch(tx, {
      batchId: id,
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
    });

    return { batchId: id, status: "available", rematchedOffersCount: rematched.length };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
