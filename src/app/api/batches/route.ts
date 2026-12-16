import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { newId, query, recordAudit, withTransaction } from "@/lib/db";
import { generateOffersForBatch } from "@/lib/matching";
import { parseJsonBody } from "@/lib/validation";

const createBatchSchema = z.object({
  pickupId: z.string().min(1, "Pickup ID is required."),
  batchType: z.enum(["sellable", "reject"]).default("sellable"),
  materialCategory: z.enum(["PET", "cardboard", "electronics", "metal", "glass", "organic", "mixed", "reject"]),
  netWeightKg: z.coerce
    .number()
    .positive("Net weight must be greater than 0 kg.")
    .max(5000, "Net weight cannot exceed 5,000 kg."),
  qualityGrade: z.enum(["A", "B", "C", "reject"]),
  contaminationPct: z.coerce
    .number()
    .min(0, "Contamination must be between 0% and 100%.")
    .max(100, "Contamination must be between 0% and 100%.")
    .optional(),
  inspectedWeightKg: z.coerce.number().positive("Inspected weight must be > 0 kg.").max(5000).optional().nullable(),
  contaminantWeightKg: z.coerce.number().min(0, "Contaminant weight cannot be negative.").max(5000).optional().nullable(),
  isSampled: z.boolean().optional().default(false),
  assessmentSource: z.enum(["ai_assisted", "manual"]).optional(),
  recoveryDestination: z
    .enum([
      "reuse",
      "refurbishment",
      "parts_recovery",
      "recycling",
      "composting",
      "biogas_cbg",
      "re_sorting",
      "landfill_reject",
    ])
    .optional(),
  sortingLocation: z.string().trim().min(2, "Sorting location is required."),
  aiSuggestedCategory: z.string().optional().nullable(),
  aiConfidence: z.number().min(0).max(1).optional().nullable(),
  aiConfirmed: z.boolean().optional(),
  qualityCheckPending: z.boolean().optional().default(false),
});

