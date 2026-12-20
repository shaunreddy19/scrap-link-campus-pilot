import { NextResponse } from "next/server";
import { apiError, requireRole } from "@/lib/auth";
import { query } from "@/lib/db";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["requester", "operator", "collector", "sorting_staff"], request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;

  const pickupRes = await query<{
    id: string;
    campus_id: string;
    location_id: string;
    location_name: string;
    location_type: string;
    location_address: string;
    location_latitude: string;
    location_longitude: string;
    destination_lat: string | null;
    destination_lng: string | null;
    access_instructions: string | null;
    planned_distance_km: string | null;
    planned_duration_sec: number | null;
    demo_progress_m: string | null;
    demo_current_lat: string | null;
    demo_current_lng: string | null;
    demo_speed_kmh: string | null;
    demo_arrived: boolean | null;
    demo_updated_at: string | null;
    demo_start_lat: string | null;
    demo_start_lng: string | null;
    demo_start_label: string | null;
    requester_id: string;
    requester_name: string;
    source: string;
    source_bin_id: string | null;
    source_bin_code: string | null;
    source_bin_label: string | null;
    detected_weight_kg: string | null;
    threshold_kg: string | null;
    scan_summary: string | null;
    scan_status: string | null;
    alert_triggered_at: string | null;
    waste_type: string;
    estimated_weight_kg: string;
    collected_weight_kg: string | null;
    preferred_slot: string;
    scheduled_date: string;
    is_scheduled: boolean;
    notes: string | null;
    status: string;
    failure_reason: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT
       p.id, p.campus_id, p.location_id,
       cl.name AS location_name, cl.location_type, cl.address AS location_address,
       cl.latitude AS location_latitude, cl.longitude AS location_longitude,
       CASE WHEN p.source = 'smart_bin'
         THEN COALESCE(sb.latitude, p.destination_lat, cl.latitude)
         ELSE COALESCE(p.destination_lat, cl.latitude)
       END::text AS destination_lat,
       CASE WHEN p.source = 'smart_bin'
         THEN COALESCE(sb.longitude, p.destination_lng, cl.longitude)
         ELSE COALESCE(p.destination_lng, cl.longitude)
       END::text AS destination_lng,
       cl.access_instructions,
       p.planned_distance_km, p.planned_duration_sec,
       p.demo_progress_m, p.demo_current_lat, p.demo_current_lng,
       p.demo_speed_kmh, p.demo_arrived, p.demo_updated_at,
       cm.demo_start_lat::text AS demo_start_lat,
       cm.demo_start_lng::text AS demo_start_lng,
       cm.demo_start_label,
       p.requester_id, req.full_name AS requester_name,
       p.source, p.source_bin_id, sb.code AS source_bin_code, sb.label AS source_bin_label,
       p.detected_weight_kg, p.threshold_kg, p.scan_summary, p.scan_status, p.alert_triggered_at,
       p.waste_type, p.estimated_weight_kg, p.collected_weight_kg,
       p.preferred_slot, p.scheduled_date::text, p.is_scheduled, p.notes,
       p.status, p.failure_reason, p.created_at, p.updated_at
     FROM pickups p
     JOIN campus_locations cl ON cl.id = p.location_id
     JOIN users req ON req.id = p.requester_id
     LEFT JOIN smart_bins sb ON sb.id = p.source_bin_id
     LEFT JOIN collector_assignments ca_cur ON ca_cur.pickup_id = p.id AND ca_cur.status = 'active'
     LEFT JOIN campus_memberships cm ON cm.user_id = ca_cur.collector_id AND cm.campus_id = p.campus_id AND cm.role = 'collector'
     WHERE p.id = $1 AND p.campus_id = $2`,
    [id, auth.user.campusId]
  );

  const p = pickupRes.rows[0];
  if (!p) {
    return apiError(404, "NOT_FOUND", "Pickup not found.");
  }

  // Enforce ownership for requester and collector
  if (auth.user.role === "requester" && p.requester_id !== auth.user.id) {
    return apiError(403, "FORBIDDEN", "You can only view your own pickup requests.");
  }

  const assignmentsRes = await query<{
    id: string;
    collector_id: string;
    collector_name: string;
    assigned_by_name: string;
    status: string;
    notes: string | null;
    assigned_at: string;
    ended_at: string | null;
  }>(
    `SELECT ca.id, ca.collector_id, col.full_name AS collector_name,
            ab.full_name AS assigned_by_name, ca.status, ca.notes, ca.assigned_at, ca.ended_at
     FROM collector_assignments ca
     JOIN users col ON col.id = ca.collector_id
     JOIN users ab ON ab.id = ca.assigned_by
     WHERE ca.pickup_id = $1
     ORDER BY ca.assigned_at DESC`,
    [id]
  );

  if (
    auth.user.role === "collector" &&
    !assignmentsRes.rows.some((a) => a.collector_id === auth.user.id)
  ) {
    return apiError(403, "FORBIDDEN", "This pickup is not assigned to you.");
  }

  const historyRes = await query<{
    id: string;
    from_status: string | null;
    to_status: string;
    changed_by_name: string;
    reason: string | null;
    created_at: string;
  }>(
    `SELECT h.id, h.from_status, h.to_status, u.full_name AS changed_by_name, h.reason, h.created_at
     FROM pickup_status_history h
     JOIN users u ON u.id = h.changed_by
     WHERE h.pickup_id = $1
     ORDER BY h.created_at ASC`,
    [id]
  );

  const batchesRes = await query<{
    id: string;
    campus_id: string;
    pickup_id: string;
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
    sorting_location: string;
    sorted_at: string;
    status: string;
    reserved_by_buyer_id: string | null;
    reserved_by_buyer_name: string | null;
    reserved_at: string | null;
    created_at: string;
  }>(
    `SELECT mb.*, u.full_name AS sorted_by_name, bp.organization_name AS reserved_by_buyer_name
     FROM material_batches mb
     JOIN users u ON u.id = mb.sorted_by
     LEFT JOIN buyer_profiles bp ON bp.id = mb.reserved_by_buyer_id
     WHERE mb.pickup_id = $1
     ORDER BY mb.created_at ASC`,
    [id]
  );

  const active = assignmentsRes.rows.find((a) => a.status === "active") || null;
  const batchedWeightKg = batchesRes.rows.reduce((sum, b) => sum + Number(b.net_weight_kg), 0);
  const collectedWeightKg = p.collected_weight_kg ? Number(p.collected_weight_kg) : null;

  // Fetch latest smart-bin scan timestamp & uncertainty flag for this pickup's collection cycle
  let lastScanAt: string | null = null;
  let hasUncertainScan = false;
  if (p.source === "smart_bin" && p.source_bin_id) {
    const scanMetaRes = await query<{
      latest_scan_at: string | null;
      uncertain_count: string;
    }>(
      `SELECT MAX(scanned_at)::text AS latest_scan_at,
              COUNT(*) FILTER (WHERE status <> 'classified' OR predicted_category = 'unknown')::text AS uncertain_count
       FROM smart_bin_scans
       WHERE bin_id = $1 AND scanned_at <= COALESCE($2::timestamptz, NOW()) + INTERVAL '10 minutes'`,
      [p.source_bin_id, p.updated_at]
    );
    lastScanAt = scanMetaRes.rows[0]?.latest_scan_at ?? null;
    hasUncertainScan = Number(scanMetaRes.rows[0]?.uncertain_count ?? 0) > 0;
  }

  return NextResponse.json({
    pickup: {
      id: p.id,
      campusId: p.campus_id,
      locationId: p.location_id,
      locationName: p.location_name,
      locationType: p.location_type,
      locationAddress: p.location_address,
      locationLatitude: Number(p.location_latitude),
      locationLongitude: Number(p.location_longitude),
      destinationLat: p.destination_lat ? Number(p.destination_lat) : Number(p.location_latitude),
      destinationLng: p.destination_lng ? Number(p.destination_lng) : Number(p.location_longitude),
      accessInstructions: p.access_instructions,
      plannedDistanceKm: p.planned_distance_km ? Number(p.planned_distance_km) : null,
      plannedDurationSec: p.planned_duration_sec,
      collectorDemoStart:
        p.demo_start_lat && p.demo_start_lng
          ? {
              lat: Number(p.demo_start_lat),
              lng: Number(p.demo_start_lng),
              label: p.demo_start_label || "Bongora NH-17 Approach Road, Guwahati",
            }
          : {
              lat: 26.0912,
              lng: 91.5715,
              label: "Bongora NH-17 Airport Approach Road (~1.9 km to IIITG Hostel A)",
            },
      demoPlayback: {
        progressMeters: Number(p.demo_progress_m ?? 0),
        currentLat: p.demo_current_lat ? Number(p.demo_current_lat) : null,
        currentLng: p.demo_current_lng ? Number(p.demo_current_lng) : null,
        speedKmh: Number(p.demo_speed_kmh ?? 20),
        arrived: Boolean(p.demo_arrived),
        updatedAt: p.demo_updated_at,
      },
      requesterId: p.requester_id,
      requesterName: p.requester_name,
      source: p.source || "manual",
      sourceBinId: p.source_bin_id,
      sourceBinCode: p.source_bin_code,
      sourceBinLabel: p.source_bin_label,
      detectedWeightKg: p.detected_weight_kg ? Number(p.detected_weight_kg) : null,
      thresholdKg: p.threshold_kg ? Number(p.threshold_kg) : null,
      scanSummary: p.scan_summary,
      scanStatus: p.scan_status,
      lastScanAt,
      hasUncertainScan,
      alertTriggeredAt: p.alert_triggered_at,
      wasteType: p.waste_type,
      estimatedWeightKg: Number(p.estimated_weight_kg),
      collectedWeightKg,
      preferredSlot: p.preferred_slot,
      scheduledDate: p.scheduled_date,
      isScheduled: p.is_scheduled,
      notes: p.notes,
      status: p.status,
      failureReason: p.failure_reason,
      activeAssignment: active
        ? {
            id: active.id,
            collectorId: active.collector_id,
            collectorName: active.collector_name,
            assignedAt: active.assigned_at,
            notes: active.notes,
          }
        : null,
      batchedWeightKg: Number(batchedWeightKg.toFixed(3)),
      remainingWeightKg:
        collectedWeightKg !== null
          ? Math.max(0, Number((collectedWeightKg - batchedWeightKg).toFixed(3)))
          : undefined,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      assignments: assignmentsRes.rows.map((a) => ({
        id: a.id,
        collectorId: a.collector_id,
        collectorName: a.collector_name,
        assignedByName: a.assigned_by_name,
        status: a.status,
        notes: a.notes,
        assignedAt: a.assigned_at,
        endedAt: a.ended_at,
      })),
      statusHistory: historyRes.rows.map((h) => ({
        id: h.id,
        fromStatus: h.from_status,
        toStatus: h.to_status,
        changedByName: h.changed_by_name,
        reason: h.reason,
        createdAt: h.created_at,
      })),
      batches: batchesRes.rows.map((b) => ({
        id: b.id,
        campusId: b.campus_id,
        pickupId: b.pickup_id,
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
        sortingLocation: b.sorting_location,
        sortedAt: b.sorted_at,
        status: b.status,
        reservedByBuyerId: b.reserved_by_buyer_id,
        reservedByBuyerName: b.reserved_by_buyer_name,
        reservedAt: b.reserved_at,
        createdAt: b.created_at,
      })),
    },
  });
}
