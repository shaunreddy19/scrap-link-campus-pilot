"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, BarChart3, ClipboardCheck, Filter, RefreshCw, ShieldCheck, ShieldOff } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api-client";
import { formatIST, formatKg, type SessionUser } from "@/lib/contracts";

interface SegregatedBatchRow {
  id: string;
  pickupId: string;
  batchType: string;
  materialCategory: string;
  netWeightKg: number;
  qualityGrade: string;
  contaminationPct: number;
  sortingLocation: string;
  status: string;
  sortedAt: string;
  recyclerName: string | null;
  collectorName: string | null;
  assignedToLabel: string;
  assignmentStatus: "Unassigned" | "Offered" | "Assigned to Recycler" | "Completed";
  handoverId: string | null;
}

interface OverviewData {
  batches: SegregatedBatchRow[];
  charts: {
    weightByMaterial: Array<{ material: string; totalWeightKg: number; batchCount: number }>;
    byAssignmentStatus: Array<{ status: string; batchCount: number; totalWeightKg: number }>;
  };
  totals: {
    totalBatches: number;
    totalWeightKg: number;
    unassignedCount: number;
  };
}

interface AccessUserRow {
  id: string;
  fullName: string;
  email: string;
  role: string;
  department: string | null;
  aiSegregationAccess: boolean;
  isAdmin: boolean;
}

export default function AiSegregationPage() {
  return (
    <AppShell
      allowedRoles={["operator"]}
      allowAiSegregationAccess={true}
      title="AI Segregation"
      subtitle="Restricted workspace for admins and authorised staff. Track segregated batch weights, recycler or collector assignments, and intake verification."
      headerAction={
        <Link
          href="/sorting"
          className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800"
        >
          <ClipboardCheck className="h-4 w-4" />
          Open Intake &amp; Verification
        </Link>
      }
    >
      {(user) => <AiSegregationContent user={user} />}
    </AppShell>
  );
}

