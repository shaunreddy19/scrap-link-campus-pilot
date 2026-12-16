import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { recordAudit, withTransaction } from "@/lib/db";
import { generateOffersForBatch } from "@/lib/matching";
import { parseJsonBody } from "@/lib/validation";

const inspectSchema = z.object({
  inspectedWeightKg: z.coerce.number().positive("Inspected weight must be > 0 kg.").max(5000),
  contaminantWeightKg: z.coerce.number().min(0, "Contaminant weight cannot be negative.").max(5000),
  isSampled: z.boolean().optional().default(false),
});

/**
 * POST /api/batches/[id]/inspect
 * Records a separate quality inspection on a confirmed batch (calculating contamination & purity),
 * audits the inspection, and triggers buyer/processor matching once verified.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["sorting_staff", "operator"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, inspectSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { inspectedWeightKg, contaminantWeightKg, isSampled } = parsed.data;
  if (contaminantWeightKg > inspectedWeightKg) {
    return apiError(400, "VALIDATION_ERROR", "Contaminant weight cannot exceed inspected weight.", {
      contaminantWeightKg: "Must be less than or equal to inspected weight.",
    });
  }

  const { id } = await context.params;
  const contaminationPct = Number(((contaminantWeightKg / inspectedWeightKg) * 100).toFixed(2));
  const purityPct = Number((100 - contaminationPct).toFixed(2));

  const result = await withTransaction(async (tx) => {
    const res = await tx.query<{ id: string; status: string; batch_type: string }>(
      "SELECT id, status, batch_type FROM material_batches WHERE id = $1 AND campus_id = $2 FOR UPDATE",
      [id, auth.user.campusId]
    );
    const batch = res.rows[0];
    if (!batch) return { error: apiError(404, "NOT_FOUND", "Material batch not found.") };
    if (batch.status !== "available") {
      return {
        error: apiError(
          409,
          "CONFLICT",
          `Cannot record quality inspection when batch status is '${batch.status}'.`
        ),
      };
    }

    await tx.query(
      `UPDATE material_batches
       SET inspected_weight_kg = $1,
           contaminant_weight_kg = $2,
           contamination_pct = $3,
           is_sampled = $4,
           updated_at = NOW()
       WHERE id = $5`,
      [inspectedWeightKg, contaminantWeightKg, contaminationPct, isSampled, id]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "batch.quality_inspected",
      entityType: "material_batch",
      entityId: id,
      payload: { inspectedWeightKg, contaminantWeightKg, contaminationPct, purityPct, isSampled },
    });

    const matchedOffers =
      batch.batch_type === "sellable"
        ? await generateOffersForBatch(tx, {
            batchId: id,
            campusId: auth.user.campusId,
            actorId: auth.user.id,
            actorRole: auth.user.role,
          })
        : [];

    return {
      batchId: id,
      inspectedWeightKg,
      contaminantWeightKg,
      contaminationPct,
      purityPct,
      matchedOffers,
    };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
