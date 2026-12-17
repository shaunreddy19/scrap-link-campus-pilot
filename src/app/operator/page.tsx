"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bell,
  CheckCircle2,
  ClipboardList,
  Cpu,
  Leaf,
  MapPin,
  Navigation,
  Package,
  Radio,
  RefreshCw,
  Truck,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { GoogleCampusMap } from "@/components/GoogleCampusMap";
import { ImpactKpiDashboard } from "@/components/ImpactKpiDashboard";
import { OperatorCalendarPanel } from "@/components/OperatorCalendarPanel";
import { OrganicsDemoPanel } from "@/components/OrganicsDemoPanel";
import { SmartBinPanel } from "@/components/SmartBinPanel";
import { SimulatedBadge, StatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api-client";
import {
  formatINR,
  formatIST,
  formatKg,
  type CampusLocationDTO,
  type HandoverDTO,
  type MaterialBatchDTO,
  type NotificationDTO,
  type PickupDTO,
  type SmartBinDTO,
  type VehicleLocationDTO,
} from "@/lib/contracts";

interface CollectorSummary {
  id: string;
  fullName: string;
  department: string | null;
  activeJobs: number;
}

interface BatchWithOffers extends MaterialBatchDTO {
  offers?: Array<{
    id: string;
    buyerId: string;
    buyerOrganizationName: string;
    status: string;
    matchReasons: string[];
    proposedAmountPaise: number;
  }>;
}

interface Waypoint {
  step: number;
  label: string;
  latitude: number;
  longitude: number;
}

export default function OperatorPage() {
  return (
    <AppShell
      allowedRoles={["operator"]}
      title="Campus Operations"
      subtitle="IIIT Guwahati waste pickup dispatch, smart bins, fleet tracking, and recovery handovers."
    >
      {() => (
        <Suspense fallback={<div className="rounded-lg border border-stone-200 bg-white p-6 text-sm text-stone-500">Loading operations…</div>}>
          <OperatorContent />
        </Suspense>
      )}
    </AppShell>
  );
}

function OperatorContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlTab = searchParams.get("tab");
  const validTabs = ["overview", "pickups", "calendar", "smartbins", "organics", "impact", "tracking", "recovery", "handovers"] as const;
  type OperatorTab = (typeof validTabs)[number];

  const [tab, setTab] = useState<OperatorTab>(
    urlTab && (validTabs as readonly string[]).includes(urlTab) ? (urlTab as OperatorTab) : "overview"
  );

  useEffect(() => {
    if (urlTab && (validTabs as readonly string[]).includes(urlTab)) {
      setTab(urlTab as OperatorTab);
    } else if (!urlTab) {
      setTab("overview");
    }
  }, [urlTab]);

  function selectTab(next: OperatorTab) {
    setTab(next);
    router.replace(`/operator?tab=${next}`, { scroll: false });
  }
  const [pickups, setPickups] = useState<PickupDTO[]>([]);
  const [collectors, setCollectors] = useState<CollectorSummary[]>([]);
  const [locations, setLocations] = useState<CampusLocationDTO[]>([]);
  const [bins, setBins] = useState<SmartBinDTO[]>([]);
  const [vehicles, setVehicles] = useState<VehicleLocationDTO[]>([]);
  const [route, setRoute] = useState<Waypoint[]>([]);
  const [batches, setBatches] = useState<BatchWithOffers[]>([]);
  const [handovers, setHandovers] = useState<HandoverDTO[]>([]);
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Filters for pickup queue
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [locationFilter, setLocationFilter] = useState<string>("all");
  const [dateFilter, setDateFilter] = useState<string>("");

  // Assignment selector per pickup
  const [assignChoice, setAssignChoice] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [binFillInputs, setBinFillInputs] = useState<Record<string, string>>({});
  const [releaseReasons, setReleaseReasons] = useState<Record<string, string>>({});

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    const [pkpRes, colRes, locRes, binRes, trkRes, bchRes, hndRes, ntfRes] = await Promise.all([
      apiFetch<{ pickups: PickupDTO[] }>("/api/pickups"),
      apiFetch<{ collectors: CollectorSummary[] }>("/api/campus/collectors"),
      apiFetch<{ locations: CampusLocationDTO[] }>("/api/campus/locations"),
      apiFetch<{ bins: SmartBinDTO[] }>("/api/smart-bins"),
      apiFetch<{ vehicles: VehicleLocationDTO[]; demoRoute: Waypoint[] }>("/api/tracking"),
      apiFetch<{ batches: BatchWithOffers[] }>("/api/batches"),
      apiFetch<{ handovers: HandoverDTO[] }>("/api/handovers"),
      apiFetch<{ notifications: NotificationDTO[] }>("/api/notifications"),
    ]);

    if (!pkpRes.ok) {
      setError(pkpRes.error || "Could not load operations data. Retry.");
    } else {
      setPickups(pkpRes.data?.pickups ?? []);
      setCollectors(colRes.data?.collectors ?? []);
      setLocations(locRes.data?.locations ?? []);
      setBins(binRes.data?.bins ?? []);
      setVehicles(trkRes.data?.vehicles ?? []);
      setRoute(trkRes.data?.demoRoute ?? []);
      setBatches(bchRes.data?.batches ?? []);
      setHandovers(hndRes.data?.handovers ?? []);
      setNotifications(ntfRes.data?.notifications ?? []);
    }
    if (!silent) setLoading(false);
  }, []);

  const refreshBinsQuietly = useCallback(async () => {
    const [binRes, pkpRes, ntfRes] = await Promise.all([
      apiFetch<{ bins: SmartBinDTO[] }>("/api/smart-bins"),
      apiFetch<{ pickups: PickupDTO[] }>("/api/pickups"),
      apiFetch<{ notifications: NotificationDTO[] }>("/api/notifications"),
    ]);
    if (binRes.ok && binRes.data) setBins(binRes.data.bins);
    if (pkpRes.ok && pkpRes.data) setPickups(pkpRes.data.pickups);
    if (ntfRes.ok && ntfRes.data) setNotifications(ntfRes.data.notifications);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleAssign(pickupId: string) {
    const collectorId = assignChoice[pickupId] || collectors[0]?.id;
    if (!collectorId) return;
    setBusyId(pickupId);
    setError(null);
    setBanner(null);
    const res = await apiFetch<{ collectorName: string; reassigned: boolean }>(
      `/api/pickups/${pickupId}/assign`,
      {
        method: "POST",
        body: JSON.stringify({ collectorId }),
      }
    );
    setBusyId(null);
    if (!res.ok || !res.data) {
      setError(res.error || "Could not assign collector.");
      return;
    }
    setBanner(
      res.data.reassigned
        ? `Pickup ${pickupId} reassigned to ${res.data.collectorName}.`
        : `Pickup ${pickupId} assigned to ${res.data.collectorName}.`
    );
    await loadAll();
  }

  async function handleSimulateBin(binId: string, fillPct: number) {
    setBusyId(binId);
    setError(null);
    setBanner(null);
    const res = await apiFetch<{ code: string; currentFillPct: number; alertActive: boolean }>(
      `/api/smart-bins/${binId}/reading`,
      {
        method: "POST",
        body: JSON.stringify({ fillPct, isSimulated: true }),
      }
    );
    setBusyId(null);
    if (!res.ok || !res.data) {
      setError(res.error || "Could not update smart bin reading.");
      return;
    }
    setBanner(
      res.data.alertActive
        ? `HIGH-FILL ALERT: ${res.data.code} reached ${res.data.currentFillPct}% (≥ 80% threshold).`
        : `${res.data.code} updated to ${res.data.currentFillPct}% (alert cleared).`
    );
    await loadAll();
  }

  async function handleSimulateGps(collectorId: string) {
    setBusyId(collectorId);
    setError(null);
    const res = await apiFetch<{ vehicleCode: string; headingLabel: string }>(
      "/api/tracking/simulate",
      {
        method: "POST",
        body: JSON.stringify({ collectorId }),
      }
    );
    setBusyId(null);
    if (res.ok && res.data) {
      setBanner(`Simulated GPS ping: ${res.data.vehicleCode} moved to ${res.data.headingLabel}.`);
      await loadAll();
    }
  }

  async function handleReleaseReservation(batchId: string) {
    const reason = releaseReasons[batchId]?.trim() || "Buyer failed to schedule pickup within window";
    setBusyId(batchId);
    setError(null);
    const res = await apiFetch<{ rematchedOffersCount: number }>(`/api/batches/${batchId}/release`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
    setBusyId(null);
    if (!res.ok) {
      setError(res.error || "Could not release reservation.");
      return;
    }
    setBanner(
      `Reservation released for ${batchId} and re-matched (${res.data?.rematchedOffersCount ?? 0} open offers).`
    );
    await loadAll();
  }

  // Actionable KPI queues ("Needs attention")
  const unassignedCount = pickups.filter((p) => p.status === "requested").length;
  const awaitingVerificationCount = pickups.filter(
    (p) => p.status === "collected" && (p.remainingWeightKg ?? p.collectedWeightKg ?? 0) > 0
  ).length;
  const alertBinsCount = bins.filter(
    (b) => b.alertActive || b.isStale || b.armState === "needs_check" || b.currentWeightKg >= b.pickupThresholdKg
  ).length;
  const pendingHandoversCount = handovers.filter((h) => h.status === "pending_confirmation").length;

  const filteredPickups = pickups.filter((p) => {
    if (statusFilter !== "all") {
      if (statusFilter === "active") {
        if (p.status !== "assigned" && p.status !== "en_route") return false;
      } else if (p.status !== statusFilter) {
        return false;
      }
    }
    if (sourceFilter !== "all" && (p.source || "manual") !== sourceFilter) return false;
    if (locationFilter !== "all" && p.locationId !== locationFilter) return false;
    if (dateFilter && p.scheduledDate !== dateFilter) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Overview ("Needs attention") — shown on Overview tab */}
      {tab === "overview" && (
        <div className="space-y-6">
          <div>
            <h2 className="text-sm font-semibold text-stone-900">Needs attention</h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Select a queue to act on pending pickups, full bins, intake loads, or handovers.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("requested");
                  selectTab("pickups");
                }}
                className="rounded-lg border border-stone-200 bg-white p-4 text-left transition hover:border-teal-600"
              >
                <div className="flex items-center justify-between text-xs font-medium text-stone-600">
                  <span>Unassigned pickups</span>
                  <ClipboardList className="h-4 w-4 text-stone-400" />
                </div>
                <p className="mt-2 text-2xl font-semibold text-stone-900 tabular-nums">
                  {unassignedCount}
                </p>
                <p className="mt-1 text-xs font-medium text-teal-800">Open pickup queue →</p>
              </button>

              <button
                type="button"
                onClick={() => selectTab("smartbins")}
                className="rounded-lg border border-stone-200 bg-white p-4 text-left transition hover:border-teal-600"
              >
                <div className="flex items-center justify-between text-xs font-medium text-stone-600">
                  <span>Full or flagged bins</span>
                  <AlertTriangle className="h-4 w-4 text-orange-600" />
                </div>
                <p className="mt-2 text-2xl font-semibold text-stone-900 tabular-nums">
                  {alertBinsCount}
                </p>
                <p className="mt-1 text-xs font-medium text-teal-800">Open smart bins →</p>
              </button>

              <Link
                href="/sorting"
                className="rounded-lg border border-stone-200 bg-white p-4 text-left transition hover:border-teal-600"
              >
                <div className="flex items-center justify-between text-xs font-medium text-stone-600">
                  <span>Loads awaiting verification</span>
                  <Package className="h-4 w-4 text-stone-400" />
                </div>
                <p className="mt-2 text-2xl font-semibold text-stone-900 tabular-nums">
                  {awaitingVerificationCount}
                </p>
                <p className="mt-1 text-xs font-medium text-teal-800">Open intake queue →</p>
              </Link>

              <button
                type="button"
                onClick={() => selectTab("handovers")}
                className="rounded-lg border border-stone-200 bg-white p-4 text-left transition hover:border-teal-600"
              >
                <div className="flex items-center justify-between text-xs font-medium text-stone-600">
                  <span>Handovers awaiting confirmation</span>
                  <CheckCircle2 className="h-4 w-4 text-stone-400" />
                </div>
                <p className="mt-2 text-2xl font-semibold text-stone-900 tabular-nums">
                  {pendingHandoversCount}
                </p>
                <p className="mt-1 text-xs font-medium text-teal-800">Open handovers →</p>
              </button>
            </div>
          </div>

          {/* Compact Recent Pickups Queue on Overview */}
          <div className="rounded-lg border border-stone-200 bg-white">
            <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
              <h3 className="text-sm font-semibold text-stone-900">Recent campus pickups</h3>
              <button
                type="button"
                onClick={() => selectTab("pickups")}
                className="text-xs font-medium text-teal-800 hover:underline"
              >
                View all pickups ({pickups.length}) →
              </button>
            </div>
            {pickups.length === 0 ? (
              <p className="p-6 text-center text-xs text-stone-500">No pickups recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-stone-200 text-left text-xs">
                  <thead className="bg-[#F8F7F4] font-semibold text-stone-600">
                    <tr>
                      <th className="px-4 py-2.5">Location</th>
                      <th className="px-4 py-2.5">Source</th>
                      <th className="px-4 py-2.5">Material &amp; Weight</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Next action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {pickups.slice(0, 6).map((p) => (
                      <tr key={p.id} className="hover:bg-[#F8F7F4]/60">
                        <td className="px-4 py-2.5 font-medium text-stone-900">
                          {p.locationName}
                          {p.sourceBinCode ? ` · ${p.sourceBinCode}` : ""}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge status={p.source || "manual"} />
                        </td>
                        <td className="px-4 py-2.5 tabular-nums text-stone-700">
                          {p.wasteType} · {formatKg(p.collectedWeightKg ?? p.detectedWeightKg ?? p.estimatedWeightKg)}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge status={p.status} />
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <Link
                            href={`/requester/pickups/${p.id}`}
                            className="font-medium text-teal-800 hover:underline"
                          >
                            Open
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Secondary Mobile / Quick Tab Strip (visible on small screens; desktop uses slim sidebar) */}
      <div className="flex flex-wrap items-center justify-between gap-2 lg:hidden">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "overview", label: "Overview" },
              { id: "pickups", label: "Pickups" },
              { id: "calendar", label: "Calendar" },
              { id: "smartbins", label: "Smart Bins" },
              { id: "tracking", label: "Fleet Map" },
              { id: "recovery", label: "Batches" },
              { id: "handovers", label: "Handovers" },
              { id: "organics", label: "Organics" },
              { id: "impact", label: "Impact" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => selectTab(t.id)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${
                tab === t.id
                  ? "bg-teal-700 text-white"
                  : "border border-stone-200 bg-white text-stone-700"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {notifications.filter((n) => !n.read).length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase text-amber-900">
            <Bell className="h-4 w-4" /> Operator Alerts ({notifications.filter((n) => !n.read).length})
          </div>
          {notifications
            .filter((n) => !n.read)
            .slice(0, 3)
            .map((n) => (
              <div key={n.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                <span>
                  <strong>{n.title}:</strong> {n.message}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/notifications/${n.id}/read`, { method: "POST" });
                    await loadAll();
                  }}
                  className="rounded border border-amber-400 bg-white px-2 py-0.5 font-semibold text-amber-900"
                >
                  Dismiss
                </button>
              </div>
            ))}
        </div>
      )}

      {banner && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-950">
          {banner}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-900">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
          Loading campus operations…
        </div>
      ) : tab === "overview" ? null : tab === "calendar" ? (
        <OperatorCalendarPanel onDataChanged={loadAll} />
      ) : tab === "pickups" ? (
        <div className="space-y-4">
          {/* Filters */}
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div>
              <label htmlFor="statusFilter" className="block text-xs font-bold text-slate-600">Status</label>
              <select
                id="statusFilter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              >
                <option value="all">All Statuses</option>
                <option value="requested">Requested (Unassigned)</option>
                <option value="active">Active (Assigned / En Route)</option>
                <option value="collected">Collected</option>
                <option value="failed">Failed</option>
                <option value="cancelled">Cancelled</option>
                <option value="skipped">Skipped</option>
              </select>
            </div>
            <div>
              <label htmlFor="sourceFilter" className="block text-xs font-bold text-slate-600">Source</label>
              <select
                id="sourceFilter"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              >
                <option value="all">All Sources</option>
                <option value="smart_bin">Smart Bin (Auto)</option>
                <option value="manual">Manual Request</option>
              </select>
            </div>
            <div>
              <label htmlFor="locationFilter" className="block text-xs font-bold text-slate-600">Location</label>
              <select
                id="locationFilter"
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
                className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              >
                <option value="all">All Campus Locations</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="dateFilter" className="block text-xs font-bold text-slate-600">Date</label>
              <input
                id="dateFilter"
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            {(statusFilter !== "all" || sourceFilter !== "all" || locationFilter !== "all" || dateFilter) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("all");
                  setSourceFilter("all");
                  setLocationFilter("all");
                  setDateFilter("");
                }}
                className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Clear Filters
              </button>
            )}
          </div>

          {filteredPickups.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
              No pickups match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Pickup &amp; Location</th>
                    <th className="px-4 py-3">Waste &amp; Weight</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Assign / Reassign Collector</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPickups.map((p) => {
                    const canAssign = p.status === "requested" || p.status === "assigned";
                    const selectedCol =
                      assignChoice[p.id] ?? p.activeAssignment?.collectorId ?? collectors[0]?.id ?? "";
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              href={`/requester/pickups/${p.id}`}
                              className="font-bold text-emerald-900 hover:underline"
                            >
                              {p.locationName}
                            </Link>
                            <StatusBadge status={p.source || "manual"} />
                            {p.sourceBinCode && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                                {p.sourceBinCode}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-600">
                            {p.scheduledDate} · {p.preferredSlot} · By {p.requesterName}
                          </div>
                          {p.scanSummary && (
                            <div className="mt-1 text-xs text-emerald-900">
                              Scan: {p.scanSummary}
                            </div>
                          )}
                          {p.failureReason && (
                            <div className="mt-1 text-xs font-semibold text-rose-700">
                              Failed: {p.failureReason}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          <div className="font-semibold text-slate-900">{p.wasteType}</div>
                          <div>Est: {formatKg(p.estimatedWeightKg)}</div>
                          {p.collectedWeightKg !== null && (
                            <div className="font-bold text-emerald-800">
                              Actual: {formatKg(p.collectedWeightKg)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={p.status} />
                          {p.activeAssignment && (
                            <div className="mt-1 text-xs text-slate-600">
                              {p.activeAssignment.collectorName}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          {canAssign ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                aria-label={`Select collector for ${p.id}`}
                                value={selectedCol}
                                onChange={(e) =>
                                  setAssignChoice((c) => ({ ...c, [p.id]: e.target.value }))
                                }
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              >
                                {collectors.map((col) => (
                                  <option key={col.id} value={col.id}>
                                    {col.fullName} ({col.activeJobs} active)
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={busyId === p.id}
                                onClick={() => handleAssign(p.id)}
                                className="rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-900 disabled:opacity-50"
                              >
                                {busyId === p.id
                                  ? "Saving…"
                                  : p.activeAssignment
                                  ? "Reassign"
                                  : "Assign"}
                              </button>
                            </div>
                          ) : (
                            <Link
                              href={`/requester/pickups/${p.id}`}
                              className="text-xs font-semibold text-emerald-800 hover:underline"
                            >
                              View History →
                            </Link>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : tab === "smartbins" ? (
        <SmartBinPanel
          bins={bins}
          collectors={collectors}
          onRefresh={refreshBinsQuietly}
          onBanner={(msg) => {
            setError(null);
            setBanner(msg);
          }}
          onError={(msg) => setError(msg)}
        />
      ) : tab === "organics" ? (
        <OrganicsDemoPanel
          bins={bins}
          batches={batches}
          onRefresh={() => loadAll(true)}
          onBanner={(msg) => {
            setError(null);
            setBanner(msg);
          }}
          onError={(msg) => setError(msg)}
        />
      ) : tab === "impact" ? (
        <ImpactKpiDashboard />
      ) : tab === "tracking" ? (
        <div className="space-y-6">
          <GoogleCampusMap
            mode="operator"
            locations={locations}
            bins={bins}
            vehicles={vehicles}
            routePath={route.map((wp) => ({ lat: wp.latitude, lng: wp.longitude }))}
          />

          {/* Vehicle GPS Controls */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">Collector E-Cart Telemetry</h2>
              <SimulatedBadge label="Simulated GPS Route" />
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {vehicles.map((v) => (
                <div
                  key={v.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {v.vehicleCode} · {v.collectorName}
                    </p>
                    <p className="text-xs text-slate-600">{v.headingLabel}</p>
                    <p className="text-[11px] text-slate-500">
                      {v.latitude.toFixed(4)}, {v.longitude.toFixed(4)} · Last seen {formatIST(v.recordedAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === v.collectorId}
                    onClick={() => handleSimulateGps(v.collectorId)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-800 disabled:opacity-50"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    Advance Route Step
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Smart Bins Table */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Campus Smart Bins (Alert ≥ 80%)</h2>
                <p className="text-xs text-slate-600">
                  Simulate fill sensor updates to verify high-fill alerts and stale-reading recovery.
                </p>
              </div>
              <SimulatedBadge label="Simulated IoT Fill Sensors" />
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">Bin &amp; Location</th>
                    <th className="px-3 py-2.5">Fill Level</th>
                    <th className="px-3 py-2.5">Sensor Health</th>
                    <th className="px-3 py-2.5">Simulate Reading</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bins.map((b) => (
                    <tr key={b.id}>
                      <td className="px-3 py-3">
                        <p className="font-bold text-slate-900">
                          {b.code} — {b.label}
                        </p>
                        <p className="text-xs text-slate-600">
                          {b.locationName} · Stream: {b.wasteStream}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <div className="h-2.5 w-24 overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full ${
                                b.alertActive ? "bg-red-600" : "bg-emerald-700"
                              }`}
                              style={{ width: `${Math.min(100, b.currentFillPct ?? 0)}%` }}
                            />
                          </div>
                          <span className="text-xs font-bold text-slate-900">
                            {b.currentFillPct !== null ? `${b.currentFillPct}%` : "N/A"}
                          </span>
                        </div>
                        {b.alertActive && (
                          <span className="mt-1 inline-block rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-bold text-red-800">
                            HIGH FILL ALERT (≥ 80%)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {b.isStale ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 font-bold text-amber-900">
                            <Radio className="h-3 w-3" /> Stale ({b.minutesSinceUpdate}m ago)
                          </span>
                        ) : (
                          <span className="font-medium text-emerald-800">
                            Current ({b.minutesSinceUpdate}m ago)
                          </span>
                        )}
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {formatIST(b.lastReadingAt)}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            aria-label={`Fill percentage for ${b.code}`}
                            value={binFillInputs[b.id] ?? String(b.currentFillPct ?? 0)}
                            onChange={(e) =>
                              setBinFillInputs((f) => ({ ...f, [b.id]: e.target.value }))
                            }
                            className="w-16 rounded-md border border-slate-300 px-2 py-1 text-xs"
                          />
                          <button
                            type="button"
                            disabled={busyId === b.id}
                            onClick={() =>
                              handleSimulateBin(b.id, Number(binFillInputs[b.id] ?? b.currentFillPct ?? 0))
                            }
                            className="rounded-md bg-emerald-800 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-900"
                          >
                            Update
                          </button>
                          <button
                            type="button"
                            disabled={busyId === b.id}
                            onClick={() => handleSimulateBin(b.id, 88)}
                            className="rounded-md border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-900"
                          >
                            88% Alert
                          </button>
                          <button
                            type="button"
                            disabled={busyId === b.id}
                            onClick={() => handleSimulateBin(b.id, 20)}
                            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                          >
                            Empty (20%)
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab === "recovery" ? (
        <div className="space-y-4">
          {batches.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
              No sorted material batches yet. Use the Sorting Workspace after a pickup is collected.
            </div>
          ) : (
            batches.map((b) => (
              <div key={b.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">
                        {b.materialCategory} · {formatKg(b.netWeightKg)} (Grade {b.qualityGrade})
                      </h3>
                      <StatusBadge status={b.status} />
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Batch {b.id} · From {b.locationName} ({b.pickupId}) · {b.contaminationPct}% contamination · {b.sortingLocation}
                    </p>
                  </div>

                  {b.handoverId && (
                    <Link
                      href={`/handovers/${b.handoverId}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-900"
                    >
                      Open Handover <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>

                {/* Buyer Match Reasons */}
                {b.offers && b.offers.length > 0 && (
                  <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                    <p className="text-xs font-bold uppercase text-slate-500">
                      Matched Buyers &amp; Qualification Reasons ({b.offers.length})
                    </p>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {b.offers.map((o) => (
                        <div
                          key={o.id}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900">{o.buyerOrganizationName}</span>
                            <StatusBadge status={o.status} />
                          </div>
                          <p className="mt-0.5 font-semibold text-emerald-900">
                            Proposed: {formatINR(o.proposedAmountPaise)}
                          </p>
                          <ul className="mt-1.5 space-y-0.5 text-[11px] text-slate-600">
                            {o.matchReasons.map((r, i) => (
                              <li key={i}>• {r}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Release Reservation Control */}
                {b.status === "reserved" && (
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    <input
                      type="text"
                      placeholder="Reason to release reservation (e.g., buyer missed pickup window)"
                      value={releaseReasons[b.id] ?? ""}
                      onChange={(e) =>
                        setReleaseReasons((r) => ({ ...r, [b.id]: e.target.value }))
                      }
                      className="flex-1 min-w-[240px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busyId === b.id}
                      onClick={() => handleReleaseReservation(b.id)}
                      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                    >
                      Release Reservation &amp; Rematch
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        /* Handovers & Settlements Tab */
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-bold text-slate-900">Material Handovers</h2>
          {handovers.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">
              No handovers pending yet. Once a buyer accepts a batch offer, it appears here.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100">
              {handovers.map((h) => (
                <div
                  key={h.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {h.materialCategory} · {formatKg(h.finalWeightKg)} · {h.buyerOrganizationName}
                    </p>
                    <p className="text-xs text-slate-600">
                      Agreed: <strong>{formatINR(h.agreedAmountPaise)}</strong> · Operator:{" "}
                      {h.operatorConfirmed ? "Confirmed" : "Pending"} · Buyer:{" "}
                      {h.buyerConfirmed ? "Confirmed" : "Pending"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={h.status} />
                    {h.transaction && <StatusBadge status={h.transaction.paymentStatus} />}
                    <Link
                      href={`/handovers/${h.id}`}
                      className="rounded-lg bg-emerald-800 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-900"
                    >
                      Review &amp; Confirm
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
