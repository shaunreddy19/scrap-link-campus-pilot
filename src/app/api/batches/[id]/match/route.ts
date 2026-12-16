import { NextResponse } from "next/server";
import { apiError, requireRole } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { generateOffersForBatch } from "@/lib/matching";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["operator", "sorting_staff"], request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;

  const result = await withTransaction(async (tx) => {
    const res = await tx.query<{ id: string; status: string; batch_type: string }>(
      "SELECT id, status, batch_type FROM material_batches WHERE id = $1 AND campus_id = $2",
      [id, auth.user.campusId]
    );
    const batch = res.rows[0];
    if (!batch) return { error: apiError(404, "NOT_FOUND", "Batch not found.") };
    if (batch.batch_type !== "sellable" || batch.status !== "available") {
      return {
        error: apiError(
          409,
          "INVALID_TRANSITION",
          `Only available sellable batches can be matched (current status: '${batch.status}').`
        ),
      };
    }

    const matches = await generateOffersForBatch(tx, {
      batchId: id,
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
    });

    return { batchId: id, matchedOffers: matches };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
