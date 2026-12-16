import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, getCurrentSessionUser } from "@/lib/auth";
import { newId, query, withTransaction } from "@/lib/db";
import { ingestSmartBinReading } from "@/lib/smart-bin-engine";
import { parseJsonBody } from "@/lib/validation";

const deviceReadingSchema = z.object({
  eventId: z.string().trim().min(3, "Unique eventId is required.").optional(),
  netWeightKg: z.coerce
    .number()
    .min(0, "Net waste weight cannot be negative.")
    .max(500, "Net waste weight exceeds bin sensor maximum (500 kg)."),
  fillPct: z.coerce.number().min(0).max(100).optional().nullable(),
  timestamp: z.string().datetime({ offset: true }).optional(),
  isSimulated: z.boolean().optional().default(false),
});

/**
 * POST /api/devices/smart-bins/[deviceId]/readings
 * Accepts authenticated weight & optional fill readings from an ESP32/smart-bin controller
 * (via x-device-key header) OR from a signed-in campus operator (Smart Bin Simulator).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ deviceId: string }> }
) {
  const { deviceId } = await context.params;
  const deviceKey = request.headers.get("x-device-key")?.trim();

  const binLookup = await query<{
    id: string;
    campus_id: string;
    device_api_key: string | null;
  }>(
    "SELECT id, campus_id, device_api_key FROM smart_bins WHERE device_id = $1 OR id = $1 LIMIT 1",
    [deviceId]
  );

  const bin = binLookup.rows[0];
  if (!bin) {
    return apiError(404, "NOT_FOUND", `Smart bin device '${deviceId}' not found.`);
  }

  let actorId: string | null = null;
  let actorRole: string = "device";
  let forceSimulated = false;

  if (deviceKey) {
    if (!bin.device_api_key || bin.device_api_key !== deviceKey) {
      return apiError(401, "UNAUTHORIZED", "Invalid x-device-key for this smart bin.");
    }
  } else {
    const user = await getCurrentSessionUser(request);
    if (!user) {
      return apiError(
        401,
        "UNAUTHORIZED",
        "Provide a valid x-device-key header or sign in as a campus operator."
      );
    }
    if (user.role !== "operator" || user.campusId !== bin.campus_id) {
      return apiError(403, "FORBIDDEN", "Only campus operators can send simulated device readings.");
    }
    actorId = user.id;
    actorRole = user.role;
    forceSimulated = true;
  }

  const parsed = await parseJsonBody(request, deviceReadingSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const outcome = await withTransaction((tx) =>
    ingestSmartBinReading(tx, {
      binId: bin.id,
      eventId: parsed.data.eventId || newId("evt"),
      netWeightKg: parsed.data.netWeightKg,
      fillPct: parsed.data.fillPct ?? null,
      readingTimestamp: parsed.data.timestamp,
      isSimulated: forceSimulated ? true : parsed.data.isSimulated,
      actorId,
      actorRole,
    })
  );

  return NextResponse.json(outcome, { status: outcome.pickupTriggered ? 201 : 200 });
}
