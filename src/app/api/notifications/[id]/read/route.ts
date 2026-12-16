import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { query } from "@/lib/db";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(
    ["requester", "operator", "collector", "sorting_staff", "buyer"],
    request
  );
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  await query(
    "UPDATE notifications SET read = TRUE WHERE id = $1 AND user_id = $2",
    [id, auth.user.id]
  );

  return NextResponse.json({ ok: true });
}
