import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { newId, query, recordAudit, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const createPickupSchema = z.object({
  locationId: z.string().min(1, "Please select a campus location."),
  wasteType: z.enum(["PET", "cardboard", "electronics", "metal", "glass", "organic", "mixed"]),
  estimatedWeightKg: z.coerce
    .number()
    .positive("Estimated weight must be greater than 0 kg.")
    .max(5000, "Estimated weight cannot exceed 5,000 kg."),
  preferredSlot: z.string().min(3, "Select a preferred collection time slot."),
  scheduledDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD.")
    .optional(),
  isScheduled: z.boolean().optional().default(false),
  notes: z.string().max(500, "Notes must be under 500 characters.").optional().nullable(),
});

export async function GET(request: Request) {
  const auth = await requireRole(["requester", "operator", "collector", "sorting_staff"], request);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const statusFilter = url.searchParams.get("status");
  const locationFilter = url.searchParams.get("locationId");
  const dateFilter = url.searchParams.get("date");
  const sourceFilter = url.searchParams.get("source");

  const conditions: string[] = ["p.campus_id = $1"];
  const params: unknown[] = [auth.user.campusId];

  if (auth.user.role === "requester") {
    params.push(auth.user.id);
    conditions.push(`p.requester_id = $${params.length}`);
  } else if (auth.user.role === "collector") {
    params.push(auth.user.id);
    // Collectors see their own assigned jobs AND open broadcast orders ('requested' with no active assignment)
    conditions.push(
      `(EXISTS (SELECT 1 FROM collector_assignments ca_f WHERE ca_f.pickup_id = p.id AND ca_f.collector_id = $${params.length})
        OR (p.status = 'requested' AND NOT EXISTS (SELECT 1 FROM collector_assignments ca_open WHERE ca_open.pickup_id = p.id AND ca_open.status = 'active')
            AND EXISTS (SELECT 1 FROM notifications n_open WHERE n_open.pickup_id = p.id AND n_open.user_id = $${params.length})))`
    );
  } else if (auth.user.role === "sorting_staff") {
    if (!statusFilter) {
      conditions.push(`p.status = 'collected'`);
    }
  }

  if (statusFilter) {
    params.push(statusFilter);
    conditions.push(`p.status = $${params.length}`);
  }
  if (locationFilter) {
    params.push(locationFilter);
    conditions.push(`p.location_id = $${params.length}`);
  }
  if (dateFilter) {
    params.push(dateFilter);
    conditions.push(`p.scheduled_date = $${params.length}::date`);
  }
  if (sourceFilter && (sourceFilter === "manual" || sourceFilter === "smart_bin")) {
    params.push(sourceFilter);
    conditions.push(`p.source = $${params.length}`);
  }

  const { rows } = await query<{
    id: string;
    campus_id: string;
    location_id: string;
    location_name: string;
    location_type: string;
    location_address: string;
    location_latitude: string;
    location_longitude: string;
    destination_lat: string | null;
    destination_lng: string | null;
    access_instructions: string | null;
    planned_distance_km: string | null;
    planned_duration_sec: number | null;
    requester_id: string;
    requester_name: string;
    source: string;
    source_bin_id: string | null;
    source_bin_code: string | null;
    source_bin_label: string | null;
    detected_weight_kg: string | null;
    threshold_kg: string | null;
    scan_summary: string | null;
    scan_status: string | null;
    alert_triggered_at: string | null;
    waste_type: string;
    estimated_weight_kg: string;
    collected_weight_kg: string | null;
    preferred_slot: string;
    scheduled_date: string;
    is_scheduled: boolean;
    notes: string | null;
    status: string;
    failure_reason: string | null;
    active_assignment_id: string | null;
    active_collector_id: string | null;
    active_collector_name: string | null;
    active_assigned_at: string | null;
    active_assignment_notes: string | null;
    batched_weight_kg: string;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT
       p.id, p.campus_id, p.location_id,
       cl.name AS location_name, cl.location_type, cl.address AS location_address,
       cl.latitude AS location_latitude, cl.longitude AS location_longitude,
       COALESCE(p.destination_lat, sb.latitude, cl.latitude)::text AS destination_lat,
       COALESCE(p.destination_lng, sb.longitude, cl.longitude)::text AS destination_lng,
       cl.access_instructions,
       p.planned_distance_km, p.planned_duration_sec,
       p.requester_id, req.full_name AS requester_name,
       p.source, p.source_bin_id, sb.code AS source_bin_code, sb.label AS source_bin_label,
       p.detected_weight_kg, p.threshold_kg, p.scan_summary, p.scan_status, p.alert_triggered_at,
       p.waste_type, p.estimated_weight_kg, p.collected_weight_kg,
       p.preferred_slot, p.scheduled_date::text, p.is_scheduled, p.notes,
       p.status, p.failure_reason,
       ca.id AS active_assignment_id,
       ca.collector_id AS active_collector_id,
       col.full_name AS active_collector_name,
       ca.assigned_at AS active_assigned_at,
       ca.notes AS active_assignment_notes,
       COALESCE((SELECT SUM(mb.net_weight_kg) FROM material_batches mb WHERE mb.pickup_id = p.id), 0)::text AS batched_weight_kg,
       p.created_at, p.updated_at
     FROM pickups p
     JOIN campus_locations cl ON cl.id = p.location_id
     JOIN users req ON req.id = p.requester_id
     LEFT JOIN smart_bins sb ON sb.id = p.source_bin_id
     LEFT JOIN collector_assignments ca ON ca.pickup_id = p.id AND ca.status = 'active'
     LEFT JOIN users col ON col.id = ca.collector_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY p.created_at DESC`,
    params
  );

  const pickups = rows.map((r) => {
    const collected = r.collected_weight_kg ? Number(r.collected_weight_kg) : null;
    const batched = Number(r.batched_weight_kg);
    return {
      id: r.id,
      campusId: r.campus_id,
      locationId: r.location_id,
      locationName: r.location_name,
      locationType: r.location_type,
      locationAddress: r.location_address,
      locationLatitude: Number(r.location_latitude),
      locationLongitude: Number(r.location_longitude),
      destinationLat: r.destination_lat ? Number(r.destination_lat) : Number(r.location_latitude),
      destinationLng: r.destination_lng ? Number(r.destination_lng) : Number(r.location_longitude),
      accessInstructions: r.access_instructions,
      plannedDistanceKm: r.planned_distance_km ? Number(r.planned_distance_km) : null,
      plannedDurationSec: r.planned_duration_sec,
      requesterId: r.requester_id,
      requesterName: r.requester_name,
      source: r.source || "manual",
      sourceBinId: r.source_bin_id,
      sourceBinCode: r.source_bin_code,
      sourceBinLabel: r.source_bin_label,
      detectedWeightKg: r.detected_weight_kg ? Number(r.detected_weight_kg) : null,
      thresholdKg: r.threshold_kg ? Number(r.threshold_kg) : null,
      scanSummary: r.scan_summary,
      scanStatus: r.scan_status,
      alertTriggeredAt: r.alert_triggered_at,
      wasteType: r.waste_type,
      estimatedWeightKg: Number(r.estimated_weight_kg),
      collectedWeightKg: collected,
      preferredSlot: r.preferred_slot,
      scheduledDate: r.scheduled_date,
      isScheduled: r.is_scheduled,
      notes: r.notes,
      status: r.status,
      failureReason: r.failure_reason,
      activeAssignment: r.active_assignment_id
        ? {
            id: r.active_assignment_id,
            collectorId: r.active_collector_id!,
            collectorName: r.active_collector_name!,
            assignedAt: r.active_assigned_at!,
            notes: r.active_assignment_notes,
          }
        : null,
      batchedWeightKg: batched,
      remainingWeightKg: collected !== null ? Math.max(0, Number((collected - batched).toFixed(3))) : undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  });

  return NextResponse.json({ pickups });
}

export async function POST(request: Request) {
  const auth = await requireRole(["requester", "operator"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, createPickupSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { locationId, wasteType, estimatedWeightKg, preferredSlot, scheduledDate, isScheduled, notes } =
    parsed.data;

  // Verify location belongs to user's campus and get coordinates
  const locRes = await query<{ id: string; latitude: string; longitude: string }>(
    "SELECT id, latitude, longitude FROM campus_locations WHERE id = $1 AND campus_id = $2 AND active = TRUE",
    [locationId, auth.user.campusId]
  );
  if (!locRes.rows[0]) {
    return apiError(400, "VALIDATION_ERROR", "Selected campus location is invalid.", {
      locationId: "Choose an active location on your campus.",
    });
  }

  const pickupId = newId("pkp");
  const dateStr = scheduledDate || new Date().toISOString().slice(0, 10);

  await withTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO pickups (
         id, campus_id, location_id, requester_id, waste_type,
         estimated_weight_kg, preferred_slot, scheduled_date, is_scheduled, notes, status,
         destination_lat, destination_lng
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10, 'requested', $11, $12)`,
      [
        pickupId,
        auth.user.campusId,
        locationId,
        auth.user.id,
        wasteType,
        estimatedWeightKg,
        preferredSlot,
        dateStr,
        isScheduled,
        notes?.trim() || null,
        Number(locRes.rows[0].latitude),
        Number(locRes.rows[0].longitude),
      ]
    );

    await tx.query(
      `INSERT INTO pickup_status_history (id, pickup_id, from_status, to_status, changed_by, reason)
       VALUES ($1, $2, NULL, 'requested', $3, $4)`,
      [newId("psh"), pickupId, auth.user.id, "Pickup request submitted"]
    );

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "pickup.requested",
      entityType: "pickup",
      entityId: pickupId,
      payload: { locationId, wasteType, estimatedWeightKg, preferredSlot, isScheduled },
    });
  });

  return NextResponse.json({ id: pickupId, status: "requested" }, { status: 201 });
}
