import { query } from "./db";

export interface KpiFilters {
  campusId: string;
  startDate?: string | null;
  endDate?: string | null;
  material?: string | null;
  source?: "manual" | "smart_bin" | null;
  baselineId?: string | null;
}

const ELIGIBLE_RECOVERY_DESTINATIONS = new Set([
  "reuse",
  "refurbishment",
  "parts_recovery",
  "recycling",
  "composting",
  "biogas_cbg",
]);

function round(n: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

export async function computeImpactKpis(filters: KpiFilters) {
  const campusRes = await query<{ id: string; name: string }>(
    "SELECT id, name FROM campuses WHERE id = $1",
    [filters.campusId]
  );
  const campusName = campusRes.rows[0]?.name ?? "Guwahati Pilot Campus";

  const endDate = filters.endDate || new Date().toISOString().slice(0, 10);
  const startDate =
    filters.startDate ||
    new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  // =========================================================================
  // KPI 1: MATERIAL DIVERSION AND PURITY RATE
  // =========================================================================
  const batchConds = ["mb.campus_id = $1", "mb.batch_type = 'sellable'"];
  const batchParams: unknown[] = [filters.campusId];

  batchParams.push(startDate);
  batchConds.push(`mb.created_at::date >= $${batchParams.length}::date`);
  batchParams.push(endDate);
  batchConds.push(`mb.created_at::date <= $${batchParams.length}::date`);

  if (filters.material && filters.material !== "all") {
    batchParams.push(filters.material);
    batchConds.push(`mb.material_category = $${batchParams.length}`);
  }
  if (filters.source) {
    batchParams.push(filters.source);
    batchConds.push(`p.source = $${batchParams.length}`);
  }

  const batchesRes = await query<{
    id: string;
    pickup_id: string;
    pickup_source: string;
    location_name: string;
    material_category: string;
    net_weight_kg: string;
    inspected_weight_kg: string | null;
    contaminant_weight_kg: string | null;
    is_sampled: boolean;
    assessment_source: "ai_assisted" | "manual";
    recovery_destination: string;
    rejection_reason: string | null;
    processor_energy_kwh: string | null;
    batch_status: string;
    sorted_at: string;
    handover_id: string | null;
    handover_status: string | null;
    operator_confirmed: boolean | null;
    buyer_confirmed: boolean | null;
    final_weight_kg: string | null;
    handover_at: string | null;
    sender_name: string | null;
    buyer_name: string | null;
  }>(
    `SELECT
       mb.id, mb.pickup_id, p.source AS pickup_source, cl.name AS location_name,
       mb.material_category, mb.net_weight_kg,
       mb.inspected_weight_kg, mb.contaminant_weight_kg, mb.is_sampled,
       mb.assessment_source, mb.recovery_destination, mb.rejection_reason, mb.processor_energy_kwh, mb.status AS batch_status, mb.sorted_at,
       h.id AS handover_id, h.status AS handover_status,
       h.operator_confirmed, h.buyer_confirmed, h.final_weight_kg, h.handover_at,
       op.full_name AS sender_name, bp.organization_name AS buyer_name
     FROM material_batches mb
     JOIN pickups p ON p.id = mb.pickup_id
     JOIN campus_locations cl ON cl.id = p.location_id
     LEFT JOIN handovers h ON h.batch_id = mb.id AND h.status <> 'cancelled'
     LEFT JOIN users op ON op.id = h.sender_operator_id
     LEFT JOIN buyer_profiles bp ON bp.id = h.buyer_id
     WHERE ${batchConds.join(" AND ")}
     ORDER BY mb.created_at DESC`,
    batchParams
  );

  // Deduplicate strictly by batch id so repeated handover events can never inflate totals
  const seenBatchIds = new Set<string>();
  const diversionRecords = [];

  let plasticsKg = 0;
  let eWasteKg = 0;
  let organicsKg = 0;
  let otherKg = 0;
  let pendingRecoveryKg = 0;

  const aiMeasuredContams: number[] = [];
  let aiMeetingTarget = 0;
  const manualMeasuredContams: number[] = [];
  const organicsMeasuredContams: number[] = [];
  let organicsRejectedKg = 0;
  let organicsRejectedCount = 0;
  let organicsCompletedHandovers = 0;
  let processorReportedEnergyKwh = 0;
  let processorEnergyReportedCount = 0;

  for (const row of batchesRes.rows) {
    if (seenBatchIds.has(row.id)) continue;
    seenBatchIds.add(row.id);

    const netWeightKg = Number(row.net_weight_kg);
    const isCompletedHandover =
      row.handover_status === "completed" &&
      row.operator_confirmed === true &&
      row.buyer_confirmed === true;
    const isEligibleDestination = ELIGIBLE_RECOVERY_DESTINATIONS.has(row.recovery_destination);
    const qualifiedDiverted = isCompletedHandover && isEligibleDestination && row.final_weight_kg !== null;
    const divertedWeightKg = qualifiedDiverted ? Number(row.final_weight_kg) : 0;

    if (qualifiedDiverted) {
      if (row.material_category === "PET") plasticsKg += divertedWeightKg;
      else if (row.material_category === "electronics") eWasteKg += divertedWeightKg;
      else if (row.material_category === "organic") {
        organicsKg += divertedWeightKg;
        organicsCompletedHandovers += 1;
        if (row.processor_energy_kwh !== null) {
          processorReportedEnergyKwh += Number(row.processor_energy_kwh);
          processorEnergyReportedCount += 1;
        }
      } else otherKg += divertedWeightKg;
    } else if (row.recovery_destination === "re_sorting" || row.recovery_destination === "landfill_reject" || row.rejection_reason) {
      if (row.material_category === "organic") {
        organicsRejectedKg += netWeightKg;
        organicsRejectedCount += 1;
      }
    } else if (row.batch_status === "available" || row.batch_status === "reserved") {
      pendingRecoveryKg += netWeightKg;
    }

    const inspectedWeightKg = row.inspected_weight_kg !== null ? Number(row.inspected_weight_kg) : null;
    const contaminantWeightKg =
      row.contaminant_weight_kg !== null ? Number(row.contaminant_weight_kg) : null;

    let measured = false;
    let contaminationPct: number | null = null;
    let purityPct: number | null = null;
    let meetsAiTarget: boolean | null = null;

    if (inspectedWeightKg !== null && inspectedWeightKg > 0 && contaminantWeightKg !== null) {
      measured = true;
      contaminationPct = round((contaminantWeightKg / inspectedWeightKg) * 100, 2);
      purityPct = round(100 - contaminationPct, 2);
      if (row.material_category === "organic") {
        organicsMeasuredContams.push(contaminationPct);
      }
      if (row.assessment_source === "ai_assisted") {
        aiMeasuredContams.push(contaminationPct);
        // Strictly less than 5% (5.0% does NOT meet target)
        meetsAiTarget = contaminationPct < 5;
        if (meetsAiTarget) aiMeetingTarget += 1;
      } else {
        manualMeasuredContams.push(contaminationPct);
      }
    }

    diversionRecords.push({
      batchId: row.id,
      pickupId: row.pickup_id,
      pickupSource: row.pickup_source,
      locationName: row.location_name,
      materialCategory: row.material_category,
      batchWeightKg: netWeightKg,
      divertedWeightKg,
      qualifiedDiverted,
      pendingRecoveryKg: qualifiedDiverted ? 0 : netWeightKg,
      inspectedWeightKg,
      contaminantWeightKg,
      isSampled: row.is_sampled,
      measured,
      contaminationPct,
      purityPct,
      assessmentSource: row.assessment_source,
      meetsAiTarget,
      recoveryDestination: row.recovery_destination,
      rejectionReason: row.rejection_reason,
      processorEnergyKwh: row.processor_energy_kwh !== null ? Number(row.processor_energy_kwh) : null,
      handoverId: row.handover_id,
      handoverStatus: row.handover_status,
      buyerName: row.buyer_name,
      senderName: row.sender_name,
      handoverAt: row.handover_at,
      sortedAt: row.sorted_at,
    });
  }

  const totalDivertedKg = round(plasticsKg + eWasteKg + organicsKg + otherKg, 3);
  const aiAvgContam =
    aiMeasuredContams.length > 0
      ? round(aiMeasuredContams.reduce((a, b) => a + b, 0) / aiMeasuredContams.length, 2)
      : null;
  const manualAvgContam =
    manualMeasuredContams.length > 0
      ? round(manualMeasuredContams.reduce((a, b) => a + b, 0) / manualMeasuredContams.length, 2)
      : null;

  // =========================================================================
  // KPI 2: LOGISTICS AND FLEET EFFICIENCY
  // =========================================================================
  const tripConds = ["tl.campus_id = $1"];
  const tripParams: unknown[] = [filters.campusId];

  tripParams.push(startDate);
  tripConds.push(`tl.started_at::date >= $${tripParams.length}::date`);
  tripParams.push(endDate);
  tripConds.push(`tl.started_at::date <= $${tripParams.length}::date`);

  if (filters.source) {
    tripParams.push(filters.source);
    tripConds.push(`tl.pickup_source = $${tripParams.length}`);
  }

  const tripsRes = await query<{
    id: string;
    pickup_id: string | null;
    collector_id: string;
    collector_name: string;
    route_name: string;
    pickup_source: string;
    distance_km: string;
    distance_source: string;
    fuel_litres: string;
    fuel_source: string;
    trip_outcome: "completed" | "missed_pickup" | "unnecessary_trip";
    unnecessary_reason: string | null;
    notes: string | null;
    is_simulated: boolean;
    started_at: string;
    completed_at: string | null;
  }>(
    `SELECT tl.*, u.full_name AS collector_name
     FROM trip_logs tl
     JOIN users u ON u.id = tl.collector_id
     WHERE ${tripConds.join(" AND ")}
     ORDER BY tl.started_at DESC`,
    tripParams
  );

  let totalDistanceKm = 0;
  let gpsDistanceKm = 0;
  let loggedFuelLitres = 0;
  let estimatedFuelLitres = 0;
  let completedTrips = 0;
  let missedPickups = 0;
  let unnecessaryTrips = 0;
  const reasonBreakdown: Record<string, number> = {
    duplicate_dispatch: 0,
    bin_not_needing_service: 0,
    coordination_repeat: 0,
  };

  const tripRecords = tripsRes.rows.map((t) => {
    const dist = Number(t.distance_km);
    const fuel = Number(t.fuel_litres);
    totalDistanceKm += dist;
    if (t.distance_source === "gps") gpsDistanceKm += dist;
    if (t.fuel_source === "logged") loggedFuelLitres += fuel;
    else if (t.fuel_source === "estimated") estimatedFuelLitres += fuel;

    if (t.trip_outcome === "completed") completedTrips += 1;
    else if (t.trip_outcome === "missed_pickup") missedPickups += 1;
    else if (t.trip_outcome === "unnecessary_trip") {
      unnecessaryTrips += 1;
      if (t.unnecessary_reason && t.unnecessary_reason in reasonBreakdown) {
        reasonBreakdown[t.unnecessary_reason] += 1;
      }
    }

    return {
      id: t.id,
      pickupId: t.pickup_id,
      collectorName: t.collector_name,
      routeName: t.route_name,
      pickupSource: t.pickup_source,
      distanceKm: dist,
      distanceSource: t.distance_source,
      fuelLitres: fuel,
      fuelSource: t.fuel_source,
      tripOutcome: t.trip_outcome,
      unnecessaryReason: t.unnecessary_reason,
      notes: t.notes,
      isSimulated: t.is_simulated,
      startedAt: t.started_at,
      completedAt: t.completed_at,
    };
  });

  const totalFuelLitres = round(loggedFuelLitres + estimatedFuelLitres, 3);

  const baselineRes = await query<{
    id: string;
    label: string;
    period_start: string;
    period_end: string;
    routes_covered: string;
    completed_pickups: number;
    missed_pickups: number;
    unnecessary_trips: number;
    total_distance_km: string;
    total_fuel_litres: string;
    is_comparable: boolean;
    comparability_notes: string | null;
    is_simulated: boolean;
  }>(
    filters.baselineId
      ? "SELECT * FROM logistics_baselines WHERE id = $1 AND campus_id = $2 LIMIT 1"
      : "SELECT * FROM logistics_baselines WHERE campus_id = $1 ORDER BY created_at DESC LIMIT 1",
    filters.baselineId ? [filters.baselineId, filters.campusId] : [filters.campusId]
  );

  const bRow = baselineRes.rows[0] ?? null;
  let unnecessaryReductionPct: number | null = null;
  let reductionUnavailableReason: string | null = null;

  if (!bRow) {
    reductionUnavailableReason = "No saved baseline found for this campus.";
  } else if (!bRow.is_comparable) {
    reductionUnavailableReason =
      bRow.comparability_notes || "Saved baseline is marked not comparable to current pilot routes.";
  } else if (bRow.unnecessary_trips <= 0) {
    reductionUnavailableReason = "Baseline unnecessary trips count is zero; percentage change is undefined.";
  } else {
    unnecessaryReductionPct = round(
      ((bRow.unnecessary_trips - unnecessaryTrips) / bRow.unnecessary_trips) * 100,
      2
    );
  }

  // =========================================================================
  // KPI 3: VERIFIED CIRCULAR ACTIVITY AND CARBON FOOTPRINT
  // =========================================================================
  const completedHandovers = diversionRecords.filter(
    (r) => r.qualifiedDiverted && r.handoverId !== null
  );

  const onboardedRes = await query<{
    collectors_onboarded: string;
    buyers_onboarded: string;
  }>(
    `SELECT
       (SELECT COUNT(DISTINCT user_id)::text FROM campus_memberships WHERE campus_id = $1 AND role = 'collector') AS collectors_onboarded,
       (SELECT COUNT(DISTINCT id)::text FROM buyer_profiles WHERE campus_id = $1 AND active = TRUE) AS buyers_onboarded`,
    [filters.campusId]
  );

  const activeActorsRes = await query<{
    active_collectors: string;
    active_buyers: string;
  }>(
    `SELECT
       (SELECT COUNT(DISTINCT ca.collector_id)::text
        FROM collector_assignments ca
        JOIN pickups p ON p.id = ca.pickup_id
        WHERE p.campus_id = $1
          AND p.status = 'collected'
          AND p.updated_at::date >= $2::date
          AND p.updated_at::date <= $3::date) AS active_collectors,
       (SELECT COUNT(DISTINCT h.buyer_id)::text
        FROM handovers h
        WHERE h.campus_id = $1
          AND h.status = 'completed'
          AND h.buyer_confirmed = TRUE
          AND h.operator_confirmed = TRUE
          AND h.handover_at::date >= $2::date
          AND h.handover_at::date <= $3::date) AS active_buyers`,
    [filters.campusId, startDate, endDate]
  );

  // Load documented emission factors
  const efRes = await query<{
    id: string;
    activity_type: string;
    material_or_fuel: string;
    factor_kg_co2e_per_unit: string;
    factor_unit: string;
    baseline_description: string;
    calculation_method: string;
    source: string;
    version: string;
  }>("SELECT * FROM emission_factors WHERE active = TRUE");

  const factorMap = new Map(efRes.rows.map((f) => [`${f.activity_type}:${f.material_or_fuel}`, f]));

  const calculatedAt = new Date().toISOString();
  const recoveryCalculations = [];
  let recoverySavedKgCo2e = 0;
  let recoveryMissingFactorCount = 0;

  for (const h of completedHandovers) {
    const ef = factorMap.get(`recovery:${h.materialCategory}`);
    if (!ef) {
      recoveryMissingFactorCount += 1;
      recoveryCalculations.push({
        component: "recovery" as const,
        entityId: h.handoverId!,
        batchId: h.batchId,
        materialOrFuel: h.materialCategory,
        activityValue: h.divertedWeightKg,
        activityUnit: "kg",
        baseline: "Unavailable",
        calculationMethod: "Unavailable",
        factorValue: null,
        factorUnit: null,
        source: null,
        version: null,
        emissionsSavedKgCo2e: null,
        status: "estimate_unavailable" as const,
        unavailableReason: `Estimate unavailable: no documented emission factor configured for '${h.materialCategory}'.`,
        calculatedAt,
      });
    } else {
      const factorVal = Number(ef.factor_kg_co2e_per_unit);
      const saved = round(h.divertedWeightKg * factorVal, 3);
      recoverySavedKgCo2e += saved;
      recoveryCalculations.push({
        component: "recovery" as const,
        entityId: h.handoverId!,
        batchId: h.batchId,
        materialOrFuel: h.materialCategory,
        activityValue: h.divertedWeightKg,
        activityUnit: "kg",
        baseline: ef.baseline_description,
        calculationMethod: ef.calculation_method,
        factorValue: factorVal,
        factorUnit: ef.factor_unit,
        source: ef.source,
        version: ef.version,
        emissionsSavedKgCo2e: saved,
        status: "calculated" as const,
        unavailableReason: null,
        calculatedAt,
      });
    }
  }

  // Fleet emissions component (compares baseline fuel vs pilot fuel; negative = emissions increase!)
  const petrolFactor = factorMap.get("fleet_fuel:petrol");
  let fleetSavedKgCo2e: number | null = null;
  let fleetCalculation;

  if (!bRow || !bRow.is_comparable || !petrolFactor) {
    fleetCalculation = {
      component: "fleet" as const,
      entityId: bRow?.id ?? "fleet-summary",
      batchId: null,
      materialOrFuel: "petrol",
      activityValue: totalFuelLitres,
      activityUnit: "litres",
      baseline: bRow ? `${Number(bRow.total_fuel_litres).toFixed(2)} L (${bRow.label})` : "Missing baseline",
      calculationMethod: "(baseline_fuel_litres - pilot_fuel_litres) * factor",
      factorValue: petrolFactor ? Number(petrolFactor.factor_kg_co2e_per_unit) : null,
      factorUnit: petrolFactor?.factor_unit ?? null,
      source: petrolFactor?.source ?? null,
      version: petrolFactor?.version ?? null,
      emissionsSavedKgCo2e: null,
      status: "estimate_unavailable" as const,
      unavailableReason: !petrolFactor
        ? "Estimate unavailable: missing fleet fuel emission factor."
        : "Estimate unavailable: missing comparable fleet fuel baseline.",
      calculatedAt,
    };
  } else {
    const baselineFuel = Number(bRow.total_fuel_litres);
    const fuelDeltaLitres = round(baselineFuel - totalFuelLitres, 3);
    const factorVal = Number(petrolFactor.factor_kg_co2e_per_unit);
    fleetSavedKgCo2e = round(fuelDeltaLitres * factorVal, 3);
    fleetCalculation = {
      component: "fleet" as const,
      entityId: bRow.id,
      batchId: null,
      materialOrFuel: "petrol",
      activityValue: fuelDeltaLitres,
      activityUnit: "litres saved (negative = increase)",
      baseline: `${baselineFuel.toFixed(2)} L (${bRow.label}) vs ${totalFuelLitres.toFixed(2)} L pilot`,
      calculationMethod: petrolFactor.calculation_method,
      factorValue: factorVal,
      factorUnit: petrolFactor.factor_unit,
      source: petrolFactor.source,
      version: petrolFactor.version,
      emissionsSavedKgCo2e: fleetSavedKgCo2e,
      status: "calculated" as const,
      unavailableReason: null,
      calculatedAt,
    };
  }

  recoverySavedKgCo2e = round(recoverySavedKgCo2e, 3);
  const totalSavedKgCo2e =
    fleetSavedKgCo2e !== null ? round(recoverySavedKgCo2e + fleetSavedKgCo2e, 3) : recoverySavedKgCo2e;

  return {
    meta: {
      campusId: filters.campusId,
      campusName,
      reportingPeriod: { startDate, endDate },
      filters: {
        material: filters.material || "all",
        source: filters.source || "all",
      },
      dataMode: "Hybrid (Live DB Workflow + Simulated Pilot Baseline & Trip Logs)",
      generatedAt: calculatedAt,
    },
    kpi1MaterialDiversion: {
      verifiedDiverted: {
        plasticsKg: round(plasticsKg, 3),
        plasticsTonnes: round(plasticsKg / 1000, 4),
        eWasteKg: round(eWasteKg, 3),
        eWasteTonnes: round(eWasteKg / 1000, 4),
        organicsKg: round(organicsKg, 3),
        organicsTonnes: round(organicsKg / 1000, 4),
        otherKg: round(otherKg, 3),
        totalKg: totalDivertedKg,
        totalTonnes: round(totalDivertedKg / 1000, 4),
      },
      pendingRecoveryKg: round(pendingRecoveryKg, 3),
      organicsSummary: {
        acceptedOrganicsKg: round(organicsKg, 3),
        acceptedOrganicsTonnes: round(organicsKg / 1000, 4),
        rejectedOrResortingKg: round(organicsRejectedKg, 3),
        rejectedOrResortingCount: organicsRejectedCount,
        completedProcessorHandovers: organicsCompletedHandovers,
        avgMeasuredContaminationPct:
          organicsMeasuredContams.length > 0
            ? round(
                organicsMeasuredContams.reduce((a, b) => a + b, 0) /
                  organicsMeasuredContams.length,
                2
              )
            : null,
        processorReportedEnergyKwh:
          processorEnergyReportedCount > 0 ? round(processorReportedEnergyKwh, 2) : null,
      },
      purityComparison: {
        aiTargetLabel: "< 5% contamination (5.0% does not meet target)",
        aiAssisted: {
          measuredCount: aiMeasuredContams.length,
          meetingTargetCount: aiMeetingTarget,
          avgContaminationPct: aiAvgContam,
          avgPurityPct: aiAvgContam !== null ? round(100 - aiAvgContam, 2) : null,
        },
        manualSorted: {
          measuredCount: manualMeasuredContams.length,
          avgContaminationPct: manualAvgContam,
          avgPurityPct: manualAvgContam !== null ? round(100 - manualAvgContam, 2) : null,
        },
      },
      records: diversionRecords,
    },
    kpi2LogisticsEfficiency: {
      targetLabel: "20–25% fewer unnecessary trips",
      pilot: {
        totalDistanceKm: round(totalDistanceKm, 2),
        gpsDistanceKm: round(gpsDistanceKm, 2),
        loggedFuelLitres: round(loggedFuelLitres, 3),
        estimatedFuelLitres: round(estimatedFuelLitres, 3),
        totalFuelLitres,
        completedPickups: completedTrips,
        missedPickups,
        unnecessaryTrips,
        reasonBreakdown,
        distancePerCompletedPickupKm:
          completedTrips > 0 ? round(totalDistanceKm / completedTrips, 2) : null,
        fuelPerCompletedPickupLitres:
          completedTrips > 0 ? round(totalFuelLitres / completedTrips, 3) : null,
      },
      baseline: bRow
        ? {
            id: bRow.id,
            label: bRow.label,
            periodStart: bRow.period_start,
            periodEnd: bRow.period_end,
            routesCovered: bRow.routes_covered,
            completedPickups: bRow.completed_pickups,
            missedPickups: bRow.missed_pickups,
            unnecessaryTrips: bRow.unnecessary_trips,
            totalDistanceKm: Number(bRow.total_distance_km),
            totalFuelLitres: Number(bRow.total_fuel_litres),
            isComparable: bRow.is_comparable,
            comparabilityNotes: bRow.comparability_notes,
            isSimulated: bRow.is_simulated,
          }
        : null,
      unnecessaryTripsReductionPct: unnecessaryReductionPct,
      reductionUnavailableReason,
      records: tripRecords,
    },
    kpi3CircularCarbon: {
      completedDigitalHandoversCount: completedHandovers.length,
      completedHandovers: completedHandovers.map((h) => ({
        handoverId: h.handoverId!,
        batchId: h.batchId,
        materialCategory: h.materialCategory,
        senderName: h.senderName || "Campus Operator",
        buyerName: h.buyerName || "Verified Buyer",
        finalWeightKg: h.divertedWeightKg,
        recoveryDestination: h.recoveryDestination,
        handoverAt: h.handoverAt,
      })),
      participants: {
        collectorsOnboarded: Number(onboardedRes.rows[0]?.collectors_onboarded ?? 0),
        collectorsActive: Number(activeActorsRes.rows[0]?.active_collectors ?? 0),
        buyersOnboarded: Number(onboardedRes.rows[0]?.buyers_onboarded ?? 0),
        buyersActive: Number(activeActorsRes.rows[0]?.active_buyers ?? 0),
      },
      emissions: {
        recoverySavedKgCo2e,
        recoverySavedTonnesCo2e: round(recoverySavedKgCo2e / 1000, 4),
        recoveryMissingFactorCount,
        fleetSavedKgCo2e,
        fleetSavedTonnesCo2e: fleetSavedKgCo2e !== null ? round(fleetSavedKgCo2e / 1000, 4) : null,
        totalSavedKgCo2e,
        totalSavedTonnesCo2e: round(totalSavedKgCo2e / 1000, 4),
        calculations: [...recoveryCalculations, fleetCalculation],
      },
    },
  };
}

export function toCsv(headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  const escapeCell = (val: string | number | boolean | null | undefined): string => {
    if (val === null || val === undefined) return "";
    const str = String(val);
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [headers.map(escapeCell).join(","), ...rows.map((r) => r.map(escapeCell).join(","))].join("\r\n");
}
