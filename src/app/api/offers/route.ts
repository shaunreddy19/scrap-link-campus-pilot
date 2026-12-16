import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { query } from "@/lib/db";

/**
 * GET /api/offers
 * Buyers see ONLY their own offers with privacy-safe batch details
 * (no requester contact info or private pickup notes).
 * Operators see all campus offers.
 */
export async function GET(request: Request) {
  const auth = await requireRole(["buyer", "operator"], request);
  if ("response" in auth) return auth.response;

  const conditions = ["mb.campus_id = $1"];
  const params: unknown[] = [auth.user.campusId];

  if (auth.user.role === "buyer") {
    params.push(auth.user.buyerProfileId);
    conditions.push(`o.buyer_id = $${params.length}`);
    // Hide closed offers once another buyer has accepted & reserved the batch
    conditions.push("o.status <> 'closed'");
  }

  const { rows } = await query<{
    id: string;
    batch_id: string;
    buyer_id: string;
    buyer_organization_name: string;
    status: string;
    match_reasons: string[];
    proposed_amount_paise: number;
    responded_at: string | null;
    created_at: string;
    material_category: string;
    net_weight_kg: string;
    quality_grade: string;
    contamination_pct: string;
    sorting_location: string;
    pickup_area: string;
    batch_status: string;
    sorted_at: string;
    handover_id: string | null;
  }>(
    `SELECT
       o.id, o.batch_id, o.buyer_id,
       bp.organization_name AS buyer_organization_name,
       o.status, o.match_reasons, o.proposed_amount_paise, o.responded_at, o.created_at,
       mb.material_category, mb.net_weight_kg, mb.quality_grade, mb.contamination_pct,
       mb.sorting_location, c.service_area AS pickup_area, mb.status AS batch_status, mb.sorted_at,
       h.id AS handover_id
     FROM offers o
     JOIN buyer_profiles bp ON bp.id = o.buyer_id
     JOIN material_batches mb ON mb.id = o.batch_id
     JOIN campuses c ON c.id = mb.campus_id
     LEFT JOIN handovers h ON h.batch_id = mb.id AND h.buyer_id = o.buyer_id AND h.status <> 'cancelled'
     WHERE ${conditions.join(" AND ")}
     ORDER BY o.created_at DESC`,
    params
  );

  return NextResponse.json({
    offers: rows.map((r) => ({
      id: r.id,
      batchId: r.batch_id,
      buyerId: r.buyer_id,
      buyerOrganizationName: r.buyer_organization_name,
      status: r.status,
      matchReasons: Array.isArray(r.match_reasons) ? r.match_reasons : [],
      proposedAmountPaise: r.proposed_amount_paise,
      respondedAt: r.responded_at,
      createdAt: r.created_at,
      batch: {
        id: r.batch_id,
        materialCategory: r.material_category,
        netWeightKg: Number(r.net_weight_kg),
        qualityGrade: r.quality_grade,
        contaminationPct: Number(r.contamination_pct),
        sortingLocation: r.sorting_location,
        pickupArea: r.pickup_area,
        status: r.batch_status,
        sortedAt: r.sorted_at,
      },
      handoverId: r.handover_id,
    })),
  });
}