export async function GET(request: Request) {
  const auth = await requireRole(["operator", "sorting_staff"], request);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const statusFilter = url.searchParams.get("status");
  const pickupIdFilter = url.searchParams.get("pickupId");

  const conditions = ["mb.campus_id = $1"];
  const params: unknown[] = [auth.user.campusId];
  if (statusFilter) {
    params.push(statusFilter);
    conditions.push(`mb.status = $${params.length}`);
  }
  if (pickupIdFilter) {
    params.push(pickupIdFilter);
    conditions.push(`mb.pickup_id = $${params.length}`);
  }

  const { rows } = await query<{
    id: string;
    campus_id: string;
    pickup_id: string;
    location_name: string;
    sorted_by: string;
    sorted_by_name: string;
    batch_type: string;
    material_category: string;
    ai_suggested_category: string | null;
    ai_confidence: string | null;
    ai_simulated: boolean;
    ai_corrected: boolean;
    net_weight_kg: string;
    quality_grade: string;
    contamination_pct: string;
    inspected_weight_kg: string | null;
    contaminant_weight_kg: string | null;
    is_sampled: boolean;
    assessment_source: string;
    recovery_destination: string;
    rejection_reason: string | null;
    alternative_destination: string | null;
    processor_energy_kwh: string | null;
    sorting_location: string;
    sorted_at: string;
    status: string;
    reserved_by_buyer_id: string | null;
    reserved_by_buyer_name: string | null;
    reserved_at: string | null;
    handover_id: string | null;
    offers_count: string;
    created_at: string;
  }>(
    `SELECT mb.*,
            cl.name AS location_name,
            u.full_name AS sorted_by_name,
            bp.organization_name AS reserved_by_buyer_name,
            h.id AS handover_id,
            (SELECT COUNT(*)::text FROM offers o WHERE o.batch_id = mb.id) AS offers_count
     FROM material_batches mb
     JOIN pickups p ON p.id = mb.pickup_id
     JOIN campus_locations cl ON cl.id = p.location_id
     JOIN users u ON u.id = mb.sorted_by
     LEFT JOIN buyer_profiles bp ON bp.id = mb.reserved_by_buyer_id
     LEFT JOIN handovers h ON h.batch_id = mb.id AND h.status <> 'cancelled'
     WHERE ${conditions.join(" AND ")}
     ORDER BY mb.created_at DESC`,
    params
  );

  // Also fetch offers per batch for operator visibility of match reasons
  const batchIds = rows.map((r) => r.id);
  const offersByBatch: Record<
    string,
    Array<{
      id: string;
      buyerId: string;
      buyerOrganizationName: string;
      status: string;
      matchReasons: string[];
      proposedAmountPaise: number;
    }>
  > = {};

  if (batchIds.length > 0) {
    const offersRes = await query<{
      id: string;
      batch_id: string;
      buyer_id: string;
      organization_name: string;
      status: string;
      match_reasons: string[];
      proposed_amount_paise: number;
    }>(
      `SELECT o.id, o.batch_id, o.buyer_id, bp.organization_name, o.status,
              o.match_reasons, o.proposed_amount_paise
       FROM offers o
       JOIN buyer_profiles bp ON bp.id = o.buyer_id
       WHERE o.batch_id = ANY($1::text[])
       ORDER BY o.proposed_amount_paise DESC`,
      [batchIds]
    );

    for (const o of offersRes.rows) {
      if (!offersByBatch[o.batch_id]) offersByBatch[o.batch_id] = [];
      offersByBatch[o.batch_id].push({
        id: o.id,
        buyerId: o.buyer_id,
        buyerOrganizationName: o.organization_name,
        status: o.status,
        matchReasons: Array.isArray(o.match_reasons) ? o.match_reasons : [],
        proposedAmountPaise: o.proposed_amount_paise,
      });
    }
  }

  return NextResponse.json({
    batches: rows.map((b) => ({
      id: b.id,
      campusId: b.campus_id,
      pickupId: b.pickup_id,
      locationName: b.location_name,
      sortedBy: b.sorted_by,
      sortedByName: b.sorted_by_name,
      batchType: b.batch_type,
      materialCategory: b.material_category,
      aiSuggestedCategory: b.ai_suggested_category,
      aiConfidence: b.ai_confidence ? Number(b.ai_confidence) : null,
      aiSimulated: b.ai_simulated,
      aiCorrected: b.ai_corrected,
      netWeightKg: Number(b.net_weight_kg),
      qualityGrade: b.quality_grade,
      contaminationPct: Number(b.contamination_pct),
      inspectedWeightKg: b.inspected_weight_kg !== null ? Number(b.inspected_weight_kg) : null,
      contaminantWeightKg: b.contaminant_weight_kg !== null ? Number(b.contaminant_weight_kg) : null,
      isSampled: Boolean(b.is_sampled),
      assessmentSource: b.assessment_source || "manual",
      recoveryDestination: b.recovery_destination || "recycling",
      rejectionReason: b.rejection_reason,
      alternativeDestination: b.alternative_destination,
      processorEnergyKwh: b.processor_energy_kwh !== null ? Number(b.processor_energy_kwh) : null,
      sortingLocation: b.sorting_location,
      sortedAt: b.sorted_at,
      status: b.status,
      reservedByBuyerId: b.reserved_by_buyer_id,
      reservedByBuyerName: b.reserved_by_buyer_name,
      reservedAt: b.reserved_at,
      handoverId: b.handover_id,
      offersCount: Number(b.offers_count),
      offers: offersByBatch[b.id] ?? [],
      createdAt: b.created_at,
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireRole(["sorting_staff", "operator"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, createBatchSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const input = parsed.data;
  const isReject = input.batchType === "reject" || input.materialCategory === "reject";
  const effectiveBatchType = isReject ? "reject" : "sellable";
  const effectiveCategory = isReject ? "reject" : input.materialCategory;
  const effectiveGrade = isReject ? "reject" : input.qualityGrade;
  const effectiveStatus = isReject ? "reject_logged" : "available";

  const result = await withTransaction(async (tx) => {
    // Lock pickup row to serialize concurrent batch creations against weight cap
    const pickupRes = await tx.query<{
      id: string;
      status: string;
      collected_weight_kg: string | null;
      campus_id: string;
    }>(
      `SELECT id, status, collected_weight_kg, campus_id
       FROM pickups
       WHERE id = $1 AND campus_id = $2
       FOR UPDATE`,
      [input.pickupId, auth.user.campusId]
    );

    const pickup = pickupRes.rows[0];
    if (!pickup) {
      return { error: apiError(404, "NOT_FOUND", "Source pickup not found.") };
    }
    if (pickup.status !== "collected" || !pickup.collected_weight_kg) {
      return {
        error: apiError(
          409,
          "INVALID_TRANSITION",
          "Batches can only be created from a collected pickup with measured weight."
        ),
      };
    }

    const collectedWeight = Number(pickup.collected_weight_kg);
    const sumRes = await tx.query<{ total: string }>(
      "SELECT COALESCE(SUM(net_weight_kg), 0)::text AS total FROM material_batches WHERE pickup_id = $1",
      [input.pickupId]
    );
    const alreadyBatched = Number(sumRes.rows[0]?.total ?? 0);
    const remaining = Number((collectedWeight - alreadyBatched).toFixed(3));

    if (input.netWeightKg > remaining + 0.0001) {
      return {
        error: apiError(
          409,
          "CONFLICT",
          `Total batch weight (${(alreadyBatched + input.netWeightKg).toFixed(2)} kg) would exceed collected weight (${collectedWeight.toFixed(2)} kg). Remaining: ${remaining.toFixed(2)} kg.`,
          {
            netWeightKg: `Exceeds remaining unsorted weight (${remaining.toFixed(2)} kg available).`,
          }
        ),
      };
    }

    const aiSuggested = input.aiSuggestedCategory ?? null;
    const aiCorrected = Boolean(aiSuggested && aiSuggested !== effectiveCategory);
    const inspectedWt = input.inspectedWeightKg ?? null;
    const contaminantWt = input.contaminantWeightKg ?? null;

    if (inspectedWt !== null && contaminantWt !== null && contaminantWt > inspectedWt) {
      return {
        error: apiError(400, "VALIDATION_ERROR", "Contaminant weight cannot exceed inspected weight.", {
          contaminantWeightKg: "Must be less than or equal to inspected weight.",
        }),
      };
    }

    const computedContamPct =
      inspectedWt !== null && contaminantWt !== null
        ? Number(((contaminantWt / inspectedWt) * 100).toFixed(2))
        : input.contaminationPct ?? 0;

    const effectiveAssessmentSource =
      input.assessmentSource ?? (aiSuggested ? "ai_assisted" : "manual");
    const effectiveDestination =
      input.recoveryDestination ??
      (isReject ? "landfill_reject" : effectiveCategory === "organic" ? "biogas_cbg" : "recycling");

    const batchId = newId("bch");

    await tx.query(
      `INSERT INTO material_batches (
         id, campus_id, pickup_id, sorted_by, batch_type, material_category,
         ai_suggested_category, ai_confidence, ai_simulated, ai_corrected,
         net_weight_kg, quality_grade, contamination_pct,
         inspected_weight_kg, contaminant_weight_kg, is_sampled, assessment_source, recovery_destination,
         sorting_location, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
      [
        batchId,
        auth.user.campusId,
        input.pickupId,
        auth.user.id,
        effectiveBatchType,
        effectiveCategory,
        aiSuggested,
        input.aiConfidence ?? null,
        aiCorrected,
        input.netWeightKg,
        effectiveGrade,
        computedContamPct,
        inspectedWt,
        contaminantWt,
        input.isSampled ?? false,
        effectiveAssessmentSource,
        effectiveDestination,
        input.sortingLocation,
        effectiveStatus,
      ]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: aiCorrected ? "batch.created_with_ai_correction" : "batch.created",
      entityType: "material_batch",
      entityId: batchId,
      payload: {
        pickupId: input.pickupId,
        batchType: effectiveBatchType,
        materialCategory: effectiveCategory,
        aiSuggestedCategory: aiSuggested,
        aiCorrected,
        netWeightKg: input.netWeightKg,
        contaminationPct: input.contaminationPct,
      },
    });

    // When qualityCheckPending is true (e.g., routine organics confirm awaiting processor inspection),
    // hold matching until staff record the separate quality inspection.
    const holdForQualityCheck = Boolean(input.qualityCheckPending) && inspectedWt === null;
    const matches =
      effectiveBatchType === "sellable" && !holdForQualityCheck
        ? await generateOffersForBatch(tx, {
            batchId,
            campusId: auth.user.campusId,
            actorId: auth.user.id,
            actorRole: auth.user.role,
          })
        : [];

    return {
      id: batchId,
      status: effectiveStatus,
      qualityCheckPending: holdForQualityCheck,
      remainingWeightKg: Math.max(0, Number((remaining - input.netWeightKg).toFixed(3))),
      matchedOffers: matches,
    };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result, { status: 201 });
}
