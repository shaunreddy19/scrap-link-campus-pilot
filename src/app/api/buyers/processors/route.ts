import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { query } from "@/lib/db";

export async function GET(request: Request) {
  const auth = await requireRole(["operator", "sorting_staff"], request);
  if ("response" in auth) return auth.response;

  const { rows } = await query<{
    id: string;
    organization_name: string;
    buyer_type: string;
    service_area: string;
    contact_email: string;
    accepted_feedstocks: string | null;
    prohibited_contaminants: string | null;
    receiving_capacity_kg_per_day: string | null;
    is_simulated: boolean;
    min_weight_kg: string | null;
    max_contamination_pct: string | null;
    indicative_rate_paise_per_kg: number | null;
  }>(
    `SELECT bp.id, bp.organization_name, bp.buyer_type, bp.service_area, bp.contact_email,
            bp.accepted_feedstocks, bp.prohibited_contaminants, bp.receiving_capacity_kg_per_day,
            bp.is_simulated,
            bmr.min_weight_kg, bmr.max_contamination_pct, bmr.indicative_rate_paise_per_kg
     FROM buyer_profiles bp
     LEFT JOIN buyer_material_requirements bmr
       ON bmr.buyer_id = bp.id AND bmr.material_category = 'organic' AND bmr.active = TRUE
     WHERE bp.campus_id = $1 AND bp.buyer_type = 'bioenergy_processor' AND bp.active = TRUE
     ORDER BY bp.organization_name`,
    [auth.user.campusId]
  );

  return NextResponse.json({
    processors: rows.map((r) => ({
      id: r.id,
      organizationName: r.organization_name,
      buyerType: r.buyer_type,
      serviceArea: r.service_area,
      contactEmail: r.contact_email,
      acceptedFeedstocks: r.accepted_feedstocks,
      prohibitedContaminants: r.prohibited_contaminants,
      receivingCapacityKgPerDay: r.receiving_capacity_kg_per_day
        ? Number(r.receiving_capacity_kg_per_day)
        : null,
      isSimulated: Boolean(r.is_simulated),
      minWeightKg: r.min_weight_kg ? Number(r.min_weight_kg) : 10,
      maxContaminationPct: r.max_contamination_pct ? Number(r.max_contamination_pct) : 5,
      indicativeRatePaisePerKg: r.indicative_rate_paise_per_kg ?? 400,
    })),
  });
}
