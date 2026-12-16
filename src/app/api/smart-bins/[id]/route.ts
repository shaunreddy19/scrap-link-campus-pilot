import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { recordAudit, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const updateBinSchema = z.object({
  pickupThresholdKg: z.coerce.number().positive("Threshold must be > 0 kg.").max(200).optional(),
  resetThresholdKg: z.coerce.number().min(0).max(100).optional(),
  stabilityWindowReadings: z.coerce.number().int().min(1).max(10).optional(),
  scannerStatus: z.enum(["online", "offline"]).optional(),
  preferredCollectorId: z.string().nullable().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, updateBinSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { id } = await context.params;
  const input = parsed.data;

  const result = await withTransaction(async (tx) => {
    const res = await tx.query<{
      id: string;
      code: string;
      pickup_threshold_kg: string;
      reset_threshold_kg: string;
      stability_window_readings: number;
      scanner_status: string;
      preferred_collector_id: string | null;
    }>(
      "SELECT id, code, pickup_threshold_kg, reset_threshold_kg, stability_window_readings, scanner_status, preferred_collector_id FROM smart_bins WHERE id = $1 AND campus_id = $2",
      [id, auth.user.campusId]
    );
    const bin = res.rows[0];
    if (!bin) return { error: apiError(404, "NOT_FOUND", "Smart bin not found.") };

    const nextThreshold = input.pickupThresholdKg ?? Number(bin.pickup_threshold_kg);
    const nextReset = input.resetThresholdKg ?? Number(bin.reset_threshold_kg);
    const nextWindow = input.stabilityWindowReadings ?? bin.stability_window_readings;
    const nextScanner = input.scannerStatus ?? bin.scanner_status;
    const nextCollector =
      input.preferredCollectorId !== undefined
        ? input.preferredCollectorId
        : bin.preferred_collector_id;

    if (nextReset >= nextThreshold) {
      return {
        error: apiError(400, "VALIDATION_ERROR", "Reset threshold must be lower than pickup threshold.", {
          resetThresholdKg: "Must be less than pickup threshold.",
        }),
      };
    }

    await tx.query(
      `UPDATE smart_bins
       SET pickup_threshold_kg = $1,
           reset_threshold_kg = $2,
           stability_window_readings = $3,
           scanner_status = $4,
           preferred_collector_id = $5
       WHERE id = $6`,
      [nextThreshold, nextReset, nextWindow, nextScanner, nextCollector, id]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "smart_bin.config_updated",
      entityType: "smart_bin",
      entityId: id,
      payload: {
        code: bin.code,
        pickupThresholdKg: nextThreshold,
        resetThresholdKg: nextReset,
        stabilityWindowReadings: nextWindow,
        scannerStatus: nextScanner,
      },
    });

    return {
      id,
      pickupThresholdKg: nextThreshold,
      resetThresholdKg: nextReset,
      stabilityWindowReadings: nextWindow,
      scannerStatus: nextScanner,
    };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
