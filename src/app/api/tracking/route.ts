import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { query } from "@/lib/db";
import { GUWAHATI_CAMPUS_ROUTE } from "@/lib/simulators";

export async function GET(request: Request) {
  const auth = await requireRole(["operator", "collector"], request);
  if ("response" in auth) return auth.response;

  const isCollector = auth.user.role === "collector";
  const { rows } = await query<{
    id: string;
    collector_id: string;
    collector_name: string;
    vehicle_code: string;
    latitude: string;
    longitude: string;
    speed_kmh: string;
    heading_label: string;
    route_step: number;
    is_simulated: boolean;
    recorded_at: string;
  }>(
    `SELECT DISTINCT ON (vl.collector_id)
       vl.id, vl.collector_id, u.full_name AS collector_name,
       vl.vehicle_code, vl.latitude, vl.longitude, vl.speed_kmh,
       vl.heading_label, vl.route_step, vl.is_simulated, vl.recorded_at
     FROM vehicle_locations vl
     JOIN users u ON u.id = vl.collector_id
     WHERE vl.campus_id = $1
       ${isCollector ? "AND vl.collector_id = $2" : ""}
     ORDER BY vl.collector_id, vl.recorded_at DESC`,
    isCollector ? [auth.user.campusId, auth.user.id] : [auth.user.campusId]
  );

  return NextResponse.json({
    vehicles: rows.map((v) => ({
      id: v.id,
      collectorId: v.collector_id,
      collectorName: v.collector_name,
      vehicleCode: v.vehicle_code,
      latitude: Number(v.latitude),
      longitude: Number(v.longitude),
      speedKmh: Number(v.speed_kmh),
      headingLabel: v.heading_label,
      routeStep: v.route_step,
      isSimulated: v.is_simulated,
      recordedAt: v.recorded_at,
    })),
    demoRoute: GUWAHATI_CAMPUS_ROUTE,
    simulated: true,
    notice: "Simulated Guwahati campus GPS telemetry (no Google Maps credentials required).",
  });
}
