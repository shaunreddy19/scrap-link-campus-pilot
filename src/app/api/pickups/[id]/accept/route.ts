import { NextResponse } from "next/server";
import { apiError, requireRole } from "@/lib/auth";
import { newId, recordAudit, withTransaction } from "@/lib/db";

/**
 * POST /api/pickups/[id]/accept
 * Atomic first-to-accept claim for broadcast/unassigned pickups.
 * Whichever collector accepts first gets the job; the open order and broadcast
 * notifications immediately disappear for all other collectors.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["collector"], request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;

  try {
    const result = await withTransaction(async (tx) => {
      // Lock pickup row to serialize simultaneous accepts from multiple collectors
      const pkpRes = await tx.query<{ id: string; status: string; campus_id: string }>(
        "SELECT id, status, campus_id FROM pickups WHERE id = $1 AND campus_id = $2 FOR UPDATE",
        [id, auth.user.campusId]
      );
      const pickup = pkpRes.rows[0];
      if (!pickup) {
        return { error: apiError(404, "NOT_FOUND", "Pickup order not found.") };
      }

      // Check if an active assignment already exists
      const activeRes = await tx.query<{ id: string; collector_id: string }>(
        "SELECT id, collector_id FROM collector_assignments WHERE pickup_id = $1 AND status = 'active' LIMIT 1",
        [id]
      );

      if (activeRes.rows[0]) {
        if (activeRes.rows[0].collector_id === auth.user.id) {
          return { pickupId: id, status: pickup.status, claimedBy: auth.user.fullName, idempotent: true };
        }
        return {
          error: apiError(
            409,
            "CONFLICT",
            "Another collector already accepted this order. It has been removed from your open list."
          ),
        };
      }

      if (pickup.status !== "requested") {
        return {
          error: apiError(
            409,
            "INVALID_TRANSITION",
            `This order is no longer open for acceptance (status: '${pickup.status}').`
          ),
        };
      }

      const assignmentId = newId("asg");
      await tx.query(
        `INSERT INTO collector_assignments (id, pickup_id, collector_id, assigned_by, status, notes)
         VALUES ($1, $2, $3, $3, 'active', 'Accepted by collector from broadcast order')`,
        [assignmentId, id, auth.user.id]
      );

      await tx.query(
        "UPDATE pickups SET status = 'assigned', updated_at = NOW() WHERE id = $1",
        [id]
      );

      await tx.query(
        `INSERT INTO pickup_status_history (id, pickup_id, from_status, to_status, changed_by, reason)
         VALUES ($1, $2, 'requested', 'assigned', $3, $4)`,
        [newId("psh"), id, auth.user.id, `Accepted first by ${auth.user.fullName}`]
      );

      // Clear broadcast notifications for all OTHER collectors so the order disappears for them
      await tx.query(
        "UPDATE notifications SET read = TRUE WHERE pickup_id = $1 AND user_id <> $2",
        [id, auth.user.id]
      );

      await recordAudit(tx, {
        campusId: auth.user.campusId,
        actorId: auth.user.id,
        actorRole: auth.user.role,
        eventType: "pickup.claimed_by_collector",
        entityType: "pickup",
        entityId: id,
        payload: { assignmentId, collectorId: auth.user.id, collectorName: auth.user.fullName },
      });

      return { pickupId: id, status: "assigned", assignmentId, claimedBy: auth.user.fullName };
    });

    if ("error" in result && result.error) return result.error;
    return NextResponse.json(result);
  } catch (err: unknown) {
    const pgCode = (err as { code?: string })?.code;
    if (pgCode === "23505") {
      return apiError(
        409,
        "CONFLICT",
        "Another collector already accepted this order. It has been removed from your open list."
      );
    }
    console.error("Collector accept error:", err);
    return apiError(500, "INTERNAL_ERROR", "Could not accept pickup order.");
  }
}
