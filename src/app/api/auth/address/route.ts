import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, getCurrentSessionUser, getSessionUserById } from "@/lib/auth";
import { query } from "@/lib/db";

const addressSchema = z.object({
  locationId: z.string().min(1, "Select a service address."),
});

export async function PATCH(request: Request) {
  const user = await getCurrentSessionUser(request);
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in to save your service address.");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON payload.");
  }

  const parsed = addressSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid location.");
  }

  const locRes = await query<{ id: string; name: string }>(
    "SELECT id, name FROM campus_locations WHERE id = $1 AND campus_id = $2 AND active = TRUE",
    [parsed.data.locationId, user.campusId]
  );
  if (!locRes.rows[0]) {
    return apiError(404, "NOT_FOUND", "Selected campus location not found.");
  }

  await query("UPDATE users SET service_location_id = $1 WHERE id = $2", [
    parsed.data.locationId,
    user.id,
  ]);

  const updated = await getSessionUserById(user.id);
  return NextResponse.json({ user: updated });
}
