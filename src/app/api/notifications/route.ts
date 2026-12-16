import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { query } from "@/lib/db";

export async function GET(request: Request) {
  const auth = await requireRole(
    ["requester", "operator", "collector", "sorting_staff", "buyer"],
    request
  );
  if ("response" in auth) return auth.response;

  const { rows } = await query<{
    id: string;
    campus_id: string;
    user_id: string;
    pickup_id: string | null;
    bin_id: string | null;
    title: string;
    message: string;
    read: boolean;
    created_at: string;
  }>(
    `SELECT id, campus_id, user_id, pickup_id, bin_id, title, message, read, created_at
     FROM notifications
     WHERE user_id = $1 AND campus_id = $2
     ORDER BY read ASC, created_at DESC
     LIMIT 30`,
    [auth.user.id, auth.user.campusId]
  );

  return NextResponse.json({
    notifications: rows.map((n) => ({
      id: n.id,
      campusId: n.campus_id,
      userId: n.user_id,
      pickupId: n.pickup_id,
      binId: n.bin_id,
      title: n.title,
      message: n.message,
      read: n.read,
      createdAt: n.created_at,
    })),
    unreadCount: rows.filter((n) => !n.read).length,
  });
}
