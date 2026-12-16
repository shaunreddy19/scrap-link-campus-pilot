"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, CheckCircle2, RefreshCw, Settings, Store, XCircle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api-client";
import {
  formatINR,
  formatIST,
  formatKg,
  type HandoverDTO,
  type OfferDTO,
  type TransactionDTO,
} from "@/lib/contracts";

interface BuyerRequirement {
  materialCategory: "PET" | "cardboard" | "electronics" | "metal" | "glass" | "organic" | "mixed";
  minWeightKg: number;
  maxContaminationPct: number;
  indicativeRatePaisePerKg: number;
  active: boolean;
}

interface BuyerProfileData {
  id: string;
  organizationName: string;
  buyerType: string;
  serviceArea: string;
  contactEmail: string;
  acceptedFeedstocks?: string | null;
  prohibitedContaminants?: string | null;
  receivingCapacityKgPerDay?: number | null;
  isSimulated?: boolean;
  requirements: BuyerRequirement[];
}

export default function BuyerPage() {
  return (
    <AppShell
      allowedRoles={["buyer"]}
      title="Buyer & Processor Portal"
      subtitle="Review matched material offers, confirm handovers, track transactions, and manage acceptance criteria."
    >
      {() => (
        <Suspense fallback={<div className="rounded-lg border border-stone-200 bg-white p-6 text-sm text-stone-500">Loading portal…</div>}>
          <BuyerContent />
        </Suspense>
      )}
    </AppShell>
  );
}

