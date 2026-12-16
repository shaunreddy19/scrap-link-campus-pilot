import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { newId, query, recordAudit, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const createLocationSchema = z.object({
  name: z.string().min(2, "Location name must be at least 2 characters."),
  locationType: z.enum(["hostel", "canteen", "academic", "sorting_center", "gate"]),
  address: z.string().min(5, "Address is required."),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export async function GET(request: Request) {
  const auth = await requireRole(
    ["requester", "operator", "collector", "sorting_staff", "buyer"],
    request
  );
  if ("response" in auth) return auth.response;

  const { rows } = await query<{
    id: string;
    campus_id: string;
    name: string;
    location_type: string;
    address: string;
    latitude: string;
    longitude: string;
    active: boolean;
    is_demo_pin: boolean;
    access_instructions: string | null;
  }>(
    `SELECT id, campus_id, name, location_type, address, latitude, longitude, active,
            is_demo_pin, access_instructions
     FROM campus_locations
     WHERE campus_id = $1
     ORDER BY location_type, name`,
    [auth.user.campusId]
  );

  return NextResponse.json({
    locations: rows.map((r) => ({
      id: r.id,
      campusId: r.campus_id,
      name: r.name,
      locationType: r.location_type,
      address: r.address,
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      active: r.active,
      isDemoPin: r.is_demo_pin,
      accessInstructions: r.access_instructions,
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, createLocationSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const locId = newId("loc");
  await withTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO campus_locations (id, campus_id, name, location_type, address, latitude, longitude, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)`,
      [
        locId,
        auth.user.campusId,
        parsed.data.name.trim(),
        parsed.data.locationType,
        parsed.data.address.trim(),
        parsed.data.latitude,
        parsed.data.longitude,
      ]
    );
    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "location.created",
      entityType: "campus_location",
      entityId: locId,
      payload: { name: parsed.data.name, locationType: parsed.data.locationType },
    });
  });

  return NextResponse.json({ id: locId }, { status: 201 });
}
