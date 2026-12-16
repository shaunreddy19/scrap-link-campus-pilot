import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { query } from "@/lib/db";

export async function GET(request: Request) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  const { rows } = await query<{
    id: string;
    actor_name: string | null;
    actor_role: string | null;
    event_type: string;
    entity_type: string;
    entity_id: string;
    payload: Record<string, unknown>;
    created_at: string;
  }>(
    `SELECT ae.id, u.full_name AS actor_name, ae.actor_role, ae.event_type,
            ae.entity_type, ae.entity_id, ae.payload, ae.created_at
     FROM audit_events ae
     LEFT JOIN users u ON u.id = ae.actor_id
     WHERE ae.campus_id = $1
     ORDER BY ae.created_at DESC
     LIMIT 60`,
    [auth.user.campusId]
  );

  return NextResponse.json({
    events: rows.map((r) => ({
      id: r.id,
      actorName: r.actor_name,
      actorRole: r.actor_role,
      eventType: r.event_type,
      entityType: r.entity_type,
      entityId: r.entity_id,
      payload: r.payload,
      createdAt: r.created_at,
    })),
  });
}
