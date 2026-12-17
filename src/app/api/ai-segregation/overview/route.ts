import { NextResponse } from "next/server";
import { requireAiSegregationAccess } from "@/lib/auth";
import { query } from "@/lib/db";

/**
 * GET /api/ai-segregation/overview
 * Strictly restricted to campus admins (operators) and individually authorised staff.
 * Returns segregated batches with material, measured weight, status, recycler or collector
 * assignment ("Unassigned" when none), and aggregated chart data for weights by material
 * and assignment status.
 */
export async function GET(request: Request) {
  const auth = await requireAiSegregationAccess(request);
  if ("response" in auth) return auth.response;

  const { rows } = await query<{
    id: string;
    pickup_id: string;
    batch_type: string;
    material_category: string;
    net_weight_kg: string;
    quality_grade: string;
    contamination_pct: string;
    sorting_location: string;
    status: string;
    sorted_at: string;
    recycler_name: string | null;
    collector_name: string | null;
    pending_offers_count: string;
    handover_id: string | null;
  }>(
    `SELECT
       mb.id, mb.pickup_id, mb.batch_type, mb.material_category, mb.net_weight_kg,
       mb.quality_grade, mb.contamination_pct, mb.sorting_location, mb.status, mb.sorted_at,
       bp.organization_name AS recycler_name,
       (
         SELECT u.full_name
         FROM collector_assignments ca
         JOIN users u ON u.id = ca.collector_id
         WHERE ca.pickup_id = mb.pickup_id
         ORDER BY ca.assigned_at DESC
         LIMIT 1
       ) AS collector_name,
       (
         SELECT COUNT(*)::text FROM offers o WHERE o.batch_id = mb.id AND o.status = 'pending'
       ) AS pending_offers_count,
       (
         SELECT h.id FROM handovers h WHERE h.batch_id = mb.id AND h.status <> 'cancelled' LIMIT 1
       ) AS handover_id
     FROM material_batches mb
     LEFT JOIN buyer_profiles bp ON bp.id = mb.reserved_by_buyer_id
     WHERE mb.campus_id = $1
     ORDER BY mb.sorted_at DESC`,
    [auth.user.campusId]
  );

  const batches = rows.map((r) => {
    const netWeightKg = Number(r.net_weight_kg);
    const pendingOffers = Number(r.pending_offers_count || 0);
    let assignmentStatus: "Unassigned" | "Offered" | "Assigned to Recycler" | "Completed" = "Unassigned";
    if (r.status === "handed_over" || r.status === "sold") {
      assignmentStatus = "Completed";
    } else if (r.recycler_name || r.status === "reserved") {
      assignmentStatus = "Assigned to Recycler";
    } else if (pendingOffers > 0) {
      assignmentStatus = "Offered";
    } else {
      assignmentStatus = "Unassigned";
    }

    const assignedToLabel = r.recycler_name
      ? `Recycler: ${r.recycler_name}`
      : r.collector_name && r.batch_type === "reject"
      ? `Collector: ${r.collector_name}`
      : "Unassigned";

    return {
      id: r.id,
      pickupId: r.pickup_id,
      batchType: r.batch_type,
      materialCategory: r.material_category,
      netWeightKg,
      qualityGrade: r.quality_grade,
      contaminationPct: Number(r.contamination_pct),
      sortingLocation: r.sorting_location,
      status: r.status,
      sortedAt: r.sorted_at,
      recyclerName: r.recycler_name,
      collectorName: r.collector_name,
      assignedToLabel,
      assignmentStatus,
      handoverId: r.handover_id,
    };
  });

  // Aggregate weight by material
  const matMap = new Map<string, { material: string; totalWeightKg: number; batchCount: number }>();
  for (const b of batches) {
    const cur = matMap.get(b.materialCategory) ?? {
      material: b.materialCategory,
      totalWeightKg: 0,
      batchCount: 0,
    };
    cur.totalWeightKg = Number((cur.totalWeightKg + b.netWeightKg).toFixed(2));
    cur.batchCount += 1;
    matMap.set(b.materialCategory, cur);
  }

  // Aggregate by assignment status
  const statusOrder: Array<"Unassigned" | "Offered" | "Assigned to Recycler" | "Completed"> = [
    "Unassigned",
    "Offered",
    "Assigned to Recycler",
    "Completed",
  ];
  const assignmentSeries = statusOrder.map((st) => {
    const matching = batches.filter((b) => b.assignmentStatus === st);
    return {
      status: st,
      batchCount: matching.length,
      totalWeightKg: Number(matching.reduce((s, b) => s + b.netWeightKg, 0).toFixed(2)),
    };
  });

  return NextResponse.json({
    batches,
    charts: {
      weightByMaterial: Array.from(matMap.values()).sort((a, b) => b.totalWeightKg - a.totalWeightKg),
      byAssignmentStatus: assignmentSeries,
    },
    totals: {
      totalBatches: batches.length,
      totalWeightKg: Number(batches.reduce((s, b) => s + b.netWeightKg, 0).toFixed(2)),
      unassignedCount: batches.filter((b) => b.assignmentStatus === "Unassigned").length,
    },
  });
}
