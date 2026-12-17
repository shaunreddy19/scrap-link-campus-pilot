"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Calendar, Coins, Plus, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api-client";
import {
  formatINR,
  formatIST,
  formatKg,
  type CampusLocationDTO,
  type LedgerEntryDTO,
  type PickupDTO,
  type WasteType,
} from "@/lib/contracts";
import { useRouter, useSearchParams } from "next/navigation";

const TIME_SLOTS = [
  "08:30 - 10:00 IST",
  "10:00 - 11:30 IST",
  "14:00 - 15:30 IST",
  "16:00 - 17:30 IST",
];

const WASTE_TYPES: Array<{ value: WasteType; label: string }> = [
  { value: "PET", label: "PET Bottles & Clean Plastic" },
  { value: "cardboard", label: "Cardboard & Paper Cartons" },
  { value: "electronics", label: "Electronics / E-Waste" },
  { value: "metal", label: "Metal & Aluminium Cans" },
  { value: "glass", label: "Glass Bottles" },
  { value: "mixed", label: "Mixed Dry Recyclables" },
  { value: "organic", label: "Organic / Canteen Wet Waste" },
];

export default function RequesterPage() {
  return (
    <AppShell
      allowedRoles={["requester"]}
      title="Campus Pickups"
      subtitle="Request waste collections, track pickup status, and view recorded recovery credits."
    >
      {() => (
        <Suspense fallback={<div className="rounded-lg border border-stone-200 bg-white p-6 text-sm text-stone-500">Loading pickups…</div>}>
          <RequesterContent />
        </Suspense>
      )}
    </AppShell>
  );
}

function RequesterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlTab = searchParams.get("tab");
  const urlView = searchParams.get("view");
  const [tab, setTab] = useState<"pickups" | "wallet">(
    urlTab === "wallet" || urlTab === "ledger" ? "wallet" : "pickups"
  );
  const [showForm, setShowForm] = useState(urlView === "new");

  useEffect(() => {
    if (urlTab === "wallet" || urlTab === "ledger") {
      setTab("wallet");
      setShowForm(false);
    } else {
      setTab("pickups");
      if (urlView === "new") setShowForm(true);
    }
  }, [urlTab, urlView]);

  const [locations, setLocations] = useState<CampusLocationDTO[]>([]);
  const [pickups, setPickups] = useState<PickupDTO[]>([]);
  const [ledger, setLedger] = useState<Array<LedgerEntryDTO & { pickupId?: string | null }>>([]);
  const [ledgerSummary, setLedgerSummary] = useState({ totalPendingPaise: 0, totalSettledPaise: 0, totalPaise: 0 });
  const [payoutInfo, setPayoutInfo] = useState<{
    configured: boolean;
    mode: string;
    requiredSetup: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Form state (preserved on error)
  const [locationId, setLocationId] = useState("");
  const [wasteType, setWasteType] = useState<WasteType>("PET");
  const [estimatedWeightKg, setEstimatedWeightKg] = useState("20");
  const [preferredSlot, setPreferredSlot] = useState(TIME_SLOTS[1]);
  const [scheduledDate, setScheduledDate] = useState(new Date().toISOString().slice(0, 10));
  const [isScheduled, setIsScheduled] = useState(false);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const [locRes, pkpRes, ledRes] = await Promise.all([
      apiFetch<{ locations: CampusLocationDTO[] }>("/api/campus/locations"),
      apiFetch<{ pickups: PickupDTO[] }>("/api/pickups"),
      apiFetch<{
        entries: Array<LedgerEntryDTO & { pickupId?: string | null }>;
        summary: { totalPendingPaise: number; totalSettledPaise: number; totalPaise: number };
        payoutIntegration?: { configured: boolean; mode: string; requiredSetup: string };
      }>("/api/ledger"),
    ]);

    if (!pkpRes.ok || !locRes.ok) {
      setLoadError(pkpRes.error || locRes.error || "Could not load pickups. Retry.");
    } else {
      const activeLocs = (locRes.data?.locations ?? []).filter(
        (l) => l.active && l.locationType !== "sorting_center"
      );
      setLocations(activeLocs);
      if (!locationId && activeLocs[0]) setLocationId(activeLocs[0].id);
      setPickups(pkpRes.data?.pickups ?? []);
      if (ledRes.ok && ledRes.data) {
        setLedger(ledRes.data.entries);
        setLedgerSummary(ledRes.data.summary);
        if (ledRes.data.payoutIntegration) setPayoutInfo(ledRes.data.payoutIntegration);
      }
    }
    setLoading(false);
  }, [locationId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCreatePickup(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setSubmitting(true);

    const res = await apiFetch<{ id: string }>("/api/pickups", {
      method: "POST",
      body: JSON.stringify({
        locationId,
        wasteType,
        estimatedWeightKg: Number(estimatedWeightKg),
        preferredSlot,
        scheduledDate,
        isScheduled,
        notes,
      }),
    });

    setSubmitting(false);
    if (!res.ok || !res.data) {
      setFormError(res.error || "Could not submit pickup request.");
      setFieldErrors(res.fieldErrors ?? {});
      return;
    }

    router.push(`/requester/pickups/${res.data.id}`);
  }

  async function handlePickupAction(id: string, action: "cancel" | "skip") {
    setActionBusyId(id);
    setBanner(null);
    const res = await apiFetch(`/api/pickups/${id}/${action}`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    setActionBusyId(null);
    if (!res.ok) {
      setLoadError(res.error || `Could not ${action} pickup.`);
      return;
    }
    setBanner(action === "cancel" ? "Pickup cancelled successfully." : "Scheduled collection skipped.");
    await loadData();
  }

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab("pickups")}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${
              tab === "pickups"
                ? "bg-emerald-800 text-white"
                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Calendar className="h-4 w-4" />
            My Pickups ({pickups.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("wallet")}
            className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium ${
              tab === "wallet"
                ? "bg-teal-700 text-white"
                : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
            }`}
          >
            <Coins className="h-4 w-4" />
            Wallet ({formatINR(ledgerSummary.totalPaise)})
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-800 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-900"
        >
          <Plus className="h-4 w-4" />
          {showForm ? "Close Request Form" : "Request Pickup"}
        </button>
      </div>

      {banner && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">
          {banner}
        </div>
      )}

      {/* Request Pickup Form */}
      {showForm && (
        <form
          onSubmit={handleCreatePickup}
          className="rounded-xl border border-emerald-200 bg-white p-6 shadow-sm"
        >
          <h2 className="text-base font-bold text-slate-900">Schedule a Campus Waste Pickup</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Select your hostel or department location, waste stream, and preferred collection window.
          </p>

          {formError && (
            <div role="alert" className="mt-4 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-900">
              {formError}
            </div>
          )}

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="locationId" className="block text-sm font-semibold text-slate-800">
                Campus Location
              </label>
              <select
                id="locationId"
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
              {fieldErrors.locationId && (
                <p className="mt-1 text-xs font-medium text-rose-700">{fieldErrors.locationId}</p>
              )}
            </div>

            <div>
              <label htmlFor="wasteType" className="block text-sm font-semibold text-slate-800">
                Waste Category
              </label>
              <select
                id="wasteType"
                value={wasteType}
                onChange={(e) => setWasteType(e.target.value as WasteType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {WASTE_TYPES.map((w) => (
                  <option key={w.value} value={w.value}>
                    {w.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="estimatedWeightKg" className="block text-sm font-semibold text-slate-800">
                Estimated Weight (kg)
              </label>
              <input
                id="estimatedWeightKg"
                type="number"
                step="0.5"
                min="0.5"
                required
                value={estimatedWeightKg}
                onChange={(e) => setEstimatedWeightKg(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              {fieldErrors.estimatedWeightKg && (
                <p className="mt-1 text-xs font-medium text-rose-700">{fieldErrors.estimatedWeightKg}</p>
              )}
            </div>

            <div>
              <label htmlFor="preferredSlot" className="block text-sm font-semibold text-slate-800">
                Preferred Time Slot (IST)
              </label>
              <select
                id="preferredSlot"
                value={preferredSlot}
                onChange={(e) => setPreferredSlot(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {TIME_SLOTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="scheduledDate" className="block text-sm font-semibold text-slate-800">
                Collection Date
              </label>
              <input
                id="scheduledDate"
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={isScheduled}
                  onChange={(e) => setIsScheduled(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-800"
                />
                Recurring / scheduled collection (can be skipped)
              </label>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="notes" className="block text-sm font-semibold text-slate-800">
                Notes for Collector (Optional)
              </label>
              <textarea
                id="notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., 2 sacks of rinsed PET bottles stored near Block A ground-floor gate"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="mt-5 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-emerald-800 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
            >
              {submitting ? "Submitting…" : "Submit Pickup Request"}
            </button>
          </div>
        </form>
      )}

      {/* Content */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading campus pickup records…
        </div>
      ) : loadError ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center">
          <p className="text-sm font-semibold text-rose-900">{loadError}</p>
          <button
            type="button"
            onClick={loadData}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-rose-800 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-900"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      ) : tab === "pickups" ? (
        pickups.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <p className="text-sm font-semibold text-slate-800">No pickup requests yet</p>
            <p className="mt-1 text-xs text-slate-600">
              Click &ldquo;Request Pickup&rdquo; above to schedule a collection for your hostel or department.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3">Location &amp; Waste</th>
                  <th className="px-4 py-3">Slot / Date</th>
                  <th className="px-4 py-3">Weight</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pickups.map((p) => {
                  const canCancelOrSkip = p.status === "requested" || p.status === "assigned";
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <Link
                          href={`/requester/pickups/${p.id}`}
                          className="font-semibold text-emerald-900 hover:underline"
                        >
                          {p.locationName}
                        </Link>
                        <div className="text-xs text-slate-600">
                          {p.wasteType} {p.isScheduled ? "· Scheduled" : "· On-demand"}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700">
                        <div>{p.scheduledDate}</div>
                        <div className="text-slate-500">{p.preferredSlot}</div>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <div>Est: {formatKg(p.estimatedWeightKg)}</div>
                        {p.collectedWeightKg !== null && (
                          <div className="font-semibold text-emerald-800">
                            Actual: {formatKg(p.collectedWeightKg)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={p.status} />
                        {p.activeAssignment && (
                          <div className="mt-1 text-xs text-slate-500">
                            Collector: {p.activeAssignment.collectorName}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="flex justify-end gap-2">
                          <Link
                            href={`/requester/pickups/${p.id}`}
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Timeline
                          </Link>
                          {canCancelOrSkip && p.isScheduled && (
                            <button
                              type="button"
                              disabled={actionBusyId === p.id}
                              onClick={() => handlePickupAction(p.id, "skip")}
                              className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                            >
                              Skip
                            </button>
                          )}
                          {canCancelOrSkip && (
                            <button
                              type="button"
                              disabled={actionBusyId === p.id}
                              onClick={() => handlePickupAction(p.id, "cancel")}
                              className="rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-900 hover:bg-rose-100 disabled:opacity-50"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="space-y-4">
          {/* Demo Credits / Payout Setup Banner */}
          <div className="rounded-lg border border-orange-200 bg-[#FFF7ED] p-4 text-xs text-orange-950">
            <p className="font-semibold">
              {payoutInfo?.configured
                ? "Live Payout Integration Active"
                : "Demo Credits Mode — Payout Gateway Not Configured"}
            </p>
            <p className="mt-1 text-orange-900">
              {payoutInfo?.requiredSetup ||
                "No live payout provider is configured. Credits shown are demo ledger credits linked to your scrap and e-waste pickups. Configure an approved payout gateway (e.g., RazorpayX or Cashfree Payouts) before transferring actual money."}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-stone-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase text-stone-500">Wallet Balance (Demo Credits)</p>
              <p className="mt-1 text-2xl font-semibold text-teal-800 tabular-nums">{formatINR(ledgerSummary.totalPaise)}</p>
            </div>
            <div className="rounded-lg border border-stone-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase text-stone-500">Pending Payout</p>
              <p className="mt-1 text-2xl font-semibold text-orange-800 tabular-nums">{formatINR(ledgerSummary.totalPendingPaise)}</p>
            </div>
            <div className="rounded-lg border border-stone-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase text-stone-500">Paid / Settled Credits</p>
              <p className="mt-1 text-2xl font-semibold text-emerald-800 tabular-nums">{formatINR(ledgerSummary.totalSettledPaise)}</p>
            </div>
          </div>

          <div className="rounded-lg border border-stone-200 bg-white">
            <div className="border-b border-stone-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-stone-900">Credit &amp; Transaction History</h2>
            </div>
            {ledger.length === 0 ? (
              <div className="p-8 text-center text-sm text-stone-600">
                No recovery credits recorded yet. Eligible scrap and e-waste credits appear here once collected and verified.
              </div>
            ) : (
              <div className="divide-y divide-stone-100">
                {ledger.map((entry) => (
                  <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
                    <div>
                      <p className="text-sm font-medium text-stone-900">{entry.description}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-stone-500">
                        <span>{formatIST(entry.createdAt)}</span>
                        {entry.pickupId && (
                          <Link
                            href={`/requester/pickups/${entry.pickupId}`}
                            className="font-medium text-teal-800 underline"
                          >
                            View Pickup ({entry.pickupId})
                          </Link>
                        )}
                        {entry.transactionId && (
                          <span className="font-mono text-[11px] text-stone-600">
                            Txn: {entry.transactionId}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-semibold text-teal-900 tabular-nums">
                        +{formatINR(entry.amountPaise)}
                      </span>
                      <StatusBadge status={entry.status} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
