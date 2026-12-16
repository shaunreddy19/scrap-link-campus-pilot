"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Clock, Edit3, Receipt } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { apiFetch, roleHomePath } from "@/lib/api-client";
import { formatINR, formatIST, formatKg, type HandoverDTO, type SessionUser } from "@/lib/contracts";

export default function SharedHandoverPage() {
  return (
    <AppShell
      allowedRoles={["operator", "buyer"]}
      title="Material Handover & Dual Confirmation"
      subtitle="Both campus operator and buyer must confirm the final received weight and agreed INR amount to create the transaction."
    >
      {(user) => <HandoverContent user={user} />}
    </AppShell>
  );
}

function HandoverContent({ user }: { user: SessionUser }) {
  const params = useParams<{ id: string }>();
  const [handover, setHandover] = useState<HandoverDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Editable details before completion
  const [editing, setEditing] = useState(false);
  const [finalWeightKg, setFinalWeightKg] = useState("");
  const [agreedRupees, setAgreedRupees] = useState("");
  const [settlementRef, setSettlementRef] = useState("UPI-OFFLINE-GHY-2026");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await apiFetch<{ handover: HandoverDTO }>(`/api/handovers/${params.id}`);
    if (!res.ok || !res.data) {
      setError(res.error || "Could not load handover record.");
    } else {
      const h = res.data.handover;
      setHandover(h);
      setFinalWeightKg(String(h.finalWeightKg));
      setAgreedRupees((h.agreedAmountPaise / 100).toFixed(2));
    }
    setLoading(false);
  }, [params.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleUpdateDetails(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setBanner(null);
    const res = await apiFetch<{ confirmationsCleared: boolean }>(`/api/handovers/${params.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        finalWeightKg: Number(finalWeightKg),
        agreedAmountPaise: Math.round(Number(agreedRupees) * 100),
      }),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || "Could not update handover details.");
      return;
    }
    setEditing(false);
    setBanner(
      res.data?.confirmationsCleared
        ? "Handover weight/amount updated. Both parties must confirm again against the updated details."
        : "No changes detected."
    );
    await load();
  }

  async function handleConfirm() {
    setBusy(true);
    setError(null);
    setBanner(null);
    const res = await apiFetch<{
      status: string;
      transactionId: string | null;
    }>(`/api/handovers/${params.id}/confirm`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || "Could not confirm handover.");
      return;
    }
    setBanner(
      res.data?.transactionId
        ? `Handover complete! Transaction ${res.data.transactionId} recorded in ledger.`
        : "Your confirmation has been recorded. Waiting for the other party to confirm."
    );
    await load();
  }

  async function handleSettleTransaction() {
    if (!handover?.transaction) return;
    setBusy(true);
    setError(null);
    const res = await apiFetch(`/api/transactions/${handover.transaction.id}/settle`, {
      method: "POST",
      body: JSON.stringify({ settlementReference: settlementRef }),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || "Could not settle transaction.");
      return;
    }
    setBanner("Offline payment settlement recorded and ledger entries updated.");
    await load();
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading handover details…
      </div>
    );
  }
  if (error && !handover) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm font-semibold text-rose-900">
        {error}
      </div>
    );
  }
  if (!handover) return null;

  const isOperator = user.role === "operator";
  const myConfirmed = isOperator ? handover.operatorConfirmed : handover.buyerConfirmed;
  const otherConfirmed = isOperator ? handover.buyerConfirmed : handover.operatorConfirmed;

  return (
    <div className="space-y-6">
      <Link
        href={roleHomePath(user.role)}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 hover:underline"
      >
        <ArrowLeft className="h-4 w-4" /> Back to Dashboard
      </Link>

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

      {/* Handover Summary */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-bold text-slate-900">
                {handover.materialCategory} Batch · {handover.batchId}
              </h2>
              <StatusBadge status={handover.status} />
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Handover ID: {handover.id} · Version #{handover.detailsVersion} · Sorting Hub:{" "}
              {handover.sortingLocation}
            </p>
          </div>

          {handover.status === "pending_confirmation" && (
            <button
              type="button"
              onClick={() => setEditing((e) => !e)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Edit3 className="h-3.5 w-3.5" />
              {editing ? "Cancel Edit" : "Adjust Final Weight / Amount"}
            </button>
          )}
        </div>

        <div className="mt-5 grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">Sender (Campus)</p>
            <p className="mt-0.5 text-sm font-bold text-slate-900">
              {handover.senderOperatorName || "Campus Operations"}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">Receiver (Buyer)</p>
            <p className="mt-0.5 text-sm font-bold text-slate-900">
              {handover.buyerOrganizationName}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">Measured vs Final Weight</p>
            <p className="mt-0.5 text-sm font-bold text-slate-900">
              {formatKg(handover.measuredWeightKg)} →{" "}
              <span className="text-emerald-800">{formatKg(handover.finalWeightKg)}</span>
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">Agreed Amount (INR)</p>
            <p className="mt-0.5 text-lg font-extrabold text-emerald-900">
              {formatINR(handover.agreedAmountPaise)}
            </p>
          </div>
        </div>

        {editing && handover.status === "pending_confirmation" && (
          <form
            onSubmit={handleUpdateDetails}
            className="mt-5 rounded-xl border border-amber-200 bg-amber-50/70 p-4"
          >
            <p className="text-xs font-semibold text-amber-950">
              Changing final weight or agreed amount clears any existing confirmations so both parties approve the exact same figures.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="finalWeight" className="block text-xs font-bold text-slate-700">
                  Final Received Weight (kg)
                </label>
                <input
                  id="finalWeight"
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  value={finalWeightKg}
                  onChange={(e) => setFinalWeightKg(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="agreedRupees" className="block text-xs font-bold text-slate-700">
                  Agreed Amount (INR)
                </label>
                <input
                  id="agreedRupees"
                  type="number"
                  step="1"
                  min="0"
                  required
                  value={agreedRupees}
                  onChange={(e) => setAgreedRupees(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-amber-800 px-4 py-2 text-xs font-bold text-white hover:bg-amber-900"
              >
                {busy ? "Saving…" : "Save Updated Details"}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Dual Confirmation Cards */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div
          className={`rounded-xl border p-5 ${
            handover.operatorConfirmed
              ? "border-emerald-300 bg-emerald-50/60"
              : "border-amber-300 bg-white"
          }`}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Campus Operator Confirmation</h3>
            {handover.operatorConfirmed ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-700" />
            ) : (
              <Clock className="h-5 w-5 text-amber-600" />
            )}
          </div>
          <p className="mt-1 text-xs text-slate-600">
            {handover.operatorConfirmed
              ? `Confirmed on ${formatIST(handover.operatorConfirmedAt)}`
              : "Pending operator sign-off against current weight & amount"}
          </p>
        </div>

        <div
          className={`rounded-xl border p-5 ${
            handover.buyerConfirmed
              ? "border-emerald-300 bg-emerald-50/60"
              : "border-amber-300 bg-white"
          }`}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Buyer / Recycler Confirmation</h3>
            {handover.buyerConfirmed ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-700" />
            ) : (
              <Clock className="h-5 w-5 text-amber-600" />
            )}
          </div>
          <p className="mt-1 text-xs text-slate-600">
            {handover.buyerConfirmed
              ? `Confirmed on ${formatIST(handover.buyerConfirmedAt)}`
              : "Pending buyer confirmation of received quantity & price"}
          </p>
        </div>
      </div>

      {/* Action Button */}
      {handover.status === "pending_confirmation" && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-slate-900">
              {myConfirmed
                ? "You have confirmed these handover details."
                : "Confirm handover as " + (isOperator ? "Campus Operator" : "Buyer")}
            </p>
            <p className="text-xs text-slate-600">
              {myConfirmed && !otherConfirmed
                ? `Waiting for the ${isOperator ? "buyer" : "campus operator"} to confirm the same details.`
                : "Confirming locks your approval for the weight and INR amount shown above."}
            </p>
          </div>
          <button
            type="button"
            disabled={busy || myConfirmed}
            onClick={handleConfirm}
            className="rounded-xl bg-emerald-800 px-6 py-3 text-sm font-bold text-white hover:bg-emerald-900 disabled:opacity-50"
          >
            {myConfirmed
              ? "Already Confirmed"
              : busy
              ? "Confirming…"
              : `Confirm Handover (${formatKg(handover.finalWeightKg)} · ${formatINR(handover.agreedAmountPaise)})`}
          </button>
        </div>
      )}

      {/* Transaction Record */}
      {handover.transaction && (
        <div className="rounded-xl border border-emerald-300 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Receipt className="h-5 w-5 text-emerald-800" />
              <h3 className="text-base font-bold text-slate-900">
                Final Transaction Record ({handover.transaction.id})
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status="completed" customLabel="Handover Complete" />
              <StatusBadge
                status={handover.transaction.paymentStatus}
                customLabel={
                  handover.transaction.paymentStatus === "settled"
                    ? "Payment Settled"
                    : "Payment Pending"
                }
              />
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-3 text-sm">
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">Final Quantity</p>
              <p className="font-bold text-slate-900">{formatKg(handover.transaction.finalWeightKg)}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">Agreed Value</p>
              <p className="font-bold text-emerald-900">
                {formatINR(handover.transaction.agreedAmountPaise)}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">Recorded At (IST)</p>
              <p className="font-medium text-slate-800">{formatIST(handover.transaction.createdAt)}</p>
            </div>
          </div>

          <p className="mt-3 text-xs text-slate-500">
            Pilot ledger notice: Real money transfers happen outside SCRAP-LINK (UPI / bank transfer). Operators record settlement once payment clears.
          </p>

          {isOperator && handover.transaction.paymentStatus === "pending" && (
            <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
              <div className="flex-1 min-w-[200px]">
                <label htmlFor="settlementRef" className="block text-xs font-bold text-slate-700">
                  Offline Payment Reference (UPI / Receipt No.)
                </label>
                <input
                  id="settlementRef"
                  type="text"
                  value={settlementRef}
                  onChange={(e) => setSettlementRef(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleSettleTransaction}
                className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-900 disabled:opacity-60"
              >
                {busy ? "Recording…" : "Mark Payment Settled"}
              </button>
            </div>
          )}

          {handover.transaction.paymentStatus === "settled" && (
            <p className="mt-3 text-xs font-semibold text-emerald-800">
              Settled on {formatIST(handover.transaction.settledAt)} · Ref:{" "}
              {handover.transaction.settlementReference || "OFFLINE"}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
