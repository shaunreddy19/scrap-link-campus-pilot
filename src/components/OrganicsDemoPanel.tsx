"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Factory,
  Leaf,
  RotateCcw,
  Zap,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatKg, type MaterialBatchDTO, type SmartBinDTO } from "@/lib/contracts";
import { SimulatedBadge, StatusBadge } from "./StatusBadge";

interface BioenergyProcessorDTO {
  id: string;
  organizationName: string;
  buyerType: string;
  serviceArea: string;
  contactEmail: string;
  acceptedFeedstocks: string | null;
  prohibitedContaminants: string | null;
  receivingCapacityKgPerDay: number | null;
  isSimulated: boolean;
  minWeightKg: number;
  maxContaminationPct: number;
  indicativeRatePaisePerKg: number;
}

interface ExtendedBatch extends MaterialBatchDTO {
  inspectedWeightKg?: number | null;
  contaminantWeightKg?: number | null;
  isSampled?: boolean;
  assessmentSource?: string;
  recoveryDestination?: string;
  rejectionReason?: string | null;
  alternativeDestination?: string | null;
  offers?: Array<{
    id: string;
    buyerOrganizationName: string;
    status: string;
  }>;
}

export function OrganicsDemoPanel({
  bins,
  batches,
  onRefresh,
  onBanner,
  onError,
}: {
  bins: SmartBinDTO[];
  batches: ExtendedBatch[];
  onRefresh: () => Promise<void>;
  onBanner: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [processors, setProcessors] = useState<BioenergyProcessorDTO[]>([]);
  const [busy, setBusy] = useState(false);

  const loadProcessors = useCallback(async () => {
    const res = await apiFetch<{ processors: BioenergyProcessorDTO[] }>("/api/buyers/processors");
    if (res.ok && res.data) setProcessors(res.data.processors);
  }, []);

  useEffect(() => {
    loadProcessors();
  }, [loadProcessors]);

  const organicsBin = bins.find((b) => b.code === "SB-ORG-01" || b.wasteStream === "organic");
  const organicBatches = batches.filter((b) => b.materialCategory === "organic");
  const primaryProcessor = processors[0] ?? null;

  async function handleSimulateMessDeposit() {
    if (!organicsBin) {
      onError("Hostel A Mess Organics Smart Bin (SB-ORG-01) not found.");
      return;
    }
    setBusy(true);
    // 1. Send camera scan for wet food waste
    await apiFetch(`/api/devices/smart-bins/${organicsBin.deviceId}/scans`, {
      method: "POST",
      body: JSON.stringify({
        eventId: `org-scn-${Date.now()}`,
        predictedCategory: "organic",
        confidence: 0.92,
        status: "classified",
        isSimulated: true,
      }),
    });
    // 2. Send two stable 20 kg readings to trigger automatic pickup
    const t0 = Date.now();
    await apiFetch(`/api/devices/smart-bins/${organicsBin.deviceId}/readings`, {
      method: "POST",
      body: JSON.stringify({
        eventId: `org-rd1-${t0}`,
        netWeightKg: 20,
        fillPct: 82,
        timestamp: new Date(t0).toISOString(),
        isSimulated: true,
      }),
    });
    const res = await apiFetch<{
      pickupTriggered: boolean;
      pickupUpdated: boolean;
      pickupId: string | null;
      assignedCollectorName: string | null;
    }>(`/api/devices/smart-bins/${organicsBin.deviceId}/readings`, {
      method: "POST",
      body: JSON.stringify({
        eventId: `org-rd2-${t0}`,
        netWeightKg: 20,
        fillPct: 83,
        timestamp: new Date(t0 + 2000).toISOString(),
        isSimulated: true,
      }),
    });
    setBusy(false);

    if (!res.ok || !res.data) {
      onError(res.error || "Could not simulate 20 kg hostel mess reading.");
      return;
    }
    onBanner(
      res.data.pickupTriggered
        ? `Hostel A Mess Organics Pickup (${res.data.pickupId}) triggered at stable 20.0 kg and assigned to ${res.data.assignedCollectorName || "collector"}! Switch to Collector → Start Trip → Mark Collected (20 kg), then Sorting Staff to inspect.`
        : `Updated open Organics pickup (${res.data.pickupId}) at 20.0 kg — no duplicate created.`
    );
    await onRefresh();
  }

  async function handleRejectResolution(
    batchId: string,
    action: "re_sort" | "alternative_destination",
    altDest?: "composting" | "landfill_reject"
  ) {
    setBusy(true);
    const limit = primaryProcessor?.maxContaminationPct ?? 5;
    const res = await apiFetch(`/api/batches/${batchId}/reject-resolution`, {
      method: "POST",
      body: JSON.stringify({
        action,
        rejectionReason: `Batch contamination exceeded bioenergy processor limit (${limit}%).`,
        alternativeDestination: altDest,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      onError(res.error || "Could not record rejected-batch resolution.");
      return;
    }
    onBanner(
      action === "re_sort"
        ? `Batch ${batchId} marked for re-sorting and excluded from verified diversion.`
        : `Batch ${batchId} routed to alternative destination (${altDest}).`
    );
    await onRefresh();
  }

  return (
    <div className="space-y-6">
      {/* Header Banner linking back to public Roadmap */}
      <div className="rounded-lg border border-stone-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Leaf className="h-5 w-5 text-teal-800" />
            <h2 className="text-base font-extrabold text-slate-900">
              Organics &amp; Bioenergy Connected Demo (IIIT Guwahati)
            </h2>
            <SimulatedBadge label="Simulated CBG Processor & Mess Bin" />
          </div>
          <p className="text-xs text-slate-700 max-w-2xl">
            Hostel A mess separates food scraps from packaging → Smart Bin <strong>SB-ORG-01</strong> hits stable 20 kg → Collector runs <strong>Start Trip</strong> → Sorting removes 1 kg packaging &amp; creates a 19 kg <strong>Organics</strong> batch → matched to the CBG processor → dual handover updates verified diversion.
          </p>
        </div>
        <Link
          href="/roadmap"
          className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3.5 py-2 text-xs font-bold text-teal-900 hover:bg-teal-50"
        >
          Public Bioenergy Roadmap <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Top Grid: Hostel A Mess Organics Bin + Simulated Bioenergy Processor Card */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Mess Organics Smart Bin */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="font-mono text-xs font-bold text-teal-900">
                {organicsBin?.code || "SB-ORG-01"}
              </span>
              <h3 className="text-sm font-bold text-slate-900">
                {organicsBin?.label || "Hostel A Mess Organics Smart Bin"}
              </h3>
            </div>
            {organicsBin && <StatusBadge status={organicsBin.armState} />}
          </div>

          {organicsBin ? (
            <>
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs">
                <div>
                  <span className="text-slate-500">Current Net Weight:</span>
                  <p className="mt-0.5 text-base font-extrabold text-slate-900">
                    {formatKg(organicsBin.currentWeightKg)} / {formatKg(organicsBin.pickupThresholdKg)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Camera Scan:</span>
                  <p className="mt-0.5 font-semibold text-teal-900">{organicsBin.scanSummary}</p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSimulateMessDeposit}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-800 px-4 py-2 text-xs font-bold text-white hover:bg-teal-900 disabled:opacity-50"
                >
                  <Zap className="h-3.5 w-3.5" />
                  {busy ? "Simulating…" : "Simulate 20 kg Hostel Mess Pickup"}
                </button>
                <Link
                  href="/sorting"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Open Intake &amp; Verification <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {organicsBin.activePickup && (
                <p className="text-xs font-semibold text-sky-900">
                  Active Pickup: <Link href={`/requester/pickups/${organicsBin.activePickup.id}`} className="underline">{organicsBin.activePickup.id}</Link> ({organicsBin.activePickup.status} · {organicsBin.activePickup.assignedCollectorName || "Unassigned"})
                </p>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-500">No organics smart bin configured.</p>
          )}
        </div>

        {/* Bioenergy Processor Profile */}
        <div className="rounded-xl border border-orange-200 bg-[#fffaf5] p-5 shadow-sm space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <Factory className="h-5 w-5 text-orange-800" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {primaryProcessor?.organizationName || "Kamrup CBG & Bioenergy Plant (Simulated)"}
                </h3>
                <p className="text-xs text-slate-600">
                  Bioenergy Processor · Service Area: {primaryProcessor?.serviceArea || "Guwahati Metro"}
                </p>
              </div>
            </div>
            <SimulatedBadge label="Simulated Processor" />
          </div>

          {primaryProcessor && (
            <div className="space-y-1.5 text-xs text-slate-700">
              <p>
                <strong>Accepted Feedstock:</strong> {primaryProcessor.acceptedFeedstocks}
              </p>
              <p>
                <strong>Prohibited Contaminants:</strong> {primaryProcessor.prohibitedContaminants}
              </p>
              <div className="grid grid-cols-3 gap-2 rounded-lg bg-white border border-orange-200/80 p-2.5 text-center">
                <div>
                  <span className="block text-[10px] uppercase text-slate-500">Max Contam</span>
                  <strong className="text-orange-900">&le; {primaryProcessor.maxContaminationPct}%</strong>
                </div>
                <div>
                  <span className="block text-[10px] uppercase text-slate-500">Min Batch</span>
                  <strong className="text-slate-900">{primaryProcessor.minWeightKg} kg</strong>
                </div>
                <div>
                  <span className="block text-[10px] uppercase text-slate-500">Capacity</span>
                  <strong className="text-slate-900">{primaryProcessor.receivingCapacityKgPerDay ?? 500} kg/day</strong>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Organics Batches & Rejected-Batch Path */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Organics Batches &amp; Processor Acceptance ({organicBatches.length})
            </h3>
            <p className="text-xs text-slate-600">
              Batches exceeding the CBG processor&rsquo;s contamination limit show a rejection warning and can be routed to re-sorting or an alternative destination.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-900">
            <Camera className="h-3.5 w-3.5" /> Pilot Target: &lt; 5% contamination (AI-assisted)
          </span>
        </div>

        {organicBatches.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-600">
            No Organics batches created yet. Simulate the 20 kg Hostel A Mess pickup above, collect it, and inspect it in the Sorting Workspace to create a 19 kg Organics batch.
          </div>
        ) : (
          <div className="space-y-3">
            {organicBatches.map((b) => {
              const limit = primaryProcessor?.maxContaminationPct ?? 5;
              const exceedsLimit = b.contaminationPct > limit;
              return (
                <div
                  key={b.id}
                  className={`rounded-xl border p-4 text-xs space-y-2.5 ${
                    exceedsLimit || b.rejectionReason
                      ? "border-rose-300 bg-rose-50/40"
                      : "border-slate-200 bg-slate-50/50"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-slate-900">{b.id}</span> ·{" "}
                      <strong className="text-teal-900">Organics ({formatKg(b.netWeightKg)})</strong>{" "}
                      · Source: {b.locationName} ({b.pickupId})
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-white border border-slate-200 px-2 py-0.5 font-semibold text-slate-700">
                        Dest: {b.recoveryDestination || "biogas_cbg"}
                      </span>
                      <StatusBadge status={b.status} />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-4 text-slate-700">
                    <span>
                      Inspected:{" "}
                      <strong>
                        {b.inspectedWeightKg ? formatKg(b.inspectedWeightKg) : "Not measured"}
                      </strong>
                      {b.isSampled ? " (Sampled)" : ""}
                    </span>
                    <span>
                      Contaminant:{" "}
                      <strong>
                        {b.contaminantWeightKg !== null && b.contaminantWeightKg !== undefined
                          ? formatKg(b.contaminantWeightKg)
                          : "Not measured"}
                      </strong>
                    </span>
                    <span>
                      Calculated Contamination:{" "}
                      <strong className={exceedsLimit ? "text-rose-800" : "text-teal-900"}>
                        {b.contaminationPct}%
                      </strong>{" "}
                      (Limit: &le; {limit}%)
                    </span>
                  </div>

                  {/* Rejected-batch path */}
                  {(exceedsLimit || b.rejectionReason) && b.status !== "sold" && (
                    <div className="rounded-lg border border-rose-200 bg-white p-3 space-y-2">
                      <div className="flex items-center gap-1.5 font-bold text-rose-900">
                        <AlertTriangle className="h-4 w-4" />
                        {b.rejectionReason ||
                          `Rejected by CBG processor: ${b.contaminationPct}% contamination exceeds ${limit}% acceptance limit.`}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRejectResolution(b.id, "re_sort")}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-3 py-1.5 font-bold text-white hover:bg-amber-800"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Record Re-Sorting
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleRejectResolution(b.id, "alternative_destination", "composting")
                          }
                          className="rounded-lg border border-teal-300 bg-teal-50 px-3 py-1.5 font-bold text-teal-900 hover:bg-teal-100"
                        >
                          Route to Composting
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleRejectResolution(b.id, "alternative_destination", "landfill_reject")
                          }
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Log Reject Disposal
                        </button>
                      </div>
                    </div>
                  )}

                  {b.handoverId && (
                    <div className="flex justify-end">
                      <Link
                        href={`/handovers/${b.handoverId}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-teal-800 px-3 py-1.5 font-bold text-white hover:bg-teal-900"
                      >
                        Open Processor Handover <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
