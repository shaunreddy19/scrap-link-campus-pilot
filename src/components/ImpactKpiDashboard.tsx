"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  Download,
  Leaf,
  Recycle,
  RefreshCw,
  Truck,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatIST, formatKg } from "@/lib/contracts";
import { SimulatedBadge, StatusBadge } from "./StatusBadge";

interface ImpactKpiPayload {
  meta: {
    campusId: string;
    campusName: string;
    reportingPeriod: { startDate: string; endDate: string };
    filters: { material: string; source: string };
    dataMode: string;
    generatedAt: string;
  };
  kpi1MaterialDiversion: {
    verifiedDiverted: {
      plasticsKg: number;
      plasticsTonnes: number;
      eWasteKg: number;
      eWasteTonnes: number;
      organicsKg: number;
      organicsTonnes: number;
      otherKg: number;
      totalKg: number;
      totalTonnes: number;
    };
    pendingRecoveryKg: number;
    organicsSummary?: {
      acceptedOrganicsKg: number;
      acceptedOrganicsTonnes: number;
      rejectedOrResortingKg: number;
      rejectedOrResortingCount: number;
      completedProcessorHandovers: number;
      avgMeasuredContaminationPct: number | null;
      processorReportedEnergyKwh: number | null;
    };
    purityComparison: {
      aiTargetLabel: string;
      aiAssisted: {
        measuredCount: number;
        meetingTargetCount: number;
        avgContaminationPct: number | null;
        avgPurityPct: number | null;
      };
      manualSorted: {
        measuredCount: number;
        avgContaminationPct: number | null;
        avgPurityPct: number | null;
      };
    };
    records: Array<{
      batchId: string;
      pickupId: string;
      pickupSource: string;
      locationName: string;
      materialCategory: string;
      batchWeightKg: number;
      divertedWeightKg: number;
      qualifiedDiverted: boolean;
      pendingRecoveryKg: number;
      inspectedWeightKg: number | null;
      contaminantWeightKg: number | null;
      isSampled: boolean;
      measured: boolean;
      contaminationPct: number | null;
      purityPct: number | null;
      assessmentSource: "ai_assisted" | "manual";
      meetsAiTarget: boolean | null;
      recoveryDestination: string;
      handoverId: string | null;
      handoverStatus: string | null;
      buyerName: string | null;
      handoverAt: string | null;
    }>;
  };
  kpi2LogisticsEfficiency: {
    targetLabel: string;
    pilot: {
      totalDistanceKm: number;
      gpsDistanceKm: number;
      loggedFuelLitres: number;
      estimatedFuelLitres: number;
      totalFuelLitres: number;
      completedPickups: number;
      missedPickups: number;
      unnecessaryTrips: number;
      reasonBreakdown: Record<string, number>;
      distancePerCompletedPickupKm: number | null;
      fuelPerCompletedPickupLitres: number | null;
    };
    baseline: {
      id: string;
      label: string;
      periodStart: string;
      periodEnd: string;
      routesCovered: string;
      completedPickups: number;
      missedPickups: number;
      unnecessaryTrips: number;
      totalDistanceKm: number;
      totalFuelLitres: number;
      isComparable: boolean;
      comparabilityNotes: string | null;
      isSimulated: boolean;
    } | null;
    unnecessaryTripsReductionPct: number | null;
    reductionUnavailableReason: string | null;
    records: Array<{
      id: string;
      pickupId: string | null;
      collectorName: string;
      routeName: string;
      pickupSource: string;
      distanceKm: number;
      distanceSource: string;
      fuelLitres: number;
      fuelSource: string;
      tripOutcome: string;
      unnecessaryReason: string | null;
      notes: string | null;
      isSimulated: boolean;
      startedAt: string;
    }>;
  };
  kpi3CircularCarbon: {
    completedDigitalHandoversCount: number;
    completedHandovers: Array<{
      handoverId: string;
      batchId: string;
      materialCategory: string;
      senderName: string;
      buyerName: string;
      finalWeightKg: number;
      recoveryDestination: string;
      handoverAt: string | null;
    }>;
    participants: {
      collectorsOnboarded: number;
      collectorsActive: number;
      buyersOnboarded: number;
      buyersActive: number;
    };
    emissions: {
      recoverySavedKgCo2e: number;
      recoverySavedTonnesCo2e: number;
      recoveryMissingFactorCount: number;
      fleetSavedKgCo2e: number | null;
      fleetSavedTonnesCo2e: number | null;
      totalSavedKgCo2e: number;
      totalSavedTonnesCo2e: number;
      calculations: Array<{
        component: "recovery" | "fleet";
        entityId: string;
        batchId: string | null;
        materialOrFuel: string;
        activityValue: number;
        activityUnit: string;
        baseline: string;
        calculationMethod: string;
        factorValue: number | null;
        factorUnit: string | null;
        source: string | null;
        version: string | null;
        emissionsSavedKgCo2e: number | null;
        status: "calculated" | "estimate_unavailable";
        unavailableReason: string | null;
        calculatedAt: string;
      }>;
    };
  };
}

