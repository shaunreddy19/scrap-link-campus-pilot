import { NextResponse } from "next/server";
import { apiError, getCurrentSessionUser, isDemoModeEnabled } from "@/lib/auth";
import { query } from "@/lib/db";

/**
 * GET /api/public/dashboard
 * Authenticated service dashboard feed (smart bins, simulated/live vehicle positions,
 * and campus locations). Protected on the server so signed-out visitors cannot read dashboard data.
 */
export async function GET(request: Request) {
  const user = await getCurrentSessionUser(request);
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in required to view the service dashboard.");
  }

  const campusId = user.campusId;

  const [locRes, binRes, vehRes] = await Promise.all([
    query<{
      id: string;
      campus_id: string;
      name: string;
      location_type: string;
      address: string;
      latitude: string;
      longitude: string;
      active: boolean;
      is_demo_pin: boolean;
      access_instructions: string | null;
    }>(
      `SELECT id, campus_id, name, location_type, address, latitude, longitude, active, is_demo_pin, access_instructions
       FROM campus_locations
       WHERE campus_id = $1 AND active = TRUE
       ORDER BY name ASC`,
      [campusId]
    ),
    query<{
      id: string;
      campus_id: string;
      location_id: string;
      location_name: string;
      code: string;
      label: string;
      waste_stream: string;
      capacity_kg: string;
      current_fill_pct: string;
      current_weight_kg: string;
      pickup_threshold_kg: string;
      alert_active: boolean;
      last_reading_at: string;
      is_simulated: boolean;
      latitude: string | null;
      longitude: string | null;
      is_demo_placement: boolean;
      arm_state: string;
    }>(
      `SELECT
         sb.id, sb.campus_id, sb.location_id, cl.name AS location_name,
         sb.code, sb.label, sb.waste_stream, sb.capacity_kg,
         sb.current_fill_pct, sb.current_weight_kg, sb.pickup_threshold_kg,
         sb.alert_active, sb.last_reading_at, sb.is_simulated,
         COALESCE(sb.latitude, cl.latitude) AS latitude,
         COALESCE(sb.longitude, cl.longitude) AS longitude,
         sb.is_demo_placement, sb.arm_state
       FROM smart_bins sb
       JOIN campus_locations cl ON cl.id = sb.location_id
       WHERE sb.campus_id = $1
       ORDER BY sb.code ASC`,
      [campusId]
    ),
    query<{
      id: string;
      collector_id: string;
      collector_name: string;
      vehicle_code: string;
      latitude: string;
      longitude: string;
      speed_kmh: string | null;
      heading_label: string | null;
      route_step: number;
      is_simulated: boolean;
      recorded_at: string;
    }>(
      `SELECT DISTINCT ON (vl.collector_id)
         vl.id, vl.collector_id, u.full_name AS collector_name, vl.vehicle_code,
         vl.latitude, vl.longitude, vl.speed_kmh, vl.heading_label,
         vl.route_step, vl.is_simulated, vl.recorded_at
       FROM vehicle_locations vl
       JOIN users u ON u.id = vl.collector_id
       WHERE vl.campus_id = $1
       ORDER BY vl.collector_id, vl.recorded_at DESC`,
      [campusId]
    ),
  ]);

  let demoPhones: Array<{ phone: string; fullName: string; role: string; department: string | null }> = [];
  if (isDemoModeEnabled()) {
    const phoneRes = await query<{
      phone: string;
      full_name: string;
      role: string;
      department: string | null;
    }>(
      `SELECT u.phone, u.full_name, m.role, m.department
       FROM users u
       JOIN campus_memberships m ON m.user_id = u.id
       WHERE u.is_demo = TRUE AND u.phone IS NOT NULL
       ORDER BY CASE m.role
         WHEN 'requester' THEN 1
         WHEN 'operator' THEN 2
         WHEN 'collector' THEN 3
         WHEN 'sorting_staff' THEN 4
         WHEN 'buyer' THEN 5
       END, u.id`
    );
    demoPhones = phoneRes.rows.map((r) => ({
      phone: r.phone,
      fullName: r.full_name,
      role: r.role,
      department: r.department,
    }));
  }

  return NextResponse.json({
    campusName: "IIIT Guwahati Campus Pilot (Bongora, Assam)",
    demoMode: isDemoModeEnabled(),
    locations: locRes.rows.map((l) => ({
      id: l.id,
      campusId: l.campus_id,
      name: l.name,
      locationType: l.location_type,
      address: l.address,
      latitude: Number(l.latitude),
      longitude: Number(l.longitude),
      active: l.active,
      isDemoPin: l.is_demo_pin,
      accessInstructions: l.access_instructions,
    })),
    bins: binRes.rows.map((b) => ({
      id: b.id,
      campusId: b.campus_id,
      locationId: b.location_id,
      locationName: b.location_name,
      code: b.code,
      label: b.label,
      wasteStream: b.waste_stream,
      capacityKg: Number(b.capacity_kg),
      currentFillPct: Number(b.current_fill_pct),
      currentWeightKg: Number(b.current_weight_kg),
      pickupThresholdKg: Number(b.pickup_threshold_kg),
      alertActive: b.alert_active,
      isStale: Date.now() - new Date(b.last_reading_at).getTime() > 2 * 60 * 60 * 1000,
      lastReadingAt: b.last_reading_at,
      isSimulated: b.is_simulated,
      latitude: b.latitude !== null ? Number(b.latitude) : undefined,
      longitude: b.longitude !== null ? Number(b.longitude) : undefined,
      isDemoPlacement: b.is_demo_placement,
      armState: b.arm_state,
    })),
    vehicles: vehRes.rows.map((v) => ({
      id: v.id,
      collectorId: v.collector_id,
      collectorName: v.collector_name,
      vehicleCode: v.vehicle_code,
      latitude: Number(v.latitude),
      longitude: Number(v.longitude),
      speedKmh: v.speed_kmh !== null ? Number(v.speed_kmh) : null,
      headingLabel: v.heading_label,
      routeStep: v.route_step,
      isSimulated: v.is_simulated,
      recordedAt: v.recorded_at,
      isStale: Date.now() - new Date(v.recorded_at).getTime() > 60 * 60 * 1000,
    })),
    demoPhones,
  });
}
