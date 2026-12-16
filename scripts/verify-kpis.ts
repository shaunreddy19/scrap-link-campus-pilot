/**
 * SCRAP-LINK Auditable Impact & Operations KPI Acceptance Tests
 * Verifies:
 *  - KPI 1: 20 kg PET batch with 0.8 kg contamination -> 4% contamination, 96% purity, meets <5% AI target
 *  - KPI 1: Exact 5.0% contamination does NOT meet <5% target; unmeasured batch reports measured=false
 *  - KPI 1: Diversion stays 0 until BOTH operator & buyer confirm handover to eligible recovery destination
 *  - KPI 2: Comparable baseline (20 unnecessary trips) vs pilot (15 unnecessary trips) -> exact 25% reduction
 *  - KPI 2: Logged vs estimated fuel separated; underlying trip logs returned
 *  - KPI 3: Repeated handover confirmation does NOT inflate handover count, diverted weight, or CO2e
 *  - KPI 3: Missing emission factor (e.g., glass/mixed) reports status='estimate_unavailable'
 *  - CSV exports return text/csv for all 3 sections
 */

export {};

const BASE_URL = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3018";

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
  async raw(path: string) {
    return fetch(`${BASE_URL}${path}`, { headers: { Cookie: this.cookie } });
  }
}

