"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  Camera,
  CheckCircle2,
  Coins,
  ExternalLink,
  MapPin,
  Navigation,
  RefreshCw,
  Truck,
  WifiOff,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { CollectorInstallPrompt } from "@/components/CollectorInstallPrompt";
import { StatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api-client";
import {
  formatINR,
  formatIST,
  formatKg,
  type LedgerEntryDTO,
  type NotificationDTO,
  type PickupDTO,
} from "@/lib/contracts";

export default function CollectorPage() {
  return (
    <AppShell
      allowedRoles={["collector"]}
      title="Today's Jobs"
      subtitle="Open a job to start your trip, record measured weight, or report an issue."
      mobileFirst
    >
      {() => (
        <Suspense fallback={<div className="rounded-lg border border-stone-200 bg-white p-6 text-sm text-stone-500">Loading jobs…</div>}>
          <CollectorContent />
        </Suspense>
      )}
    </AppShell>
  );
}

function CollectorContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlTab = searchParams.get("tab");
  const [tab, setTab] = useState<"today" | "history">(urlTab === "history" ? "history" : "today");
  const [pickups, setPickups] = useState<PickupDTO[]>([]);
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [highlightedJobId, setHighlightedJobId] = useState<string | null>(null);
  const [ledger, setLedger] = useState<LedgerEntryDTO[]>([]);
  const [earningsTotal, setEarningsTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Per-job inline forms (persisted in sessionStorage so network drops never lose entries)
  const [activeMode, setActiveMode] = useState<Record<string, "collect" | "fail" | null>>({});
  const [weightInputs, setWeightInputs] = useState<Record<string, string>>({});
  const [collectNotes, setCollectNotes] = useState<Record<string, string>>({});
  const [failReasons, setFailReasons] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOffline(!navigator.onLine);
    try {
      const savedW = sessionStorage.getItem("collector_draft_weights");
      const savedN = sessionStorage.getItem("collector_draft_notes");
      const savedF = sessionStorage.getItem("collector_draft_fails");
      if (savedW) setWeightInputs(JSON.parse(savedW));
      if (savedN) setCollectNotes(JSON.parse(savedN));
      if (savedF) setFailReasons(JSON.parse(savedF));
    } catch {
      // ignore storage errors
    }
    const goOffline = () => setIsOffline(true);
    const goOnline = () => setIsOffline(false);
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem("collector_draft_weights", JSON.stringify(weightInputs));
      sessionStorage.setItem("collector_draft_notes", JSON.stringify(collectNotes));
      sessionStorage.setItem("collector_draft_fails", JSON.stringify(failReasons));
    } catch {
      // ignore storage errors
    }
  }, [weightInputs, collectNotes, failReasons]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [pkpRes, ledRes, ntfRes] = await Promise.all([
      apiFetch<{ pickups: PickupDTO[] }>("/api/pickups"),
      apiFetch<{ entries: LedgerEntryDTO[]; summary: { totalPaise: number } }>("/api/ledger"),
      apiFetch<{ notifications: NotificationDTO[] }>("/api/notifications"),
    ]);

    if (!pkpRes.ok) {
      setError(pkpRes.error || "Could not load your assigned pickups. Tap Retry.");
    } else {
      setPickups(pkpRes.data?.pickups ?? []);
      if (ledRes.ok && ledRes.data) {
        setLedger(ledRes.data.entries);
        setEarningsTotal(ledRes.data.summary.totalPaise);
      }
      if (ntfRes.ok && ntfRes.data) {
        setNotifications(ntfRes.data.notifications);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (urlTab === "history") {
      setTab("history");
    } else if (urlTab === "trip") {
      const enRouteJob = pickups.find((p) => p.status === "en_route");
      if (enRouteJob) {
        router.push(`/collector/trips/${enRouteJob.id}`);
      } else {
        setTab("today");
      }
    } else {
      setTab("today");
    }
  }, [urlTab, pickups, router]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleAcceptOrder(pickupId: string) {
    setBusyId(pickupId);
    setError(null);
    setSuccessMsg(null);
    const res = await apiFetch<{ claimedBy?: string }>(`/api/pickups/${pickupId}/accept`, {
      method: "POST",
    });
    setBusyId(null);
    if (!res.ok) {
      setError(res.error || "Another collector already accepted this order.");
      await loadData();
      return;
    }
    setSuccessMsg("Order accepted! This pickup is now assigned to you and removed for other collectors.");
    await loadData();
  }

  async function handleStartTrip(pickupId: string) {
    setBusyId(pickupId);
    setError(null);
    setSuccessMsg(null);
    const res = await apiFetch(`/api/pickups/${pickupId}/start`, { method: "POST" });
    setBusyId(null);
    if (!res.ok) {
      setError(res.error || "Could not start trip.");
      return;
    }
    router.push(`/collector/trips/${pickupId}`);
  }

  async function handleCollect(pickupId: string) {
    setBusyId(pickupId);
    setError(null);
    setFieldErrors({});
    setSuccessMsg(null);
    const weightVal = Number(weightInputs[pickupId]);
    const noteVal = (collectNotes[pickupId] || "").trim();
    const res = await apiFetch<{ collectedWeightKg: number; earningPaise: number }>(
      `/api/pickups/${pickupId}/collect`,
      {
        method: "POST",
        body: JSON.stringify({
          collectedWeightKg: weightVal,
          ...(noteVal ? { notes: noteVal } : {}),
        }),
      }
    );
    setBusyId(null);
    if (!res.ok || !res.data) {
      if (res.status === 0) setIsOffline(true);
      setFieldErrors(res.fieldErrors ?? { [pickupId]: res.error || "Invalid weight." });
      setError(
        res.status === 0
          ? "Connection lost — your entered weight and notes are preserved. Tap Confirm again to retry."
          : res.error || "Could not record collection."
      );
      return;
    }
    setActiveMode((m) => ({ ...m, [pickupId]: null }));
    setWeightInputs((w) => {
      const next = { ...w };
      delete next[pickupId];
      return next;
    });
    setCollectNotes((n) => {
      const next = { ...n };
      delete next[pickupId];
      return next;
    });
    setSuccessMsg(
      `Pickup marked collected (${formatKg(res.data.collectedWeightKg)}). Recorded earning: ${formatINR(res.data.earningPaise)}.`
    );
    await loadData();
  }

  async function handleFail(pickupId: string) {
    setBusyId(pickupId);
    setError(null);
    setFieldErrors({});
    setSuccessMsg(null);
    const res = await apiFetch(`/api/pickups/${pickupId}/fail`, {
      method: "POST",
      body: JSON.stringify({ reason: failReasons[pickupId] || "" }),
    });
    setBusyId(null);
    if (!res.ok) {
      setFieldErrors(res.fieldErrors ?? { reason: res.error || "Enter a reason." });
      setError(res.error || "Could not report failed pickup.");
      return;
    }
    setActiveMode((m) => ({ ...m, [pickupId]: null }));
    setSuccessMsg("Failed pickup reported and logged for campus operator.");
    await loadData();
  }

  const openBroadcastJobs = pickups.filter((p) => p.status === "requested" && !p.activeAssignment);
  const activeJobs = pickups.filter((p) => p.status === "assigned" || p.status === "en_route");
  const pastJobs = pickups.filter((p) => !["requested", "assigned", "en_route"].includes(p.status));

  return (
    <div className="space-y-4">
      {/* Collector PWA Install Prompt ("Add to Home Screen") */}
      <CollectorInstallPrompt />

      {/* Offline / Network Drop Banner */}
      {isOffline && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-300 bg-[#FFF7ED] px-4 py-3 text-xs font-medium text-orange-950"
        >
          <span className="inline-flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0 text-orange-700" />
            Network connection unavailable. Any entered weight or notes are saved—tap Retry once back online.
          </span>
          <button
            type="button"
            onClick={loadData}
            className="rounded-md border border-orange-400 bg-white px-2.5 py-1 text-xs font-semibold text-orange-900 hover:bg-orange-100"
          >
            Retry
          </button>
        </div>
      )}

      {/* Mobile Tab Switcher */}
      <div className="grid grid-cols-2 gap-2 rounded-lg bg-white p-1.5 border border-stone-200">
        <button
          type="button"
          onClick={() => setTab("today")}
          className={`flex items-center justify-center gap-2 rounded-md py-2.5 text-sm font-semibold ${
            tab === "today" ? "bg-teal-700 text-white" : "text-stone-700"
          }`}
        >
          <Truck className="h-4 w-4" />
          Today&apos;s Jobs ({activeJobs.length + openBroadcastJobs.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("history")}
          className={`flex items-center justify-center gap-2 rounded-md py-2.5 text-sm font-semibold ${
            tab === "history" ? "bg-teal-700 text-white" : "text-stone-700"
          }`}
        >
          <Coins className="h-4 w-4" />
          History ({pastJobs.length})
        </button>
      </div>

      {notifications.filter((n) => !n.read).length > 0 && (
        <div className="rounded-2xl border-2 border-emerald-400 bg-emerald-50 p-4 shadow-sm space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-emerald-950">
            <Bell className="h-4 w-4 text-emerald-800" />
            New Smart-Bin Dispatch Notifications ({notifications.filter((n) => !n.read).length})
          </div>
          {notifications
            .filter((n) => !n.read)
            .map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={async () => {
                  setTab("today");
                  if (n.pickupId) {
                    setHighlightedJobId(n.pickupId);
                    document.getElementById(`job-${n.pickupId}`)?.scrollIntoView({ behavior: "smooth" });
                  }
                  await apiFetch(`/api/notifications/${n.id}/read`, { method: "POST" });
                  await loadData();
                }}
                className="w-full rounded-xl border border-emerald-300 bg-white p-3 text-left transition hover:bg-emerald-100/50"
              >
                <p className="text-xs font-bold text-emerald-950">{n.title}</p>
                <p className="mt-0.5 text-xs text-slate-700">{n.message}</p>
                <p className="mt-1 text-[11px] font-semibold text-emerald-800">
                  Tap to open job · {formatIST(n.createdAt)}
                </p>
              </button>
            ))}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-950">
          {successMsg}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-900">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading assigned jobs…
        </div>
      ) : tab === "today" ? (
        activeJobs.length === 0 && openBroadcastJobs.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-700" />
            <p className="mt-2 text-base font-bold text-slate-900">No active jobs right now</p>
            <p className="mt-1 text-sm text-slate-600">
              When the campus operator assigns a pickup or broadcasts a smart-bin order, it will appear here.
            </p>
            <button
              type="button"
              onClick={loadData}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
            >
              <RefreshCw className="h-4 w-4" /> Refresh Jobs
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Open Broadcast Orders (First Collector to Accept Gets the Job) */}
            {openBroadcastJobs.length > 0 && (
              <div className="space-y-3">
                <p className="text-xs font-extrabold uppercase tracking-wide text-sky-900">
                  Open Orders ({openBroadcastJobs.length})
                </p>
                {openBroadcastJobs.map((job) => (
                  <div
                    key={job.id}
                    id={`job-${job.id}`}
                    className="rounded-2xl border-2 border-sky-400 bg-sky-50/40 p-5 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={job.source || "smart_bin"} />
                          {job.sourceBinCode && (
                            <span className="rounded bg-white border border-sky-200 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-800">
                              {job.sourceBinCode}
                            </span>
                          )}
                          <span className="text-xs font-bold text-sky-900">
                            {job.wasteType} · {formatKg(job.detectedWeightKg ?? job.estimatedWeightKg)}
                          </span>
                        </div>
                        <h2 className="mt-1 text-lg font-bold text-slate-900">{job.locationName}</h2>
                      </div>
                      <span className="rounded-full bg-sky-700 px-2.5 py-0.5 text-[11px] font-bold text-white">
                        Open Order
                      </span>
                    </div>

                    {job.scanSummary && (
                      <div className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-white p-2.5 text-xs text-emerald-950">
                        <Camera className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-800" />
                        <span>
                          <strong>Camera Scan:</strong> {job.scanSummary}
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={busyId === job.id}
                      onClick={() => handleAcceptOrder(job.id)}
                      className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-3.5 text-base font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-5 w-5" />
                      {busyId === job.id ? "Accepting Pickup…" : "Accept Pickup"}
                    </button>
                  </div>
                ))}
              </div>
            )}
            {activeJobs.map((job) => {
              const mode = activeMode[job.id] ?? null;
              const isHighlighted = highlightedJobId === job.id;
              return (
                <div
                  key={job.id}
                  id={`job-${job.id}`}
                  className={`rounded-2xl border bg-white p-5 shadow-sm transition ${
                    isHighlighted ? "border-emerald-600 ring-2 ring-emerald-400" : "border-slate-200"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={job.source || "manual"} />
                        {job.sourceBinCode && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                            {job.sourceBinCode}
                          </span>
                        )}
                        <span className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                          {job.wasteType} · {job.source === "smart_bin" ? "Reported" : "Est."}{" "}
                          {formatKg(job.detectedWeightKg ?? job.estimatedWeightKg)}
                        </span>
                      </div>
                      <h2 className="mt-1 text-lg font-bold text-slate-900">
                        {job.locationName}
                      </h2>
                    </div>
                    <StatusBadge status={job.status} />
                  </div>

                  <div className="mt-3 space-y-1.5 text-sm text-slate-700">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex items-start gap-1.5">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                        {job.locationAddress}
                      </p>
                      {job.locationLatitude && job.locationLongitude && (
                        <a
                          href={`https://www.google.com/maps?q=${job.locationLatitude},${job.locationLongitude}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                        >
                          Map <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                    <p className="text-xs font-medium text-slate-600">
                      Slot: <strong>{job.preferredSlot}</strong> ({job.scheduledDate})
                    </p>
                    {job.scanSummary && (
                      <div className="flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs text-emerald-950">
                        <Camera className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-800" />
                        <span>
                          <strong>Camera Scan:</strong> {job.scanSummary}
                        </span>
                      </div>
                    )}
                    {job.notes && (
                      <p className="rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
                        <strong>Instructions:</strong> {job.notes}
                      </p>
                    )}
                  </div>

                  {/* Large mobile action buttons */}
                  <div className="mt-4 grid gap-2.5">
                    {(job.status === "assigned" || job.status === "en_route") && (
                      <button
                        type="button"
                        disabled={busyId === job.id}
                        onClick={() => handleStartTrip(job.id)}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-700 px-4 py-3.5 text-base font-bold text-white hover:bg-sky-800 disabled:opacity-60"
                      >
                        <Navigation className="h-5 w-5" />
                        {busyId === job.id
                          ? "Opening Trip…"
                          : job.status === "en_route"
                          ? "Resume Trip & Navigation"
                          : "Start Trip"}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setWeightInputs((w) => ({
                          ...w,
                          [job.id]: w[job.id] ?? String(job.estimatedWeightKg),
                        }));
                        setActiveMode((m) => ({
                          ...m,
                          [job.id]: mode === "collect" ? null : "collect",
                        }));
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-4 py-3.5 text-base font-bold text-white hover:bg-emerald-900"
                    >
                      <CheckCircle2 className="h-5 w-5" />
                      Mark Collected
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setActiveMode((m) => ({
                          ...m,
                          [job.id]: mode === "fail" ? null : "fail",
                        }))
                      }
                      className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-rose-300 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-900 hover:bg-rose-100"
                    >
                      <AlertTriangle className="h-4 w-4" />
                      Report Failed Pickup
                    </button>
                  </div>

                  {/* Collect Weight Form */}
                  {mode === "collect" && (
                    <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                      <label
                        htmlFor={`weight-${job.id}`}
                        className="block text-sm font-bold text-slate-900"
                      >
                        Actual Measured Weight (kg)
                      </label>
                      <input
                        id={`weight-${job.id}`}
                        type="number"
                        step="0.1"
                        min="0.1"
                        value={weightInputs[job.id] ?? ""}
                        onChange={(e) =>
                          setWeightInputs((w) => ({ ...w, [job.id]: e.target.value }))
                        }
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-base font-semibold"
                      />
                      {fieldErrors.collectedWeightKg && (
                        <p className="mt-1 text-xs font-semibold text-rose-700">
                          {fieldErrors.collectedWeightKg}
                        </p>
                      )}
                      <label
                        htmlFor={`notes-${job.id}`}
                        className="mt-3 block text-xs font-semibold text-stone-700"
                      >
                        Collection Notes (Optional)
                      </label>
                      <input
                        id={`notes-${job.id}`}
                        type="text"
                        value={collectNotes[job.id] ?? ""}
                        onChange={(e) =>
                          setCollectNotes((n) => ({ ...n, [job.id]: e.target.value }))
                        }
                        placeholder="e.g., 2 sealed bags loaded cleanly"
                        className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
                      />
                      <button
                        type="button"
                        disabled={busyId === job.id}
                        onClick={() => handleCollect(job.id)}
                        className="mt-3 w-full rounded-lg bg-teal-700 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                      >
                        {busyId === job.id ? "Saving…" : "Confirm Collection & Weight"}
                      </button>
                    </div>
                  )}

                  {/* Failed Reason Form */}
                  {mode === "fail" && (
                    <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50/70 p-4">
                      <label
                        htmlFor={`fail-${job.id}`}
                        className="block text-sm font-bold text-rose-950"
                      >
                        Reason for Failed Pickup (Required)
                      </label>
                      <textarea
                        id={`fail-${job.id}`}
                        rows={2}
                        value={failReasons[job.id] ?? ""}
                        onChange={(e) =>
                          setFailReasons((r) => ({ ...r, [job.id]: e.target.value }))
                        }
                        placeholder="e.g., Hostel storeroom gate locked, warden unavailable"
                        className="mt-1.5 w-full rounded-lg border border-rose-300 bg-white px-3 py-2 text-sm"
                      />
                      {fieldErrors.reason && (
                        <p className="mt-1 text-xs font-semibold text-rose-800">
                          {fieldErrors.reason}
                        </p>
                      )}
                      <button
                        type="button"
                        disabled={busyId === job.id}
                        onClick={() => handleFail(job.id)}
                        className="mt-3 w-full rounded-xl bg-rose-700 py-3 text-sm font-bold text-white hover:bg-rose-800 disabled:opacity-60"
                      >
                        {busyId === job.id ? "Reporting…" : "Submit Failure Report"}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-bold uppercase text-slate-500">Recorded Pilot Earnings</p>
            <p className="mt-1 text-3xl font-extrabold text-emerald-900">
              {formatINR(earningsTotal)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Ledger record only — settlements are processed offline by Campus Sustainability Office.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900">Completed &amp; Past Jobs</h3>
            {pastJobs.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No completed jobs yet.</p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100">
                {pastJobs.map((j) => (
                  <div key={j.id} className="py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{j.locationName}</span>
                      <StatusBadge status={j.status} />
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {j.wasteType} · Collected: {formatKg(j.collectedWeightKg)} · {formatIST(j.updatedAt)}
                    </p>
                    {j.failureReason && (
                      <p className="mt-1 text-xs text-rose-700">Reason: {j.failureReason}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {ledger.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900">Earnings Ledger</h3>
              <div className="mt-2 divide-y divide-slate-100">
                {ledger.map((l) => (
                  <div key={l.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div>
                      <p className="font-semibold text-slate-800">{l.description}</p>
                      <p className="text-slate-500">{formatIST(l.createdAt)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-emerald-900">{formatINR(l.amountPaise)}</p>
                      <StatusBadge status={l.status} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
