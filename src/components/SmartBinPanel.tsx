"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Cpu,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Scale,
  Send,
  Settings2,
  Zap,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatIST, formatKg, type ScanCategory, type SmartBinDTO } from "@/lib/contracts";
import { SimulatedBadge, StatusBadge } from "./StatusBadge";

interface ReadingOutcome {
  ignored: boolean;
  ignoreReason?: string;
  currentWeightKg: number;
  pickupThresholdKg: number;
  armState: string;
  consecutiveAboveThreshold: number;
  stabilityWindowReadings: number;
  pickupTriggered: boolean;
  pickupUpdated: boolean;
  pickupId: string | null;
  assignedCollectorName: string | null;
  rearmed: boolean;
  flaggedNeedsCheck: boolean;
}

type SimVisualEffect =
  | "idle"
  | "weighing"
  | "dropping"
  | "scanning"
  | "pulse"
  | "threshold";

function formatShortKg(val: number): string {
  return Number.isInteger(val) ? `${val} kg` : `${val.toFixed(1)} kg`;
}

interface CollectorOption {
  id: string;
  fullName: string;
  department?: string | null;
  activeJobs?: number;
}

export function SmartBinPanel({
  bins,
  collectors = [],
  onRefresh,
  onBanner,
  onError,
}: {
  bins: SmartBinDTO[];
  collectors?: CollectorOption[];
  onRefresh: () => Promise<void>;
  onBanner: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [selectedBinId, setSelectedBinId] = useState<string>(bins[0]?.id || "bin-01");
  const [reportTarget, setReportTarget] = useState<string>("all");
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [editingBinId, setEditingBinId] = useState<string | null>(null);
  const [cfgThreshold, setCfgThreshold] = useState("20");
  const [cfgReset, setCfgReset] = useState("5");
  const [cfgWindow, setCfgWindow] = useState("2");

  // Animated preview state
  const activeBin = bins.find((b) => b.id === selectedBinId) || bins[0];
  const [displayedWeightKg, setDisplayedWeightKg] = useState<number>(
    activeBin?.currentWeightKg ?? 0
  );
  const [effect, setEffect] = useState<SimVisualEffect>("idle");
  const [statusLine, setStatusLine] = useState<string>("Ready — select a simulator action.");
  const [outcomeSteps, setOutcomeSteps] = useState<string[]>([]);
  const [activePickupLinkId, setActivePickupLinkId] = useState<string | null>(
    activeBin?.activePickup?.id ?? null
  );
  const [simInlineError, setSimInlineError] = useState<string | null>(null);
  const lastRetryFnRef = useRef<(() => Promise<void>) | null>(null);
  const prevBinIdRef = useRef<string | undefined>(activeBin?.id);
  const displayedWeightRef = useRef<number>(activeBin?.currentWeightKg ?? 0);

  // Tween displayed weight smoothly over ~320ms (or immediately when prefers-reduced-motion is set)
  const animateWeightTo = (target: number) => {
    const start = displayedWeightRef.current;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduced || Math.abs(target - start) < 0.01) {
      displayedWeightRef.current = target;
      setDisplayedWeightKg(target);
      return;
    }

    const duration = 320;
    const t0 = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - t0) / duration);
      const eased = 1 - (1 - progress) ** 3;
      const val = Number((start + (target - start) * eased).toFixed(1));
      displayedWeightRef.current = val;
      setDisplayedWeightKg(val);
      if (progress < 1) {
        requestAnimationFrame(tick);
      } else {
        displayedWeightRef.current = target;
        setDisplayedWeightKg(target);
      }
    };
    requestAnimationFrame(tick);
  };

  // Sync displayed weight when user switches target bin
  useEffect(() => {
    if (!activeBin) return;
    if (prevBinIdRef.current !== activeBin.id) {
      prevBinIdRef.current = activeBin.id;
      displayedWeightRef.current = activeBin.currentWeightKg;
      setDisplayedWeightKg(activeBin.currentWeightKg);
      setActivePickupLinkId(activeBin.activePickup?.id ?? null);
      setEffect("idle");
      setOutcomeSteps([]);
      setSimInlineError(null);
      setStatusLine(
        `${activeBin.code} ready · Current weight ${formatShortKg(activeBin.currentWeightKg)}.`
      );
    } else if (!pendingAction) {
      setActivePickupLinkId(activeBin.activePickup?.id ?? null);
    }
  }, [activeBin, pendingAction]);

  async function sendReading(bin: SmartBinDTO, netWeightKg: number, fillPct?: number) {
    return apiFetch<ReadingOutcome>(`/api/devices/smart-bins/${bin.deviceId}/readings`, {
      method: "POST",
      body: JSON.stringify({
        eventId: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        netWeightKg,
        ...(fillPct !== undefined ? { fillPct } : {}),
        timestamp: new Date().toISOString(),
        isSimulated: true,
      }),
    });
  }

  function triggerTransientEffect(next: SimVisualEffect, durationMs = 450) {
    setEffect(next);
    setTimeout(() => {
      setEffect((cur) => (cur === next ? "idle" : cur));
    }, durationMs);
  }

  async function runSetWeight(targetKg: number, actionKey: string) {
    if (!activeBin) return;
    lastRetryFnRef.current = () => runSetWeight(targetKg, actionKey);
    setPendingAction(actionKey);
    setSimInlineError(null);
    setOutcomeSteps([]);
    setEffect("weighing");
    setStatusLine("Taking weight reading…");

    const fillEst = Math.min(100, Math.round((targetKg / activeBin.capacityKg) * 100));
    const res = await sendReading(activeBin, targetKg, fillEst);
    setPendingAction(null);

    if (!res.ok || !res.data) {
      setEffect("idle");
      setSimInlineError(res.error || "Could not record weight reading.");
      setStatusLine(`Kept last confirmed weight (${formatShortKg(displayedWeightRef.current)}).`);
      return;
    }

    const d = res.data;
    animateWeightTo(d.currentWeightKg);
    triggerTransientEffect("pulse", 420);
    setStatusLine(`${formatShortKg(d.currentWeightKg)} recorded.`);
    setActivePickupLinkId(d.pickupId ?? activeBin.activePickup?.id ?? null);
    void onRefresh();
  }

  async function runScan(category: ScanCategory, detectedLabel: string, actionKey: string) {
    if (!activeBin) return;
    lastRetryFnRef.current = () => runScan(category, detectedLabel, actionKey);
    setPendingAction(actionKey);
    setSimInlineError(null);
    setOutcomeSteps([]);

    if (activeBin.scannerStatus === "offline") {
      setPendingAction(null);
      setEffect("idle");
      setStatusLine("Scan unavailable — camera simulator is offline (weight controls remain active).");
      return;
    }

    setEffect("scanning");
    setStatusLine("Scanning deposited item…");

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const minScanDelay = reducedMotion
      ? Promise.resolve()
      : new Promise<void>((resolve) => setTimeout(resolve, 1400));

    const [res] = await Promise.all([
      apiFetch<{ summary: string; attachedToPickupId: string | null }>(
        `/api/devices/smart-bins/${activeBin.deviceId}/scans`,
        {
          method: "POST",
          body: JSON.stringify({
            eventId: `scn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            predictedCategory: category,
            confidence: category === "unknown" ? 0.31 : 0.93,
            status: category === "unknown" ? "unknown" : "classified",
            imageRef: `sim://cam/${activeBin.deviceId}/${Date.now()}.jpg`,
            isSimulated: true,
          }),
        }
      ),
      minScanDelay,
    ]);
    setPendingAction(null);
    setEffect("idle");

    if (!res.ok || !res.data) {
      setSimInlineError(res.error || "Could not record camera scan.");
      setStatusLine("Scan failed — previous bin state preserved.");
      return;
    }

    setStatusLine(detectedLabel);
    void onRefresh();
  }

  async function runAdd2Kg() {
    if (!activeBin) return;
    lastRetryFnRef.current = () => runAdd2Kg();
    setPendingAction("add2");
    setSimInlineError(null);
    setOutcomeSteps([]);
    setEffect("dropping");
    setStatusLine("Adding 2 kg waste & taking stable reading…");

    const nextWeight = Number((activeBin.currentWeightKg + 2).toFixed(1));
    const fillEst = Math.min(100, Math.round((nextWeight / activeBin.capacityKg) * 100));

    let lastRes = await sendReading(activeBin, nextWeight, fillEst);
    // If adding 2 kg reaches or exceeds threshold, send the required consecutive stable readings
    if (nextWeight >= activeBin.pickupThresholdKg) {
      const needed = Math.max(1, activeBin.stabilityWindowReadings);
      for (let i = 1; i < needed; i++) {
        if (
          lastRes.ok &&
          lastRes.data &&
          !lastRes.data.pickupTriggered &&
          !lastRes.data.pickupUpdated
        ) {
          lastRes = await sendReading(activeBin, nextWeight, fillEst);
        }
      }
    }

    setPendingAction(null);

    if (!lastRes.ok || !lastRes.data) {
      setEffect("idle");
      setSimInlineError(lastRes.error || "Could not add 2 kg reading.");
      setStatusLine(`Kept last confirmed weight (${formatShortKg(displayedWeightRef.current)}).`);
      return;
    }

    const d = lastRes.data;
    animateWeightTo(d.currentWeightKg);

    if (d.pickupTriggered) {
      setEffect("threshold");
      setActivePickupLinkId(d.pickupId);
      setStatusLine(`2 kg added · Total ${formatShortKg(d.currentWeightKg)} · Pickup threshold reached.`);
      setOutcomeSteps([
        "Pickup threshold reached",
        "Pickup created",
        d.assignedCollectorName
          ? `Collector assigned (${d.assignedCollectorName})`
          : "Waiting for assignment",
      ]);
    } else if (d.pickupUpdated) {
      triggerTransientEffect("pulse", 420);
      setActivePickupLinkId(d.pickupId);
      setStatusLine(
        `2 kg added · Total ${formatShortKg(d.currentWeightKg)} · Existing pickup active.`
      );
    } else {
      triggerTransientEffect("pulse", 380);
      setStatusLine(`2 kg added · Total ${formatShortKg(d.currentWeightKg)}.`);
    }

    void onRefresh();
  }

  async function runRepeatReading() {
    if (!activeBin) return;
    lastRetryFnRef.current = () => runRepeatReading();
    setPendingAction("repeat");
    setSimInlineError(null);
    setEffect("weighing");
    setStatusLine("Taking weight reading…");

    const weight = Math.max(activeBin.pickupThresholdKg, activeBin.currentWeightKg);
    const res = await sendReading(activeBin, weight);
    setPendingAction(null);

    if (!res.ok || !res.data) {
      setEffect("idle");
      setSimInlineError(res.error || "Could not repeat reading.");
      setStatusLine(`Kept last confirmed weight (${formatShortKg(displayedWeightRef.current)}).`);
      return;
    }

    const d = res.data;
    animateWeightTo(d.currentWeightKg);
    triggerTransientEffect("pulse", 420);
    if (d.pickupId) setActivePickupLinkId(d.pickupId);

    setStatusLine(
      d.pickupUpdated
        ? `${formatShortKg(d.currentWeightKg)} confirmed · Existing pickup active.`
        : `${formatShortKg(d.currentWeightKg)} confirmed (state: ${d.armState}).`
    );
    void onRefresh();
  }

  async function runEmptyBin() {
    if (!activeBin) return;
    lastRetryFnRef.current = () => runEmptyBin();
    setPendingAction("empty");
    setSimInlineError(null);
    setOutcomeSteps([]);
    setEffect("weighing");
    setStatusLine("Taking weight reading…");

    const res = await sendReading(activeBin, 0, 5);
    setPendingAction(null);

    if (!res.ok || !res.data) {
      setEffect("idle");
      setSimInlineError(res.error || "Could not simulate empty bin.");
      setStatusLine(`Kept last confirmed weight (${formatShortKg(displayedWeightRef.current)}).`);
      return;
    }

    const d = res.data;
    animateWeightTo(0);
    triggerTransientEffect("pulse", 420);
    setActivePickupLinkId(null);

    if (d.rearmed || d.armState === "armed") {
      setStatusLine("0 kg recorded. Ready for next pickup.");
    } else {
      setStatusLine("0 kg recorded.");
    }
    void onRefresh();
  }

  async function runHighAfterCollect() {
    if (!activeBin) return;
    lastRetryFnRef.current = () => runHighAfterCollect();
    setPendingAction("highAfter");
    setSimInlineError(null);
    setEffect("weighing");
    setStatusLine("Taking weight reading…");

    const res = await sendReading(activeBin, 19, 76);
    setPendingAction(null);

    if (!res.ok || !res.data) {
      setEffect("idle");
      setSimInlineError(res.error || "Could not send reading.");
      return;
    }

    animateWeightTo(res.data.currentWeightKg);
    triggerTransientEffect("pulse", 420);
    setStatusLine("19 kg still detected after collection — flagged for operator check.");
    onBanner(`CHECK FLAGGED: ${activeBin.code} still reports 19 kg after collection.`);
    await onRefresh();
  }

  async function runSendReportToCollector() {
    if (!activeBin) return;
    lastRetryFnRef.current = () => runSendReportToCollector();
    setPendingAction("reportCollector");
    setSimInlineError(null);
    setEffect("pulse");
    setStatusLine("Sending bin weight & scan report to collector…");

    const res = await apiFetch<{
      isBroadcast: boolean;
      recipientNames: string[];
      binCode: string;
      currentWeightKg: number;
      scanSummary: string;
      pickupId: string | null;
    }>(`/api/smart-bins/${activeBin.id}/report-collector`, {
      method: "POST",
      body: JSON.stringify({ targetCollectorId: reportTarget }),
    });
    setPendingAction(null);

    if (!res.ok || !res.data) {
      setEffect("idle");
      setSimInlineError(res.error || "Could not send report to collector.");
      setStatusLine("Failed to send report — tap Retry.");
      return;
    }

    triggerTransientEffect("pulse", 420);
    if (res.data.pickupId) setActivePickupLinkId(res.data.pickupId);
    const names = res.data.recipientNames.join(" & ");
    setStatusLine(
      res.data.isBroadcast
        ? `Report sent to both collectors (${names}).`
        : `Report sent to ${names} (${formatShortKg(res.data.currentWeightKg)}).`
    );
    void onRefresh();
  }

  async function runToggleScanner() {
    if (!activeBin) return;
    const nextStatus = activeBin.scannerStatus === "online" ? "offline" : "online";
    setPendingAction("scannerToggle");
    setSimInlineError(null);
    const res = await apiFetch(`/api/smart-bins/${activeBin.id}`, {
      method: "PATCH",
      body: JSON.stringify({ scannerStatus: nextStatus }),
    });
    setPendingAction(null);
    if (!res.ok) {
      setSimInlineError(res.error || "Could not toggle scanner status.");
      return;
    }
    setStatusLine(
      nextStatus === "offline"
        ? "Scan unavailable — camera offline (weight sensor still active)."
        : "Camera scanner online."
    );
    void onRefresh();
  }

  async function handleSaveConfig(binId: string) {
    setPendingAction("config");
    const res = await apiFetch(`/api/smart-bins/${binId}`, {
      method: "PATCH",
      body: JSON.stringify({
        pickupThresholdKg: Number(cfgThreshold),
        resetThresholdKg: Number(cfgReset),
        stabilityWindowReadings: Number(cfgWindow),
      }),
    });
    setPendingAction(null);
    if (!res.ok) {
      onError(res.error || "Could not update bin threshold settings.");
      return;
    }
    setEditingBinId(null);
    onBanner("Smart bin pickup threshold and stability window updated.");
    await onRefresh();
  }

  const thresholdKg = activeBin?.pickupThresholdKg ?? 20;
  const weightProgressPct = Math.min(100, Math.round((displayedWeightKg / Math.max(1, thresholdKg)) * 100));
  const atThreshold = displayedWeightKg >= thresholdKg;

  return (
    <div className="space-y-6">
      {/* Smart Bin Hardware Simulator — Animated Bin Preview + Controls */}
      <div className="rounded-lg border border-stone-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-stone-200">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-800 text-white">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Smart Bin Simulator</h2>
              <p className="text-xs text-slate-600">
                Sends live events through the same device API endpoints used by the ESP32 load cell and bin camera.
              </p>
            </div>
          </div>
          <SimulatedBadge label="Demo simulation" />
        </div>

        {activeBin && (
          <div className="mt-4 grid gap-5 lg:grid-cols-12 items-start">
            {/* LEFT: Compact Animated Bin Preview (Fixed Layout Stability) */}
            <div className="lg:col-span-5 rounded-xl border border-teal-200/80 bg-white p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono font-bold text-teal-900">{activeBin.code}</span>
                <StatusBadge status={activeBin.armState} />
              </div>

              {/* Animated SVG Smart Bin Illustration */}
              <div className="relative mx-auto flex h-44 w-full max-w-[230px] items-center justify-center">
                <svg
                  viewBox="0 0 200 175"
                  className="h-full w-full"
                  role="img"
                  aria-label={`Animated smart bin preview showing ${formatShortKg(displayedWeightKg)} out of ${formatShortKg(thresholdKg)}`}
                >
                  {/* Camera module above bin opening */}
                  <rect
                    x="76"
                    y="6"
                    width="48"
                    height="14"
                    rx="4"
                    fill={activeBin.scannerStatus === "offline" ? "#94a3b8" : "#0f766e"}
                  />
                  <circle
                    cx="100"
                    cy="13"
                    r="3.5"
                    fill={
                      activeBin.scannerStatus === "offline"
                        ? "#ef4444"
                        : effect === "scanning"
                        ? "#5eead4"
                        : "#ccfbf1"
                    }
                  />

                  {/* Animated Scan Laser Line */}
                  {effect === "scanning" && (
                    <g className="animate-bin-scan">
                      <line x1="60" y1="24" x2="140" y2="24" stroke="#14b8a6" strokeWidth="3" strokeLinecap="round" />
                      <rect x="64" y="24" width="72" height="10" fill="#5eead4" fillOpacity="0.28" />
                    </g>
                  )}

                  {/* Animated Dropping Waste Piece on Add 2 kg */}
                  {effect === "dropping" && (
                    <g className="animate-bin-drop">
                      <rect x="92" y="22" width="16" height="20" rx="4" fill="#fb923c" stroke="#9a3412" strokeWidth="1.5" />
                      <rect x="96" y="18" width="8" height="4" rx="1" fill="#0f766e" />
                    </g>
                  )}

                  {/* Bin Lid / Rim */}
                  <rect x="46" y="42" width="108" height="10" rx="4" fill="#0f766e" />

                  {/* Bin Body */}
                  <path
                    d="M54 52 L146 52 L138 144 Q137 150 130 150 L70 150 Q63 150 62 144 Z"
                    fill="#f0fdfa"
                    stroke="#0f766e"
                    strokeWidth="2.5"
                  />

                  {/* Clipped Dynamic Waste Level Fill inside Bin */}
                  <clipPath id="simBinClip">
                    <path d="M56 54 L144 54 L136 143 Q135 148 129 148 L71 148 Q65 148 64 143 Z" />
                  </clipPath>
                  <rect
                    x="54"
                    y={148 - Math.round((weightProgressPct / 100) * 90)}
                    width="92"
                    height={Math.round((weightProgressPct / 100) * 90) + 4}
                    clipPath="url(#simBinClip)"
                    fill={atThreshold ? "#fb923c" : "#14b8a6"}
                    fillOpacity="0.45"
                    style={{ transition: "y 320ms ease-out, height 320ms ease-out, fill 250ms ease" }}
                  />

                  {/* Threshold Marker Line on Bin */}
                  <line
                    x1="50"
                    y1="58"
                    x2="150"
                    y2="58"
                    stroke={atThreshold || effect === "threshold" ? "#ea580c" : "#0f766e"}
                    strokeWidth={atThreshold || effect === "threshold" ? "2.5" : "1.5"}
                    strokeDasharray="4 3"
                  />
                  <text
                    x="153"
                    y="61"
                    fontSize="9"
                    fontWeight="700"
                    fill={atThreshold || effect === "threshold" ? "#c2410c" : "#0f766e"}
                  >
                    {thresholdKg}kg
                  </text>

                  {/* Load-Cell Scale Platform Base */}
                  <rect
                    x="44"
                    y="153"
                    width="112"
                    height="14"
                    rx="5"
                    fill={
                      effect === "weighing" || effect === "pulse" || effect === "threshold"
                        ? "#0f766e"
                        : "#cbd5e1"
                    }
                    style={{ transition: "fill 220ms ease" }}
                  />
                  <text
                    x="100"
                    y="163"
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight="800"
                    fill={
                      effect === "weighing" || effect === "pulse" || effect === "threshold"
                        ? "#ffffff"
                        : "#334155"
                    }
                  >
                    LOAD CELL · {formatShortKg(displayedWeightKg)}
                  </text>
                </svg>
              </div>

              {/* Weight Progress Bar (Explicitly Labelled) */}
              <div
                className={`rounded-lg border p-3 transition ${
                  effect === "pulse" || effect === "weighing"
                    ? "animate-bin-scale-pulse border-teal-500 bg-[#f0fdfa]"
                    : atThreshold
                    ? "border-orange-300 bg-[#fff7ed]"
                    : "border-slate-200 bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700">Weight toward pickup threshold</span>
                  <span className="font-mono font-extrabold text-slate-900">
                    {formatShortKg(displayedWeightKg)} / {formatShortKg(thresholdKg)}
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      atThreshold ? "bg-orange-500" : "bg-teal-600"
                    }`}
                    style={{ width: `${weightProgressPct}%` }}
                  />
                </div>
                {activeBin.currentFillPct !== null && (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Fill sensor (separate): <strong>{activeBin.currentFillPct}%</strong> · Camera:{" "}
                    <strong>{activeBin.scannerStatus}</strong>
                  </p>
                )}
              </div>

              {/* Single Crisp Status Line + Optional Outcome Steps & View Pickup Link */}
              <div className="min-h-[44px] rounded-lg border border-teal-200/70 bg-[#f5faf8] px-3 py-2 text-xs">
                <p className="font-semibold text-teal-950" aria-live="polite">
                  {statusLine}
                </p>

                {outcomeSteps.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {outcomeSteps.map((s) => (
                      <span
                        key={s}
                        className="inline-flex items-center gap-1 rounded-full bg-[#d1fae5] px-2 py-0.5 text-[10px] font-bold text-teal-950"
                      >
                        <CheckCircle2 className="h-3 w-3 text-teal-700" /> {s}
                      </span>
                    ))}
                  </div>
                )}

                {activePickupLinkId && (
                  <div className="mt-1.5">
                    <Link
                      href={`/requester/pickups/${activePickupLinkId}`}
                      className="inline-flex items-center gap-1 font-bold text-teal-800 underline hover:text-teal-950"
                    >
                      View pickup ({activePickupLinkId}) →
                    </Link>
                  </div>
                )}
              </div>

              {/* Inline Error + Retry (Preserves Last Confirmed Weight) */}
              {simInlineError && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900"
                >
                  <span className="font-semibold">{simInlineError}</span>
                  {lastRetryFnRef.current && (
                    <button
                      type="button"
                      onClick={() => lastRetryFnRef.current?.()}
                      className="inline-flex items-center gap-1 rounded bg-rose-700 px-2 py-1 font-bold text-white hover:bg-rose-800"
                    >
                      <RefreshCw className="h-3 w-3" /> Retry
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* RIGHT: Simulator Controls */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <label htmlFor="sim-bin-select" className="text-xs font-bold text-slate-700">
                  Target Smart Bin:
                </label>
                <select
                  id="sim-bin-select"
                  value={activeBin.id}
                  onChange={(e) => setSelectedBinId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold"
                >
                  {bins.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} ({b.deviceId}) — {b.locationName} [{formatShortKg(b.currentWeightKg)}]
                    </option>
                  ))}
                </select>
              </div>

              {/* Weight & Add Waste Controls */}
              <div>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  1. Load-Cell Weight Controls
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={() => runSetWeight(1, "set1")}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3 py-2.5 text-xs font-bold text-teal-950 hover:bg-[#ecfdf5] disabled:opacity-50"
                  >
                    <Scale className="h-3.5 w-3.5 text-teal-700" />
                    {pendingAction === "set1" ? "Reading…" : "Set Weight to 1 kg"}
                  </button>

                  <button
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={() => runSetWeight(18, "set18")}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3 py-2.5 text-xs font-bold text-teal-950 hover:bg-[#ecfdf5] disabled:opacity-50"
                  >
                    <Scale className="h-3.5 w-3.5 text-teal-700" />
                    {pendingAction === "set18" ? "Reading…" : "Set Weight to 18 kg"}
                  </button>

                  <button
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={runAdd2Kg}
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-teal-800 px-3 py-2.5 text-xs font-bold text-white hover:bg-teal-900 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {pendingAction === "add2" ? "Adding 2 kg…" : "Add 2 kg Waste"}
                  </button>

                  <button
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={runRepeatReading}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-orange-300 bg-[#fff7ed] px-3 py-2.5 text-xs font-bold text-orange-950 hover:bg-orange-100/70 disabled:opacity-50"
                  >
                    <Zap className="h-3.5 w-3.5 text-orange-700" />
                    {pendingAction === "repeat"
                      ? "Confirming…"
                      : `Repeat ${thresholdKg} kg Reading`}
                  </button>
                </div>
              </div>

              {/* Camera Scan Controls */}
              <div>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  2. Camera Scan Controls
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={() => runScan("PET", "PET bottle detected", "scanPet")}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Camera className="h-3.5 w-3.5 text-teal-700" />
                    {pendingAction === "scanPet" ? "Scanning…" : "Scan PET Bottle"}
                  </button>

                  <button
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={() => runScan("cardboard", "Cardboard detected", "scanCardboard")}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Camera className="h-3.5 w-3.5 text-orange-700" />
                    {pendingAction === "scanCardboard" ? "Scanning…" : "Scan Cardboard"}
                  </button>

                  <button
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={() => runScan("unknown", "Material unknown", "scanUnknown")}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Camera className="h-3.5 w-3.5 text-slate-500" />
                    {pendingAction === "scanUnknown" ? "Scanning…" : "Scan Opaque Bag"}
                  </button>

                  <button
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={runToggleScanner}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100 disabled:opacity-50"
                  >
                    {activeBin.scannerStatus === "online" ? (
                      <>
                        <CameraOff className="h-3.5 w-3.5" /> Set Scanner Offline
                      </>
                    ) : (
                      <>
                        <Camera className="h-3.5 w-3.5" /> Bring Scanner Online
                      </>
                    )}
                  </button>

                  <div className="sm:col-span-2 rounded-lg border border-sky-200 bg-sky-50/60 p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="report-collector-select" className="text-[11px] font-bold text-sky-950">
                        Dispatch Report To:
                      </label>
                      <select
                        id="report-collector-select"
                        value={reportTarget}
                        onChange={(e) => setReportTarget(e.target.value)}
                        className="flex-1 min-w-[200px] rounded-md border border-sky-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                      >
                        <option value="all">
                          Both Collectors ({collectors.map((c) => c.fullName).join(" & ") || "All Demo Collectors"})
                        </option>
                        {collectors.map((col) => (
                          <option key={col.id} value={col.id}>
                            {col.fullName} {col.department ? `(${col.department})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={pendingAction !== null}
                      onClick={runSendReportToCollector}
                      className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-sky-700 px-3 py-2 text-xs font-bold text-white hover:bg-sky-800 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {pendingAction === "reportCollector"
                        ? "Sending Report to Collector…"
                        : "Send Report to Collector"}
                    </button>
                  </div>
                </div>
              </div>

              {/* Collection Reset Controls */}
              <div>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  3. Post-Collection Reset
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={runEmptyBin}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-[#ecfdf5] px-4 py-2 text-xs font-bold text-teal-950 hover:bg-teal-100 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {pendingAction === "empty" ? "Emptying…" : "Empty Bin (0 kg)"}
                  </button>

                  {activeBin.armState === "awaiting_reset" && (
                    <button
                      type="button"
                      disabled={pendingAction !== null}
                      onClick={runHighAfterCollect}
                      className="rounded-lg bg-rose-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-800 disabled:opacity-50"
                    >
                      Simulate 19 kg Still Present
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Smart Bin Cards Grid */}
      <div className="grid gap-4 md:grid-cols-2">
        {bins.map((b) => {
          const weightPct = Math.min(100, Math.round((b.currentWeightKg / b.pickupThresholdKg) * 100));
          const isEditing = editingBinId === b.id;

          return (
            <div
              key={b.id}
              className={`rounded-xl border bg-white p-5 shadow-sm ${
                b.armState === "needs_check"
                  ? "border-rose-400 ring-1 ring-rose-300"
                  : b.activePickup
                  ? "border-sky-300"
                  : "border-slate-200"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-teal-900">{b.code}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                      {b.deviceId}
                    </span>
                    <StatusBadge status={b.armState} />
                  </div>
                  <h3 className="mt-1 text-base font-bold text-slate-900">{b.label}</h3>
                  <p className="text-xs text-slate-600">
                    {b.locationName} · Route collector: {b.preferredCollectorName || "Any available"}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (isEditing) {
                      setEditingBinId(null);
                    } else {
                      setEditingBinId(b.id);
                      setCfgThreshold(String(b.pickupThresholdKg));
                      setCfgReset(String(b.resetThresholdKg));
                      setCfgWindow(String(b.stabilityWindowReadings));
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Settings2 className="h-3.5 w-3.5" /> Configure
                </button>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase text-slate-500">
                    Load-Cell Net Weight
                  </p>
                  <p className="mt-0.5 text-lg font-extrabold text-slate-900">
                    {formatKg(b.currentWeightKg)}{" "}
                    <span className="text-xs font-semibold text-slate-500">
                      / {formatKg(b.pickupThresholdKg)}
                    </span>
                  </p>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full ${
                        b.currentWeightKg >= b.pickupThresholdKg ? "bg-orange-500" : "bg-teal-600"
                      }`}
                      style={{ width: `${weightPct}%` }}
                    />
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase text-slate-500">
                    Fill Sensor (Optional)
                  </p>
                  <p className="mt-0.5 text-lg font-bold text-slate-800">
                    {b.currentFillPct !== null ? `${b.currentFillPct}%` : "N/A"}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Stability: {b.consecutiveAboveThreshold}/{b.stabilityWindowReadings} readings
                  </p>
                </div>
              </div>

              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-700 flex items-center gap-1">
                    {b.scannerStatus === "offline" ? (
                      <CameraOff className="h-3.5 w-3.5 text-amber-700" />
                    ) : (
                      <Camera className="h-3.5 w-3.5 text-teal-700" />
                    )}
                    Camera Scan Summary
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                      b.scannerStatus === "offline"
                        ? "bg-amber-100 text-amber-900"
                        : "bg-[#d1fae5] text-teal-900"
                    }`}
                  >
                    Scanner {b.scannerStatus}
                  </span>
                </div>
                <p className="mt-1 text-slate-700">{b.scanSummary}</p>
              </div>

              {b.activePickup && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs">
                  <div>
                    <span className="font-bold text-sky-950">Active Auto-Pickup: </span>
                    <StatusBadge status={b.activePickup.status} />
                    {b.activePickup.assignedCollectorName && (
                      <span className="ml-2 text-sky-900">
                        · {b.activePickup.assignedCollectorName}
                      </span>
                    )}
                  </div>
                  <Link
                    href={`/requester/pickups/${b.activePickup.id}`}
                    className="font-bold text-teal-900 hover:underline"
                  >
                    View pickup →
                  </Link>
                </div>
              )}

              {b.armState === "needs_check" && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-900">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Bin still reports high weight after collection — inspect physical bin before rearming.
                </div>
              )}

              {isEditing && (
                <div className="mt-3 rounded-lg border border-teal-200 bg-teal-50/50 p-3 text-xs space-y-2.5">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block font-bold text-slate-700">Trigger (kg)</label>
                      <input
                        type="number"
                        step="0.5"
                        min="1"
                        value={cfgThreshold}
                        onChange={(e) => setCfgThreshold(e.target.value)}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700">Reset (&lt; kg)</label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={cfgReset}
                        onChange={(e) => setCfgReset(e.target.value)}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700">Stable Pings</label>
                      <input
                        type="number"
                        min="1"
                        max="10"
                        value={cfgWindow}
                        onChange={(e) => setCfgWindow(e.target.value)}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingBinId(null)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={pendingAction !== null}
                      onClick={() => handleSaveConfig(b.id)}
                      className="rounded bg-teal-800 px-3 py-1 font-bold text-white hover:bg-teal-900"
                    >
                      Save Settings
                    </button>
                  </div>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                <span>Last reading: {formatIST(b.lastReadingAt)}</span>
                {b.isStale ? (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900">
                    <Radio className="h-3 w-3" /> Stale ({b.minutesSinceUpdate}m)
                  </span>
                ) : (
                  <span className="font-semibold text-teal-800">Online</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
