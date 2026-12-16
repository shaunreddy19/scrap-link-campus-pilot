import { NextResponse } from "next/server";
import { apiError, requireRole } from "@/lib/auth";
import { newId, recordAudit, withTransaction } from "@/lib/db";
import { getNextSimulatedWaypoint } from "@/lib/simulators";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["collector"], request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;

  const result = await withTransaction(async (tx) => {
    const res = await tx.query<{
      id: string;
      status: string;
      collector_id: string | null;
    }>(
      `SELECT p.id, p.status, ca.collector_id
       FROM pickups p
       LEFT JOIN collector_assignments ca ON ca.pickup_id = p.id AND ca.status = 'active'
       WHERE p.id = $1 AND p.campus_id = $2`,
      [id, auth.user.campusId]
    );

    const pickup = res.rows[0];
    if (!pickup) return { error: apiError(404, "NOT_FOUND", "Pickup not found.") };
    if (pickup.collector_id !== auth.user.id) {
      return {
        error: apiError(403, "FORBIDDEN", "You can only start trips for pickups assigned to you."),
      };
    }
    // Idempotent resume: repeated taps on Start Trip resume the same trip without creating duplicates
    if (pickup.status === "en_route") {
      return { id, status: "en_route", resumed: true };
    }
    if (pickup.status !== "assigned") {
      return {
        error: apiError(
          409,
          "INVALID_TRANSITION",
          `Cannot start trip from status '${pickup.status}'. Expected 'assigned'.`
        ),
      };
    }

    await tx.query(
      "UPDATE pickups SET status = 'en_route', updated_at = NOW() WHERE id = $1",
      [id]
    );

    await tx.query(
      `INSERT INTO pickup_status_history (id, pickup_id, from_status, to_status, changed_by, reason)
       VALUES ($1, $2, 'assigned', 'en_route', $3, 'Collector started trip')`,
      [newId("psh"), id, auth.user.id]
    );

    // Advance simulated GPS waypoint for this collector
    const lastGps = await tx.query<{ route_step: number; vehicle_code: string }>(
      `SELECT route_step, vehicle_code FROM vehicle_locations
       WHERE collector_id = $1 ORDER BY recorded_at DESC LIMIT 1`,
      [auth.user.id]
    );
    const nextWp = getNextSimulatedWaypoint(lastGps.rows[0]?.route_step ?? 0);
    await tx.query(
      `INSERT INTO vehicle_locations (id, campus_id, collector_id, vehicle_code, latitude, longitude, speed_kmh, heading_label, route_step, is_simulated)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE)`,
      [
        newId("veh"),
        auth.user.campusId,
        auth.user.id,
        lastGps.rows[0]?.vehicle_code ?? "ECART-GHY-01",
        nextWp.latitude,
        nextWp.longitude,
        nextWp.speedKmh,
        nextWp.label,
        nextWp.step,
      ]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "pickup.en_route",
      entityType: "pickup",
      entityId: id,
    });

    return { id, status: "en_route" };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
