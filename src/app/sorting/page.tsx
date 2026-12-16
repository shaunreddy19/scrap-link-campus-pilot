"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Cpu,
  Package,
  Plus,
  RefreshCw,
  Split,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { SimulatedBadge, StatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api-client";
import {
  formatINR,
  formatIST,
  formatKg,
  type AiSortSuggestionDTO,
  type DeviceCondition,
  type ElectronicsAssessmentDTO,
  type MaterialCategory,
  type PickupDetailDTO,
  type PickupDTO,
} from "@/lib/contracts";

const MATERIAL_OPTIONS: Array<{ value: MaterialCategory; label: string }> = [
  { value: "organic", label: "Organics (Food Waste)" },
  { value: "PET", label: "PET (Plastics)" },
  { value: "cardboard", label: "Cardboard" },
  { value: "electronics", label: "Electronics (E-Waste)" },
  { value: "metal", label: "Metal" },
  { value: "glass", label: "Glass" },
  { value: "mixed", label: "Mixed Recyclables" },
];

const CONDITIONS: Array<{ value: DeviceCondition; label: string }> = [
  { value: "working", label: "Working (Powers on, normal function)" },
  { value: "minor_fault", label: "Minor Fault (Battery / RAM / port issue)" },
  { value: "major_fault", label: "Major Fault (Board / display fault)" },
  { value: "damaged", label: "Physically Damaged" },
  { value: "scrap", label: "End-of-Life Scrap" },
];

interface SeparationRow {
  id: string;
  materialCategory: MaterialCategory;
  weightKg: string;
  outcome: "sellable" | "reject";
}

interface SavedBatchCard {
  id: string;
  materialCategory: string;
  netWeightKg: number;
  batchType: "sellable" | "reject";
  qualityCheckPending: boolean;
  matchedCount: number;
}

function defaultDestinationFor(cat: MaterialCategory): "biogas_cbg" | "recycling" | "composting" {
  if (cat === "organic") return "biogas_cbg";
  return "recycling";
}

function mapWasteToCategory(waste: string): MaterialCategory {
  if (["PET", "organic", "cardboard", "electronics", "metal", "glass", "mixed"].includes(waste)) {
    return waste as MaterialCategory;
  }
  return "mixed";
}

export default function IntakeVerificationPage() {
  return (
    <AppShell
      allowedRoles={["sorting_staff", "operator"]}
      title="Intake & Verification"
      subtitle="Review smart-bin AI scans, confirm clean loads in one screen, or separate mixed materials when needed."
    >
      {() => (
        <Suspense fallback={<div className="rounded-lg border border-stone-200 bg-white p-6 text-sm text-stone-500">Loading intake queue…</div>}>
          <IntakeContent />
        </Suspense>
      )}
    </AppShell>
  );
}

function IntakeContent() {
  const searchParams = useSearchParams();
  const urlView = searchParams.get("view") || "ready";
  const [tab, setTab] = useState<"intake" | "electronics">("intake");
  const [loads, setLoads] = useState<PickupDTO[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PickupDetailDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Mode on the active load: "confirm" (default 1-screen path) | "separate" (only when staff click Separate Materials)
  const [mode, setMode] = useState<"confirm" | "separate">("confirm");
  const [showSupporting, setShowSupporting] = useState(false);

  // AI suggestion fallback for manual pickups without a bin camera scan
  const [aiSuggestion, setAiSuggestion] = useState<AiSortSuggestionDTO | null>(null);

  // Confirm Batch state (routine 1-screen path)
  const [confirmCategory, setConfirmCategory] = useState<MaterialCategory>("organic");
  const [confirmWeightKg, setConfirmWeightKg] = useState("");
  const [holdForQualityCheck, setHoldForQualityCheck] = useState(true);

  // Separate Materials state (multi-row mixed-load path)
  const [rows, setRows] = useState<SeparationRow[]>([]);
  const [separateHoldQuality, setSeparateHoldQuality] = useState(true);

  // Inline save feedback & opened saved batch
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [inlineFeedback, setInlineFeedback] = useState<string | null>(null);
  const [justSavedBatches, setJustSavedBatches] = useState<SavedBatchCard[]>([]);

  // Separate Quality Inspection form (for "Quality check pending" batches)
  const [inspectBatchId, setInspectBatchId] = useState<string | null>(null);
  const [inspectWeight, setInspectWeight] = useState("");
  const [inspectContam, setInspectContam] = useState("");
  const [inspectSampled, setInspectSampled] = useState(false);
  const [inspectBusy, setInspectBusy] = useState(false);

  // Electronics assessment state
  const [deviceModel, setDeviceModel] = useState("Dell Latitude 5420");
  const [condition, setCondition] = useState<DeviceCondition>("minor_fault");
  const [assessment, setAssessment] = useState<ElectronicsAssessmentDTO | null>(null);
  const [assessBusy, setAssessBusy] = useState(false);
  const [catalogue, setCatalogue] = useState<Array<{ deviceModel: string; category: string }>>([]);

  const loadCollected = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      const [pkpRes, catRes] = await Promise.all([
        apiFetch<{ pickups: PickupDTO[] }>("/api/pickups?status=collected"),
        apiFetch<{ catalogue: Array<{ deviceModel: string; category: string }> }>(
          "/api/electronics/assess"
        ),
      ]);
      if (!pkpRes.ok) {
        setError(pkpRes.error || "Could not load collected pickups. Retry.");
      } else {
        const list = pkpRes.data?.pickups ?? [];
        setLoads(list);
        if (!selectedId && list[0]) setSelectedId(list[0].id);
        if (catRes.ok && catRes.data) setCatalogue(catRes.data.catalogue);
      }
      if (!silent) setLoading(false);
    },
    [selectedId]
  );

  const loadDetail = useCallback(async (id: string) => {
    const res = await apiFetch<{ pickup: PickupDetailDTO }>(`/api/pickups/${id}`);
    if (res.ok && res.data) {
      const p = res.data.pickup;
      setDetail(p);
      const suggested = mapWasteToCategory(p.wasteType);
      const rem = p.remainingWeightKg ?? p.collectedWeightKg ?? p.estimatedWeightKg;

      setConfirmCategory(suggested);
      setConfirmWeightKg(rem > 0 ? String(rem) : "");
      setHoldForQualityCheck(suggested === "organic");
      setMode("confirm");
      setFormError(null);
      setInlineFeedback(null);
      setJustSavedBatches([]);
      setInspectBatchId(null);

      // Prefill sensible 2-row template for Separate Materials (e.g. 19 kg primary + 1 kg reject)
      const primaryWt = rem > 1 ? Number((rem - 1).toFixed(1)) : rem;
      const rejectWt = rem > 1 ? 1 : 0;
      setRows([
        {
          id: "row-1",
          materialCategory: suggested,
          weightKg: primaryWt > 0 ? String(primaryWt) : "",
          outcome: "sellable",
        },
        ...(rejectWt > 0
          ? [
              {
                id: "row-2",
                materialCategory: "reject" as MaterialCategory,
                weightKg: String(rejectWt),
                outcome: "reject" as const,
              },
            ]
          : []),
      ]);

      // Fetch fallback simulated AI suggestion for manual loads
      if (p.source !== "smart_bin") {
        const aiRes = await apiFetch<{ suggestion: AiSortSuggestionDTO }>("/api/sorting/suggest", {
          method: "POST",
          body: JSON.stringify({ pickupWasteType: p.wasteType, notes: p.notes }),
        });
        if (aiRes.ok && aiRes.data) {
          setAiSuggestion(aiRes.data.suggestion);
        }
      } else {
        setAiSuggestion(null);
      }
    }
  }, []);

  useEffect(() => {
    loadCollected();
  }, [loadCollected]);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const remainingKg = detail?.remainingWeightKg ?? detail?.collectedWeightKg ?? 0;
  const rowsTotalKg = rows.reduce((sum, r) => sum + (Number(r.weightKg) || 0), 0);
  const separateRemainingKg = Number((remainingKg - rowsTotalKg).toFixed(2));

  // Determine whether scan is uncertain / offline -> show "Manual check needed"
  const scanNeedsManualCheck = Boolean(
    detail &&
      (detail.scanStatus === "unavailable" ||
        detail.scanStatus === "pending" ||
        detail.hasUncertainScan ||
        (detail.scanSummary &&
          (detail.scanSummary.toLowerCase().includes("unclassified") ||
            detail.scanSummary.toLowerCase().includes("unavailable") ||
            detail.scanSummary.toLowerCase().includes("pending"))))
  );

  const originalSuggestedCategory = detail
    ? aiSuggestion?.suggestedCategory || mapWasteToCategory(detail.wasteType)
    : null;

  async function handleConfirmBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setFormError(null);
    setInlineFeedback(null);

    const wt = Number(confirmWeightKg);
    if (!wt || wt <= 0) {
      setFormError("Enter a valid intake weight greater than 0 kg.");
      return;
    }
    if (wt > remainingKg + 0.001) {
      setFormError(`Intake weight (${wt} kg) cannot exceed remaining collected weight (${remainingKg} kg).`);
      return;
    }

    setSubmitting(true);
    const res = await apiFetch<{
      id: string;
      qualityCheckPending: boolean;
      matchedOffers: Array<{ organizationName: string }>;
    }>("/api/batches", {
      method: "POST",
      body: JSON.stringify({
        pickupId: detail.id,
        batchType: "sellable",
        materialCategory: confirmCategory,
        netWeightKg: wt,
        qualityGrade: "A",
        contaminationPct: 0,
        assessmentSource: "ai_assisted",
        recoveryDestination: defaultDestinationFor(confirmCategory),
        sortingLocation: "Campus Sorting Point (MRF) — Intake Bay",
        aiSuggestedCategory: originalSuggestedCategory,
        aiConfidence: aiSuggestion?.confidence ?? 0.92,
        aiConfirmed: confirmCategory === originalSuggestedCategory,
        qualityCheckPending: holdForQualityCheck,
      }),
    });
    setSubmitting(false);

    if (!res.ok || !res.data) {
      setFormError(res.error || "Could not confirm batch.");
      return;
    }

    const saved: SavedBatchCard = {
      id: res.data.id,
      materialCategory: confirmCategory,
      netWeightKg: wt,
      batchType: "sellable",
      qualityCheckPending: Boolean(res.data.qualityCheckPending),
      matchedCount: res.data.matchedOffers?.length ?? 0,
    };
    setJustSavedBatches([saved]);
    if (saved.qualityCheckPending) {
      setInspectBatchId(saved.id);
      setInspectWeight(String(wt));
      setInspectContam("0");
    }
    setInlineFeedback(
      saved.qualityCheckPending
        ? `Batch ${saved.id} confirmed (${formatKg(wt)} ${confirmCategory}). Quality check pending before processor dispatch.`
        : `Batch ${saved.id} confirmed (${formatKg(wt)} ${confirmCategory}) and matched to ${saved.matchedCount} buyer(s).`
    );
    await loadCollected(true);
    await loadDetail(detail.id);
    setJustSavedBatches([saved]);
    if (saved.qualityCheckPending) {
      setInspectBatchId(saved.id);
      setInspectWeight(String(wt));
    }
  }

  async function handleSaveSeparatedMaterials(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setFormError(null);
    setInlineFeedback(null);

    const validRows = rows.filter((r) => Number(r.weightKg) > 0);
    if (validRows.length === 0) {
      setFormError("Add at least one portion with a weight greater than 0 kg.");
      return;
    }
    if (rowsTotalKg > remainingKg + 0.001) {
      setFormError(
        `Total separated weight (${rowsTotalKg.toFixed(1)} kg) exceeds remaining collected weight (${remainingKg.toFixed(1)} kg).`
      );
      return;
    }

    setSubmitting(true);
    const created: SavedBatchCard[] = [];
    for (const r of validRows) {
      const isReject = r.outcome === "reject" || r.materialCategory === "reject";
      const wt = Number(r.weightKg);
      const res = await apiFetch<{
        id: string;
        qualityCheckPending: boolean;
        matchedOffers: Array<{ organizationName: string }>;
      }>("/api/batches", {
        method: "POST",
        body: JSON.stringify({
          pickupId: detail.id,
          batchType: isReject ? "reject" : "sellable",
          materialCategory: isReject ? "reject" : r.materialCategory,
          netWeightKg: wt,
          qualityGrade: isReject ? "reject" : "A",
          contaminationPct: isReject ? 100 : 0,
          assessmentSource: "ai_assisted",
          recoveryDestination: isReject
            ? "landfill_reject"
            : defaultDestinationFor(r.materialCategory),
          sortingLocation: "Campus Sorting Point (MRF) — Separation Bay",
          aiSuggestedCategory: originalSuggestedCategory,
          aiConfirmed: r.materialCategory === originalSuggestedCategory,
          qualityCheckPending: !isReject && separateHoldQuality,
        }),
      });
      if (!res.ok || !res.data) {
        setSubmitting(false);
        setFormError(res.error || "Could not save separated portion.");
        return;
      }
      created.push({
        id: res.data.id,
        materialCategory: isReject ? "reject" : r.materialCategory,
        netWeightKg: wt,
        batchType: isReject ? "reject" : "sellable",
        qualityCheckPending: Boolean(res.data.qualityCheckPending),
        matchedCount: res.data.matchedOffers?.length ?? 0,
      });
    }
    setSubmitting(false);

    const firstPending = created.find((c) => c.qualityCheckPending);
    setInlineFeedback(
      `Saved ${created.length} separated record(s). Remaining unsorted weight: ${Math.max(
        0,
        Number((remainingKg - rowsTotalKg).toFixed(1))
      )} kg.`
    );
    await loadCollected(true);
    await loadDetail(detail.id);
    setJustSavedBatches(created);
    if (firstPending) {
      setInspectBatchId(firstPending.id);
      setInspectWeight(String(firstPending.netWeightKg));
      setInspectContam("0");
    }
  }

  async function handleRecordInspection(e: React.FormEvent) {
    e.preventDefault();
    if (!inspectBatchId || !detail) return;
    setInspectBusy(true);
    setFormError(null);

    const res = await apiFetch<{
      contaminationPct: number;
      purityPct: number;
      matchedOffers: Array<{ organizationName: string }>;
    }>(`/api/batches/${inspectBatchId}/inspect`, {
      method: "POST",
      body: JSON.stringify({
        inspectedWeightKg: Number(inspectWeight),
        contaminantWeightKg: Number(inspectContam),
        isSampled: inspectSampled,
      }),
    });
    setInspectBusy(false);
    if (!res.ok || !res.data) {
      setFormError(res.error || "Could not record quality inspection.");
      return;
    }

    const offerCount = res.data.matchedOffers?.length ?? 0;
    setInlineFeedback(
      `Quality check recorded for ${inspectBatchId}: ${res.data.contaminationPct}% contamination (${res.data.purityPct}% purity). Matched ${offerCount} eligible processor/buyer(s).`
    );
    setJustSavedBatches((prev) =>
      prev.map((b) =>
        b.id === inspectBatchId
          ? { ...b, qualityCheckPending: false, matchedCount: offerCount }
          : b
      )
    );
    setInspectBatchId(null);
    await loadDetail(detail.id);
  }

  async function handleAssessElectronics(e: React.FormEvent) {
    e.preventDefault();
    setAssessBusy(true);
    const res = await apiFetch<{ assessment: ElectronicsAssessmentDTO }>("/api/electronics/assess", {
      method: "POST",
      body: JSON.stringify({ deviceModel, condition }),
    });
    setAssessBusy(false);
    if (res.ok && res.data) setAssessment(res.data.assessment);
  }

  return (
    <div className="space-y-5">
      {/* Top Tab Switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab("intake")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${
            tab === "intake"
              ? "bg-teal-800 text-white"
              : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          <ClipboardCheck className="h-4 w-4" />
          Ready to Verify ({loads.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("electronics")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${
            tab === "electronics"
              ? "bg-teal-800 text-white"
              : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          <Cpu className="h-4 w-4" />
          Electronics Assessment
        </button>
      </div>

      {tab === "intake" ? (
        loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Loading collected loads…
          </div>
        ) : error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center">
            <p className="text-sm font-semibold text-rose-900">{error}</p>
            <button
              type="button"
              onClick={() => loadCollected()}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-rose-800 px-4 py-2 text-xs font-semibold text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </button>
          </div>
        ) : loads.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            No collected loads ready to verify right now.
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-12">
            {/* LEFT: Ready to Verify / In Progress / Completed List */}
            <div className="space-y-2.5 lg:col-span-4">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                {urlView === "completed"
                  ? "Completed loads"
                  : urlView === "in_progress"
                  ? "In progress"
                  : "Ready to verify"}
              </h2>
              {loads
                .filter((l) => {
                  const rem = l.remainingWeightKg ?? l.collectedWeightKg ?? 0;
                  const batched = l.batchedWeightKg ?? 0;
                  if (urlView === "completed") return rem <= 0.01;
                  if (urlView === "in_progress") return batched > 0 && rem > 0.01;
                  return rem > 0.01;
                })
                .map((load) => {
                const active = load.id === selectedId;
                return (
                  <button
                    key={load.id}
                    type="button"
                    onClick={() => setSelectedId(load.id)}
                    className={`w-full rounded-xl border p-3.5 text-left transition ${
                      active
                        ? "border-teal-700 bg-[#f0fdfa] ring-1 ring-teal-700"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {load.locationName}
                        {load.sourceBinCode ? ` · ${load.sourceBinCode}` : ""}
                      </span>
                      <StatusBadge status={load.source || "manual"} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-xs text-slate-600">
                      <span>
                        Collected: <strong>{formatKg(load.collectedWeightKg)}</strong>
                      </span>
                      <span>
                        Remaining:{" "}
                        <strong className="text-teal-800">{formatKg(load.remainingWeightKg)}</strong>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* RIGHT: Single-Screen Intake & Verification Card */}
            <div className="space-y-4 lg:col-span-8">
              {detail && (
                <>
                  {/* 1. Smart-Bin Scan & Measured Weights Header */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-lg font-extrabold text-slate-900">
                            {detail.locationName}
                            {detail.sourceBinCode ? ` · ${detail.sourceBinCode}` : ""}
                          </h3>
                          <StatusBadge status={detail.source || "manual"} />
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Pickup {detail.id} · Collected {formatIST(detail.updatedAt)}
                        </p>
                      </div>
                      <StatusBadge status={detail.status} />
                    </div>

                    {/* Bin Weight vs Collected Weight (Clearly Labelled) */}
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-[11px] font-bold uppercase text-slate-500">
                          Reported by Smart Bin
                        </p>
                        <p className="mt-0.5 text-base font-extrabold text-slate-900">
                          {detail.detectedWeightKg !== null
                            ? formatKg(detail.detectedWeightKg)
                            : "Manual request"}
                        </p>
                      </div>
                      <div className="rounded-xl border border-teal-200 bg-[#f0fdfa] p-3">
                        <p className="text-[11px] font-bold uppercase text-teal-900">
                          Recorded at Collection
                        </p>
                        <p className="mt-0.5 text-base font-extrabold text-teal-950">
                          {formatKg(detail.collectedWeightKg)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-[11px] font-bold uppercase text-slate-500">
                          Remaining to Verify
                        </p>
                        <p className="mt-0.5 text-base font-extrabold text-teal-800">
                          {formatKg(remainingKg)}
                        </p>
                      </div>
                    </div>

                    {/* Smart-Bin AI Scan Summary Box */}
                    <div
                      className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
                        scanNeedsManualCheck
                          ? "border-amber-300 bg-[#fff7ed]"
                          : "border-teal-200 bg-[#ecfdf5]/70"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                          <Camera className="h-4 w-4 text-teal-800" />
                          Smart-Bin AI Scan Summary
                        </span>
                        <div className="flex items-center gap-1.5">
                          {scanNeedsManualCheck && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-200 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-950">
                              <AlertTriangle className="h-3 w-3" /> Manual check needed
                            </span>
                          )}
                          <SimulatedBadge label="Suggested Category" />
                        </div>
                      </div>
                      <p className="text-sm font-semibold text-slate-900">
                        {detail.scanSummary ||
                          (aiSuggestion
                            ? `${aiSuggestion.suggestedCategory} suggested (${Math.round(
                                aiSuggestion.confidence * 100
                              )}% confidence)`
                            : "No camera scan recorded — manual check needed.")}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        Scan time:{" "}
                        <strong>
                          {detail.lastScanAt
                            ? formatIST(detail.lastScanAt)
                            : detail.alertTriggeredAt
                            ? formatIST(detail.alertTriggeredAt)
                            : "Not scanned"}
                        </strong>{" "}
                        · Camera scan suggests category only; weights come from measured readings.
                      </p>
                    </div>

                    {/* 2. Two Clear Action Buttons */}
                    {remainingKg > 0 && (
                      <div className="grid grid-cols-2 gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setMode("confirm");
                            setFormError(null);
                          }}
                          className={`flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold transition ${
                            mode === "confirm"
                              ? "bg-teal-800 text-white shadow-sm"
                              : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                          }`}
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Confirm Batch
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMode("separate");
                            setFormError(null);
                          }}
                          className={`flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold transition ${
                            mode === "separate"
                              ? "bg-orange-700 text-white shadow-sm"
                              : "border border-orange-300 bg-[#fff7ed] text-orange-950 hover:bg-orange-100/70"
                          }`}
                        >
                          <Split className="h-4 w-4" />
                          Separate Materials
                        </button>
                      </div>
                    )}

                    {/* Inline Feedback & Validation Errors */}
                    {inlineFeedback && (
                      <div className="rounded-xl border border-teal-300 bg-[#ecfdf5] px-4 py-3 text-xs font-bold text-teal-950">
                        {inlineFeedback}
                      </div>
                    )}
                    {formError && (
                      <div
                        role="alert"
                        className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-900"
                      >
                        {formError}
                      </div>
                    )}

                    {/* PATH A: Routine 1-Screen Confirm Batch */}
                    {remainingKg > 0 && mode === "confirm" && (
                      <form
                        onSubmit={handleConfirmBatch}
                        className="rounded-xl border border-teal-200 bg-[#f5faf8] p-4 space-y-4"
                      >
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label
                              htmlFor="confirm-cat"
                              className="block text-xs font-bold text-slate-700"
                            >
                              Confirmed Material Stream
                            </label>
                            <select
                              id="confirm-cat"
                              value={confirmCategory}
                              onChange={(e) => {
                                const next = e.target.value as MaterialCategory;
                                setConfirmCategory(next);
                                setHoldForQualityCheck(next === "organic");
                              }}
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
                            >
                              {MATERIAL_OPTIONS.map((m) => (
                                <option key={m.value} value={m.value}>
                                  {m.label}
                                </option>
                              ))}
                            </select>
                            {originalSuggestedCategory &&
                              confirmCategory !== originalSuggestedCategory && (
                                <p className="mt-1 text-[11px] font-semibold text-amber-800">
                                  Correction from AI suggestion ({originalSuggestedCategory}) will be saved in audit history.
                                </p>
                              )}
                          </div>

                          <div>
                            <label
                              htmlFor="confirm-weight"
                              className="block text-xs font-bold text-slate-700"
                            >
                              Actual Intake Weight (kg)
                            </label>
                            <input
                              id="confirm-weight"
                              type="number"
                              step="0.1"
                              min="0.1"
                              max={remainingKg}
                              required
                              value={confirmWeightKg}
                              onChange={(e) => setConfirmWeightKg(e.target.value)}
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold"
                            />
                          </div>
                        </div>

                        <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                          <input
                            type="checkbox"
                            checked={holdForQualityCheck}
                            onChange={(e) => setHoldForQualityCheck(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300"
                          />
                          Hold as &ldquo;Quality check pending&rdquo; until separate contamination inspection is recorded
                        </label>

                        <button
                          type="submit"
                          disabled={submitting}
                          className="w-full rounded-xl bg-teal-800 py-3 text-sm font-bold text-white hover:bg-teal-900 disabled:opacity-50"
                        >
                          {submitting ? "Saving Batch…" : "Confirm & Save Batch"}
                        </button>
                      </form>
                    )}

                    {/* PATH B: Separate Materials (Only Opened When Load Needs Separation) */}
                    {remainingKg > 0 && mode === "separate" && (
                      <form
                        onSubmit={handleSaveSeparatedMaterials}
                        className="rounded-xl border border-orange-200 bg-[#fffaf5] p-4 space-y-4"
                      >
                        <div className="grid grid-cols-3 gap-2 rounded-lg bg-white border border-orange-200 p-2.5 text-center text-xs">
                          <div>
                            <span className="block text-[10px] font-bold uppercase text-slate-500">
                              Intake Wt
                            </span>
                            <strong>{formatKg(remainingKg)}</strong>
                          </div>
                          <div>
                            <span className="block text-[10px] font-bold uppercase text-slate-500">
                              Recorded
                            </span>
                            <strong className="text-sky-800">{formatKg(rowsTotalKg)}</strong>
                          </div>
                          <div>
                            <span className="block text-[10px] font-bold uppercase text-slate-500">
                              Remaining
                            </span>
                            <strong
                              className={
                                separateRemainingKg < 0 ? "text-rose-700" : "text-teal-800"
                              }
                            >
                              {formatKg(separateRemainingKg)}
                            </strong>
                          </div>
                        </div>

                        <div className="space-y-2.5">
                          {rows.map((row, idx) => (
                            <div
                              key={row.id}
                              className="grid gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-12 items-end"
                            >
                              <div className="sm:col-span-5">
                                <label className="block text-[11px] font-bold text-slate-600">
                                  Material
                                </label>
                                <select
                                  value={row.outcome === "reject" ? "reject" : row.materialCategory}
                                  disabled={row.outcome === "reject"}
                                  onChange={(e) => {
                                    const next = [...rows];
                                    next[idx] = {
                                      ...next[idx],
                                      materialCategory: e.target.value as MaterialCategory,
                                    };
                                    setRows(next);
                                  }}
                                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold disabled:bg-slate-100"
                                >
                                  {row.outcome === "reject" ? (
                                    <option value="reject">Packaging / Reject</option>
                                  ) : (
                                    MATERIAL_OPTIONS.map((m) => (
                                      <option key={m.value} value={m.value}>
                                        {m.label}
                                      </option>
                                    ))
                                  )}
                                </select>
                              </div>

                              <div className="sm:col-span-3">
                                <label className="block text-[11px] font-bold text-slate-600">
                                  Weight (kg)
                                </label>
                                <input
                                  type="number"
                                  step="0.1"
                                  min="0.1"
                                  value={row.weightKg}
                                  onChange={(e) => {
                                    const next = [...rows];
                                    next[idx] = { ...next[idx], weightKg: e.target.value };
                                    setRows(next);
                                  }}
                                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
                                />
                              </div>

                              <div className="sm:col-span-3">
                                <label className="block text-[11px] font-bold text-slate-600">
                                  Outcome
                                </label>
                                <select
                                  value={row.outcome}
                                  onChange={(e) => {
                                    const next = [...rows];
                                    const nextOutcome = e.target.value as "sellable" | "reject";
                                    next[idx] = {
                                      ...next[idx],
                                      outcome: nextOutcome,
                                      materialCategory:
                                        nextOutcome === "reject"
                                          ? "reject"
                                          : next[idx].materialCategory === "reject"
                                          ? "PET"
                                          : next[idx].materialCategory,
                                    };
                                    setRows(next);
                                  }}
                                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold"
                                >
                                  <option value="sellable">Recoverable Batch</option>
                                  <option value="reject">Reject</option>
                                </select>
                              </div>

                              <div className="sm:col-span-1 flex justify-end">
                                {rows.length > 1 && (
                                  <button
                                    type="button"
                                    aria-label="Remove portion"
                                    onClick={() => setRows(rows.filter((x) => x.id !== row.id))}
                                    className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setRows([
                                ...rows,
                                {
                                  id: `row-${Date.now()}`,
                                  materialCategory: "PET",
                                  weightKg:
                                    separateRemainingKg > 0 ? String(separateRemainingKg) : "",
                                  outcome: "sellable",
                                },
                              ])
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                          >
                            <Plus className="h-3.5 w-3.5" /> Add Portion
                          </button>

                          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                            <input
                              type="checkbox"
                              checked={separateHoldQuality}
                              onChange={(e) => setSeparateHoldQuality(e.target.checked)}
                              className="h-4 w-4 rounded border-slate-300"
                            />
                            Hold recoverable batches for quality check
                          </label>
                        </div>

                        <button
                          type="submit"
                          disabled={submitting || separateRemainingKg < -0.001}
                          className="w-full rounded-xl bg-orange-700 py-3 text-sm font-bold text-white hover:bg-orange-800 disabled:opacity-50"
                        >
                          {submitting ? "Saving Separated Portions…" : "Save Separated Materials"}
                        </button>
                      </form>
                    )}

                    {/* Opened Saved Batch Card + Separate Quality Inspection Form */}
                    {justSavedBatches.length > 0 && (
                      <div className="rounded-xl border-2 border-teal-400 bg-[#f0fdfa] p-4 space-y-3">
                        <h4 className="text-xs font-extrabold uppercase tracking-wide text-teal-950">
                          Saved Intake Record
                        </h4>
                        {justSavedBatches.map((sb) => (
                          <div
                            key={sb.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white border border-teal-200 p-3 text-xs"
                          >
                            <div>
                              <span className="font-mono font-bold text-slate-900">{sb.id}</span> ·{" "}
                              <strong>
                                {sb.materialCategory === "organic" ? "Organics" : sb.materialCategory}
                              </strong>{" "}
                              ({formatKg(sb.netWeightKg)})
                            </div>
                            <div className="flex items-center gap-2">
                              {sb.qualityCheckPending ? (
                                <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 font-bold text-amber-900">
                                  Quality check pending
                                </span>
                              ) : sb.batchType === "reject" ? (
                                <StatusBadge status="reject_logged" />
                              ) : (
                                <span className="rounded-full bg-[#d1fae5] px-2.5 py-0.5 font-bold text-teal-950">
                                  Matched {sb.matchedCount} buyer(s)
                                </span>
                              )}
                            </div>
                          </div>
                        ))}

                        {inspectBatchId && (
                          <form
                            onSubmit={handleRecordInspection}
                            className="rounded-lg border border-amber-300 bg-white p-3.5 space-y-3"
                          >
                            <p className="text-xs font-bold text-amber-950">
                              Record Separate Quality Inspection ({inspectBatchId})
                            </p>
                            <div className="grid gap-2.5 sm:grid-cols-2">
                              <div>
                                <label className="block text-[11px] font-bold text-slate-600">
                                  Inspected / Sample Weight (kg)
                                </label>
                                <input
                                  type="number"
                                  step="0.1"
                                  min="0.1"
                                  required
                                  value={inspectWeight}
                                  onChange={(e) => setInspectWeight(e.target.value)}
                                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-bold text-slate-600">
                                  Contaminant Weight (kg)
                                </label>
                                <input
                                  type="number"
                                  step="0.05"
                                  min="0"
                                  required
                                  value={inspectContam}
                                  onChange={(e) => setInspectContam(e.target.value)}
                                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                                <input
                                  type="checkbox"
                                  checked={inspectSampled}
                                  onChange={(e) => setInspectSampled(e.target.checked)}
                                  className="h-4 w-4 rounded border-slate-300"
                                />
                                Sampled inspection
                              </label>
                              <button
                                type="submit"
                                disabled={inspectBusy}
                                className="rounded-lg bg-teal-800 px-4 py-1.5 text-xs font-bold text-white hover:bg-teal-900 disabled:opacity-50"
                              >
                                {inspectBusy
                                  ? "Recording…"
                                  : "Save Inspection & Match Processor"}
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Collapsible Supporting Details & Existing Batches */}
                  <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
                    <button
                      type="button"
                      onClick={() => setShowSupporting((s) => !s)}
                      className="flex w-full items-center justify-between px-4 py-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Package className="h-4 w-4 text-teal-800" />
                        Supporting Details &amp; Recorded Batches ({detail.batches.length})
                      </span>
                      {showSupporting ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </button>

                    {showSupporting && (
                      <div className="border-t border-slate-100 p-4 space-y-3 text-xs">
                        <p className="text-slate-600">
                          <strong>Pickup Notes:</strong> {detail.notes || "None"}
                        </p>
                        {detail.batches.length === 0 ? (
                          <p className="text-slate-500">No batches recorded yet for this pickup.</p>
                        ) : (
                          <div className="divide-y divide-slate-100">
                            {detail.batches.map((b) => (
                              <div
                                key={b.id}
                                className="flex flex-wrap items-center justify-between gap-2 py-2"
                              >
                                <div>
                                  <strong className="text-slate-900">
                                    {b.materialCategory === "organic"
                                      ? "Organics"
                                      : b.materialCategory}{" "}
                                    ({formatKg(b.netWeightKg)})
                                  </strong>
                                  <span className="ml-2 text-slate-500">
                                    {b.id} · {b.contaminationPct}% contam
                                  </span>
                                  {b.aiCorrected && (
                                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                      Corrected from {b.aiSuggestedCategory}
                                    </span>
                                  )}
                                </div>
                                <StatusBadge status={b.status} />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )
      ) : (
        /* Electronics Assessment Tab */
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleAssessElectronics}
            className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-6"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">E-Waste &amp; Device Assessment</h2>
              <SimulatedBadge label="Indicative Reference Catalogue" />
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Enter a device model and condition to view an indicative INR value range and recommended recovery route.
            </p>

            <div className="mt-4 space-y-4">
              <div>
                <label htmlFor="deviceModel" className="block text-sm font-semibold text-slate-800">
                  Device Model
                </label>
                <input
                  id="deviceModel"
                  type="text"
                  required
                  value={deviceModel}
                  onChange={(e) => setDeviceModel(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                {catalogue.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {catalogue.slice(0, 5).map((c) => (
                      <button
                        key={c.deviceModel}
                        type="button"
                        onClick={() => setDeviceModel(c.deviceModel)}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-teal-50"
                      >
                        {c.deviceModel}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="condition" className="block text-sm font-semibold text-slate-800">
                  Physical &amp; Functional Condition
                </label>
                <select
                  id="condition"
                  value={condition}
                  onChange={(e) => setCondition(e.target.value as DeviceCondition)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {CONDITIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={assessBusy}
                className="w-full rounded-lg bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
              >
                {assessBusy ? "Assessing…" : "Assess Recovery Route & Value"}
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-6">
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-600">
              Assessment Output
            </h3>
            {!assessment ? (
              <p className="mt-4 text-sm text-slate-500">
                Submit a device model and condition to view the indicative recovery route and INR range.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-lg font-bold text-slate-900">{assessment.deviceModel}</span>
                  <span className="rounded-full border border-teal-300 bg-teal-50 px-3 py-1 text-xs font-bold uppercase text-teal-900">
                    Route: {assessment.suggestedRoute.replace(/_/g, " ")}
                  </span>
                </div>

                {assessment.estimateAvailable && assessment.indicativeRangePaise ? (
                  <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4">
                    <p className="text-xs font-semibold uppercase text-teal-900">
                      Indicative INR Value Range
                    </p>
                    <p className="mt-1 text-2xl font-extrabold text-teal-950">
                      {formatINR(assessment.indicativeRangePaise.min)} –{" "}
                      {formatINR(assessment.indicativeRangePaise.max)}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
                    <p className="text-sm font-bold uppercase text-amber-950">
                      {assessment.message}
                    </p>
                  </div>
                )}
                <p className="text-sm text-slate-700">{assessment.rationale}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
