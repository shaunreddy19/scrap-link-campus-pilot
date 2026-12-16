import { NextResponse } from "next/server";
import { apiError, requireRole } from "@/lib/auth";
import { newId, recordAudit, withTransaction } from "@/lib/db";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["requester", "operator"], request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  let reason = "Upcoming scheduled collection skipped";
  try {
    const body = (await request.json()) as { reason?: string };
    if (body.reason?.trim()) reason = body.reason.trim();
  } catch {
    // optional body
  }

  const result = await withTransaction(async (tx) => {
    const res = await tx.query<{
      id: string;
      status: string;
      requester_id: string;
      is_scheduled: boolean;
    }>(
      "SELECT id, status, requester_id, is_scheduled FROM pickups WHERE id = $1 AND campus_id = $2",
      [id, auth.user.campusId]
    );
    const pickup = res.rows[0];
    if (!pickup) return { error: apiError(404, "NOT_FOUND", "Pickup not found.") };
    if (auth.user.role === "requester" && pickup.requester_id !== auth.user.id) {
      return { error: apiError(403, "FORBIDDEN", "You can only skip your own scheduled pickups.") };
    }
    if (!pickup.is_scheduled) {
      return {
        error: apiError(
          409,
          "INVALID_TRANSITION",
          "Only scheduled collections can be skipped. Use cancel for on-demand pickups."
        ),
      };
    }
    if (!["requested", "assigned"].includes(pickup.status)) {
      return {
        error: apiError(
          409,
          "INVALID_TRANSITION",
          `Cannot skip collection once status is '${pickup.status}'.`
        ),
      };
    }

    await tx.query(
      "UPDATE collector_assignments SET status = 'cancelled', ended_at = NOW() WHERE pickup_id = $1 AND status = 'active'",
      [id]
    );
    await tx.query(
      "UPDATE pickups SET status = 'skipped', updated_at = NOW() WHERE id = $1",
      [id]
    );
    await tx.query(
      `INSERT INTO pickup_status_history (id, pickup_id, from_status, to_status, changed_by, reason)
       VALUES ($1, $2, $3, 'skipped', $4, $5)`,
      [newId("psh"), id, pickup.status, auth.user.id, reason]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "pickup.skipped",
      entityType: "pickup",
      entityId: id,
      payload: { reason },
    });

    return { id, status: "skipped" };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