function BuyerContent() {
  const searchParams = useSearchParams();
  const urlTab = searchParams.get("tab");
  const [tab, setTab] = useState<"offers" | "handovers" | "transactions" | "profile">(
    urlTab === "handovers" || urlTab === "transactions" || urlTab === "profile" ? urlTab : "offers"
  );

  useEffect(() => {
    if (urlTab === "handovers" || urlTab === "transactions" || urlTab === "profile" || urlTab === "offers") {
      setTab(urlTab);
    }
  }, [urlTab]);
  const [offers, setOffers] = useState<OfferDTO[]>([]);
  const [handovers, setHandovers] = useState<HandoverDTO[]>([]);
  const [transactions, setTransactions] = useState<TransactionDTO[]>([]);
  const [profile, setProfile] = useState<BuyerProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [offRes, hndRes, txRes, profRes] = await Promise.all([
      apiFetch<{ offers: OfferDTO[] }>("/api/offers"),
      apiFetch<{ handovers: HandoverDTO[] }>("/api/handovers"),
      apiFetch<{ transactions: TransactionDTO[] }>("/api/transactions"),
      apiFetch<{ profile: BuyerProfileData }>("/api/buyers/profile"),
    ]);

    if (!offRes.ok) {
      setError(offRes.error || "Could not load buyer offers. Retry.");
    } else {
      setOffers(offRes.data?.offers ?? []);
      setHandovers(hndRes.data?.handovers ?? []);
      setTransactions(txRes.data?.transactions ?? []);
      if (profRes.ok && profRes.data) setProfile(profRes.data.profile);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleOfferDecision(offerId: string, action: "accept" | "decline") {
    setBusyId(offerId);
    setConflictMsg(null);
    setSuccessMsg(null);
    setError(null);

    const res = await apiFetch<{ handoverId?: string }>(`/api/offers/${offerId}/${action}`, {
      method: "POST",
    });
    setBusyId(null);

    if (!res.ok) {
      if (res.status === 409) {
        setConflictMsg(
          res.error || "Another buyer reserved this batch first. Offer statuses have been refreshed."
        );
      } else {
        setError(res.error || `Could not ${action} offer.`);
      }
      await loadData();
      return;
    }

    setSuccessMsg(
      action === "accept"
        ? "Batch reserved! Proceed to the handover screen to confirm receipt."
        : "Offer declined."
    );
    await loadData();
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setSavingProfile(true);
    setError(null);
    setSuccessMsg(null);
    const res = await apiFetch("/api/buyers/profile", {
      method: "PUT",
      body: JSON.stringify({
        organizationName: profile.organizationName,
        serviceArea: profile.serviceArea,
        acceptedFeedstocks: profile.acceptedFeedstocks ?? null,
        prohibitedContaminants: profile.prohibitedContaminants ?? null,
        receivingCapacityKgPerDay: profile.receivingCapacityKgPerDay ?? null,
        requirements: profile.requirements,
      }),
    });
    setSavingProfile(false);
    if (!res.ok) {
      setError(res.error || "Could not update material requirements.");
      return;
    }
    setSuccessMsg("Material requirements saved.");
    await loadData();
  }

  const visibleOffers = offers.filter((o) => o.status === "pending" || o.status === "accepted");

  return (
    <div className="space-y-6">
      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab("offers")}
          className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium ${
            tab === "offers"
              ? "bg-teal-700 text-white"
              : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
          }`}
        >
          <Store className="h-4 w-4" />
          Matched Offers ({offers.filter((o) => o.status === "pending").length} open)
        </button>
        <button
          type="button"
          onClick={() => setTab("handovers")}
          className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium ${
            tab === "handovers"
              ? "bg-teal-700 text-white"
              : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
          }`}
        >
          <CheckCircle2 className="h-4 w-4" />
          Handovers &amp; Transactions ({handovers.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("profile")}
          className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium ${
            tab === "profile"
              ? "bg-teal-700 text-white"
              : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
          }`}
        >
          <Settings className="h-4 w-4" />
          Acceptance Criteria
        </button>
      </div>

      {conflictMsg && (
        <div role="alert" className="rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950">
          Reservation Conflict: {conflictMsg}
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
          Loading buyer offers and transactions…
        </div>
      ) : tab === "offers" ? (
        visibleOffers.length === 0 ? (
          <div className="rounded-lg border border-stone-200 bg-white p-8 text-center">
            <p className="text-sm font-semibold text-stone-900">No open material offers</p>
            <p className="mt-1 text-xs text-stone-600">
              When campus intake staff verify a batch matching your accepted materials, the offer will appear here.
            </p>
            <button
              type="button"
              onClick={loadData}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh Offers
            </button>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {visibleOffers.map((offer) => (
              <div
                key={offer.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                        {offer.batch.materialCategory} · Grade {offer.batch.qualityGrade}
                      </span>
                      <h3 className="mt-0.5 text-lg font-bold text-slate-900">
                        {formatKg(offer.batch.netWeightKg)} · {formatINR(offer.proposedAmountPaise)}
                      </h3>
                    </div>
                    <StatusBadge status={offer.status} />
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                    <div>
                      <span className="text-slate-500">Contamination:</span>{" "}
                      <strong>{offer.batch.contaminationPct}%</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Pickup Area:</span>{" "}
                      <strong>{offer.batch.pickupArea}</strong>
                    </div>
                    <div className="col-span-2">
                      <span className="text-slate-500">Sorting Hub:</span>{" "}
                      <strong>{offer.batch.sortingLocation}</strong>
                    </div>
                  </div>

                  {/* Why it matched */}
                  <div className="mt-3">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      Why You Qualified
                    </p>
                    <ul className="mt-1 space-y-1 text-xs text-slate-700">
                      {offer.matchReasons.map((reason, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-700" />
                          {reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                  <span className="text-[11px] text-slate-500">
                    Sorted {formatIST(offer.batch.sortedAt)}
                  </span>

                  {offer.status === "pending" ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === offer.id}
                        onClick={() => handleOfferDecision(offer.id, "decline")}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Decline
                      </button>
                      <button
                        type="button"
                        disabled={busyId === offer.id}
                        onClick={() => handleOfferDecision(offer.id, "accept")}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-800 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-900 disabled:opacity-50"
                      >
                        {busyId === offer.id ? "Reserving…" : "Accept & Reserve"}
                      </button>
                    </div>
                  ) : offer.status === "accepted" && offer.handoverId ? (
                    <Link
                      href={`/handovers/${offer.handoverId}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-900"
                    >
                      Open Handover <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  ) : (
                    <span className="text-xs font-medium text-slate-500">
                      {offer.status === "closed" ? "Reserved by another buyer" : "Offer closed"}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : tab === "handovers" || tab === "transactions" ? (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900">Active &amp; Completed Handovers</h2>
            {handovers.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No handovers scheduled yet.</p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100">
                {handovers.map((h) => (
                  <div key={h.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {h.materialCategory} · {formatKg(h.finalWeightKg)} · {formatINR(h.agreedAmountPaise)}
                      </p>
                      <p className="text-xs text-slate-600">
                        Operator: {h.operatorConfirmed ? "Confirmed" : "Pending"} · Buyer:{" "}
                        {h.buyerConfirmed ? "Confirmed" : "Pending"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <StatusBadge status={h.status} />
                      <Link
                        href={`/handovers/${h.id}`}
                        className="rounded-lg bg-emerald-800 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-900"
                      >
                        View / Confirm
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900">Past Transactions</h2>
            {transactions.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No completed transactions yet.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Transaction</th>
                      <th className="px-3 py-2">Material &amp; Weight</th>
                      <th className="px-3 py-2">Agreed INR</th>
                      <th className="px-3 py-2">Payment Status</th>
                      <th className="px-3 py-2">Date (IST)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {transactions.map((t) => (
                      <tr key={t.id}>
                        <td className="px-3 py-2.5 font-mono text-xs">{t.id}</td>
                        <td className="px-3 py-2.5">
                          {t.materialCategory} · {formatKg(t.finalWeightKg)}
                        </td>
                        <td className="px-3 py-2.5 font-bold text-emerald-900">
                          {formatINR(t.agreedAmountPaise)}
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge status={t.paymentStatus} />
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600">
                          {formatIST(t.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        profile && (
          <form
            onSubmit={handleSaveProfile}
            className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="orgName" className="block text-sm font-semibold text-slate-800">
                  Organization Name
                </label>
                <input
                  id="orgName"
                  type="text"
                  required
                  value={profile.organizationName}
                  onChange={(e) =>
                    setProfile({ ...profile, organizationName: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="serviceArea" className="block text-sm font-semibold text-slate-800">
                  Service Area
                </label>
                <input
                  id="serviceArea"
                  type="text"
                  required
                  value={profile.serviceArea}
                  onChange={(e) => setProfile({ ...profile, serviceArea: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {profile.buyerType === "bioenergy_processor" && (
              <div className="grid gap-4 rounded-xl border border-teal-200 bg-teal-50/40 p-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="feedstocks" className="block text-xs font-bold text-slate-700">
                    Accepted Organic Feedstocks
                  </label>
                  <input
                    id="feedstocks"
                    type="text"
                    value={profile.acceptedFeedstocks ?? ""}
                    onChange={(e) =>
                      setProfile({ ...profile, acceptedFeedstocks: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="prohibited" className="block text-xs font-bold text-slate-700">
                    Prohibited Contaminants
                  </label>
                  <input
                    id="prohibited"
                    type="text"
                    value={profile.prohibitedContaminants ?? ""}
                    onChange={(e) =>
                      setProfile({ ...profile, prohibitedContaminants: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="capacity" className="block text-xs font-bold text-slate-700">
                    Receiving Capacity (kg / day)
                  </label>
                  <input
                    id="capacity"
                    type="number"
                    min="0"
                    value={profile.receivingCapacityKgPerDay ?? 500}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        receivingCapacityKgPerDay: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
            )}

            <div>
              <h3 className="text-sm font-bold text-slate-900">Accepted Material Requirements</h3>
              <div className="mt-3 space-y-3">
                {profile.requirements.map((req, idx) => (
                  <div
                    key={idx}
                    className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-4"
                  >
                    <div>
                      <label className="block text-xs font-semibold text-slate-600">Material</label>
                      <select
                        value={req.materialCategory}
                        onChange={(e) => {
                          const next = [...profile.requirements];
                          next[idx] = {
                            ...next[idx],
                            materialCategory: e.target.value as BuyerRequirement["materialCategory"],
                          };
                          setProfile({ ...profile, requirements: next });
                        }}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
                      >
                        <option value="PET">PET</option>
                        <option value="organic">Organics</option>
                        <option value="cardboard">cardboard</option>
                        <option value="electronics">electronics</option>
                        <option value="metal">metal</option>
                        <option value="glass">glass</option>
                        <option value="mixed">mixed</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600">Min Weight (kg)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={req.minWeightKg}
                        onChange={(e) => {
                          const next = [...profile.requirements];
                          next[idx] = { ...next[idx], minWeightKg: Number(e.target.value) };
                          setProfile({ ...profile, requirements: next });
                        }}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600">Max Contam (%)</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={req.maxContaminationPct}
                        onChange={(e) => {
                          const next = [...profile.requirements];
                          next[idx] = { ...next[idx], maxContaminationPct: Number(e.target.value) };
                          setProfile({ ...profile, requirements: next });
                        }}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600">Rate (INR / kg)</label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={req.indicativeRatePaisePerKg / 100}
                        onChange={(e) => {
                          const next = [...profile.requirements];
                          next[idx] = {
                            ...next[idx],
                            indicativeRatePaisePerKg: Math.round(Number(e.target.value) * 100),
                          };
                          setProfile({ ...profile, requirements: next });
                        }}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingProfile}
                className="rounded-lg bg-emerald-800 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
              >
                {savingProfile ? "Saving…" : "Save Requirements"}
              </button>
            </div>
          </form>
        )
      )}
    </div>
  );
}
