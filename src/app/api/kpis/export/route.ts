import { NextResponse } from "next/server";
import { apiError, requireRole } from "@/lib/auth";
import { computeImpactKpis, toCsv } from "@/lib/kpi-engine";

export async function GET(request: Request) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const section = url.searchParams.get("section") || "diversion";
  const startDate = url.searchParams.get("startDate");
  const endDate = url.searchParams.get("endDate");
  const material = url.searchParams.get("material");
  const sourceParam = url.searchParams.get("source");
  const source =
    sourceParam === "manual" || sourceParam === "smart_bin" ? sourceParam : null;

  const kpis = await computeImpactKpis({
    campusId: auth.user.campusId,
    startDate,
    endDate,
    material,
    source,
  });

  let csv = "";
  let filename = `scrap-link-${section}-${kpis.meta.reportingPeriod.endDate}.csv`;

  if (section === "diversion") {
    csv = toCsv(
      [
        "Batch ID",
        "Pickup ID",
        "Pickup Source",
        "Location",
        "Material",
        "Batch Weight (kg)",
        "Verified Diverted (kg)",
        "Inspected Weight (kg)",
        "Contaminant Weight (kg)",
        "Sampled",
        "Contamination (%)",
        "Purity (%)",
        "Assessment Source",
        "Meets <5% AI Target",
        "Recovery Destination",
        "Handover ID",
        "Buyer",
        "Handover At (UTC)",
      ],
      kpis.kpi1MaterialDiversion.records.map((r) => [
        r.batchId,
        r.pickupId,
        r.pickupSource,
        r.locationName,
        r.materialCategory,
        r.batchWeightKg,
        r.divertedWeightKg,
        r.inspectedWeightKg ?? "Not measured",
        r.contaminantWeightKg ?? "Not measured",
        r.isSampled ? "Sampled" : "Full",
        r.measured ? r.contaminationPct : "Not measured",
        r.measured ? r.purityPct : "Not measured",
        r.assessmentSource,
        r.meetsAiTarget === null ? "N/A" : r.meetsAiTarget ? "Yes" : "No",
        r.recoveryDestination,
        r.handoverId ?? "",
        r.buyerName ?? "",
        r.handoverAt ?? "",
      ])
    );
  } else if (section === "logistics") {
    csv = toCsv(
      [
        "Trip ID",
        "Pickup ID",
        "Collector",
        "Route",
        "Source",
        "Distance (km)",
        "Distance Source",
        "Fuel (L)",
        "Fuel Source",
        "Outcome",
        "Unnecessary Reason",
        "Simulated",
        "Started At (UTC)",
        "Notes",
      ],
      kpis.kpi2LogisticsEfficiency.records.map((t) => [
        t.id,
        t.pickupId ?? "",
        t.collectorName,
        t.routeName,
        t.pickupSource,
        t.distanceKm,
        t.distanceSource,
        t.fuelLitres,
        t.fuelSource,
        t.tripOutcome,
        t.unnecessaryReason ?? "",
        t.isSimulated ? "Simulated" : "Live",
        t.startedAt,
        t.notes ?? "",
      ])
    );
  } else if (section === "circular") {
    csv = toCsv(
      [
        "Component",
        "Entity ID",
        "Batch ID",
        "Material / Fuel",
        "Activity Value",
        "Activity Unit",
        "Baseline",
        "Method",
        "Factor",
        "Factor Unit",
        "Source",
        "Version",
        "Emissions Saved (kg CO2e)",
        "Status",
        "Notes",
        "Calculated At (UTC)",
      ],
      kpis.kpi3CircularCarbon.emissions.calculations.map((c) => [
        c.component,
        c.entityId,
        c.batchId ?? "",
        c.materialOrFuel,
        c.activityValue,
        c.activityUnit,
        c.baseline,
        c.calculationMethod,
        c.factorValue ?? "",
        c.factorUnit ?? "",
        c.source ?? "",
        c.version ?? "",
        c.emissionsSavedKgCo2e ?? "Estimate unavailable",
        c.status,
        c.unavailableReason ?? "",
        c.calculatedAt,
      ])
    );
  } else {
    return apiError(400, "VALIDATION_ERROR", "Unknown export section. Use diversion, logistics, or circular.");
  }

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
