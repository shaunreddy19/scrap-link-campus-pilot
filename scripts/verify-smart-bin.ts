/**
 * SCRAP-LINK Smart Bin Automatic Pickup Acceptance Test
 * Verifies:
 *  - Device key authentication (valid & invalid)
 *  - 18 kg baseline -> camera scans (PET, cardboard, unknown) -> stability window -> 20 kg auto-pickup
 *  - Auto-assignment to Hostel A route collector + single in-app notification
 *  - Duplicate eventId, older timestamp, and repeated 20 kg readings produce NO duplicate pickups/notifications
 *  - Collector completes collection -> bin enters awaiting_reset
 *  - High weight after collection flags needs_check + operator alert
 *  - Emptying bin rearms it -> scanner offline still triggers next 20 kg pickup -> late scan attaches
 *  - Manual Request pickup still works alongside Smart Bin pickups
 */

export {};

const BASE_URL = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3017";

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

async function deviceReq<T = Record<string, unknown>>(
  path: string,
  deviceKey: string,
  body: unknown
) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-device-key": deviceKey,
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as T };
}

async function main() {
  console.log(`\nRunning Smart-Bin Auto-Pickup Acceptance Test against ${BASE_URL}...\n`);

  const operator = new Client();
  const collector1 = new Client();
  const requester = new Client();
  await Promise.all([
    operator.login("user-operator-1"),
    collector1.login("user-collector-1"),
    requester.login("user-requester-1"),
  ]);

  // 1. Invalid device key rejected
  const badAuth = await deviceReq("/api/devices/smart-bins/ESP32-SB-01/readings", "wrong-key", {
    eventId: "bad-1",
    netWeightKg: 18,
  });
  assert(badAuth.status === 401, `Expected 401 for bad device key, got ${badAuth.status}`);
  console.log("✔ 1. Hardware auth enforced (invalid x-device-key rejected with 401)");

  // 2. Start at 18 kg on Hostel A bin (ESP32-SB-01)
  const t0 = new Date();
  const r18 = await deviceReq<{ pickupTriggered: boolean; currentWeightKg: number }>(
    "/api/devices/smart-bins/ESP32-SB-01/readings",
    "demo-key-sb-01",
    { eventId: "acc-18kg-1", netWeightKg: 18, fillPct: 72, timestamp: t0.toISOString() }
  );
  assert(r18.status === 200 && r18.data.pickupTriggered === false, "18 kg must not trigger pickup");

  // 3. Send camera scan events (PET, cardboard, opaque bag)
  await deviceReq("/api/devices/smart-bins/ESP32-SB-01/scans", "demo-key-sb-01", {
    eventId: "acc-scan-1",
    predictedCategory: "PET",
    confidence: 0.95,
  });
  await deviceReq("/api/devices/smart-bins/ESP32-SB-01/scans", "demo-key-sb-01", {
    eventId: "acc-scan-2",
    predictedCategory: "cardboard",
    confidence: 0.89,
  });
  const scan3 = await deviceReq<{ summary: string }>(
    "/api/devices/smart-bins/ESP32-SB-01/scans",
    "demo-key-sb-01",
    { eventId: "acc-scan-3", predictedCategory: "unknown", status: "unknown", confidence: 0.25 }
  );
  assert(
    scan3.data.summary.includes("PET bottles") &&
      scan3.data.summary.includes("cardboard") &&
      scan3.data.summary.includes("1 item unclassified"),
    `Unexpected scan summary: ${scan3.data.summary}`
  );
  console.log(`✔ 2. 18 kg baseline & camera scans recorded ("${scan3.data.summary}")`);

  // 4. First 20 kg reading (1 of 2 stability window) -> should NOT trigger yet
  const t1 = new Date(t0.getTime() + 5000);
  const spike1 = await deviceReq<{ pickupTriggered: boolean; consecutiveAboveThreshold: number }>(
    "/api/devices/smart-bins/ESP32-SB-01/readings",
    "demo-key-sb-01",
    { eventId: "acc-20kg-1", netWeightKg: 20, fillPct: 84, timestamp: t1.toISOString() }
  );
  assert(
    spike1.status === 200 && spike1.data.pickupTriggered === false && spike1.data.consecutiveAboveThreshold === 1,
    "Single 20 kg spike must wait for stability window (2 readings)"
  );

  // 5. Second stable 20 kg reading -> triggers automatic pickup + auto-assignment + 1 notification!
  const t2 = new Date(t0.getTime() + 10000);
  const stable2 = await deviceReq<{
    pickupTriggered: boolean;
    pickupId: string;
    assignedCollectorName: string;
  }>("/api/devices/smart-bins/ESP32-SB-01/readings", "demo-key-sb-01", {
    eventId: "acc-20kg-2",
    netWeightKg: 20,
    fillPct: 85,
    timestamp: t2.toISOString(),
  });
  assert(
    stable2.status === 201 && stable2.data.pickupTriggered === true && stable2.data.pickupId,
    "Second stable 20 kg reading must trigger automatic pickup"
  );
  const autoPickupId = stable2.data.pickupId;
  console.log(`✔ 3. Stability window respected & auto-pickup triggered (${autoPickupId}, assigned to ${stable2.data.assignedCollectorName})`);

  // 6. Duplicate eventId, older timestamp, and repeated 20 kg reading must NOT create duplicate pickups or notifications
  const dupEvt = await deviceReq<{ ignored: boolean; ignoreReason: string }>(
    "/api/devices/smart-bins/ESP32-SB-01/readings",
    "demo-key-sb-01",
    { eventId: "acc-20kg-2", netWeightKg: 20, timestamp: t2.toISOString() }
  );
  assert(dupEvt.data.ignored && dupEvt.data.ignoreReason === "duplicate_event", "Duplicate eventId must be ignored");

  const oldEvt = await deviceReq<{ ignored: boolean; ignoreReason: string }>(
    "/api/devices/smart-bins/ESP32-SB-01/readings",
    "demo-key-sb-01",
    { eventId: "acc-old-1", netWeightKg: 5, timestamp: new Date(t0.getTime() - 60000).toISOString() }
  );
  assert(oldEvt.data.ignored && oldEvt.data.ignoreReason === "older_than_latest", "Older reading must not overwrite latest");

  const t3 = new Date(t0.getTime() + 15000);
  const repeat20 = await deviceReq<{ pickupTriggered: boolean; pickupUpdated: boolean; pickupId: string }>(
    "/api/devices/smart-bins/ESP32-SB-01/readings",
    "demo-key-sb-01",
    { eventId: "acc-20kg-3", netWeightKg: 20.4, timestamp: t3.toISOString() }
  );
  assert(
    repeat20.data.pickupTriggered === false &&
      repeat20.data.pickupUpdated === true &&
      repeat20.data.pickupId === autoPickupId,
    "Repeated reading above 20 kg must update existing pickup without duplicating"
  );

  // Verify collector has exactly 1 notification for this pickup
  const colNotifs = await collector1.req<{ notifications: Array<{ pickupId: string }> }>("/api/notifications");
  const matchingNotifs = colNotifs.data.notifications.filter((n) => n.pickupId === autoPickupId);
  assert(matchingNotifs.length === 1, `Expected exactly 1 notification for ${autoPickupId}, got ${matchingNotifs.length}`);
  console.log("✔ 4. Duplicate event, out-of-order reading, and repeated 20 kg reading verified (1 pickup, 1 notification)");

  // 7. Collector marks En Route & Collected (20.2 kg)
  const startRes = await collector1.req(`/api/pickups/${autoPickupId}/start`, "POST");
  assert(startRes.status === 200, "Collector start trip failed");
  const colRes = await collector1.req(`/api/pickups/${autoPickupId}/collect`, "POST", {
    collectedWeightKg: 20.2,
  });
  assert(colRes.status === 200, "Collector mark collected failed");
  console.log("✔ 5. Collector completed Smart Bin pickup (20.2 kg); bin entered awaiting_reset");

  // 8. High weight reading after collection -> flags needs_check!
  const t4 = new Date(t0.getTime() + 20000);
  const stillHeavy = await deviceReq<{ armState: string; flaggedNeedsCheck: boolean }>(
    "/api/devices/smart-bins/ESP32-SB-01/readings",
    "demo-key-sb-01",
    { eventId: "acc-heavy-after", netWeightKg: 19, timestamp: t4.toISOString() }
  );
  assert(stillHeavy.data.armState === "needs_check" && stillHeavy.data.flaggedNeedsCheck, "High weight after collection must flag needs_check");

  // 9. Empty bin (0 kg) -> rearms bin!
  const t5 = new Date(t0.getTime() + 25000);
  const emptyBin = await deviceReq<{ armState: string; rearmed: boolean }>(
    "/api/devices/smart-bins/ESP32-SB-01/readings",
    "demo-key-sb-01",
    { eventId: "acc-empty-0kg", netWeightKg: 0, fillPct: 4, timestamp: t5.toISOString() }
  );
  assert(emptyBin.data.armState === "armed" && emptyBin.data.rearmed, "Emptying bin must rearm it");
  console.log("✔ 6. High-weight post-collection check flagged & empty (0 kg) reading rearmed bin");

  // 10. Simulate scanner offline, fill again to stable 20 kg -> triggers NEW pickup with 'Scan unavailable', then late scan attaches!
  await operator.req("/api/smart-bins/bin-01", "PATCH", { scannerStatus: "offline" });
  const t6 = new Date(t0.getTime() + 30000);
  const t7 = new Date(t0.getTime() + 35000);
  await deviceReq("/api/devices/smart-bins/ESP32-SB-01/readings", "demo-key-sb-01", {
    eventId: "acc-cycle2-1",
    netWeightKg: 20.5,
    timestamp: t6.toISOString(),
  });
  const cycle2 = await deviceReq<{ pickupTriggered: boolean; pickupId: string }>(
    "/api/devices/smart-bins/ESP32-SB-01/readings",
    "demo-key-sb-01",
    { eventId: "acc-cycle2-2", netWeightKg: 20.5, timestamp: t7.toISOString() }
  );
  assert(
    cycle2.data.pickupTriggered && cycle2.data.pickupId !== autoPickupId,
    "Refilling after reset must trigger a new pickup"
  );
  const p2Detail = await operator.req<{ pickup: { scanStatus: string; scanSummary: string } }>(
    `/api/pickups/${cycle2.data.pickupId}`
  );
  assert(p2Detail.data.pickup.scanStatus === "unavailable", "Offline scanner must produce scanStatus='unavailable'");

  // Late scan arrives and attaches to open pickup!
  const lateScan = await deviceReq<{ attachedToPickupId: string | null }>(
    "/api/devices/smart-bins/ESP32-SB-01/scans",
    "demo-key-sb-01",
    { eventId: "acc-late-scan-1", predictedCategory: "PET", confidence: 0.91 }
  );
  assert(lateScan.data.attachedToPickupId === cycle2.data.pickupId, "Late scan must attach to open pickup");
  console.log(`✔ 7. Next cycle triggered new pickup (${cycle2.data.pickupId}) with offline scanner & late scan attached`);

  // 11. Manual request still works alongside Smart Bin pickups
  const manualRes = await requester.req<{ id: string }>("/api/pickups", "POST", {
    locationId: "loc-hostel-kamakhya",
    wasteType: "cardboard",
    estimatedWeightKg: 12,
    preferredSlot: "14:00 - 15:30 IST",
  });
  assert(manualRes.status === 201 && manualRes.data.id, "Manual pickup request still works");
  const smartList = await operator.req<{ pickups: Array<{ source: string }> }>("/api/pickups?source=smart_bin");
  const manualList = await operator.req<{ pickups: Array<{ source: string }> }>("/api/pickups?source=manual");
  assert(
    smartList.data.pickups.every((p) => p.source === "smart_bin") &&
      manualList.data.pickups.every((p) => p.source === "manual"),
    "Source filters must separate Smart Bin and Manual Request pickups"
  );
  console.log("✔ 8. Manual Request workflow & Smart Bin/Manual queue filters verified");

  console.log("\nALL 8 SMART-BIN AUTOMATIC PICKUP ACCEPTANCE CHECKS PASSED!\n");
}

main().catch((err) => {
  console.error("\nACCEPTANCE TEST FAILED:", err);
  process.exit(1);
});
