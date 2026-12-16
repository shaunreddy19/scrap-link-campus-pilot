import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { newId, recordAudit, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const readingSchema = z.object({
  fillPct: z.coerce
    .number()
    .min(0, "Fill percentage must be between 0% and 100%.")
    .max(100, "Fill percentage must be between 0% and 100%."),
  isSimulated: z.boolean().optional().default(true),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["operator", "collector"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, readingSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { id } = await context.params;
  const { fillPct, isSimulated } = parsed.data;
  const alertActive = fillPct >= 80;

  const result = await withTransaction(async (tx) => {
    const binRes = await tx.query<{ id: string; code: string }>(
      "SELECT id, code FROM smart_bins WHERE id = $1 AND campus_id = $2",
      [id, auth.user.campusId]
    );
    const bin = binRes.rows[0];
    if (!bin) return { error: apiError(404, "NOT_FOUND", "Smart bin not found.") };

    await tx.query(
      `INSERT INTO smart_bin_readings (id, bin_id, fill_pct, alert_triggered, is_simulated)
       VALUES ($1, $2, $3, $4, $5)`,
      [newId("read"), id, fillPct, alertActive, isSimulated]
    );

    await tx.query(
      `UPDATE smart_bins
       SET current_fill_pct = $1, alert_active = $2, last_reading_at = NOW(), is_simulated = $3
       WHERE id = $4`,
      [fillPct, alertActive, isSimulated, id]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: alertActive ? "smart_bin.high_fill_alert" : "smart_bin.reading_recorded",
      entityType: "smart_bin",
      entityId: id,
      payload: { code: bin.code, fillPct, alertActive, isSimulated },
    });

    return {
      binId: id,
      code: bin.code,
      currentFillPct: fillPct,
      alertActive,
      isStale: false,
      simulated: isSimulated,
    };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
