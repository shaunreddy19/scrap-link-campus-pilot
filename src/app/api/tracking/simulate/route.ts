import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { newId, query, withTransaction } from "@/lib/db";
import { getNextSimulatedWaypoint } from "@/lib/simulators";

const simulateSchema = z
  .object({
    collectorId: z.string().optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    headingLabel: z.string().max(120).optional(),
  })
  .optional();

export async function POST(request: Request) {
  const auth = await requireRole(["operator", "collector"], request);
  if ("response" in auth) return auth.response;

  let body: { collectorId?: string; latitude?: number; longitude?: number; headingLabel?: string } = {};
  try {
    const raw = await request.json();
    const parsed = simulateSchema.safeParse(raw);
    if (parsed.success && parsed.data) body = parsed.data;
  } catch {
    // optional body
  }

  const targetCollectorId =
    auth.user.role === "collector" ? auth.user.id : body.collectorId || "user-collector-1";

  // Verify collector belongs to campus
  const colCheck = await query<{ id: string }>(
    "SELECT user_id AS id FROM campus_memberships WHERE user_id = $1 AND campus_id = $2 AND role = 'collector'",
    [targetCollectorId, auth.user.campusId]
  );
  if (!colCheck.rows[0]) {
    return apiError(404, "NOT_FOUND", "Collector not found on this campus.");
  }

  const updated = await withTransaction(async (tx) => {
    const last = await tx.query<{ route_step: number; vehicle_code: string }>(
      `SELECT route_step, vehicle_code FROM vehicle_locations
       WHERE collector_id = $1 ORDER BY recorded_at DESC LIMIT 1`,
      [targetCollectorId]
    );
    const nextWp = getNextSimulatedWaypoint(last.rows[0]?.route_step ?? 0);
    const lat = body.latitude ?? nextWp.latitude;
    const lng = body.longitude ?? nextWp.longitude;
    const label = body.headingLabel ?? nextWp.label;
    const vehicleCode = last.rows[0]?.vehicle_code ?? "ECART-GHY-01";
    const id = newId("veh");

    await tx.query(
      `INSERT INTO vehicle_locations (id, campus_id, collector_id, vehicle_code, latitude, longitude, speed_kmh, heading_label, route_step, is_simulated)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE)`,
      [
        id,
        auth.user.campusId,
        targetCollectorId,
        vehicleCode,
        lat,
        lng,
        nextWp.speedKmh,
        label,
        nextWp.step,
      ]
    );

    return {
      id,
      collectorId: targetCollectorId,
      vehicleCode,
      latitude: lat,
      longitude: lng,
      speedKmh: nextWp.speedKmh,
      headingLabel: label,
      routeStep: nextWp.step,
      simulated: true,
    };
  });

  return NextResponse.json(updated);
}
