import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { newId, query } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const locationFixSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  headingLabel: z.string().max(120).optional(),
  speedKmh: z.coerce.number().min(0).max(150).optional().default(20),
  isSimulated: z.boolean().optional().default(false),
  demoProgressMeters: z.coerce.number().min(0).max(100000).optional(),
  demoSpeedKmh: z.coerce.number().min(1).max(120).optional(),
  demoArrived: z.boolean().optional(),
});

/**
 * POST /api/pickups/[id]/location
 * Records live or simulated collector GPS position while a trip is actively 'en_route'.
 * Automatically stops accepting updates once the job is completed or cancelled.
 * Demo movement is stored with is_simulated = TRUE and NEVER inserted into live fleet-efficiency KPIs.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["collector"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, locationFixSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { id } = await context.params;

  const pkpRes = await query<{
    id: string;
    status: string;
    active_collector_id: string | null;
    ever_assigned: boolean;
  }>(
    `SELECT p.id, p.status,
            ca.collector_id AS active_collector_id,
            EXISTS (
              SELECT 1 FROM collector_assignments ca2
              WHERE ca2.pickup_id = p.id AND ca2.collector_id = $3
            ) AS ever_assigned
     FROM pickups p
     LEFT JOIN collector_assignments ca ON ca.pickup_id = p.id AND ca.status = 'active'
     WHERE p.id = $1 AND p.campus_id = $2`,
    [id, auth.user.campusId, auth.user.id]
  );

  const pickup = pkpRes.rows[0];
  if (!pickup) return apiError(404, "NOT_FOUND", "Pickup not found.");
  if (pickup.status === "en_route" && pickup.active_collector_id !== auth.user.id) {
    return apiError(403, "FORBIDDEN", "You can only update location for your own assigned trip.");
  }
  if (pickup.status !== "en_route") {
    if (!pickup.ever_assigned) {
      return apiError(403, "FORBIDDEN", "You can only update location for your own assigned trip.");
    }
    return NextResponse.json({
      recorded: false,
      stopped: true,
      reason: `Location tracking stopped because pickup status is '${pickup.status}'.`,
    });
  }

  const lastVeh = await query<{ vehicle_code: string }>(
    "SELECT vehicle_code FROM vehicle_locations WHERE collector_id = $1 ORDER BY recorded_at DESC LIMIT 1",
    [auth.user.id]
  );
  const vehicleCode = lastVeh.rows[0]?.vehicle_code ?? "ECART-IIITG-01";
  const recordedAt = new Date().toISOString();

  await query(
    `INSERT INTO vehicle_locations (id, campus_id, collector_id, vehicle_code, latitude, longitude, speed_kmh, heading_label, route_step, is_simulated, recorded_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, $10::timestamptz)`,
    [
      newId("veh"),
      auth.user.campusId,
      auth.user.id,
      vehicleCode,
      parsed.data.latitude,
      parsed.data.longitude,
      parsed.data.speedKmh,
      parsed.data.headingLabel || (parsed.data.isSimulated ? "Simulated Collector Position" : "En route (Live GPS)"),
      parsed.data.isSimulated,
      recordedAt,
    ]
  );

  // Persist demo trip playback progress on the pickup so refresh/resume restores exact position
  if (parsed.data.isSimulated && parsed.data.demoProgressMeters !== undefined) {
    await query(
      `UPDATE pickups
       SET demo_progress_m = $1,
           demo_current_lat = $2,
           demo_current_lng = $3,
           demo_speed_kmh = COALESCE($4, demo_speed_kmh),
           demo_arrived = COALESCE($5, demo_arrived),
           demo_updated_at = $6::timestamptz
       WHERE id = $7`,
      [
        parsed.data.demoProgressMeters,
        parsed.data.latitude,
        parsed.data.longitude,
        parsed.data.demoSpeedKmh ?? null,
        parsed.data.demoArrived ?? null,
        recordedAt,
        id,
      ]
    );
  }

  return NextResponse.json({
    recorded: true,
    stopped: false,
    recordedAt,
    isSimulated: parsed.data.isSimulated,
  });
}
