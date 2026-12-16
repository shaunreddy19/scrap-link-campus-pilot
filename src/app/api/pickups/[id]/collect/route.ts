import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { newId, recordAudit, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const collectSchema = z.object({
  collectedWeightKg: z.coerce
    .number()
    .positive("Measured collected weight must be greater than 0 kg.")
    .max(5000, "Measured weight cannot exceed 5,000 kg."),
  notes: z.string().max(300).optional().nullable(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["collector"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, collectSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { id } = await context.params;
  const { collectedWeightKg, notes } = parsed.data;

  const result = await withTransaction(async (tx) => {
    const res = await tx.query<{
      id: string;
      status: string;
      waste_type: string;
      source: string;
      source_bin_id: string | null;
      assignment_id: string | null;
      collector_id: string | null;
    }>(
      `SELECT p.id, p.status, p.waste_type, p.source, p.source_bin_id, ca.id AS assignment_id, ca.collector_id
       FROM pickups p
       LEFT JOIN collector_assignments ca ON ca.pickup_id = p.id AND ca.status = 'active'
       WHERE p.id = $1 AND p.campus_id = $2`,
      [id, auth.user.campusId]
    );

    const pickup = res.rows[0];
    if (!pickup) return { error: apiError(404, "NOT_FOUND", "Pickup not found.") };
    if (pickup.collector_id !== auth.user.id) {
      return {
        error: apiError(403, "FORBIDDEN", "You can only complete pickups assigned to you."),
      };
    }
    if (!["assigned", "en_route"].includes(pickup.status)) {
      return {
        error: apiError(
          409,
          "INVALID_TRANSITION",
          `Cannot mark collected from status '${pickup.status}'.`
        ),
      };
    }

    await tx.query(
      `UPDATE pickups
       SET status = 'collected', collected_weight_kg = $1, updated_at = NOW()
       WHERE id = $2`,
      [collectedWeightKg, id]
    );

    if (pickup.assignment_id) {
      await tx.query(
        "UPDATE collector_assignments SET status = 'completed', ended_at = NOW() WHERE id = $1",
        [pickup.assignment_id]
      );
    }

    // If this was an automatic Smart Bin pickup, transition the bin into awaiting_reset
    // so it waits for a stable low-weight reading before rearming for the next cycle.
    if (pickup.source === "smart_bin" && pickup.source_bin_id) {
      await tx.query(
        `UPDATE smart_bins
         SET arm_state = 'awaiting_reset',
             last_collected_at = NOW(),
             consecutive_above_threshold = 0,
             consecutive_below_reset = 0
         WHERE id = $1`,
        [pickup.source_bin_id]
      );
      await tx.query(
        "UPDATE notifications SET read = TRUE WHERE pickup_id = $1",
        [id]
      );
    }

    await tx.query(
      `INSERT INTO pickup_status_history (id, pickup_id, from_status, to_status, changed_by, reason)
       VALUES ($1, $2, $3, 'collected', $4, $5)`,
      [
        newId("psh"),
        id,
        pickup.status,
        auth.user.id,
        `Collected ${collectedWeightKg} kg ${pickup.waste_type}${notes ? ` — ${notes.trim()}` : ""}`,
      ]
    );

    // Record pilot collector handling incentive in ledger (₹5 / kg = 500 paise/kg)
    const earningPaise = Math.round(collectedWeightKg * 500);
    await tx.query(
      `INSERT INTO ledger_entries (id, campus_id, user_id, transaction_id, entry_type, amount_paise, description, status)
       VALUES ($1, $2, $3, NULL, 'collector_earning', $4, $5, 'pending')`,
      [
        newId("led"),
        auth.user.campusId,
        auth.user.id,
        earningPaise,
        `Collection payout for ${id} (${collectedWeightKg} kg ${pickup.waste_type})`,
      ]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "pickup.collected",
      entityType: "pickup",
      entityId: id,
      payload: { collectedWeightKg, earningPaise },
    });

    return { id, status: "collected", collectedWeightKg, earningPaise };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
