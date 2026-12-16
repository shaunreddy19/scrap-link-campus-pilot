import { NextResponse } from "next/server";
import { apiError, requireRole } from "@/lib/auth";
import { newId, query } from "@/lib/db";

/**
 * POST /api/pickups/[id]/demo-reset
 * Resets a demo trip's playback progress back to the collector's saved Guwahati Bongora
 * road starting point so presenters can replay the demo cleanly.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["collector", "operator"], request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;

  const pkpRes = await query<{
    id: string;
    campus_id: string;
    status: string;
    active_collector_id: string | null;
    demo_start_lat: string | null;
    demo_start_lng: string | null;
    demo_start_label: string | null;
  }>(
    `SELECT p.id, p.campus_id, p.status,
            ca.collector_id AS active_collector_id,
            cm.demo_start_lat::text AS demo_start_lat,
            cm.demo_start_lng::text AS demo_start_lng,
            cm.demo_start_label
     FROM pickups p
     LEFT JOIN collector_assignments ca ON ca.pickup_id = p.id AND ca.status = 'active'
     LEFT JOIN campus_memberships cm ON cm.user_id = ca.collector_id AND cm.campus_id = p.campus_id AND cm.role = 'collector'
     WHERE p.id = $1 AND p.campus_id = $2`,
    [id, auth.user.campusId]
  );

  const pickup = pkpRes.rows[0];
  if (!pickup) return apiError(404, "NOT_FOUND", "Pickup not found.");
  if (auth.user.role === "collector" && pickup.active_collector_id !== auth.user.id) {
    return apiError(403, "FORBIDDEN", "You can only reset your own assigned demo trip.");
  }

  const startLat = Number(pickup.demo_start_lat ?? 26.0912);
  const startLng = Number(pickup.demo_start_lng ?? 91.5715);
  const startLabel =
    pickup.demo_start_label || "Bongora NH-17 Airport Approach Road (~1.9 km to IIITG Hostel A)";

  await query(
    `UPDATE pickups
     SET demo_progress_m = 0,
         demo_current_lat = $1,
         demo_current_lng = $2,
         demo_speed_kmh = 20,
         demo_arrived = FALSE,
         demo_updated_at = NOW()
     WHERE id = $3`,
    [startLat, startLng, id]
  );

  if (pickup.active_collector_id) {
    await query(
      `INSERT INTO vehicle_locations (id, campus_id, collector_id, vehicle_code, latitude, longitude, speed_kmh, heading_label, route_step, is_simulated, recorded_at)
       VALUES ($1, $2, $3, 'ECART-IIITG-01', $4, $5, 20, $6, 0, TRUE, NOW())`,
      [newId("veh"), pickup.campus_id, pickup.active_collector_id, startLat, startLng, `${startLabel} (Reset)`]
    );
  }

  return NextResponse.json({
    pickupId: id,
    progressMeters: 0,
    startLat,
    startLng,
    startLabel,
    speedKmh: 20,
    arrived: false,
  });
}
