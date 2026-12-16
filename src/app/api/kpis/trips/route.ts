import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { newId, recordAudit, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const tripSchema = z.object({
  pickupId: z.string().optional().nullable(),
  collectorId: z.string().optional(),
  routeName: z.string().trim().min(2),
  pickupSource: z.enum(["manual", "smart_bin"]).default("manual"),
  distanceKm: z.coerce.number().min(0).max(500),
  distanceSource: z.enum(["gps", "odometer", "estimated"]).default("gps"),
  fuelLitres: z.coerce.number().min(0).max(200),
  fuelSource: z.enum(["logged", "estimated", "electric_zero"]).default("logged"),
  tripOutcome: z.enum(["completed", "missed_pickup", "unnecessary_trip"]),
  unnecessaryReason: z
    .enum(["duplicate_dispatch", "bin_not_needing_service", "coordination_repeat"])
    .optional()
    .nullable(),
  notes: z.string().max(400).optional().nullable(),
  isSimulated: z.boolean().optional().default(false),
});

export async function POST(request: Request) {
  const auth = await requireRole(["operator", "collector"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, tripSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const data = parsed.data;
  const collectorId = auth.user.role === "collector" ? auth.user.id : data.collectorId || "user-collector-1";
  const tripId = newId("trp");

  await withTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO trip_logs (
         id, campus_id, pickup_id, collector_id, route_name, pickup_source,
         distance_km, distance_source, fuel_litres, fuel_source,
         trip_outcome, unnecessary_reason, notes, is_simulated, started_at, completed_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), NOW())`,
      [
        tripId,
        auth.user.campusId,
        data.pickupId ?? null,
        collectorId,
        data.routeName,
        data.pickupSource,
        data.distanceKm,
        data.distanceSource,
        data.fuelLitres,
        data.fuelSource,
        data.tripOutcome,
        data.tripOutcome === "unnecessary_trip" ? data.unnecessaryReason ?? "coordination_repeat" : null,
        data.notes ?? null,
        data.isSimulated,
      ]
    );
    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "trip.logged",
      entityType: "trip_log",
      entityId: tripId,
      payload: { tripOutcome: data.tripOutcome, distanceKm: data.distanceKm, fuelLitres: data.fuelLitres },
    });
  });

  return NextResponse.json({ id: tripId }, { status: 201 });
}
