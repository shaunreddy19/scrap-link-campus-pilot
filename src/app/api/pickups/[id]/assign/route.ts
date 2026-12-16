import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { newId, recordAudit, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const assignSchema = z.object({
  collectorId: z.string().min(1, "Select a collector."),
  notes: z.string().max(300).optional().nullable(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, assignSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { id } = await context.params;
  const { collectorId, notes } = parsed.data;

  try {
    const result = await withTransaction(async (tx) => {
      const pickupRes = await tx.query<{ id: string; status: string; campus_id: string }>(
        "SELECT id, status, campus_id FROM pickups WHERE id = $1 AND campus_id = $2",
        [id, auth.user.campusId]
      );
      const pickup = pickupRes.rows[0];
      if (!pickup) {
        return { error: apiError(404, "NOT_FOUND", "Pickup not found.") };
      }

      if (!["requested", "assigned"].includes(pickup.status)) {
        return {
          error: apiError(
            409,
            "INVALID_TRANSITION",
            `Cannot assign a collector when pickup status is '${pickup.status}'.`
          ),
        };
      }

      const colRes = await tx.query<{ id: string; full_name: string }>(
        `SELECT u.id, u.full_name
         FROM users u
         JOIN campus_memberships m ON m.user_id = u.id
         WHERE u.id = $1 AND m.campus_id = $2 AND m.role = 'collector'`,
        [collectorId, auth.user.campusId]
      );
      const collector = colRes.rows[0];
      if (!collector) {
        return {
          error: apiError(400, "VALIDATION_ERROR", "Invalid collector selected.", {
            collectorId: "Select an active collector belonging to this campus.",
          }),
        };
      }

      // Check existing active assignment
      const existingRes = await tx.query<{ id: string; collector_id: string }>(
        "SELECT id, collector_id FROM collector_assignments WHERE pickup_id = $1 AND status = 'active'",
        [id]
      );

      if (existingRes.rows[0]?.collector_id === collectorId) {
        return {
          assignmentId: existingRes.rows[0].id,
          reassigned: false,
          collectorName: collector.full_name,
        };
      }

      const wasReassigned = Boolean(existingRes.rows[0]);
      if (existingRes.rows[0]) {
        await tx.query(
          "UPDATE collector_assignments SET status = 'reassigned', ended_at = NOW() WHERE id = $1",
          [existingRes.rows[0].id]
        );
      }

      const assignmentId = newId("asg");
      await tx.query(
        `INSERT INTO collector_assignments (id, pickup_id, collector_id, assigned_by, status, notes)
         VALUES ($1, $2, $3, $4, 'active', $5)`,
        [assignmentId, id, collectorId, auth.user.id, notes?.trim() || null]
      );

      await tx.query(
        "UPDATE pickups SET status = 'assigned', updated_at = NOW() WHERE id = $1",
        [id]
      );

      await tx.query(
        `INSERT INTO pickup_status_history (id, pickup_id, from_status, to_status, changed_by, reason)
         VALUES ($1, $2, $3, 'assigned', $4, $5)`,
        [
          newId("psh"),
          id,
          pickup.status,
          auth.user.id,
          wasReassigned
            ? `Reassigned to ${collector.full_name}`
            : `Assigned to ${collector.full_name}`,
        ]
      );

      await recordAudit(tx, {
        campusId: auth.user.campusId,
        actorId: auth.user.id,
        actorRole: auth.user.role,
        eventType: wasReassigned ? "pickup.reassigned" : "pickup.assigned",
        entityType: "pickup",
        entityId: id,
        payload: { assignmentId, collectorId, collectorName: collector.full_name },
      });

      return { assignmentId, reassigned: wasReassigned, collectorName: collector.full_name };
    });

    if ("error" in result && result.error) return result.error;
    return NextResponse.json(result);
  } catch (err) {
    console.error("Assign error:", err);
    return apiError(500, "INTERNAL_ERROR", "Failed to assign collector.");
  }
}
