/**
 * SCRAP-LINK End-to-End API Verification Script
 * Verifies the complete pickup-to-handover workflow, concurrency invariants,
 * RBAC/permission denials, buyer privacy, smart bin alerts, and electronics assessment.
 */

export {};

const BASE_URL = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3000";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

class SessionClient {
  private cookie = "";
  constructor(public readonly label: string) {}

  async login(demoUserId: string) {
    const res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ demoUserId }),
    });
    assert(res.ok, `${this.label} login failed (${res.status})`);
    const setCookie = res.headers.get("set-cookie");
    assert(setCookie, `${this.label} did not receive session cookie`);
    this.cookie = setCookie.split(";")[0];
    return res.json();
  }

  async req<T = Record<string, unknown>>(
    path: string,
    options?: { method?: string; body?: unknown }
  ): Promise<{ status: number; data: T }> {
    const res = await fetch(`${BASE_URL}${path}`, {
      method: options?.method ?? "GET",
      headers: {
        Cookie: this.cookie,
        ...(options?.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, data };
  }
}

async function main() {
  console.log(`\nRunning SCRAP-LINK verification against ${BASE_URL}...\n`);

  const requester = new SessionClient("Requester (Ananya)");
  const operator = new SessionClient("Operator (Rajesh)");
  const collector1 = new SessionClient("Collector 1 (Bikram)");
  const collector2 = new SessionClient("Collector 2 (Ravi)");
  const sorter = new SessionClient("Sorter (Meera)");
  const buyer1 = new SessionClient("Buyer 1 (Assam PolyCycle)");
  const buyer2 = new SessionClient("Buyer 2 (Brahmaputra Green)");
  const buyer3 = new SessionClient("Buyer 3 (Northeast E-Waste)");

  await Promise.all([
    requester.login("user-requester-1"),
    operator.login("user-operator-1"),
    collector1.login("user-collector-1"),
    collector2.login("user-collector-2"),
    sorter.login("user-sorter-1"),
    buyer1.login("user-buyer-1"),
    buyer2.login("user-buyer-2"),
    buyer3.login("user-buyer-3"),
  ]);
  console.log("✔ 1. Signed in all 8 demo accounts across 5 roles");

  // Cross-role denial: requester cannot access operator endpoints
  const deniedCollectors = await requester.req("/api/campus/collectors");
  assert(deniedCollectors.status === 403, `Expected 403 for requester on /api/campus/collectors, got ${deniedCollectors.status}`);
  const deniedAudit = await requester.req("/api/audit");
  assert(deniedAudit.status === 403, `Expected 403 for requester on /api/audit, got ${deniedAudit.status}`);
  console.log("✔ 2. Cross-role access denied (requester blocked from operator routes)");

  // Step A: Requester schedules a 20 kg PET pickup at Brahmaputra Hostel
  const createRes = await requester.req<{ id: string }>("/api/pickups", {
    method: "POST",
    body: {
      locationId: "loc-hostel-brahmaputra",
      wasteType: "PET",
      estimatedWeightKg: 20,
      preferredSlot: "10:00 - 11:30 IST",
      notes: "PRIVATE-NOTE-DO-NOT-EXPOSE-TO-BUYERS: Call warden at +91-98640-11001",
    },
  });
  assert(createRes.status === 201 && createRes.data.id, "Failed to create hostel pickup");
  const pickupId = createRes.data.id;
  console.log(`✔ 3. Hostel requester created PET pickup (${pickupId})`);

  // Step B: Operator assigns Collector 1
  const assignRes = await operator.req(`/api/pickups/${pickupId}/assign`, {
    method: "POST",
    body: { collectorId: "user-collector-1" },
  });
  assert(assignRes.status === 200, `Assign failed (${assignRes.status})`);

  // Cross-collector denial: Collector 2 cannot start or collect Collector 1's job
  const wrongColStart = await collector2.req(`/api/pickups/${pickupId}/start`, { method: "POST" });
  assert(wrongColStart.status === 403, `Expected 403 for unassigned collector, got ${wrongColStart.status}`);
  console.log("✔ 4. Operator assigned Collector 1 & unassigned Collector 2 blocked (403)");

  // Step C: Collector 1 starts trip and collects 20 kg
  const startRes = await collector1.req(`/api/pickups/${pickupId}/start`, { method: "POST" });
  assert(startRes.status === 200, "Collector start trip failed");
  const badWeightRes = await collector1.req(`/api/pickups/${pickupId}/collect`, {
    method: "POST",
    body: { collectedWeightKg: -5 },
  });
  assert(badWeightRes.status === 400, "Negative weight must be rejected (400)");
  const collectRes = await collector1.req(`/api/pickups/${pickupId}/collect`, {
    method: "POST",
    body: { collectedWeightKg: 20 },
  });
  assert(collectRes.status === 200, `Collect 20 kg failed (${collectRes.status})`);
  console.log("✔ 5. Collector 1 started trip, rejected negative weight, and collected 20 kg PET");

  // Step D: Sorting staff gets simulated AI suggestion and splits load (15 kg PET + 3 kg cardboard + 2 kg reject = 20 kg)
  const aiRes = await sorter.req<{ suggestion: { suggestedCategory: string; simulated: boolean } }>(
    "/api/sorting/suggest",
    { method: "POST", body: { pickupWasteType: "PET", notes: "Clear bottles" } }
  );
  assert(aiRes.status === 200 && aiRes.data.suggestion.simulated === true, "AI suggestion must be marked simulated");

  const petBatchRes = await sorter.req<{ id: string; matchedOffers: unknown[] }>("/api/batches", {
    method: "POST",
    body: {
      pickupId,
      batchType: "sellable",
      materialCategory: "PET",
      netWeightKg: 15,
      qualityGrade: "A",
      contaminationPct: 4,
      sortingLocation: "North Campus MRF — Bay 1",
      aiSuggestedCategory: aiRes.data.suggestion.suggestedCategory,
      aiConfidence: 0.94,
    },
  });
  assert(petBatchRes.status === 201 && petBatchRes.data.id, "Failed to create 15 kg PET batch");
  const petBatchId = petBatchRes.data.id;
  assert(petBatchRes.data.matchedOffers.length === 2, `Expected 2 eligible PET buyers, got ${petBatchRes.data.matchedOffers.length}`);

  const cbBatchRes = await sorter.req("/api/batches", {
    method: "POST",
    body: {
      pickupId,
      batchType: "sellable",
      materialCategory: "cardboard",
      netWeightKg: 3,
      qualityGrade: "B",
      contaminationPct: 5,
      sortingLocation: "North Campus MRF — Bay 1",
    },
  });
  assert(cbBatchRes.status === 201, "Failed to create 3 kg cardboard batch");

  const rejRes = await sorter.req("/api/batches", {
    method: "POST",
    body: {
      pickupId,
      batchType: "reject",
      materialCategory: "reject",
      netWeightKg: 2,
      qualityGrade: "reject",
      contaminationPct: 100,
      sortingLocation: "North Campus MRF — Reject Bin",
    },
  });
  assert(rejRes.status === 201, "Failed to log 2 kg reject");

  // Weight cap check: 15 + 3 + 2 = 20 kg; adding 0.5 kg more MUST fail with 409
  const overWeightRes = await sorter.req("/api/batches", {
    method: "POST",
    body: {
      pickupId,
      batchType: "sellable",
      materialCategory: "PET",
      netWeightKg: 0.5,
      qualityGrade: "A",
      contaminationPct: 2,
      sortingLocation: "North Campus MRF",
    },
  });
  assert(overWeightRes.status === 409, `Expected 409 when exceeding collected weight, got ${overWeightRes.status}`);
  console.log("✔ 6. Sorting split 20 kg (15 PET + 3 cardboard + 2 reject) & enforced weight cap (409)");

  // Buyer privacy & eligibility checks
  const b1Offers = await buyer1.req<{ offers: Array<{ id: string; batchId: string }> }>("/api/offers");
  const b2Offers = await buyer2.req<{ offers: Array<{ id: string; batchId: string }> }>("/api/offers");
  const b3Offers = await buyer3.req<{ offers: Array<{ id: string; batchId: string }> }>("/api/offers");

  const b1PetOffer = b1Offers.data.offers.find((o) => o.batchId === petBatchId);
  const b2PetOffer = b2Offers.data.offers.find((o) => o.batchId === petBatchId);
  const b3PetOffer = b3Offers.data.offers.find((o) => o.batchId === petBatchId);

  assert(b1PetOffer && b2PetOffer, "Both eligible PET buyers must receive pending offers");
  assert(!b3PetOffer, "Ineligible electronics buyer must NOT receive PET offer");
  assert(
    !JSON.stringify(b1PetOffer).includes("PRIVATE-NOTE-DO-NOT-EXPOSE"),
    "Buyer offer response must NOT leak private pickup notes or requester contact"
  );

  // Ineligible buyer attempting to accept Buyer 1's offer -> 403
  const b3Hijack = await buyer3.req(`/api/offers/${b1PetOffer.id}/accept`, { method: "POST" });
  assert(b3Hijack.status === 403, `Expected 403 for ineligible buyer, got ${b3Hijack.status}`);
  console.log("✔ 7. Buyer privacy verified & ineligible electronics buyer blocked (403)");

  // Simultaneous double-acceptance race between Buyer 1 and Buyer 2
  const [race1, race2] = await Promise.all([
    buyer1.req<{ handoverId?: string }>(`/api/offers/${b1PetOffer.id}/accept`, { method: "POST" }),
    buyer2.req<{ handoverId?: string }>(`/api/offers/${b2PetOffer.id}/accept`, { method: "POST" }),
  ]);
  const statuses = [race1.status, race2.status].sort();
  assert(
    statuses[0] === 200 && statuses[1] === 409,
    `Simultaneous acceptances must produce [200, 409], got [${statuses.join(", ")}]`
  );
  const winner = race1.status === 200 ? buyer1 : buyer2;
  const loser = race1.status === 200 ? buyer2 : buyer1;
  const handoverId = (race1.status === 200 ? race1.data.handoverId : race2.data.handoverId)!;
  assert(handoverId, "Winning acceptance must create a handover");
  console.log(`✔ 8. Simultaneous acceptances produced 1 reservation (200) & 1 conflict (409); handover ${handoverId}`);

  // Cross-buyer handover isolation
  const loserHandover = await loser.req(`/api/handovers/${handoverId}`);
  assert(loserHandover.status === 403, `Losing buyer must not access winner's handover (got ${loserHandover.status})`);

  // Step E: Dual handover confirmation (Operator + Winning Buyer) + idempotent repeat check
  const opConfirm = await operator.req<{ status: string; transactionId: string | null }>(
    `/api/handovers/${handoverId}/confirm`,
    { method: "POST", body: {} }
  );
  assert(opConfirm.status === 200 && opConfirm.data.transactionId === null, "Single confirmation should remain pending");

  const buyerConfirm = await winner.req<{ status: string; transactionId: string | null }>(
    `/api/handovers/${handoverId}/confirm`,
    { method: "POST", body: {} }
  );
  assert(buyerConfirm.status === 200 && buyerConfirm.data.transactionId, "Second confirmation must create transaction");
  const txId = buyerConfirm.data.transactionId;

  // Duplicate confirmation must NOT create a second transaction
  const repeatConfirm = await winner.req<{ transactionId: string | null; idempotent?: boolean }>(
    `/api/handovers/${handoverId}/confirm`,
    { method: "POST", body: {} }
  );
  assert(repeatConfirm.status === 200 && repeatConfirm.data.transactionId === txId, "Repeated confirmation must be idempotent");

  // Buyer isolation on transactions
  const loserTx = await loser.req<{ transactions: Array<{ id: string }> }>("/api/transactions");
  assert(
    !loserTx.data.transactions.some((t) => t.id === txId),
    "Another buyer must not see this transaction"
  );

  // Operator marks payment settled
  const settleRes = await operator.req(`/api/transactions/${txId}/settle`, {
    method: "POST",
    body: { settlementReference: "UPI-VERIFY-2026" },
  });
  assert(settleRes.status === 200, "Operator settlement failed");
  console.log(`✔ 9. Dual handover confirmation created exactly 1 transaction (${txId}), idempotent on repeat, and settled`);

  // Step F: Failed pickup test
  const failPkp = await requester.req<{ id: string }>("/api/pickups", {
    method: "POST",
    body: {
      locationId: "loc-canteen-central",
      wasteType: "cardboard",
      estimatedWeightKg: 10,
      preferredSlot: "14:00 - 15:30 IST",
    },
  });
  await operator.req(`/api/pickups/${failPkp.data.id}/assign`, {
    method: "POST",
    body: { collectorId: "user-collector-2" },
  });
  const emptyFail = await collector2.req(`/api/pickups/${failPkp.data.id}/fail`, {
    method: "POST",
    body: { reason: "" },
  });
  assert(emptyFail.status === 400, "Failed pickup must require a reason");
  const validFail = await collector2.req(`/api/pickups/${failPkp.data.id}/fail`, {
    method: "POST",
    body: { reason: "Canteen service gate locked during lunch rush" },
  });
  assert(validFail.status === 200, "Failed pickup with valid reason should succeed");
  console.log("✔ 10. Failed pickup validation & reporting verified");

  // Step G: Smart bin 80% alert + clear + stale indicator
  const binHigh = await operator.req<{ alertActive: boolean }>("/api/smart-bins/bin-02/reading", {
    method: "POST",
    body: { fillPct: 88, isSimulated: true },
  });
  assert(binHigh.status === 200 && binHigh.data.alertActive === true, "Bin >= 80% must trigger alert");
  const binLow = await operator.req<{ alertActive: boolean }>("/api/smart-bins/bin-02/reading", {
    method: "POST",
    body: { fillPct: 25, isSimulated: true },
  });
  assert(binLow.status === 200 && binLow.data.alertActive === false, "Bin < 80% must clear alert");
  const binsList = await operator.req<{ bins: Array<{ id: string; isStale: boolean }> }>("/api/smart-bins");
  assert(binsList.data.bins.some((b) => b.id === "bin-05" && b.isStale), "Seeded stale bin must report isStale=true");
  console.log("✔ 11. Smart bin 80% alert trigger, alert clear, and stale sensor indicator verified");

  // Step H: Electronics assessment (known + unknown model)
  const knownElec = await sorter.req<{ assessment: { estimateAvailable: boolean; suggestedRoute: string } }>(
    "/api/electronics/assess",
    { method: "POST", body: { deviceModel: "Dell Latitude 5420", condition: "minor_fault" } }
  );
  assert(knownElec.status === 200 && knownElec.data.assessment.estimateAvailable === true, "Known laptop must return indicative estimate");
  const unknownElec = await sorter.req<{ assessment: { estimateAvailable: boolean; message: string } }>(
    "/api/electronics/assess",
    { method: "POST", body: { deviceModel: "Custom Lab Oscilloscope X900", condition: "damaged" } }
  );
  assert(
    unknownElec.status === 200 &&
      unknownElec.data.assessment.estimateAvailable === false &&
      unknownElec.data.assessment.message === "estimate unavailable",
    "Unknown device must return 'estimate unavailable'"
  );
  console.log("✔ 12. Electronics indicative valuation & 'estimate unavailable' fallback verified");

  console.log("\nALL 12 SCRAP-LINK VERIFICATION CHECKS PASSED!\n");
}

main().catch((err) => {
  console.error("\nVERIFICATION FAILED:", err);
  process.exit(1);
});