function AiSegregationContent({ user }: { user: SessionUser }) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [accessUsers, setAccessUsers] = useState<AccessUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Interactive chart filters -> click chart bar to open underlying records
  const [materialFilter, setMaterialFilter] = useState<string | null>(null);
  const [assignmentFilter, setAssignmentFilter] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    const overviewRes = await apiFetch<OverviewData>("/api/ai-segregation/overview");
    if (!overviewRes.ok || !overviewRes.data) {
      setError(overviewRes.error || "Could not load AI Segregation data.");
      setLoading(false);
      return;
    }
    setData(overviewRes.data);

    if (user.role === "operator") {
      const accRes = await apiFetch<{ users: AccessUserRow[] }>("/api/admin/ai-segregation-access");
      if (accRes.ok && accRes.data) {
        setAccessUsers(accRes.data.users);
      }
    }
    setLoading(false);
  }, [user.role]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function toggleAccess(targetUser: AccessUserRow) {
    setBusyUserId(targetUser.id);
    setBanner(null);
    setError(null);
    const nextVal = !targetUser.aiSegregationAccess;
    const res = await apiFetch("/api/admin/ai-segregation-access", {
      method: "PATCH",
      body: JSON.stringify({ userId: targetUser.id, aiSegregationAccess: nextVal }),
    });
    setBusyUserId(null);
    if (!res.ok) {
      setError(res.error || "Could not update staff access.");
      return;
    }
    setBanner(
      `${nextVal ? "Granted" : "Revoked"} AI Segregation access for ${targetUser.fullName}.`
    );
    await loadAll();
  }

  if (loading) {
    return (
      <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
        Loading AI Segregation overview…
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-lg border border-rose-200 bg-rose-50 p-6 text-center">
        <p className="text-sm font-semibold text-rose-900">{error}</p>
        <button
          type="button"
          onClick={loadAll}
          className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-rose-800 px-4 py-2 text-xs font-medium text-white"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      </div>
    );
  }

  const batches = data?.batches ?? [];
  const filteredBatches = batches.filter((b) => {
    if (materialFilter && b.materialCategory !== materialFilter) return false;
    if (assignmentFilter && b.assignmentStatus !== assignmentFilter) return false;
    return true;
  });

  const maxMaterialKg = Math.max(
    1,
    ...(data?.charts.weightByMaterial.map((m) => m.totalWeightKg) ?? [1])
  );
  const maxAssignmentCount = Math.max(
    1,
    ...(data?.charts.byAssignmentStatus.map((s) => s.batchCount) ?? [1])
  );

  return (
    <div className="space-y-6">
      {banner && (
        <div className="rounded-md border border-teal-200 bg-[#ECFDF5] px-4 py-2.5 text-xs font-medium text-teal-900">
          {banner}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-900">
          {error}
        </div>
      )}

      {/* Quick KPI Strip + Link to Intake & Verification (Confirm Batch / Separate Materials) */}
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Segregated Batches</p>
          <p className="mt-1 text-2xl font-semibold text-stone-900 tabular-nums">
            {data?.totals.totalBatches ?? 0}
          </p>
        </div>
        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Total Segregated Weight</p>
          <p className="mt-1 text-2xl font-semibold text-teal-800 tabular-nums">
            {formatKg(data?.totals.totalWeightKg ?? 0)}
          </p>
        </div>
        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Unassigned Batches</p>
          <p className="mt-1 text-2xl font-semibold text-orange-800 tabular-nums">
            {data?.totals.unassignedCount ?? 0}
          </p>
        </div>
        <div className="flex flex-col justify-between rounded-lg border border-teal-200 bg-[#ECFDF5] p-4">
          <p className="text-xs font-semibold text-teal-900">Intake &amp; Verification</p>
          <p className="mt-0.5 text-[11px] text-teal-800">
            Use Confirm Batch for clean loads or Separate Materials for mixed loads.
          </p>
          <Link
            href="/sorting"
            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-teal-900 underline"
          >
            Open Verification Queue <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Interactive Graphs: Weight by Material + Assignment Status */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Chart 1: Weight by Material */}
        <section className="rounded-lg border border-stone-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-stone-900">
                <BarChart3 className="h-4 w-4 text-teal-700" />
                Batch Weight by Material (kg)
              </h2>
              <p className="text-xs text-stone-500">Click any bar to filter the batch records below.</p>
            </div>
            {materialFilter && (
              <button
                type="button"
                onClick={() => setMaterialFilter(null)}
                className="text-xs font-medium text-teal-800 underline"
              >
                Clear filter
              </button>
            )}
          </div>

          <div className="mt-4 space-y-2.5">
            {(data?.charts.weightByMaterial ?? []).length === 0 ? (
              <p className="text-xs text-stone-500">No segregated batches recorded yet.</p>
            ) : (
              data!.charts.weightByMaterial.map((item) => {
                const pct = Math.max(6, Math.round((item.totalWeightKg / maxMaterialKg) * 100));
                const active = materialFilter === item.material;
                return (
                  <button
                    key={item.material}
                    type="button"
                    onClick={() => setMaterialFilter(active ? null : item.material)}
                    className={`block w-full rounded-md border p-2 text-left transition ${
                      active
                        ? "border-teal-700 bg-[#ECFDF5]"
                        : "border-transparent hover:border-stone-200 hover:bg-stone-50"
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold uppercase text-stone-800">{item.material}</span>
                      <span className="tabular-nums text-stone-700">
                        <strong>{formatKg(item.totalWeightKg)}</strong> ({item.batchCount} batch{item.batchCount === 1 ? "" : "es"})
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-stone-100">
                      <div
                        className="h-full rounded-full bg-teal-700 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Chart 2: Assignment Status */}
        <section className="rounded-lg border border-stone-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-stone-900">
                <BarChart3 className="h-4 w-4 text-teal-700" />
                Batches by Assignment Status
              </h2>
              <p className="text-xs text-stone-500">Click any status bar to open matching records.</p>
            </div>
            {assignmentFilter && (
              <button
                type="button"
                onClick={() => setAssignmentFilter(null)}
                className="text-xs font-medium text-teal-800 underline"
              >
                Clear filter
              </button>
            )}
          </div>

          <div className="mt-4 space-y-2.5">
            {(data?.charts.byAssignmentStatus ?? []).map((item) => {
              const pct = item.batchCount === 0 ? 0 : Math.max(8, Math.round((item.batchCount / maxAssignmentCount) * 100));
              const active = assignmentFilter === item.status;
              const barColor =
                item.status === "Unassigned"
                  ? "bg-orange-500"
                  : item.status === "Completed"
                  ? "bg-emerald-700"
                  : "bg-teal-600";
              return (
                <button
                  key={item.status}
                  type="button"
                  onClick={() => setAssignmentFilter(active ? null : item.status)}
                  className={`block w-full rounded-md border p-2 text-left transition ${
                    active
                      ? "border-teal-700 bg-[#ECFDF5]"
                      : "border-transparent hover:border-stone-200 hover:bg-stone-50"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-stone-800">{item.status}</span>
                    <span className="tabular-nums text-stone-700">
                      <strong>{item.batchCount}</strong> · {formatKg(item.totalWeightKg)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-stone-100">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Segregated Batches Table */}
      <section className="rounded-lg border border-stone-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-stone-900">
              Segregated Batch Records ({filteredBatches.length})
            </h2>
            {(materialFilter || assignmentFilter) && (
              <span className="inline-flex items-center gap-1 rounded bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-medium text-teal-900">
                <Filter className="h-3 w-3" />
                {[materialFilter, assignmentFilter].filter(Boolean).join(" · ")}
              </span>
            )}
          </div>
          {(materialFilter || assignmentFilter) && (
            <button
              type="button"
              onClick={() => {
                setMaterialFilter(null);
                setAssignmentFilter(null);
              }}
              className="text-xs font-medium text-teal-800 underline"
            >
              Show all batches
            </button>
          )}
        </div>

        {filteredBatches.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-600">
            No segregated batches match the current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200 text-left text-xs">
              <thead className="bg-[#F8F7F4] font-semibold text-stone-600">
                <tr>
                  <th className="px-4 py-2.5">Batch / Pickup</th>
                  <th className="px-4 py-2.5">Material</th>
                  <th className="px-4 py-2.5">Measured Weight</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Assigned Recycler / Collector</th>
                  <th className="px-4 py-2.5 text-right">Record</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredBatches.map((b) => (
                  <tr key={b.id} className="hover:bg-[#F8F7F4]/70">
                    <td className="px-4 py-3">
                      <p className="font-mono font-medium text-stone-900">{b.id}</p>
                      <p className="text-[11px] text-stone-500">
                        Pickup {b.pickupId} · {formatIST(b.sortedAt)}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold uppercase text-stone-900">{b.materialCategory}</span>
                      <div className="text-[11px] text-stone-500">
                        Grade {b.qualityGrade} · {b.contaminationPct}% contam
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-stone-900 tabular-nums">
                      {formatKg(b.netWeightKg)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={
                          b.assignedToLabel === "Unassigned"
                            ? "font-medium text-orange-800"
                            : "font-medium text-stone-900"
                        }
                      >
                        {b.assignedToLabel}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {b.handoverId ? (
                        <Link
                          href={`/handovers/${b.handoverId}`}
                          className="rounded-md border border-teal-700 bg-white px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-[#ECFDF5]"
                        >
                          Handover
                        </Link>
                      ) : (
                        <Link
                          href="/sorting"
                          className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50"
                        >
                          Intake View
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Admin-Only Staff Access Management */}
      {user.role === "operator" && (
        <section className="rounded-lg border border-stone-200 bg-white">
          <div className="border-b border-stone-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-stone-900">
              AI Segregation Staff Access Control (Admin Only)
            </h2>
            <p className="text-xs text-stone-600">
              Grant or revoke individual staff access to the AI Segregation page and its backend endpoints.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200 text-left text-xs">
              <thead className="bg-[#F8F7F4] font-semibold text-stone-600">
                <tr>
                  <th className="px-4 py-2.5">Staff / Account</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">AI Segregation Access</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {accessUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-stone-900">{u.fullName}</p>
                      <p className="text-[11px] text-stone-500">{u.email}</p>
                    </td>
                    <td className="px-4 py-2.5 capitalize text-stone-700">
                      {u.role.replace("_", " ")}
                    </td>
                    <td className="px-4 py-2.5">
                      {u.aiSegregationAccess ? (
                        <span className="inline-flex items-center gap-1 rounded border border-teal-200 bg-[#ECFDF5] px-2 py-0.5 font-medium text-teal-900">
                          <ShieldCheck className="h-3.5 w-3.5" /> Authorised
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded border border-stone-200 bg-stone-50 px-2 py-0.5 font-medium text-stone-600">
                          <ShieldOff className="h-3.5 w-3.5" /> Restricted
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {u.isAdmin ? (
                        <span className="text-[11px] text-stone-500">Campus Admin (always on)</span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyUserId === u.id}
                          onClick={() => toggleAccess(u)}
                          className={`rounded-md px-3 py-1 text-xs font-medium disabled:opacity-50 ${
                            u.aiSegregationAccess
                              ? "border border-rose-300 bg-rose-50 text-rose-900 hover:bg-rose-100"
                              : "border border-teal-700 bg-white text-teal-800 hover:bg-[#ECFDF5]"
                          }`}
                        >
                          {busyUserId === u.id
                            ? "Updating…"
                            : u.aiSegregationAccess
                            ? "Revoke Access"
                            : "Grant Access"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
