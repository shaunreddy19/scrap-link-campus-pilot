import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { query } from "@/lib/db";

export async function GET(request: Request) {
  const auth = await requireRole(["operator", "buyer"], request);
  if ("response" in auth) return auth.response;

  const conditions = ["h.campus_id = $1", "h.status <> 'cancelled'"];
  const params: unknown[] = [auth.user.campusId];

  if (auth.user.role === "buyer") {
    params.push(auth.user.buyerProfileId);
    conditions.push(`h.buyer_id = $${params.length}`);
  }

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
       t.settled_at AS tx_settled_at, t.settlement_reference AS tx_settlement_reference,
       t.created_at AS tx_created_at
     FROM handovers h
     JOIN material_batches mb ON mb.id = h.batch_id
     JOIN buyer_profiles bp ON bp.id = h.buyer_id
     LEFT JOIN users op ON op.id = h.sender_operator_id
     LEFT JOIN transactions t ON t.handover_id = h.id
     WHERE ${conditions.join(" AND ")}
     ORDER BY h.created_at DESC`,
    params
  );

  return NextResponse.json({
    handovers: rows.map((h) => ({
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
            settledAt: h.tx_settled_at,
            settlementReference: h.tx_settlement_reference,
            createdAt: h.tx_created_at,
          }
        : null,
      createdAt: h.created_at,
      updatedAt: h.updated_at,
    })),
  });
}
