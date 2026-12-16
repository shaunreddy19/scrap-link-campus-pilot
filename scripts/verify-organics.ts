/**
 * SCRAP-LINK Bioenergy Roadmap & Organics Acceptance Test
 * Verifies:
 *  - Public /roadmap page renders HTTP 200 with exact copy & link to /operator?tab=organics
 *  - 20 kg Hostel A Mess Smart Bin (SB-ORG-01) auto-pickup -> collector collects 20 kg
 *  - Sorting removes 1 kg packaging (reject) + creates 19 kg Organics batch (3.0% contam)
 *  - Matched to simulated CBG processor (Kamrup CBG); diversion stays 0 before handover
 *  - Dual handover confirmation (final weight 18.8 kg) updates verified organics diversion to 18.8 kg
 *  - Rejected-batch path (8.0% contam > 5.0% limit) fails CBG match, operator logs re-sorting, excluded from diversion
 */

export {};

const BASE_URL = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3021";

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
  console.log(`\nRunning Bioenergy Roadmap & Organics Acceptance Test against ${BASE_URL}...\n`);

  // 1. Public /roadmap page check
  const roadRes = await fetch(`${BASE_URL}/roadmap`);
  const roadHtml = await roadRes.text();
  assert(
    roadRes.status === 200 &&
      roadHtml.includes("Beyond Sorting: From Food Waste to Bioenergy") &&
      roadHtml.includes("Separate Food From Packaging") &&
      roadHtml.includes("Check Quality Before Dispatch") &&
      roadHtml.includes("Send Each Stream to the Right Processor") &&
      roadHtml.includes("SAMARTH") &&
      roadHtml.includes("GOBARdhan") &&
      roadHtml.includes("/operator?tab=organics"),
    "Public /roadmap page missing required copy or /operator?tab=organics link"
  );
  console.log("✔ 1. Public /roadmap page verified (HTTP 200, exact copy, SAMARTH/GOBARdhan note, demo link)");

  const operator = new Client();
  const collector1 = new Client();
  const sorter = new Client();
  const cbgProcessor = new Client();

  await Promise.all([
    operator.login("user-operator-1"),
    collector1.login("user-collector-1"),
    sorter.login("user-sorter-1"),
    cbgProcessor.login("user-buyer-4"),
  ]);

  // 2. Simulate 20 kg Hostel A Mess Smart Bin (SB-ORG-01) deposit
  const t0 = Date.now();
  await fetch(`${BASE_URL}/api/devices/smart-bins/ESP32-SB-ORG-01/scans`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-device-key": "demo-key-sb-org-01" },
    body: JSON.stringify({ eventId: "org-acc-scn-1", predictedCategory: "organic", confidence: 0.93 }),
  });
  await fetch(`${BASE_URL}/api/devices/smart-bins/ESP32-SB-ORG-01/readings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-device-key": "demo-key-sb-org-01" },
    body: JSON.stringify({ eventId: "org-acc-r1", netWeightKg: 20, timestamp: new Date(t0).toISOString() }),
  });
  const trig = await fetch(`${BASE_URL}/api/devices/smart-bins/ESP32-SB-ORG-01/readings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-device-key": "demo-key-sb-org-01" },
    body: JSON.stringify({ eventId: "org-acc-r2", netWeightKg: 20, timestamp: new Date(t0 + 3000).toISOString() }),
  });
  const trigJson = (await trig.json()) as { pickupTriggered: boolean; pickupId: string };
  assert(trigJson.pickupTriggered && trigJson.pickupId, "Hostel A Mess bin SB-ORG-01 must trigger 20 kg pickup");

  // 3. Collector runs Start Trip & collects 20 kg
  await collector1.req(`/api/pickups/${trigJson.pickupId}/start`, "POST");
  const colRes = await collector1.req(`/api/pickups/${trigJson.pickupId}/collect`, "POST", {
    collectedWeightKg: 20,
  });
  assert(colRes.status === 200, "Collector 20 kg mess collection failed");
  console.log(`✔ 2. Hostel A Mess 20 kg Smart Bin pickup (${trigJson.pickupId}) triggered & collected`);

  // 4. Sorting removes 1 kg packaging (reject) + creates 19 kg Organics batch with separate inspection (3.0% contamination)
  const rejPkg = await sorter.req("/api/batches", "POST", {
    pickupId: trigJson.pickupId,
    batchType: "reject",
    materialCategory: "reject",
    netWeightKg: 1,
    qualityGrade: "reject",
    contaminationPct: 100,
    sortingLocation: "Campus Sorting Point (MRF) — Organics Bay",
  });
  assert(rejPkg.status === 201, "Failed to log 1 kg removed packaging");

  const orgBatchRes = await sorter.req<{ id: string; matchedOffers: Array<{ organizationName: string }> }>(
    "/api/batches",
    "POST",
    {
      pickupId: trigJson.pickupId,
      batchType: "sellable",
      materialCategory: "organic",
      netWeightKg: 19,
      qualityGrade: "A",
      inspectedWeightKg: 19,
      contaminantWeightKg: 0.57, // 3.0% contamination (< 5% pilot target & <= 5% CBG limit)
      assessmentSource: "ai_assisted",
      recoveryDestination: "biogas_cbg",
      sortingLocation: "Campus Sorting Point (MRF) — Organics Bay",
      aiSuggestedCategory: "organic",
    }
  );
  assert(
    orgBatchRes.status === 201 && orgBatchRes.data.matchedOffers.length >= 1,
    "19 kg Organics batch (3.0% contam) must match Kamrup CBG processor"
  );
  const orgBatchId = orgBatchRes.data.id;

  // Verify diversion is still 0 BEFORE handover confirmation
  const kpiBefore = await operator.req<{
    kpi1MaterialDiversion: { organicsSummary: { acceptedOrganicsKg: number } };
  }>("/api/kpis/impact");
  assert(
    kpiBefore.data.kpi1MaterialDiversion.organicsSummary.acceptedOrganicsKg === 0,
    "Organics diversion must remain 0 before processor confirms handover"
  );

  // 5. CBG processor accepts & both sides confirm handover with final received weight 18.8 kg
  const procOffers = await cbgProcessor.req<{ offers: Array<{ id: string; batchId: string }> }>("/api/offers");
  const orgOffer = procOffers.data.offers.find((o) => o.batchId === orgBatchId)!;
  assert(orgOffer, "Kamrup CBG processor must see the 19 kg Organics offer");

  const acceptRes = await cbgProcessor.req<{ handoverId: string }>(`/api/offers/${orgOffer.id}/accept`, "POST");
  await operator.req(`/api/handovers/${acceptRes.data.handoverId}`, "PATCH", {
    finalWeightKg: 18.8,
    agreedAmountPaise: 7520,
  });
  await operator.req(`/api/handovers/${acceptRes.data.handoverId}/confirm`, "POST", {});
  await cbgProcessor.req(`/api/handovers/${acceptRes.data.handoverId}/confirm`, "POST", {});
  // Repeat confirmation must not double count
  await cbgProcessor.req(`/api/handovers/${acceptRes.data.handoverId}/confirm`, "POST", {});

  const kpiAfter = await operator.req<{
    kpi1MaterialDiversion: {
      verifiedDiverted: { organicsKg: number };
      organicsSummary: {
        acceptedOrganicsKg: number;
        completedProcessorHandovers: number;
        processorReportedEnergyKwh: number | null;
      };
    };
  }>("/api/kpis/impact");
  assert(
    kpiAfter.data.kpi1MaterialDiversion.verifiedDiverted.organicsKg === 18.8 &&
      kpiAfter.data.kpi1MaterialDiversion.organicsSummary.completedProcessorHandovers === 1 &&
      kpiAfter.data.kpi1MaterialDiversion.organicsSummary.processorReportedEnergyKwh === null,
    `Expected 18.8 kg accepted organics, 1 handover, null energy; got ${JSON.stringify(kpiAfter.data.kpi1MaterialDiversion.organicsSummary)}`
  );
  console.log("✔ 3. 1 kg packaging removed -> 19 kg Organics batch (3.0% contam) -> CBG handover confirmed (18.8 kg diverted, energy='Unavailable')");

  // 6. Rejected-batch path: 8.0% contaminated organic batch exceeds 5.0% CBG limit -> re-sorting -> excluded from diversion
  const pkp2 = await operator.req<{ id: string }>("/api/pickups", "POST", {
    locationId: "loc-canteen-central",
    wasteType: "organic",
    estimatedWeightKg: 15,
    preferredSlot: "14:00 - 15:30 IST",
  });
  await operator.req(`/api/pickups/${pkp2.data.id}/assign`, "POST", { collectorId: "user-collector-1" });
  await collector1.req(`/api/pickups/${pkp2.data.id}/start`, "POST");
  await collector1.req(`/api/pickups/${pkp2.data.id}/collect`, "POST", { collectedWeightKg: 15 });

  const badOrg = await sorter.req<{ id: string; matchedOffers: unknown[] }>("/api/batches", "POST", {
    pickupId: pkp2.data.id,
    batchType: "sellable",
    materialCategory: "organic",
    netWeightKg: 15,
    qualityGrade: "C",
    inspectedWeightKg: 15,
    contaminantWeightKg: 1.2, // 8.0% > 5.0% processor limit
    assessmentSource: "ai_assisted",
    recoveryDestination: "biogas_cbg",
    sortingLocation: "Campus Sorting Point (MRF)",
  });
  assert(badOrg.status === 201 && badOrg.data.matchedOffers.length === 0, "8.0% contaminated batch must NOT match 5.0%-limit CBG processor");

  const resRej = await operator.req(`/api/batches/${badOrg.data.id}/reject-resolution`, "POST", {
    action: "re_sort",
    rejectionReason: "8.0% packaging contamination exceeds Kamrup CBG 5.0% limit",
  });
  assert(resRej.status === 200, "Operator reject-resolution (re_sort) failed");

  const kpiFinal = await operator.req<{
    kpi1MaterialDiversion: {
      verifiedDiverted: { organicsKg: number };
      organicsSummary: { rejectedOrResortingKg: number };
    };
  }>("/api/kpis/impact");
  assert(
    kpiFinal.data.kpi1MaterialDiversion.verifiedDiverted.organicsKg === 18.8 &&
      kpiFinal.data.kpi1MaterialDiversion.organicsSummary.rejectedOrResortingKg === 15,
    "Rejected/re-sorting batch must stay strictly out of verified diversion"
  );
  console.log("✔ 4. Rejected-batch path (8.0% contam -> re-sorting) verified & excluded from verified diversion");

  console.log("\nALL 4 BIOENERGY ROADMAP & ORGANICS ACCEPTANCE CHECKS PASSED!\n");
}

main().catch((err) => {
  console.error("\nORGANICS ACCEPTANCE TEST FAILED:", err);
  process.exit(1);
});
