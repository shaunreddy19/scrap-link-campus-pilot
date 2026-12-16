import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { recordAudit, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const resolveSchema = z.object({
  action: z.enum(["re_sort", "alternative_destination"]),
  rejectionReason: z.string().trim().min(5, "Provide the rejection reason (at least 5 characters)."),
  alternativeDestination: z
    .enum(["composting", "landfill_reject", "recycling"])
    .optional(),
});

/**
 * POST /api/batches/[id]/reject-resolution
 * Handles a batch rejected by a bioenergy/recycling processor (e.g., contamination above processor limit).
 * Lets the operator record re-sorting or route to an alternative destination while keeping rejected/pending
 * batches strictly out of verified diversion totals.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["operator", "sorting_staff"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, resolveSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { id } = await context.params;
  const { action, rejectionReason, alternativeDestination } = parsed.data;

  const result = await withTransaction(async (tx) => {
    const res = await tx.query<{ id: string; status: string; material_category: string }>(
      "SELECT id, status, material_category FROM material_batches WHERE id = $1 AND campus_id = $2 FOR UPDATE",
      [id, auth.user.campusId]
    );
    const batch = res.rows[0];
    if (!batch) return { error: apiError(404, "NOT_FOUND", "Material batch not found.") };
    if (batch.status === "sold") {
      return {
        error: apiError(409, "CONFLICT", "Cannot mark a completed/sold batch as rejected."),
      };
    }

    const nextDest =
      action === "re_sort"
        ? "re_sorting"
        : alternativeDestination || "composting";
    const nextStatus =
      nextDest === "landfill_reject" ? "reject_logged" : "available";

    await tx.query(
      `UPDATE material_batches
       SET recovery_destination = $1,
           rejection_reason = $2,
           alternative_destination = $3,
           status = $4,
           updated_at = NOW()
       WHERE id = $5`,
      [
        nextDest,
        rejectionReason,
        action === "alternative_destination" ? nextDest : null,
        nextStatus,
        id,
      ]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType:
        action === "re_sort"
          ? "batch.marked_for_resorting"
          : "batch.routed_alternative_destination",
      entityType: "material_batch",
      entityId: id,
      payload: { rejectionReason, nextDestination: nextDest },
    });

    return {
      batchId: id,
      recoveryDestination: nextDest,
      rejectionReason,
      status: nextStatus,
    };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