export function ImpactKpiDashboard() {
  const defaultEnd = new Date().toISOString().slice(0, 10);
  const defaultStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const [startDate, setStartDate] = useState(defaultStart);
  const [endDate, setEndDate] = useState(defaultEnd);
  const [material, setMaterial] = useState("all");
  const [source, setSource] = useState("all");

  const [data, setData] = useState<ImpactKpiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [openDrill, setOpenDrill] = useState<{
    diversion: boolean;
    logistics: boolean;
    circular: boolean;
  }>({ diversion: false, logistics: false, circular: false });

  const buildQuery = useCallback(() => {
    const qs = new URLSearchParams();
    if (startDate) qs.set("startDate", startDate);
    if (endDate) qs.set("endDate", endDate);
    if (material !== "all") qs.set("material", material);
    if (source !== "all") qs.set("source", source);
    return qs.toString();
  }, [startDate, endDate, material, source]);

  const loadKpis = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await apiFetch<ImpactKpiPayload>(`/api/kpis/impact?${buildQuery()}`);
    if (!res.ok || !res.data) {
      setError(res.error || "Could not load Impact & Operations KPIs. Retry.");
    } else {
      setData(res.data);
    }
    setLoading(false);
  }, [buildQuery]);

  useEffect(() => {
    loadKpis();
  }, [loadKpis]);

  const exportUrl = (section: "diversion" | "logistics" | "circular") =>
    `/api/kpis/export?section=${section}&${buildQuery()}`;

  return (
    <div className="space-y-6">
      {/* Header & Filter Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-emerald-800" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Impact &amp; Operations — Auditable KPI Dashboard
              </h2>
              <p className="text-xs text-slate-600">
                Click any KPI section to inspect underlying source records or export to CSV.
              </p>
            </div>
          </div>
          <SimulatedBadge label={data?.meta.dataMode || "Live + Simulated Pilot Data"} />
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="kpi-start" className="block text-xs font-bold text-slate-600">From Date</label>
            <input
              id="kpi-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label htmlFor="kpi-end" className="block text-xs font-bold text-slate-600">To Date</label>
            <input
              id="kpi-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label htmlFor="kpi-mat" className="block text-xs font-bold text-slate-600">Material</label>
            <select
              id="kpi-mat"
              value={material}
              onChange={(e) => setMaterial(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">All Materials</option>
              <option value="PET">Plastics (PET)</option>
              <option value="electronics">E-Waste (Electronics)</option>
              <option value="organic">Organics</option>
              <option value="cardboard">Cardboard</option>
              <option value="metal">Metal</option>
              <option value="glass">Glass</option>
              <option value="mixed">Mixed</option>
            </select>
          </div>
          <div>
            <label htmlFor="kpi-src" className="block text-xs font-bold text-slate-600">Pickup Source</label>
            <select
              id="kpi-src"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">All Sources</option>
              <option value="smart_bin">Smart Bin (Auto)</option>
              <option value="manual">Manual Request</option>
            </select>
          </div>
          <button
            type="button"
            onClick={loadKpis}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-900"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh KPIs
          </button>
        </div>

        {data && (
          <p className="text-[11px] text-slate-500">
            Reporting Period: <strong>{data.meta.reportingPeriod.startDate}</strong> to{" "}
            <strong>{data.meta.reportingPeriod.endDate}</strong> · Campus:{" "}
            <strong>{data.meta.campusName}</strong> · Updated: {formatIST(data.meta.generatedAt)}
          </p>
        )}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Computing auditable KPIs…
        </div>
      ) : error || !data ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center text-sm font-semibold text-rose-900">
          {error || "Could not load KPIs."}
        </div>
      ) : (
        <>
          {/* =============================================================== */}
          {/* KPI 1 — MATERIAL DIVERSION AND PURITY RATE                      */}
          {/* =============================================================== */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Recycle className="h-5 w-5 text-emerald-800" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    KPI 1 — Material Diversion &amp; Purity Rate
                  </h3>
                  <p className="text-xs text-slate-600">
                    Verified diverted weight counts completed dual-confirmed handovers to eligible recovery destinations only. Target: <strong>{data.kpi1MaterialDiversion.purityComparison.aiTargetLabel}</strong>.
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <a
                  href={exportUrl("diversion")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> Export CSV
                </a>
                <button
                  type="button"
                  onClick={() => setOpenDrill((d) => ({ ...d, diversion: !d.diversion }))}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-300 px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
                >
                  {openDrill.diversion ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  Underlying Records ({data.kpi1MaterialDiversion.records.length})
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3.5">
                <p className="text-[11px] font-bold uppercase text-emerald-900">Total Verified Diverted</p>
                <p className="mt-1 text-xl font-extrabold text-emerald-950">
                  {data.kpi1MaterialDiversion.verifiedDiverted.totalKg.toFixed(1)} kg
                </p>
                <p className="text-xs text-slate-600">
                  {data.kpi1MaterialDiversion.verifiedDiverted.totalTonnes.toFixed(4)} tonnes
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-bold uppercase text-slate-600">Plastics (PET)</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {data.kpi1MaterialDiversion.verifiedDiverted.plasticsKg.toFixed(1)} kg
                </p>
                <p className="text-xs text-slate-500">
                  {data.kpi1MaterialDiversion.verifiedDiverted.plasticsTonnes.toFixed(4)} t
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-bold uppercase text-slate-600">E-Waste</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {data.kpi1MaterialDiversion.verifiedDiverted.eWasteKg.toFixed(1)} kg
                </p>
                <p className="text-xs text-slate-500">
                  {data.kpi1MaterialDiversion.verifiedDiverted.eWasteTonnes.toFixed(4)} t
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-bold uppercase text-slate-600">Organics</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {data.kpi1MaterialDiversion.verifiedDiverted.organicsKg.toFixed(1)} kg
                </p>
                <p className="text-xs text-slate-500">
                  {data.kpi1MaterialDiversion.verifiedDiverted.organicsTonnes.toFixed(4)} t
                </p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5">
                <p className="text-[11px] font-bold uppercase text-amber-900">Pending Recovery</p>
                <p className="mt-1 text-lg font-bold text-amber-950">
                  {data.kpi1MaterialDiversion.pendingRecoveryKg.toFixed(1)} kg
                </p>
                <p className="text-[11px] text-amber-800">Not yet handed over</p>
              </div>
            </div>

            {/* Organics & Bioenergy Processor Summary */}
            {data.kpi1MaterialDiversion.organicsSummary && (
              <div className="rounded-lg border border-teal-200 bg-[#f0fdfa] p-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-teal-950">
                    Organics &amp; Bioenergy Impact (Pending &amp; Rejected Excluded from Verified Diversion)
                  </p>
                  <p className="mt-0.5 text-slate-700">
                    Accepted Organics: <strong>{data.kpi1MaterialDiversion.organicsSummary.acceptedOrganicsKg.toFixed(1)} kg</strong> ({data.kpi1MaterialDiversion.organicsSummary.acceptedOrganicsTonnes.toFixed(4)} t) ·
                    Completed Processor Handovers: <strong>{data.kpi1MaterialDiversion.organicsSummary.completedProcessorHandovers}</strong> ·
                    Measured Contamination: <strong>
                      {data.kpi1MaterialDiversion.organicsSummary.avgMeasuredContaminationPct !== null
                        ? `${data.kpi1MaterialDiversion.organicsSummary.avgMeasuredContaminationPct}%`
                        : "Not measured"}
                    </strong> ·
                    Rejected/Re-sorting: <strong>{data.kpi1MaterialDiversion.organicsSummary.rejectedOrResortingKg.toFixed(1)} kg</strong>
                  </p>
                </div>
                <div className="rounded-md border border-teal-300 bg-white px-3 py-1.5 text-right">
                  <span className="block text-[10px] font-bold uppercase text-slate-500">
                    Energy Output (Processor-Reported)
                  </span>
                  <strong className="text-teal-900">
                    {data.kpi1MaterialDiversion.organicsSummary.processorReportedEnergyKwh !== null
                      ? `${data.kpi1MaterialDiversion.organicsSummary.processorReportedEnergyKwh} kWh`
                      : "Unavailable"}
                  </strong>
                </div>
              </div>
            )}

            {/* AI vs Manual Purity Comparison */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-violet-200 bg-violet-50/40 p-3.5 text-xs">
                <p className="font-bold text-violet-950">AI-Assisted Batches (Target: &lt; 5% contamination)</p>
                <p className="mt-1 text-slate-700">
                  Measured batches: <strong>{data.kpi1MaterialDiversion.purityComparison.aiAssisted.measuredCount}</strong> ·
                  Meeting &lt; 5% target: <strong>{data.kpi1MaterialDiversion.purityComparison.aiAssisted.meetingTargetCount}</strong> ·
                  Avg Contamination:{" "}
                  <strong>
                    {data.kpi1MaterialDiversion.purityComparison.aiAssisted.avgContaminationPct !== null
                      ? `${data.kpi1MaterialDiversion.purityComparison.aiAssisted.avgContaminationPct}%`
                      : "Not measured"}
                  </strong>{" "}
                  · Avg Purity:{" "}
                  <strong>
                    {data.kpi1MaterialDiversion.purityComparison.aiAssisted.avgPurityPct !== null
                      ? `${data.kpi1MaterialDiversion.purityComparison.aiAssisted.avgPurityPct}%`
                      : "Not measured"}
                  </strong>
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <p className="font-bold text-slate-800">Manually Sorted Batches</p>
                <p className="mt-1 text-slate-700">
                  Measured batches: <strong>{data.kpi1MaterialDiversion.purityComparison.manualSorted.measuredCount}</strong> ·
                  Avg Contamination:{" "}
                  <strong>
                    {data.kpi1MaterialDiversion.purityComparison.manualSorted.avgContaminationPct !== null
                      ? `${data.kpi1MaterialDiversion.purityComparison.manualSorted.avgContaminationPct}%`
                      : "Not measured"}
                  </strong>{" "}
                  · Avg Purity:{" "}
                  <strong>
                    {data.kpi1MaterialDiversion.purityComparison.manualSorted.avgPurityPct !== null
                      ? `${data.kpi1MaterialDiversion.purityComparison.manualSorted.avgPurityPct}%`
                      : "Not measured"}
                  </strong>
                </p>
              </div>
            </div>

            {/* Drill-down table */}
            {openDrill.diversion && (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-left font-bold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Batch &amp; Pickup</th>
                      <th className="px-3 py-2">Material &amp; Route</th>
                      <th className="px-3 py-2">Inspected / Contam</th>
                      <th className="px-3 py-2">Purity / Contam %</th>
                      <th className="px-3 py-2">Method</th>
                      <th className="px-3 py-2">Diversion &amp; Handover</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.kpi1MaterialDiversion.records.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-4 text-center text-slate-500">
                          No batches in this reporting period.
                        </td>
                      </tr>
                    ) : (
                      data.kpi1MaterialDiversion.records.map((r) => (
                        <tr key={r.batchId}>
                          <td className="px-3 py-2">
                            <span className="font-mono font-bold text-slate-900">{r.batchId}</span>
                            <div>
                              <Link href={`/requester/pickups/${r.pickupId}`} className="text-emerald-800 hover:underline">
                                Pickup {r.pickupId}
                              </Link>{" "}
                              ({r.pickupSource === "smart_bin" ? "Smart Bin" : "Manual"})
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <strong>{r.materialCategory}</strong> ({formatKg(r.batchWeightKg)})
                            <div className="text-slate-500">Route: {r.recoveryDestination}</div>
                          </td>
                          <td className="px-3 py-2">
                            {r.measured ? (
                              <>
                                {formatKg(r.inspectedWeightKg)} / {formatKg(r.contaminantWeightKg)}
                                {r.isSampled && (
                                  <span className="ml-1 rounded bg-amber-100 px-1 py-0.5 text-[10px] font-bold text-amber-900">
                                    Sampled
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="text-slate-500">Not measured</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {r.measured ? (
                              <>
                                <strong className="text-emerald-900">{r.purityPct}% purity</strong> · {r.contaminationPct}% contam
                                {r.meetsAiTarget !== null && (
                                  <div className={r.meetsAiTarget ? "text-emerald-700 font-semibold" : "text-rose-700 font-semibold"}>
                                    {r.meetsAiTarget ? "Meets <5% AI target" : "Above/at 5% AI target"}
                                  </div>
                                )}
                              </>
                            ) : (
                              <span className="text-slate-500">Not measured</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {r.assessmentSource === "ai_assisted" ? "AI-assisted" : "Manual"}
                          </td>
                          <td className="px-3 py-2">
                            {r.qualifiedDiverted ? (
                              <div>
                                <strong className="text-emerald-800">Verified: {formatKg(r.divertedWeightKg)}</strong>
                                {r.handoverId && (
                                  <div>
                                    <Link href={`/handovers/${r.handoverId}`} className="text-emerald-800 hover:underline">
                                      Handover {r.handoverId} ({r.buyerName})
                                    </Link>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-amber-800">Pending recovery ({formatKg(r.pendingRecoveryKg)})</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* =============================================================== */}
          {/* KPI 2 — LOGISTICS AND FLEET EFFICIENCY                          */}
          {/* =============================================================== */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Truck className="h-5 w-5 text-sky-800" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    KPI 2 — Logistics &amp; Fleet Efficiency
                  </h3>
                  <p className="text-xs text-slate-600">
                    Pilot Target: <strong>{data.kpi2LogisticsEfficiency.targetLabel}</strong> vs comparable baseline. Logged and estimated fuel are kept separate.
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <a
                  href={exportUrl("logistics")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> Export CSV
                </a>
                <button
                  type="button"
                  onClick={() => setOpenDrill((d) => ({ ...d, logistics: !d.logistics }))}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-50 border border-sky-300 px-3 py-1.5 text-xs font-bold text-sky-900 hover:bg-sky-100"
                >
                  {openDrill.logistics ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  Trip Logs ({data.kpi2LogisticsEfficiency.records.length})
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3.5">
                <p className="text-[11px] font-bold uppercase text-sky-900">Unnecessary Trips Change</p>
                <p className="mt-1 text-xl font-extrabold text-sky-950">
                  {data.kpi2LogisticsEfficiency.unnecessaryTripsReductionPct !== null
                    ? `${data.kpi2LogisticsEfficiency.unnecessaryTripsReductionPct}% reduction`
                    : "Unavailable"}
                </p>
                <p className="text-xs text-slate-600">
                  Pilot: <strong>{data.kpi2LogisticsEfficiency.pilot.unnecessaryTrips}</strong> vs Baseline:{" "}
                  <strong>{data.kpi2LogisticsEfficiency.baseline?.unnecessaryTrips ?? "—"}</strong>
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-bold uppercase text-slate-600">Total GPS Distance</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {data.kpi2LogisticsEfficiency.pilot.totalDistanceKm.toFixed(1)} km
                </p>
                <p className="text-xs text-slate-500">
                  {data.kpi2LogisticsEfficiency.pilot.distancePerCompletedPickupKm !== null
                    ? `${data.kpi2LogisticsEfficiency.pilot.distancePerCompletedPickupKm} km / completed`
                    : "—"}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-bold uppercase text-slate-600">Fuel (Logged vs Est.)</p>
                <p className="mt-1 text-sm font-bold text-slate-900">
                  Logged: {data.kpi2LogisticsEfficiency.pilot.loggedFuelLitres.toFixed(2)} L
                </p>
                <p className="text-xs text-amber-800">
                  Estimated: {data.kpi2LogisticsEfficiency.pilot.estimatedFuelLitres.toFixed(2)} L
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-bold uppercase text-slate-600">Completed Pickups</p>
                <p className="mt-1 text-lg font-bold text-emerald-900">
                  {data.kpi2LogisticsEfficiency.pilot.completedPickups}
                </p>
                <p className="text-xs text-slate-500">
                  {data.kpi2LogisticsEfficiency.pilot.fuelPerCompletedPickupLitres !== null
                    ? `${data.kpi2LogisticsEfficiency.pilot.fuelPerCompletedPickupLitres} L / pickup`
                    : "—"}
                </p>
              </div>

              <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3.5">
                <p className="text-[11px] font-bold uppercase text-rose-900">Missed Pickups</p>
                <p className="mt-1 text-lg font-bold text-rose-950">
                  {data.kpi2LogisticsEfficiency.pilot.missedPickups}
                </p>
                <p className="text-[11px] text-rose-800">Tracked separately</p>
              </div>
            </div>

            {data.kpi2LogisticsEfficiency.baseline && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>Baseline: {data.kpi2LogisticsEfficiency.baseline.label}</strong>
                  {data.kpi2LogisticsEfficiency.baseline.isSimulated && (
                    <SimulatedBadge label="Simulated Baseline" />
                  )}
                </div>
                <p>
                  Period: {data.kpi2LogisticsEfficiency.baseline.periodStart} to{" "}
                  {data.kpi2LogisticsEfficiency.baseline.periodEnd} · Routes:{" "}
                  {data.kpi2LogisticsEfficiency.baseline.routesCovered}
                </p>
                <p>
                  Baseline counts: {data.kpi2LogisticsEfficiency.baseline.completedPickups} completed ·{" "}
                  {data.kpi2LogisticsEfficiency.baseline.missedPickups} missed ·{" "}
                  {data.kpi2LogisticsEfficiency.baseline.unnecessaryTrips} unnecessary ·{" "}
                  {data.kpi2LogisticsEfficiency.baseline.totalDistanceKm} km ·{" "}
                  {data.kpi2LogisticsEfficiency.baseline.totalFuelLitres} L fuel
                </p>
                {data.kpi2LogisticsEfficiency.reductionUnavailableReason && (
                  <p className="font-semibold text-amber-900">
                    Note: {data.kpi2LogisticsEfficiency.reductionUnavailableReason}
                  </p>
                )}
              </div>
            )}

            {openDrill.logistics && (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-left font-bold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Trip &amp; Collector</th>
                      <th className="px-3 py-2">Route &amp; Source</th>
                      <th className="px-3 py-2">Distance</th>
                      <th className="px-3 py-2">Fuel</th>
                      <th className="px-3 py-2">Outcome &amp; Reason</th>
                      <th className="px-3 py-2">Date (IST)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.kpi2LogisticsEfficiency.records.map((t) => (
                      <tr key={t.id}>
                        <td className="px-3 py-2">
                          <span className="font-mono font-bold">{t.id}</span>
                          <div className="text-slate-600">{t.collectorName}</div>
                        </td>
                        <td className="px-3 py-2">
                          {t.routeName}
                          <div>
                            <StatusBadge status={t.pickupSource} />
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          {t.distanceKm} km ({t.distanceSource})
                        </td>
                        <td className="px-3 py-2">
                          {t.fuelLitres} L{" "}
                          <span className={t.fuelSource === "estimated" ? "text-amber-800 font-semibold" : "text-slate-500"}>
                            ({t.fuelSource})
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <strong>{t.tripOutcome.replace(/_/g, " ")}</strong>
                          {t.unnecessaryReason && (
                            <div className="text-rose-800">Reason: {t.unnecessaryReason.replace(/_/g, " ")}</div>
                          )}
                          {t.notes && <div className="text-slate-500">{t.notes}</div>}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{formatIST(t.startedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* =============================================================== */}
          {/* KPI 3 — VERIFIED CIRCULAR ACTIVITY AND CARBON FOOTPRINT         */}
          {/* =============================================================== */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Leaf className="h-5 w-5 text-emerald-700" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    KPI 3 — Verified Circular Activity &amp; Carbon Footprint
                  </h3>
                  <p className="text-xs text-slate-600">
                    Counts dual-confirmed digital handovers, active vs onboarded participants, and auditable recovery + fleet CO₂e estimates.
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <a
                  href={exportUrl("circular")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> Export CSV
                </a>
                <button
                  type="button"
                  onClick={() => setOpenDrill((d) => ({ ...d, circular: !d.circular }))}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-300 px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
                >
                  {openDrill.circular ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  Calculations &amp; Handovers ({data.kpi3CircularCarbon.emissions.calculations.length})
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5">
                <p className="text-[11px] font-bold uppercase text-emerald-900">Verified Digital Handovers</p>
                <p className="mt-1 text-xl font-extrabold text-emerald-950">
                  {data.kpi3CircularCarbon.completedDigitalHandoversCount}
                </p>
                <p className="text-[11px] text-slate-600">Dual-confirmed (sender + buyer)</p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-bold uppercase text-slate-600">Collectors (Active / Total)</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {data.kpi3CircularCarbon.participants.collectorsActive} /{" "}
                  {data.kpi3CircularCarbon.participants.collectorsOnboarded}
                </p>
                <p className="text-[11px] text-slate-500">≥ 1 completed pickup in period</p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-bold uppercase text-slate-600">Buyers (Active / Total)</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {data.kpi3CircularCarbon.participants.buyersActive} /{" "}
                  {data.kpi3CircularCarbon.participants.buyersOnboarded}
                </p>
                <p className="text-[11px] text-slate-500">≥ 1 confirmed handover in period</p>
              </div>

              <div className="rounded-lg border border-emerald-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-bold uppercase text-emerald-900">Recovery CO₂e Saved</p>
                <p className="mt-1 text-lg font-bold text-emerald-900">
                  {data.kpi3CircularCarbon.emissions.recoverySavedKgCo2e.toFixed(2)} kg CO₂e
                </p>
                <p className="text-xs text-slate-500">
                  {data.kpi3CircularCarbon.emissions.recoverySavedTonnesCo2e.toFixed(4)} t CO₂e
                  {data.kpi3CircularCarbon.emissions.recoveryMissingFactorCount > 0 && (
                    <span className="ml-1 text-amber-800 font-semibold">
                      ({data.kpi3CircularCarbon.emissions.recoveryMissingFactorCount} unavailable)
                    </span>
                  )}
                </p>
              </div>

              <div className="rounded-lg border border-sky-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-bold uppercase text-sky-900">Fleet CO₂e Impact</p>
                {data.kpi3CircularCarbon.emissions.fleetSavedKgCo2e !== null ? (
                  <>
                    <p
                      className={`mt-1 text-lg font-bold ${
                        data.kpi3CircularCarbon.emissions.fleetSavedKgCo2e < 0
                          ? "text-rose-800"
                          : "text-sky-900"
                      }`}
                    >
                      {data.kpi3CircularCarbon.emissions.fleetSavedKgCo2e < 0
                        ? `+${Math.abs(data.kpi3CircularCarbon.emissions.fleetSavedKgCo2e).toFixed(2)} kg CO₂e increase`
                        : `${data.kpi3CircularCarbon.emissions.fleetSavedKgCo2e.toFixed(2)} kg CO₂e saved`}
                    </p>
                    <p className="text-xs text-slate-500">
                      {data.kpi3CircularCarbon.emissions.fleetSavedTonnesCo2e?.toFixed(4)} t CO₂e
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-sm font-bold text-amber-800">Estimate unavailable</p>
                )}
              </div>
            </div>

            {openDrill.circular && (
              <div className="space-y-4">
                {/* Completed Digital Handovers */}
                {data.kpi3CircularCarbon.completedHandovers.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="min-w-full divide-y divide-slate-200 text-xs">
                      <thead className="bg-slate-50 text-left font-bold text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Handover &amp; Batch</th>
                          <th className="px-3 py-2">Parties</th>
                          <th className="px-3 py-2">Final Weight</th>
                          <th className="px-3 py-2">Destination</th>
                          <th className="px-3 py-2">Confirmed At (IST)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.kpi3CircularCarbon.completedHandovers.map((h) => (
                          <tr key={h.handoverId}>
                            <td className="px-3 py-2">
                              <Link href={`/handovers/${h.handoverId}`} className="font-mono font-bold text-emerald-800 hover:underline">
                                {h.handoverId}
                              </Link>
                              <div className="text-slate-500">Batch {h.batchId} ({h.materialCategory})</div>
                            </td>
                            <td className="px-3 py-2">
                              {h.senderName} → <strong>{h.buyerName}</strong>
                            </td>
                            <td className="px-3 py-2 font-bold">{formatKg(h.finalWeightKg)}</td>
                            <td className="px-3 py-2">{h.recoveryDestination}</td>
                            <td className="px-3 py-2 text-slate-600">{formatIST(h.handoverAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Auditable Emissions Calculations */}
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50 text-left font-bold text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Component &amp; Record</th>
                        <th className="px-3 py-2">Activity &amp; Baseline</th>
                        <th className="px-3 py-2">Factor &amp; Source</th>
                        <th className="px-3 py-2">CO₂e Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.kpi3CircularCarbon.emissions.calculations.map((c, idx) => (
                        <tr key={`${c.component}-${c.entityId}-${idx}`}>
                          <td className="px-3 py-2">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold uppercase text-[10px]">
                              {c.component}
                            </span>{" "}
                            <span className="font-mono">{c.entityId}</span>
                            <div className="text-slate-500">{c.materialOrFuel}</div>
                          </td>
                          <td className="px-3 py-2">
                            <strong>
                              {c.activityValue} {c.activityUnit}
                            </strong>
                            <div className="text-slate-500">Baseline: {c.baseline}</div>
                            <div className="text-[11px] text-slate-400">Method: {c.calculationMethod}</div>
                          </td>
                          <td className="px-3 py-2">
                            {c.factorValue !== null ? (
                              <>
                                <strong>
                                  {c.factorValue} {c.factorUnit}
                                </strong>
                                <div className="text-slate-500">
                                  {c.source} ({c.version})
                                </div>
                              </>
                            ) : (
                              <span className="font-semibold text-amber-800">Missing factor</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {c.status === "calculated" && c.emissionsSavedKgCo2e !== null ? (
                              <strong
                                className={
                                  c.emissionsSavedKgCo2e < 0 ? "text-rose-800" : "text-emerald-900"
                                }
                              >
                                {c.emissionsSavedKgCo2e < 0
                                  ? `+${Math.abs(c.emissionsSavedKgCo2e).toFixed(2)} kg CO₂e (increase)`
                                  : `${c.emissionsSavedKgCo2e.toFixed(2)} kg CO₂e saved`}
                              </strong>
                            ) : (
                              <span className="rounded bg-amber-100 px-2 py-0.5 font-bold text-amber-900">
                                Estimate unavailable
                              </span>
                            )}
                            {c.unavailableReason && (
                              <div className="mt-0.5 text-[11px] text-amber-800">{c.unavailableReason}</div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
