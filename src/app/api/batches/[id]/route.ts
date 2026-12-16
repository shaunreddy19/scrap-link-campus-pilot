import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { recordAudit, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const updateBatchSchema = z.object({
  qualityGrade: z.enum(["A", "B", "C"]).optional(),
  contaminationPct: z.coerce.number().min(0).max(100).optional(),
  sortingLocation: z.string().trim().min(2).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["sorting_staff", "operator"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, updateBatchSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { id } = await context.params;

  const result = await withTransaction(async (tx) => {
    const res = await tx.query<{
      id: string;
      status: string;
      quality_grade: string;
      contamination_pct: string;
      sorting_location: string;
    }>(
      "SELECT id, status, quality_grade, contamination_pct, sorting_location FROM material_batches WHERE id = $1 AND campus_id = $2 FOR UPDATE",
      [id, auth.user.campusId]
    );
    const batch = res.rows[0];
    if (!batch) return { error: apiError(404, "NOT_FOUND", "Material batch not found.") };
    if (batch.status !== "available") {
      return {
        error: apiError(
          409,
          "CONFLICT",
          `Cannot modify batch details once status is '${batch.status}'. Material specifications are locked after reservation.`
        ),
      };
    }

    const nextGrade = parsed.data.qualityGrade ?? batch.quality_grade;
    const nextContam = parsed.data.contaminationPct ?? Number(batch.contamination_pct);
    const nextLoc = parsed.data.sortingLocation ?? batch.sorting_location;

    await tx.query(
      `UPDATE material_batches
       SET quality_grade = $1, contamination_pct = $2, sorting_location = $3, updated_at = NOW()
       WHERE id = $4`,
      [nextGrade, nextContam, nextLoc, id]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "batch.updated",
      entityType: "material_batch",
      entityId: id,
      payload: { qualityGrade: nextGrade, contaminationPct: nextContam, sortingLocation: nextLoc },
    });

    return { id, status: "available" };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
