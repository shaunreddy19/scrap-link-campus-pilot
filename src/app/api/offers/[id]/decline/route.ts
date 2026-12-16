import { NextResponse } from "next/server";
import { apiError, requireRole } from "@/lib/auth";
import { recordAudit, withTransaction } from "@/lib/db";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["buyer"], request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;

  const result = await withTransaction(async (tx) => {
    const res = await tx.query<{ id: string; buyer_id: string; status: string; batch_id: string }>(
      "SELECT id, buyer_id, status, batch_id FROM offers WHERE id = $1 FOR UPDATE",
      [id]
    );
    const offer = res.rows[0];
    if (!offer) return { error: apiError(404, "NOT_FOUND", "Offer not found.") };
    if (offer.buyer_id !== auth.user.buyerProfileId) {
      return { error: apiError(403, "FORBIDDEN", "You can only decline your own offers.") };
    }
    if (offer.status !== "pending") {
      return {
        error: apiError(
          409,
          "INVALID_TRANSITION",
          `Cannot decline offer with status '${offer.status}'.`
        ),
      };
    }

    await tx.query(
      "UPDATE offers SET status = 'declined', responded_at = NOW(), updated_at = NOW() WHERE id = $1",
      [id]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "offer.declined",
      entityType: "offer",
      entityId: id,
      payload: { batchId: offer.batch_id },
    });

    return { id, status: "declined" };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