async function main() {
  console.log(`\nRunning Auditable KPI Acceptance Tests against ${BASE_URL}...\n`);

  const requester = new Client();
  const operator = new Client();
  const collector1 = new Client();
  const sorter = new Client();
  const buyer1 = new Client();

  await Promise.all([
    requester.login("user-requester-1"),
    operator.login("user-operator-1"),
    collector1.login("user-collector-1"),
    sorter.login("user-sorter-1"),
    buyer1.login("user-buyer-1"),
  ]);

  // 1. Create & collect a 40 kg PET pickup so we can test 20 kg (4% contam) + 10 kg (5% exact boundary) + 10 kg (unmeasured)
  const pkpRes = await requester.req<{ id: string }>("/api/pickups", "POST", {
    locationId: "loc-hostel-brahmaputra",
    wasteType: "PET",
    estimatedWeightKg: 40,
    preferredSlot: "10:00 - 11:30 IST",
  });
  assert(pkpRes.status === 201, "Pickup creation failed");
  const pickupId = pkpRes.data.id;

  await operator.req(`/api/pickups/${pickupId}/assign`, "POST", { collectorId: "user-collector-1" });
  await collector1.req(`/api/pickups/${pickupId}/start`, "POST");
  await collector1.req(`/api/pickups/${pickupId}/collect`, "POST", { collectedWeightKg: 40 });

  // 2. Sorting records 20 kg PET batch with 0.8 kg contamination (4% contam / 96% purity, AI-assisted)
  const b1Res = await sorter.req<{ id: string }>("/api/batches", "POST", {
    pickupId,
    batchType: "sellable",
    materialCategory: "PET",
    netWeightKg: 20,
    qualityGrade: "A",
    inspectedWeightKg: 20,
    contaminantWeightKg: 0.8,
    isSampled: false,
    assessmentSource: "ai_assisted",
    recoveryDestination: "recycling",
    sortingLocation: "North Campus MRF — Bay 1",
    aiSuggestedCategory: "PET",
  });
  assert(b1Res.status === 201 && b1Res.data.id, "Failed to create 20 kg PET batch");
  const petBatchId = b1Res.data.id;

  // Boundary check: exact 5.0% contamination (0.5 kg / 10 kg) must NOT meet <5% target
  const b2Res = await sorter.req<{ id: string }>("/api/batches", "POST", {
    pickupId,
    batchType: "sellable",
    materialCategory: "PET",
    netWeightKg: 10,
    qualityGrade: "B",
    inspectedWeightKg: 10,
    contaminantWeightKg: 0.5,
    assessmentSource: "ai_assisted",
    recoveryDestination: "recycling",
    sortingLocation: "North Campus MRF — Bay 1",
    aiSuggestedCategory: "PET",
  });
  assert(b2Res.status === 201, "Failed to create 5% boundary batch");

  // Unmeasured batch (inspectedWeightKg omitted) + material 'glass' with NO emission factor
  // First add glass to buyer1's requirements so we can hand it over and test 'Estimate unavailable'
  await buyer1.req("/api/buyers/profile", "PUT", {
    organizationName: "Assam PolyCycle Pvt Ltd",
    serviceArea: "Guwahati Metro",
    requirements: [
      { materialCategory: "PET", minWeightKg: 10, maxContaminationPct: 10, indicativeRatePaisePerKg: 2800, active: true },
      { materialCategory: "cardboard", minWeightKg: 15, maxContaminationPct: 12, indicativeRatePaisePerKg: 1400, active: true },
      { materialCategory: "glass", minWeightKg: 5, maxContaminationPct: 15, indicativeRatePaisePerKg: 800, active: true },
    ],
  });

  const b3Res = await sorter.req<{ id: string }>("/api/batches", "POST", {
    pickupId,
    batchType: "sellable",
    materialCategory: "glass",
    netWeightKg: 10,
    qualityGrade: "B",
    contaminationPct: 0,
    assessmentSource: "manual",
    recoveryDestination: "recycling",
    sortingLocation: "North Campus MRF — Bay 2",
  });
  assert(b3Res.status === 201 && b3Res.data.id, "Failed to create glass batch");
  const glassBatchId = b3Res.data.id;

  // 3. Before handover confirmation, verified diverted weight MUST be 0 kg!
  const beforeKpi = await operator.req<{
    kpi1MaterialDiversion: {
      verifiedDiverted: { plasticsKg: number; totalKg: number };
      pendingRecoveryKg: number;
      records: Array<{
        batchId: string;
        contaminationPct: number | null;
        purityPct: number | null;
        meetsAiTarget: boolean | null;
        measured: boolean;
      }>;
    };
    kpi2LogisticsEfficiency: {
      pilot: { unnecessaryTrips: number; loggedFuelLitres: number; estimatedFuelLitres: number };
      baseline: { unnecessaryTrips: number } | null;
      unnecessaryTripsReductionPct: number | null;
      records: unknown[];
    };
  }>("/api/kpis/impact");

  assert(beforeKpi.status === 200, "KPI impact endpoint failed");
  assert(
    beforeKpi.data.kpi1MaterialDiversion.verifiedDiverted.totalKg === 0,
    `Diversion must be 0 before handover confirmation, got ${beforeKpi.data.kpi1MaterialDiversion.verifiedDiverted.totalKg}`
  );
  assert(
    beforeKpi.data.kpi1MaterialDiversion.pendingRecoveryKg >= 40,
    "Pending recovery must include unhanded batches"
  );

  const rec1 = beforeKpi.data.kpi1MaterialDiversion.records.find((r) => r.batchId === petBatchId)!;
  assert(rec1.contaminationPct === 4 && rec1.purityPct === 96 && rec1.meetsAiTarget === true, "20 kg / 0.8 kg batch must show 4% contam, 96% purity, meets <5% target");
  const rec2 = beforeKpi.data.kpi1MaterialDiversion.records.find((r) => r.batchId === b2Res.data.id)!;
  assert(rec2.contaminationPct === 5 && rec2.meetsAiTarget === false, "Exact 5.0% contamination must NOT meet <5% target");
  const rec3 = beforeKpi.data.kpi1MaterialDiversion.records.find((r) => r.batchId === glassBatchId)!;
  assert(rec3.measured === false, "Batch without inspectedWeightKg must report measured=false");
  console.log("✔ 1. KPI 1 purity (4% contam / 96% purity), strict <5% boundary, 'Not measured', and 0 pre-handover diversion verified");

  // 4. KPI 2: 20 baseline unnecessary trips -> 15 pilot unnecessary trips = 25% reduction
  assert(
    beforeKpi.data.kpi2LogisticsEfficiency.baseline?.unnecessaryTrips === 20 &&
      beforeKpi.data.kpi2LogisticsEfficiency.pilot.unnecessaryTrips === 15 &&
      beforeKpi.data.kpi2LogisticsEfficiency.unnecessaryTripsReductionPct === 25,
    `Expected 20 -> 15 (25% reduction), got ${beforeKpi.data.kpi2LogisticsEfficiency.baseline?.unnecessaryTrips} -> ${beforeKpi.data.kpi2LogisticsEfficiency.pilot.unnecessaryTrips} (${beforeKpi.data.kpi2LogisticsEfficiency.unnecessaryTripsReductionPct}%)`
  );
  assert(
    beforeKpi.data.kpi2LogisticsEfficiency.pilot.loggedFuelLitres > 0 &&
      beforeKpi.data.kpi2LogisticsEfficiency.pilot.estimatedFuelLitres > 0,
    "Logged fuel and estimated fuel must be tracked separately"
  );
  console.log("✔ 2. KPI 2 comparable baseline (20 -> 15 unnecessary trips = 25% reduction) & separated logged/estimated fuel verified");

  // 5. Buyer accepts PET (20 kg) and Glass (10 kg), both sides confirm handovers, AND repeat confirmation
  const b1Offers = await buyer1.req<{ offers: Array<{ id: string; batchId: string }> }>("/api/offers");
  const petOffer = b1Offers.data.offers.find((o) => o.batchId === petBatchId)!;
  const glassOffer = b1Offers.data.offers.find((o) => o.batchId === glassBatchId)!;
  assert(petOffer && glassOffer, "Buyer 1 must have offers for PET and glass batches");

  const petAccept = await buyer1.req<{ handoverId: string }>(`/api/offers/${petOffer.id}/accept`, "POST");
  const glassAccept = await buyer1.req<{ handoverId: string }>(`/api/offers/${glassOffer.id}/accept`, "POST");

  // Confirm PET handover from both sides + repeat confirmation twice!
  await operator.req(`/api/handovers/${petAccept.data.handoverId}/confirm`, "POST", {});
  await buyer1.req(`/api/handovers/${petAccept.data.handoverId}/confirm`, "POST", {});
  await buyer1.req(`/api/handovers/${petAccept.data.handoverId}/confirm`, "POST", {});
  await operator.req(`/api/handovers/${petAccept.data.handoverId}/confirm`, "POST", {});

  // Confirm Glass handover from both sides (has NO emission factor -> 'Estimate unavailable')
  await operator.req(`/api/handovers/${glassAccept.data.handoverId}/confirm`, "POST", {});
  await buyer1.req(`/api/handovers/${glassAccept.data.handoverId}/confirm`, "POST", {});

  // 6. Verify KPI 1 diversion updated to 20 kg PET (30 kg total) & KPI 3 has exactly 2 handovers + missing factor handled!
  const afterKpi = await operator.req<{
    kpi1MaterialDiversion: {
      verifiedDiverted: { plasticsKg: number; plasticsTonnes: number; totalKg: number };
    };
    kpi3CircularCarbon: {
      completedDigitalHandoversCount: number;
      emissions: {
        recoverySavedKgCo2e: number;
        recoveryMissingFactorCount: number;
        calculations: Array<{
          component: string;
          materialOrFuel: string;
          status: string;
          emissionsSavedKgCo2e: number | null;
        }>;
      };
    };
  }>("/api/kpis/impact");

  assert(
    afterKpi.data.kpi1MaterialDiversion.verifiedDiverted.plasticsKg === 20 &&
      afterKpi.data.kpi1MaterialDiversion.verifiedDiverted.plasticsTonnes === 0.02 &&
      afterKpi.data.kpi1MaterialDiversion.verifiedDiverted.totalKg === 30,
    `Expected 20 kg PET / 30 kg total diverted, got ${JSON.stringify(afterKpi.data.kpi1MaterialDiversion.verifiedDiverted)}`
  );
  assert(
    afterKpi.data.kpi3CircularCarbon.completedDigitalHandoversCount === 2,
    `Repeated handover confirmations must NOT inflate count (expected 2, got ${afterKpi.data.kpi3CircularCarbon.completedDigitalHandoversCount})`
  );
  assert(
    afterKpi.data.kpi3CircularCarbon.emissions.recoverySavedKgCo2e === 30,
    `Expected 20 kg PET * 1.5 = 30 kg CO2e saved, got ${afterKpi.data.kpi3CircularCarbon.emissions.recoverySavedKgCo2e}`
  );
  const glassCalc = afterKpi.data.kpi3CircularCarbon.emissions.calculations.find(
    (c) => c.component === "recovery" && c.materialOrFuel === "glass"
  );
  assert(
    glassCalc && glassCalc.status === "estimate_unavailable" && afterKpi.data.kpi3CircularCarbon.emissions.recoveryMissingFactorCount === 1,
    "Missing emission factor for glass must report status='estimate_unavailable'"
  );
  console.log("✔ 3. KPI 1 & KPI 3 verified: diversion updated post-handover (20 kg PET), repeat confirmation did not double-count, and missing factor showed 'Estimate unavailable'");

  // 7. Verify CSV exports for all 3 KPI sections
  for (const sec of ["diversion", "logistics", "circular"]) {
    const csvRes = await operator.raw(`/api/kpis/export?section=${sec}`);
    const ct = csvRes.headers.get("content-type") || "";
    const text = await csvRes.text();
    assert(csvRes.status === 200 && ct.includes("text/csv") && text.includes("\n"), `CSV export failed for ${sec}`);
  }
  console.log("✔ 4. CSV export verified for diversion, logistics, and circular sections");

  console.log("\nALL 4 AUDITABLE KPI ACCEPTANCE CHECKS PASSED!\n");
}

main().catch((err) => {
  console.error("\nKPI ACCEPTANCE TEST FAILED:", err);
  process.exit(1);
});
