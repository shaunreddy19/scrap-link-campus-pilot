"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Clock } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api-client";
import { formatIST, formatKg, type PickupDetailDTO } from "@/lib/contracts";

export default function RequesterPickupDetailPage() {
  return (
    <AppShell
      allowedRoles={["requester", "operator"]}
      title="Pickup Status & Timeline"
      subtitle="Full audit timeline from hostel pickup request through collection and sorting."
    >
      {() => <PickupDetailContent />}
    </AppShell>
  );
}

function PickupDetailContent() {
  const params = useParams<{ id: string }>();
  const [pickup, setPickup] = useState<PickupDetailDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await apiFetch<{ pickup: PickupDetailDTO }>(`/api/pickups/${params.id}`);
    if (!res.ok || !res.data) {
      setError(res.error || "Could not load pickup details.");
    } else {
      setPickup(res.data.pickup);
    }
    setLoading(false);
  }, [params.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function doAction(action: "cancel" | "skip") {
    setBusy(true);
    const res = await apiFetch(`/api/pickups/${params.id}/${action}`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || `Could not ${action} pickup.`);
      return;
    }
    await load();
  }

  if (loading) {
    return <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Loading pickup timeline…</div>;
  }
  if (error || !pickup) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-900">
        {error || "Pickup not found."}
      </div>
    );
  }

  const canModify = pickup.status === "requested" || pickup.status === "assigned";

  return (
    <div className="space-y-6">
      <Link
        href="/requester"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 hover:underline"
      >
        <ArrowLeft className="h-4 w-4" /> Back to My Pickups
      </Link>

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-bold text-slate-900">{pickup.locationName}</h2>
              <StatusBadge status={pickup.source || "manual"} />
              <StatusBadge status={pickup.status} />
            </div>
            <p className="mt-1 text-sm text-slate-600">
              ID: <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{pickup.id}</code> ·{" "}
              {pickup.wasteType} · {pickup.scheduledDate} ({pickup.preferredSlot})
              {pickup.sourceBinCode ? ` · Bin ${pickup.sourceBinCode}` : ""}
            </p>
            {pickup.source === "smart_bin" && (
              <div className="mt-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950 space-y-1">
                <p>
                  <strong>Smart Bin Auto-Trigger:</strong> {pickup.sourceBinCode} ({pickup.sourceBinLabel}) · Detected{" "}
                  <strong>{formatKg(pickup.detectedWeightKg)}</strong> (threshold {formatKg(pickup.thresholdKg)})
                  {pickup.alertTriggeredAt ? ` at ${formatIST(pickup.alertTriggeredAt)}` : ""}
                </p>
                {pickup.scanSummary && (
                  <p>
                    <strong>Camera Scan Summary:</strong> {pickup.scanSummary}
                  </p>
                )}
              </div>
            )}
            {pickup.notes && <p className="mt-2 text-sm text-slate-700">Notes: {pickup.notes}</p>}
            {pickup.failureReason && (
              <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-900">
                Failure reason: {pickup.failureReason}
              </p>
            )}
          </div>

          {canModify && (
            <div className="flex gap-2">
              {pickup.isScheduled && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => doAction("skip")}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Skip Collection
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => doAction("cancel")}
                className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-900 hover:bg-rose-100"
              >
                Cancel Request
              </button>
            </div>
          )}
        </div>

        <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-3">
          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">Estimated Weight</p>
            <p className="mt-0.5 text-base font-bold text-slate-900">{formatKg(pickup.estimatedWeightKg)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">Measured Collected Weight</p>
            <p className="mt-0.5 text-base font-bold text-emerald-800">{formatKg(pickup.collectedWeightKg)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">Assigned Collector</p>
            <p className="mt-0.5 text-base font-bold text-slate-900">
              {pickup.activeAssignment?.collectorName || "Unassigned"}
            </p>
          </div>
        </div>
      </div>

      {/* Status Timeline */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="text-sm font-bold uppercase tracking-wide text-slate-700">Status Timeline</h3>
        <ol className="mt-4 space-y-4">
          {pickup.statusHistory.map((h) => (
            <li key={h.id} className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={h.toStatus} />
                  <span className="text-xs text-slate-500 flex items-center gap-1">
                    <Clock className="h-3 w-3" /> {formatIST(h.createdAt)}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-800">
                  {h.reason || `Moved to ${h.toStatus}`} — <span className="text-slate-600">{h.changedByName}</span>
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
