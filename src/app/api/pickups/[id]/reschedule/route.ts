import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { newId, recordAudit, withTransaction } from "@/lib/db";

const rescheduleSchema = z.object({
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format."),
  preferredSlot: z.string().min(3, "Select a pickup time slot.").max(80),
  reason: z.string().max(300).optional(),
});

/**
 * POST /api/pickups/[id]/reschedule
 * Operator reschedules a pickup (permitted for requested or assigned pickups).
 * Updates the shared pickup record and notifies both the affected resident and
 * any assigned collector so both calendars and job queues reflect the new time.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON payload.");
  }

  const parsed = rescheduleSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message || "Invalid reschedule details."
    );
  }

  const { scheduledDate, preferredSlot, reason } = parsed.data;

  const result = await withTransaction(async (tx) => {
    const pkpRes = await tx.query<{
      id: string;
      campus_id: string;
      location_id: string;
      location_name: string;
      requester_id: string;
      status: string;
      scheduled_date: string | null;
      preferred_slot: string;
      waste_type: string;
    }>(
      `SELECT p.id, p.campus_id, p.location_id, cl.name AS location_name,
              p.requester_id, p.status,
              TO_CHAR(p.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
              p.preferred_slot, p.waste_type
       FROM pickups p
       JOIN campus_locations cl ON cl.id = p.location_id
       WHERE p.id = $1 AND p.campus_id = $2
       FOR UPDATE`,
      [id, auth.user.campusId]
    );

    const pickup = pkpRes.rows[0];
    if (!pickup) {
      return { error: apiError(404, "NOT_FOUND", "Pickup not found.") };
    }

    if (!["requested", "assigned"].includes(pickup.status)) {
      return {
        error: apiError(
          409,
          "INVALID_TRANSITION",
          `Cannot reschedule a pickup in status '${pickup.status}'. Only requested or assigned pickups can be rescheduled.`
        ),
      };
    }

    const prevDate = pickup.scheduled_date;
    const prevSlot = pickup.preferred_slot;

    await tx.query(
      `UPDATE pickups
       SET scheduled_date = $1::date,
           preferred_slot = $2,
           is_scheduled = TRUE,
           updated_at = NOW()
       WHERE id = $3`,
      [scheduledDate, preferredSlot, pickup.id]
    );

    await tx.query(
      `INSERT INTO pickup_status_history (id, pickup_id, from_status, to_status, changed_by, reason)
       VALUES ($1, $2, $3, $3, $4, $5)`,
      [
        newId("psh"),
        pickup.id,
        pickup.status,
        auth.user.id,
        `Rescheduled from ${prevDate || "unscheduled"} (${prevSlot}) to ${scheduledDate} (${preferredSlot})${reason ? ` · ${reason.trim()}` : ""}`,
      ]
    );

    // Notify affected resident
    if (pickup.requester_id) {
      await tx.query(
        `INSERT INTO notifications (id, campus_id, user_id, pickup_id, title, message)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          newId("ntf"),
          auth.user.campusId,
          pickup.requester_id,
          pickup.id,
          `Pickup rescheduled · ${pickup.location_name}`,
          `Your ${pickup.waste_type} pickup at ${pickup.location_name} has been rescheduled to ${scheduledDate} (${preferredSlot}).${reason ? ` Note: ${reason.trim()}` : ""}`,
        ]
      );
    }

    // Notify assigned collector (if active)
    const activeAssign = await tx.query<{ collector_id: string }>(
      "SELECT collector_id FROM collector_assignments WHERE pickup_id = $1 AND status = 'active' LIMIT 1",
      [pickup.id]
    );
    const collectorId = activeAssign.rows[0]?.collector_id ?? null;
    if (collectorId) {
      await tx.query(
        `INSERT INTO notifications (id, campus_id, user_id, pickup_id, title, message)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          newId("ntf"),
          auth.user.campusId,
          collectorId,
          pickup.id,
          `Assigned pickup rescheduled · ${pickup.location_name}`,
          `Assigned ${pickup.waste_type} pickup at ${pickup.location_name} moved to ${scheduledDate} (${preferredSlot}).`,
        ]
      );
    }

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "pickup.rescheduled",
      entityType: "pickup",
      entityId: pickup.id,
      payload: {
        previousDate: prevDate,
        previousSlot: prevSlot,
        scheduledDate,
        preferredSlot,
        reason: reason?.trim() || null,
        notifiedResidentId: pickup.requester_id,
        notifiedCollectorId: collectorId,
      },
    });

    return {
      id: pickup.id,
      scheduledDate,
      preferredSlot,
      notifiedResident: Boolean(pickup.requester_id),
      notifiedCollector: Boolean(collectorId),
    };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
