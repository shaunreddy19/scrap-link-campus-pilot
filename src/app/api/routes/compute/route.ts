import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { query } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const routeRequestSchema = z.object({
  pickupId: z.string().min(1, "Pickup ID is required."),
  originLat: z.coerce.number().min(-90).max(90),
  originLng: z.coerce.number().min(-180).max(180),
  isSimulated: z.boolean().optional().default(false),
});

interface LatLng {
  lat: number;
  lng: number;
}

function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

/**
 * Decodes a Google encoded polyline string into LatLng coordinates.
 */
function decodePolyline(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

/**
 * Builds a smooth simulated campus approach polyline when GOOGLE_ROUTES_API_KEY
 * is not configured, clearly tagged simulated: true.
 */
function buildSimulatedApproachPath(origin: LatLng, dest: LatLng): {
  path: LatLng[];
  distanceMeters: number;
  durationSeconds: number;
} {
  const gate: LatLng = { lat: 26.0835, lng: 91.5632 };
  const distOriginToGate = haversineMeters(origin, gate);
  const distOriginToDest = haversineMeters(origin, dest);

  // Route through IIITG Main Gate if approaching from outside campus
  const anchors: LatLng[] =
    distOriginToDest > 450 && distOriginToGate < distOriginToDest
      ? [origin, { lat: (origin.lat + gate.lat) / 2, lng: (origin.lng + gate.lng) / 2 }, gate, dest]
      : [origin, { lat: (origin.lat + dest.lat) / 2, lng: (origin.lng + dest.lng) / 2 }, dest];

  let totalMeters = 0;
  for (let i = 1; i < anchors.length; i++) {
    totalMeters += haversineMeters(anchors[i - 1], anchors[i]);
  }
  // Road factor ~1.22x straight segments; campus speed ~22 km/h (6.1 m/s)
  const distanceMeters = Math.max(80, Math.round(totalMeters * 1.22));
  const durationSeconds = Math.max(60, Math.round(distanceMeters / 6.1));

  return { path: anchors, distanceMeters, durationSeconds };
}

/**
 * POST /api/routes/compute
 * Server-side Google Routes API (computeRoutes) proxy.
 * Keeps GOOGLE_ROUTES_API_KEY strictly on the server (never exposed to browser, logs, or Git).
 * Falls back cleanly to a clearly labelled simulated route if no key is configured,
 * or to an internal-pin fallback if Google cannot route to an internal campus point.
 */
export async function POST(request: Request) {
  const auth = await requireRole(["collector", "operator"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, routeRequestSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { pickupId, originLat, originLng, isSimulated } = parsed.data;

  const pkpRes = await query<{
    id: string;
    campus_id: string;
    status: string;
    source: string;
    source_bin_code: string | null;
    location_name: string;
    location_address: string;
    access_instructions: string | null;
    dest_lat: string;
    dest_lng: string;
    active_collector_id: string | null;
  }>(
    `SELECT
       p.id, p.campus_id, p.status, p.source,
       sb.code AS source_bin_code,
       cl.name AS location_name, cl.address AS location_address, cl.access_instructions,
       COALESCE(p.destination_lat, sb.latitude, cl.latitude)::text AS dest_lat,
       COALESCE(p.destination_lng, sb.longitude, cl.longitude)::text AS dest_lng,
       ca.collector_id AS active_collector_id
     FROM pickups p
     JOIN campus_locations cl ON cl.id = p.location_id
     LEFT JOIN smart_bins sb ON sb.id = p.source_bin_id
     LEFT JOIN collector_assignments ca ON ca.pickup_id = p.id AND ca.status = 'active'
     WHERE p.id = $1 AND p.campus_id = $2`,
    [pickupId, auth.user.campusId]
  );

  const pickup = pkpRes.rows[0];
  if (!pickup) {
    return apiError(404, "NOT_FOUND", "Pickup not found.");
  }

  // Enforce collector isolation: another collector cannot compute or view routes for someone else's trip
  if (auth.user.role === "collector" && pickup.active_collector_id !== auth.user.id) {
    return apiError(403, "FORBIDDEN", "You can only access routes for pickups assigned to you.");
  }

  const origin: LatLng = { lat: originLat, lng: originLng };
  const destination: LatLng = {
    lat: Number(pickup.dest_lat),
    lng: Number(pickup.dest_lng),
  };

  const serverKey = process.env.GOOGLE_ROUTES_API_KEY?.trim();

  let routeSource: "google_routes" | "simulated_route" | "internal_pin_fallback" = "simulated_route";
  let distanceMeters = 0;
  let durationSeconds = 0;
  let path: LatLng[] = [];
  let routeUnavailableReason: string | null = null;
  let simulated = true;

  if (serverKey) {
    try {
      const googleRes = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": serverKey,
          "X-Goog-FieldMask": "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline",
        },
        body: JSON.stringify({
          origin: {
            location: { latLng: { latitude: origin.lat, longitude: origin.lng } },
          },
          destination: {
            location: { latLng: { latitude: destination.lat, longitude: destination.lng } },
          },
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_AWARE",
          computeAlternativeRoutes: false,
          units: "METRIC",
        }),
      });

      if (googleRes.ok) {
        const json = (await googleRes.json()) as {
          routes?: Array<{
            distanceMeters?: number;
            duration?: string;
            polyline?: { encodedPolyline?: string };
          }>;
        };
        const first = json.routes?.[0];
        if (first?.polyline?.encodedPolyline) {
          routeSource = "google_routes";
          distanceMeters = first.distanceMeters ?? Math.round(haversineMeters(origin, destination));
          durationSeconds = first.duration ? parseInt(first.duration.replace("s", ""), 10) || 120 : 120;
          path = decodePolyline(first.polyline.encodedPolyline);
          simulated = Boolean(isSimulated);
        } else {
          // Google could not route to internal campus pin
          routeSource = "internal_pin_fallback";
          distanceMeters = Math.round(haversineMeters(origin, destination));
          durationSeconds = Math.max(60, Math.round(distanceMeters / 5.5));
          path = [origin, destination];
          routeUnavailableReason =
            "Google Routes could not snap a road route to this internal campus pin. Follow the destination pin and campus access instructions.";
          simulated = true;
        }
      } else {
        routeSource = "internal_pin_fallback";
        distanceMeters = Math.round(haversineMeters(origin, destination));
        durationSeconds = Math.max(60, Math.round(distanceMeters / 5.5));
        path = [origin, destination];
        routeUnavailableReason =
          "Google Routes API returned an error for this route. Showing exact campus destination pin and access instructions.";
        simulated = true;
      }
    } catch {
      routeSource = "internal_pin_fallback";
      distanceMeters = Math.round(haversineMeters(origin, destination));
      durationSeconds = Math.max(60, Math.round(distanceMeters / 5.5));
      path = [origin, destination];
      routeUnavailableReason =
        "Could not reach Google Routes API. Showing exact campus destination pin and access instructions.";
      simulated = true;
    }
  } else {
    const sim = buildSimulatedApproachPath(origin, destination);
    routeSource = "simulated_route";
    distanceMeters = sim.distanceMeters;
    durationSeconds = sim.durationSeconds;
    path = sim.path;
    simulated = true;
  }

  // Persist ONLY planned route metadata on pickups — NEVER write planned/demo distance into live trip_logs KPIs!
  await query(
    `UPDATE pickups
     SET planned_distance_km = $1, planned_duration_sec = $2, updated_at = NOW()
     WHERE id = $3`,
    [Number((distanceMeters / 1000).toFixed(3)), durationSeconds, pickupId]
  );

  return NextResponse.json({
    pickupId,
    source: routeSource,
    simulated,
    simulatedOrigin: Boolean(isSimulated),
    distanceMeters,
    distanceKm: Number((distanceMeters / 1000).toFixed(2)),
    durationSeconds,
    durationMinutes: Math.max(1, Math.round(durationSeconds / 60)),
    path,
    origin,
    destination: {
      lat: destination.lat,
      lng: destination.lng,
      name: pickup.location_name,
      address: pickup.location_address,
      binCode: pickup.source_bin_code,
      accessInstructions: pickup.access_instructions,
    },
    routeUnavailableReason,
    googleMapsUrl: isSimulated
      ? `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&travelmode=driving`
      : `https://www.google.com/maps/dir/?api=1&destination=${destination.lat},${destination.lng}&travelmode=driving`,
  });
}
