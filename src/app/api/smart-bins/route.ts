import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { query } from "@/lib/db";
import { buildScanSummary } from "@/lib/smart-bin-engine";

const STALE_THRESHOLD_MINUTES = 60;

export async function GET(request: Request) {
  const auth = await requireRole(["operator", "collector", "sorting_staff", "requester"], request);
  if ("response" in auth) return auth.response;

  const { rows } = await query<{
    id: string;
    campus_id: string;
    location_id: string;
    location_name: string;
    latitude: string;
    longitude: string;
    code: string;
    device_id: string | null;
    label: string;
    waste_stream: string;
    capacity_kg: string;
    current_weight_kg: string;
    pickup_threshold_kg: string;
    reset_threshold_kg: string;
    stability_window_readings: number;
    consecutive_above_threshold: number;
    device_status: string;
    scanner_status: string;
    arm_state: string;
    preferred_collector_id: string | null;
    preferred_collector_name: string | null;
    current_fill_pct: string | null;
    alert_active: boolean;
    last_reading_at: string;
    last_collected_at: string | null;
    is_simulated: boolean;
    active_pickup_id: string | null;
    active_pickup_status: string | null;
    active_pickup_weight: string | null;
    active_collector_name: string | null;
  }>(
    `SELECT sb.*,
            cl.name AS location_name,
            COALESCE(sb.latitude, cl.latitude) AS latitude,
            COALESCE(sb.longitude, cl.longitude) AS longitude,
            pref.full_name AS preferred_collector_name,
            op.id AS active_pickup_id,
            op.status AS active_pickup_status,
            op.detected_weight_kg AS active_pickup_weight,
            ac.full_name AS active_collector_name
     FROM smart_bins sb
     JOIN campus_locations cl ON cl.id = sb.location_id
     LEFT JOIN users pref ON pref.id = sb.preferred_collector_id
     LEFT JOIN pickups op ON op.source_bin_id = sb.id
       AND op.source = 'smart_bin'
       AND op.status IN ('requested', 'assigned', 'en_route')
     LEFT JOIN collector_assignments ca ON ca.pickup_id = op.id AND ca.status = 'active'
     LEFT JOIN users ac ON ac.id = ca.collector_id
     WHERE sb.campus_id = $1
     ORDER BY sb.code ASC`,
    [auth.user.campusId]
  );

  const nowMs = Date.now();
  const dbAdapter = { query };

  const bins = await Promise.all(
    rows.map(async (b) => {
      const lastMs = new Date(b.last_reading_at).getTime();
      const minutesSinceUpdate = Math.max(0, Math.round((nowMs - lastMs) / 60000));
      const isStale = minutesSinceUpdate >= STALE_THRESHOLD_MINUTES;

      const scanInfo = await buildScanSummary(dbAdapter, {
        binId: b.id,
        lastCollectedAt: b.last_collected_at,
        scannerStatus: b.scanner_status,
        defaultWasteStream: b.waste_stream,
      });

      return {
        id: b.id,
        campusId: b.campus_id,
        locationId: b.location_id,
        locationName: b.location_name,
        latitude: Number(b.latitude),
        longitude: Number(b.longitude),
        code: b.code,
        deviceId: b.device_id || b.id,
        label: b.label,
        wasteStream: b.waste_stream,
        capacityKg: Number(b.capacity_kg),
        currentWeightKg: Number(b.current_weight_kg ?? 0),
        pickupThresholdKg: Number(b.pickup_threshold_kg ?? 20),
        resetThresholdKg: Number(b.reset_threshold_kg ?? 5),
        stabilityWindowReadings: b.stability_window_readings ?? 2,
        consecutiveAboveThreshold: b.consecutive_above_threshold ?? 0,
        deviceStatus: b.device_status || "online",
        scannerStatus: b.scanner_status || "online",
        armState: b.arm_state || "armed",
        preferredCollectorId: b.preferred_collector_id,
        preferredCollectorName: b.preferred_collector_name,
        currentFillPct: b.current_fill_pct !== null ? Number(b.current_fill_pct) : null,
        alertActive: b.alert_active,
        isStale,
        minutesSinceUpdate,
        lastReadingAt: b.last_reading_at,
        lastCollectedAt: b.last_collected_at,
        scanSummary: scanInfo.summary,
        scanStatus: scanInfo.scanStatus,
        recentScansCount: scanInfo.recentScansCount,
        activePickup: b.active_pickup_id
          ? {
              id: b.active_pickup_id,
              status: b.active_pickup_status,
              assignedCollectorName: b.active_collector_name,
              detectedWeightKg: b.active_pickup_weight ? Number(b.active_pickup_weight) : null,
            }
          : null,
        isSimulated: b.is_simulated,
      };
    })
  );

  return NextResponse.json({
    bins,
    staleThresholdMinutes: STALE_THRESHOLD_MINUTES,
    simulated: true,
  });
}
