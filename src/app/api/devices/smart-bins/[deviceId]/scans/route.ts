import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, getCurrentSessionUser } from "@/lib/auth";
import { newId, query, withTransaction } from "@/lib/db";
import { ingestSmartBinScan } from "@/lib/smart-bin-engine";
import { parseJsonBody } from "@/lib/validation";

const scanSchema = z.object({
  eventId: z.string().trim().min(3).optional(),
  predictedCategory: z.enum([
    "PET",
    "cardboard",
    "electronics",
    "metal",
    "glass",
    "organic",
    "mixed",
    "unknown",
  ]),
  confidence: z.coerce.number().min(0).max(1).optional().nullable(),
  imageRef: z.string().max(300).optional().nullable(),
  status: z.enum(["classified", "unknown", "pending"]).optional(),
  scannedAt: z.string().datetime({ offset: true }).optional(),
  isSimulated: z.boolean().optional().default(false),
});

/**
 * POST /api/devices/smart-bins/[deviceId]/scans
 * Accepts deposit camera scan events from the bin's camera module (via x-device-key)
 * or from a signed-in campus operator (Smart Bin Simulator).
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
      return apiError(403, "FORBIDDEN", "Only campus operators can send simulated scan events.");
    }
    forceSimulated = true;
  }

  const parsed = await parseJsonBody(request, scanSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const outcome = await withTransaction((tx) =>
    ingestSmartBinScan(tx, {
      binId: bin.id,
      eventId: parsed.data.eventId || newId("scnevt"),
      predictedCategory: parsed.data.predictedCategory,
      confidence: parsed.data.confidence ?? null,
      imageRef: parsed.data.imageRef ?? null,
      status: parsed.data.status,
      scannedAt: parsed.data.scannedAt,
      isSimulated: forceSimulated ? true : parsed.data.isSimulated,
    })
  );

  return NextResponse.json(outcome, { status: outcome.ignored ? 200 : 201 });
}
