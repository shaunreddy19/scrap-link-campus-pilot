import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { query, recordAudit, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const updateDetailsSchema = z.object({
  finalWeightKg: z.coerce
    .number()
    .positive("Final weight must be greater than 0 kg.")
    .max(5000, "Final weight cannot exceed 5,000 kg."),
  agreedAmountPaise: z.coerce
    .number()
    .int("Amount must be integer paise.")
    .min(0, "Agreed amount cannot be negative."),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["operator", "buyer"], request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;

  const { rows } = await query<{
    id: string;
    campus_id: string;
    batch_id: string;
    offer_id: string;
    material_category: string;
    quality_grade: string;
    contamination_pct: string;
    sorting_location: string;
    sender_operator_id: string | null;
    sender_operator_name: string | null;
    buyer_id: string;
    buyer_organization_name: string;
    measured_weight_kg: string;
    final_weight_kg: string;
    agreed_amount_paise: number;
    operator_confirmed: boolean;
    operator_confirmed_at: string | null;
    buyer_confirmed: boolean;
    buyer_confirmed_at: string | null;
    details_version: number;
    handover_at: string | null;
    status: string;
    tx_id: string | null;
    tx_payment_status: string | null;
    tx_settled_by: string | null;
    tx_settled_at: string | null;
    tx_settlement_reference: string | null;
    tx_created_at: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT
       h.*,
       mb.material_category, mb.quality_grade, mb.contamination_pct, mb.sorting_location,
       op.full_name AS sender_operator_name,
       bp.organization_name AS buyer_organization_name,
       t.id AS tx_id, t.payment_status AS tx_payment_status,
       t.settled_by AS tx_settled_by, t.settled_at AS tx_settled_at,
       t.settlement_reference AS tx_settlement_reference, t.created_at AS tx_created_at
     FROM handovers h
     JOIN material_batches mb ON mb.id = h.batch_id
     JOIN buyer_profiles bp ON bp.id = h.buyer_id
     LEFT JOIN users op ON op.id = h.sender_operator_id
     LEFT JOIN transactions t ON t.handover_id = h.id
     WHERE h.id = $1 AND h.campus_id = $2`,
    [id, auth.user.campusId]
  );

  const h = rows[0];
  if (!h) return apiError(404, "NOT_FOUND", "Handover not found.");
  if (auth.user.role === "buyer" && h.buyer_id !== auth.user.buyerProfileId) {
    return apiError(403, "FORBIDDEN", "You can only access handovers for your own reservations.");
  }

  return NextResponse.json({
    handover: {
      id: h.id,
      campusId: h.campus_id,
      batchId: h.batch_id,
      offerId: h.offer_id,
      materialCategory: h.material_category,
      qualityGrade: h.quality_grade,
      contaminationPct: Number(h.contamination_pct),
      sortingLocation: h.sorting_location,
      senderOperatorId: h.sender_operator_id,
      senderOperatorName: h.sender_operator_name,
      buyerId: h.buyer_id,
      buyerOrganizationName: h.buyer_organization_name,
      measuredWeightKg: Number(h.measured_weight_kg),
      finalWeightKg: Number(h.final_weight_kg),
      agreedAmountPaise: h.agreed_amount_paise,
      operatorConfirmed: h.operator_confirmed,
      operatorConfirmedAt: h.operator_confirmed_at,
      buyerConfirmed: h.buyer_confirmed,
      buyerConfirmedAt: h.buyer_confirmed_at,
      detailsVersion: h.details_version,
      handoverAt: h.handover_at,
      status: h.status,
      transaction: h.tx_id
        ? {
            id: h.tx_id,
            campusId: h.campus_id,
            handoverId: h.id,
            batchId: h.batch_id,
            buyerId: h.buyer_id,
            buyerOrganizationName: h.buyer_organization_name,
            materialCategory: h.material_category,
            finalWeightKg: Number(h.final_weight_kg),
            agreedAmountPaise: h.agreed_amount_paise,
            paymentStatus: h.tx_payment_status,
            settledBy: h.tx_settled_by,
            settledAt: h.tx_settled_at,
            settlementReference: h.tx_settlement_reference,
            createdAt: h.tx_created_at,
          }
        : null,
      createdAt: h.created_at,
      updatedAt: h.updated_at,
    },
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["operator", "buyer"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, updateDetailsSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { id } = await context.params;
  const { finalWeightKg, agreedAmountPaise } = parsed.data;

  const result = await withTransaction(async (tx) => {
    const res = await tx.query<{
      id: string;
      buyer_id: string;
      status: string;
      final_weight_kg: string;
      agreed_amount_paise: number;
      details_version: number;
    }>(
      "SELECT id, buyer_id, status, final_weight_kg, agreed_amount_paise, details_version FROM handovers WHERE id = $1 AND campus_id = $2 FOR UPDATE",
      [id, auth.user.campusId]
    );
    const h = res.rows[0];
    if (!h) return { error: apiError(404, "NOT_FOUND", "Handover not found.") };
    if (auth.user.role === "buyer" && h.buyer_id !== auth.user.buyerProfileId) {
      return { error: apiError(403, "FORBIDDEN", "You can only update your own handover.") };
    }
    if (h.status !== "pending_confirmation") {
      return {
        error: apiError(
          409,
          "INVALID_TRANSITION",
          "Cannot modify handover details after completion or cancellation."
        ),
      };
    }

    const changed =
      Math.abs(Number(h.final_weight_kg) - finalWeightKg) > 0.0001 ||
      h.agreed_amount_paise !== agreedAmountPaise;

    if (!changed) {
      return { id, detailsVersion: h.details_version, confirmationsCleared: false };
    }

    const nextVersion = h.details_version + 1;
    await tx.query(
      `UPDATE handovers
       SET final_weight_kg = $1,
           agreed_amount_paise = $2,
           operator_confirmed = FALSE,
           operator_confirmed_at = NULL,
           operator_confirmed_by = NULL,
           buyer_confirmed = FALSE,
           buyer_confirmed_at = NULL,
           buyer_confirmed_by = NULL,
           details_version = $3,
           updated_at = NOW()
       WHERE id = $4`,
      [finalWeightKg, agreedAmountPaise, nextVersion, id]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "handover.details_updated",
      entityType: "handover",
      entityId: id,
      payload: {
        finalWeightKg,
        agreedAmountPaise,
        detailsVersion: nextVersion,
        confirmationsCleared: true,
      },
    });

    return { id, detailsVersion: nextVersion, confirmationsCleared: true };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
