import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { newId, recordAudit, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const failSchema = z.object({
  reason: z.string().trim().min(5, "Provide a clear reason (at least 5 characters) for failed pickup."),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["collector"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, failSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { id } = await context.params;
  const { reason } = parsed.data;

  const result = await withTransaction(async (tx) => {
    const res = await tx.query<{
      id: string;
      status: string;
      assignment_id: string | null;
      collector_id: string | null;
    }>(
      `SELECT p.id, p.status, ca.id AS assignment_id, ca.collector_id
       FROM pickups p
       LEFT JOIN collector_assignments ca ON ca.pickup_id = p.id AND ca.status = 'active'
       WHERE p.id = $1 AND p.campus_id = $2`,
      [id, auth.user.campusId]
    );

    const pickup = res.rows[0];
    if (!pickup) return { error: apiError(404, "NOT_FOUND", "Pickup not found.") };
    if (pickup.collector_id !== auth.user.id) {
      return {
        error: apiError(403, "FORBIDDEN", "You can only update pickups assigned to you."),
      };
    }
    if (!["assigned", "en_route"].includes(pickup.status)) {
      return {
        error: apiError(
          409,
          "INVALID_TRANSITION",
          `Cannot mark failed from status '${pickup.status}'.`
        ),
      };
    }

    await tx.query(
      "UPDATE pickups SET status = 'failed', failure_reason = $1, updated_at = NOW() WHERE id = $2",
      [reason, id]
    );
    if (pickup.assignment_id) {
      await tx.query(
        "UPDATE collector_assignments SET status = 'failed', ended_at = NOW() WHERE id = $1",
        [pickup.assignment_id]
      );
    }

    await tx.query(
      `INSERT INTO pickup_status_history (id, pickup_id, from_status, to_status, changed_by, reason)
       VALUES ($1, $2, $3, 'failed', $4, $5)`,
      [newId("psh"), id, pickup.status, auth.user.id, reason]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "pickup.failed",
      entityType: "pickup",
      entityId: id,
      payload: { reason },
    });

    return { id, status: "failed", failureReason: reason };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
