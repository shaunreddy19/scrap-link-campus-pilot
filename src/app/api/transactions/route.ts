import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { query } from "@/lib/db";

export async function GET(request: Request) {
  const auth = await requireRole(["operator", "buyer"], request);
  if ("response" in auth) return auth.response;

  const conditions = ["t.campus_id = $1"];
  const params: unknown[] = [auth.user.campusId];

  if (auth.user.role === "buyer") {
    params.push(auth.user.buyerProfileId);
    conditions.push(`t.buyer_id = $${params.length}`);
  }

  const { rows } = await query<{
    id: string;
    campus_id: string;
    handover_id: string;
    batch_id: string;
    buyer_id: string;
    buyer_organization_name: string;
    material_category: string;
    final_weight_kg: string;
    agreed_amount_paise: number;
    payment_status: string;
    settled_by: string | null;
    settled_at: string | null;
    settlement_reference: string | null;
    created_at: string;
  }>(
    `SELECT t.*, bp.organization_name AS buyer_organization_name, mb.material_category
     FROM transactions t
     JOIN buyer_profiles bp ON bp.id = t.buyer_id
     JOIN material_batches mb ON mb.id = t.batch_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY t.created_at DESC`,
    params
  );

  return NextResponse.json({
    transactions: rows.map((t) => ({
      id: t.id,
      campusId: t.campus_id,
      handoverId: t.handover_id,
      batchId: t.batch_id,
      buyerId: t.buyer_id,
      buyerOrganizationName: t.buyer_organization_name,
      materialCategory: t.material_category,
      finalWeightKg: Number(t.final_weight_kg),
      agreedAmountPaise: t.agreed_amount_paise,
      paymentStatus: t.payment_status,
      settledBy: t.settled_by,
      settledAt: t.settled_at,
      settlementReference: t.settlement_reference,
      createdAt: t.created_at,
    })),
  });
}
