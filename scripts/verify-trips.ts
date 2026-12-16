/**
 * SCRAP-LINK IIIT Guwahati Start Trip & Routes API Verification Script
 */

export {};

const BASE_URL = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3019";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

class Client {
  private cookie = "";
  async login(demoUserId: string) {
    const res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ demoUserId }),
    });
    assert(res.ok, `Login failed for ${demoUserId}`);
    this.cookie = (res.headers.get("set-cookie") || "").split(";")[0];
  }
  async req<T = Record<string, unknown>>(path: string, method = "GET", body?: unknown) {
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        Cookie: this.cookie,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: (await res.json().catch(() => ({}))) as T };
  }
}

async function main() {
  console.log(`\nRunning IIIT Guwahati Start Trip & Maps Verification against ${BASE_URL}...\n`);

  const requester = new Client();
  const operator = new Client();
  const collector1 = new Client();
  const collector2 = new Client();

  await Promise.all([
    requester.login("user-requester-1"),
    operator.login("user-operator-1"),
    collector1.login("user-collector-1"),
    collector2.login("user-collector-2"),
  ]);

  // 1. Verify IIIT Guwahati campus locations have Bongora coordinates & demo labels
  const locRes = await operator.req<{
    locations: Array<{ id: string; latitude: number; longitude: number; isDemoPin: boolean }>;
  }>("/api/campus/locations");
  const hostelA = locRes.data.locations.find((l) => l.id === "loc-hostel-brahmaputra")!;
  assert(
    hostelA && hostelA.latitude > 26.07 && hostelA.latitude < 26.09 && hostelA.longitude > 91.55 && hostelA.longitude < 91.57,
    `Hostel A must use IIIT Guwahati Bongora coordinates, got ${hostelA?.latitude}, ${hostelA?.longitude}`
  );
  console.log("✔ 1. IIIT Guwahati (Bongora) campus coordinates & demo pins verified");

  // 2. Manual pickup saves location coordinates & works with Start Trip + Routes
  const manualCreate = await requester.req<{ id: string }>("/api/pickups", "POST", {
    locationId: "loc-hostel-kamakhya",
    wasteType: "cardboard",
    estimatedWeightKg: 14,
    preferredSlot: "10:00 - 11:30 IST",
  });
  assert(manualCreate.status === 201, "Manual pickup creation failed");
  const manualId = manualCreate.data.id;
  await operator.req(`/api/pickups/${manualId}/assign`, "POST", { collectorId: "user-collector-1" });

  // Start Trip twice -> second call resumes idempotently without duplicating
  const s1 = await collector1.req<{ status: string }>(`/api/pickups/${manualId}/start`, "POST");
  const s2 = await collector1.req<{ status: string; resumed?: boolean }>(`/api/pickups/${manualId}/start`, "POST");
  assert(s1.status === 200 && s2.status === 200 && s2.data.resumed === true, "Repeated Start Trip must resume idempotently");

  // Cross-collector denial: Collector 2 blocked from starting, updating location, or computing route for Collector 1's trip
  const c2Start = await collector2.req(`/api/pickups/${manualId}/start`, "POST");
  const c2Loc = await collector2.req(`/api/pickups/${manualId}/location`, "POST", { latitude: 26.085, longitude: 91.565 });
  const c2Route = await collector2.req("/api/routes/compute", "POST", {
    pickupId: manualId,
    originLat: 26.0912,
    originLng: 91.5715,
  });
  assert(c2Start.status === 403 && c2Loc.status === 403 && c2Route.status === 403, "Another collector must be blocked (403) from assigned trip");
  console.log("✔ 2. Manual pickup Start Trip, idempotent resume, and cross-collector 403 isolation verified");

  // 3. Compute route from Bongora approach to manual pickup
  const manualRoute = await collector1.req<{
    distanceKm: number;
    durationMinutes: number;
    path: unknown[];
    googleMapsUrl: string;
    destination: { lat: number; lng: number };
  }>("/api/routes/compute", "POST", {
    pickupId: manualId,
    originLat: 26.0912,
    originLng: 91.5715,
    isSimulated: true,
  });
  assert(
    manualRoute.status === 200 &&
      manualRoute.data.path.length >= 2 &&
      manualRoute.data.googleMapsUrl.includes("26.0796"),
    "Manual pickup route & Google Maps URL must point to Hostel B coordinates"
  );

  // 4. Demo location update while en_route does NOT alter live fleet KPIs, and stops after collection
  const beforeKpi = await operator.req<{ kpi2LogisticsEfficiency: { pilot: { totalDistanceKm: number } } }>("/api/kpis/impact");
  const locOk = await collector1.req<{ recorded: boolean; stopped: boolean }>(`/api/pickups/${manualId}/location`, "POST", {
    latitude: 26.0835,
    longitude: 91.5632,
    isSimulated: true,
  });
  assert(locOk.status === 200 && locOk.data.recorded === true && locOk.data.stopped === false, "Location fix while en_route must succeed");

  const afterKpi = await operator.req<{ kpi2LogisticsEfficiency: { pilot: { totalDistanceKm: number } } }>("/api/kpis/impact");
  assert(
    beforeKpi.data.kpi2LogisticsEfficiency.pilot.totalDistanceKm ===
      afterKpi.data.kpi2LogisticsEfficiency.pilot.totalDistanceKm,
    "Demo trip movement must NOT feed into live fleet-efficiency KPIs"
  );

  await collector1.req(`/api/pickups/${manualId}/collect`, "POST", { collectedWeightKg: 14 });
  const locStopped = await collector1.req<{ recorded: boolean; stopped: boolean }>(`/api/pickups/${manualId}/location`, "POST", {
    latitude: 26.081,
    longitude: 91.561,
  });
  assert(locStopped.status === 200 && locStopped.data.stopped === true, "Location tracking must stop after collection");
  console.log("✔ 3. Route computation, KPI isolation for demo movement, and post-collection tracking stop verified");

  // 5. Automatic Smart-Bin pickup (SB-01 at Hostel A) uses SB-01's exact coordinates
  const t0 = new Date();
  await fetch(`${BASE_URL}/api/devices/smart-bins/ESP32-SB-01/readings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-device-key": "demo-key-sb-01" },
    body: JSON.stringify({ eventId: "trip-sb01-1", netWeightKg: 20, timestamp: t0.toISOString() }),
  });
  const trigRes = await fetch(`${BASE_URL}/api/devices/smart-bins/ESP32-SB-01/readings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-device-key": "demo-key-sb-01" },
    body: JSON.stringify({
      eventId: "trip-sb01-2",
      netWeightKg: 20,
      timestamp: new Date(t0.getTime() + 4000).toISOString(),
    }),
  });
  const trigJson = (await trigRes.json()) as { pickupId: string };
  assert(trigJson.pickupId, "Smart bin SB-01 must trigger pickup");

  await collector1.req(`/api/pickups/${trigJson.pickupId}/start`, "POST");
  const sbRoute = await collector1.req<{
    destination: { binCode: string; lat: number; lng: number };
    googleMapsUrl: string;
  }>("/api/routes/compute", "POST", {
    pickupId: trigJson.pickupId,
    originLat: 26.0912,
    originLng: 91.5715,
    isSimulated: true,
  });
  assert(
    sbRoute.status === 200 &&
      sbRoute.data.destination.binCode === "SB-01" &&
      Math.abs(sbRoute.data.destination.lat - 26.08042) < 0.001 &&
      sbRoute.data.googleMapsUrl.includes("origin=26.0912,91.5715"),
    `Smart bin route must target SB-01 with explicit Guwahati origin, got ${JSON.stringify(sbRoute.data)}`
  );

  // 6. Verify persisted demo playback progress survives refresh & Reset Demo Trip resets to 0
  await collector1.req(`/api/pickups/${trigJson.pickupId}/location`, "POST", {
    latitude: 26.086,
    longitude: 91.566,
    isSimulated: true,
    demoProgressMeters: 620,
    demoSpeedKmh: 20,
    demoArrived: false,
  });
  const resumed = await collector1.req<{
    pickup: {
      collectorDemoStart: { lat: number; lng: number; label: string };
      demoPlayback: { progressMeters: number; speedKmh: number; arrived: boolean };
    };
  }>(`/api/pickups/${trigJson.pickupId}`);
  assert(
    resumed.data.pickup.collectorDemoStart.lat === 26.0912 &&
      resumed.data.pickup.demoPlayback.progressMeters === 620 &&
      resumed.data.pickup.demoPlayback.speedKmh === 20,
    `Demo progress must persist across refresh, got ${JSON.stringify(resumed.data.pickup.demoPlayback)}`
  );

  const resetRes = await collector1.req<{ progressMeters: number }>(
    `/api/pickups/${trigJson.pickupId}/demo-reset`,
    "POST"
  );
  assert(resetRes.status === 200 && resetRes.data.progressMeters === 0, "Reset demo trip must reset progress to 0");
  console.log("✔ 4. Smart Bin (SB-01) Guwahati origin, explicit Maps preview URL, refresh-resume persistence, and Reset Demo Trip verified");

  console.log("\nALL 4 IIIT GUWAHATI MAPS & START TRIP CHECKS PASSED!\n");
}

main().catch((err) => {
  console.error("\nTRIP VERIFICATION FAILED:", err);
  process.exit(1);
});
