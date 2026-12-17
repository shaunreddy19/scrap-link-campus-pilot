import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, getCurrentSessionUser } from "@/lib/auth";
import { newId, recordAudit, withTransaction } from "@/lib/db";

const skipDateSchema = z.object({
  locationId: z.string().min(1, "Location is required."),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format."),
  reason: z.string().max(300).optional(),
});

/**
 * POST /api/calendar/skip
 * Marks a single scheduled collection date as skipped for the signed-in resident,
 * leaves all future scheduled dates intact, and notifies the campus operator and
 * assigned collector via the existing notifications table.
 */
export async function POST(request: Request) {
  const user = await getCurrentSessionUser(request);
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in to skip a scheduled collection.");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON payload.");
  }

  const parsed = skipDateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid skip request.");
  }

  const { locationId, scheduledDate, reason } = parsed.data;
  const [y, m, d] = scheduledDate.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();

  const result = await withTransaction(async (tx) => {
    const locRes = await tx.query<{ id: string; name: string }>(
      "SELECT id, name FROM campus_locations WHERE id = $1 AND campus_id = $2",
      [locationId, user.campusId]
    );
    const location = locRes.rows[0];
    if (!location) {
      return { error: apiError(404, "NOT_FOUND", "Selected service address not found.") };
    }

    const schedRes = await tx.query<{ id: string; time_window: string | null }>(
      "SELECT id, time_window FROM collection_schedules WHERE location_id = $1 AND day_of_week = $2 AND active = TRUE",
      [locationId, dow]
    );
    if (!schedRes.rows[0]) {
      return {
        error: apiError(
          409,
          "INVALID_TRANSITION",
          `No scheduled collection exists on ${scheduledDate} for ${location.name}.`
        ),
      };
    }

    const skipId = newId("skip");
    await tx.query(
      `INSERT INTO resident_collection_skips (id, campus_id, user_id, location_id, scheduled_date, reason)
       VALUES ($1, $2, $3, $4, $5::date, $6)
       ON CONFLICT (user_id, location_id, scheduled_date)
       DO UPDATE SET reason = EXCLUDED.reason`,
      [skipId, user.campusId, user.id, locationId, scheduledDate, reason?.trim() || "Resident does not need pickup on this date"]
    );

    // Notify campus operator(s) and preferred/active collector
    const notifyUsers = await tx.query<{ user_id: string; role: string }>(
      `SELECT user_id, role FROM campus_memberships
       WHERE campus_id = $1 AND role IN ('operator', 'collector')`,
      [user.campusId]
    );

    const notifiedRoles: string[] = [];
    for (const target of notifyUsers.rows) {
      await tx.query(
        `INSERT INTO notifications (id, campus_id, user_id, title, message)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          newId("ntf"),
          user.campusId,
          target.user_id,
          `Collection skipped · ${location.name}`,
          `${user.fullName} skipped the ${scheduledDate} scheduled collection at ${location.name}.${reason ? ` Note: ${reason.trim()}` : ""} Future scheduled dates remain active.`,
        ]
      );
      notifiedRoles.push(target.role);
    }

    await recordAudit(tx, {
      campusId: user.campusId,
      actorId: user.id,
      actorRole: user.role,
      eventType: "calendar.occurrence_skipped",
      entityType: "collection_schedule",
      entityId: locationId,
      payload: { scheduledDate, reason: reason ?? null, notifiedCount: notifiedRoles.length },
    });

    return {
      skipped: true,
      scheduledDate,
      locationName: location.name,
      notifiedCount: notifiedRoles.length,
    };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
