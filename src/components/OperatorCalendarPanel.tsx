"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
  UserCheck,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatKg } from "@/lib/contracts";
import type { OperatorCalendarEventDTO } from "@/app/api/operator/calendar/route";

interface CalendarPayload {
  view: "month" | "week";
  month: string;
  rangeStart: string;
  rangeEnd: string;
  todayIST: string;
  dates: string[];
  noServiceDates: string[];
  events: OperatorCalendarEventDTO[];
  unscheduledPickups: OperatorCalendarEventDTO[];
  filters: {
    locations: Array<{ id: string; name: string }>;
    collectors: Array<{ id: string; fullName: string }>;
  };
}

const TIME_SLOTS = [
  "08:30 - 10:00 IST",
  "10:00 - 11:30 IST",
  "14:00 - 15:30 IST",
  "16:00 - 17:30 IST",
];

function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function shiftMonth(monthStr: string, delta: number): string {
  const [y, m] = monthStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(monthStr: string): string {
  const [y, m] = monthStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function statusPillClass(status: OperatorCalendarEventDTO["status"]): string {
  switch (status) {
    case "completed":
      return "border-emerald-300 bg-emerald-100 text-emerald-950";
    case "skipped":
      return "border-orange-300 bg-[#FFF7ED] text-orange-950";
    case "missed":
      return "border-rose-300 bg-rose-50 text-rose-900";
    case "cancelled":
      return "border-stone-300 bg-stone-100 text-stone-500 line-through";
    case "en_route":
      return "border-sky-300 bg-sky-50 text-sky-900";
    default:
      return "border-teal-200 bg-[#ECFDF5] text-teal-900";
  }
}

function kindLabel(kind: OperatorCalendarEventDTO["kind"]): string {
  switch (kind) {
    case "routine":
      return "Routine";
    case "scrap":
      return "Scrap";
    case "ewaste":
      return "E-Waste";
    case "smart_bin":
      return "Smart Bin";
  }
}

export function OperatorCalendarPanel({ onDataChanged }: { onDataChanged?: () => void }) {
  const [view, setView] = useState<"month" | "week">("month");
  const [month, setMonth] = useState("");
  const [weekStart, setWeekStart] = useState("");
  const [locationId, setLocationId] = useState("");
  const [collectorId, setCollectorId] = useState("");
  const [pickupType, setPickupType] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [data, setData] = useState<CalendarPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selected pickup drawer
  const [selectedEvent, setSelectedEvent] = useState<OperatorCalendarEventDTO | null>(null);
  const [assignCollectorId, setAssignCollectorId] = useState("");
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleSlot, setRescheduleSlot] = useState(TIME_SLOTS[0]);
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const loadCalendar = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({ view });
    if (view === "month" && month) qs.set("month", month);
    if (view === "week" && weekStart) qs.set("weekStart", weekStart);
    if (locationId) qs.set("locationId", locationId);
    if (collectorId) qs.set("collectorId", collectorId);
    if (pickupType) qs.set("type", pickupType);
    if (statusFilter) qs.set("status", statusFilter);

    const res = await apiFetch<CalendarPayload>(`/api/operator/calendar?${qs.toString()}`);
    if (!res.ok || !res.data) {
      setError(res.error || "Could not load operator calendar. Retry.");
    } else {
      setData(res.data);
      if (!month) setMonth(res.data.month);
      if (!weekStart) setWeekStart(res.data.rangeStart);
    }
    setLoading(false);
  }, [view, month, weekStart, locationId, collectorId, pickupType, statusFilter]);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar]);

  function openEvent(ev: OperatorCalendarEventDTO) {
    setSelectedEvent(ev);
    setActionMsg(null);
    setActionErr(null);
    setAssignCollectorId(ev.collectorId || data?.filters.collectors[0]?.id || "");
    setRescheduleDate(ev.date || data?.todayIST || "");
    setRescheduleSlot(TIME_SLOTS.includes(ev.timeSlot) ? ev.timeSlot : TIME_SLOTS[0]);
    setRescheduleReason("");
  }

  async function handleAssign() {
    if (!selectedEvent?.pickupId || !assignCollectorId) return;
    setActionBusy(true);
    setActionErr(null);
    setActionMsg(null);
    const res = await apiFetch(`/api/pickups/${selectedEvent.pickupId}/assign`, {
      method: "POST",
      body: JSON.stringify({ collectorId: assignCollectorId }),
    });
    setActionBusy(false);
    if (!res.ok) {
      setActionErr(res.error || "Could not assign collector.");
      return;
    }
    setActionMsg("Collector assigned and notified.");
    await loadCalendar();
    onDataChanged?.();
  }

  async function handleReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEvent?.pickupId) return;
    setActionBusy(true);
    setActionErr(null);
    setActionMsg(null);
    const res = await apiFetch(`/api/pickups/${selectedEvent.pickupId}/reschedule`, {
      method: "POST",
      body: JSON.stringify({
        scheduledDate: rescheduleDate,
        preferredSlot: rescheduleSlot,
        reason: rescheduleReason || undefined,
      }),
    });
    setActionBusy(false);
    if (!res.ok) {
      setActionErr(res.error || "Could not reschedule pickup.");
      return;
    }
    setActionMsg(
      `Rescheduled to ${rescheduleDate} (${rescheduleSlot}). Resident and assigned collector notified.`
    );
    setSelectedEvent({
      ...selectedEvent,
      date: rescheduleDate,
      timeSlot: rescheduleSlot,
    });
    await loadCalendar();
    onDataChanged?.();
  }

  const noServiceSet = new Set(data?.noServiceDates ?? []);
  const eventsByDate = new Map<string, OperatorCalendarEventDTO[]>();
  for (const ev of data?.events ?? []) {
    const arr = eventsByDate.get(ev.date) ?? [];
    arr.push(ev);
    eventsByDate.set(ev.date, arr);
  }

  const firstDow =
    view === "month" && data?.dates[0]
      ? new Date(Date.UTC(...(data.dates[0].split("-").map((n, i) => (i === 1 ? Number(n) - 1 : Number(n))) as [number, number, number]))).getUTCDay()
      : 0;

  return (
    <div className="space-y-4">
      {/* Header Controls & Filters */}
      <div className="rounded-lg border border-stone-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-teal-700" />
            <h2 className="text-base font-semibold text-stone-900">Campus Collection Calendar</h2>
            <div className="ml-2 inline-flex rounded-md border border-stone-300 bg-[#F8F7F4] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setView("month")}
                className={`rounded px-2.5 py-1 font-medium ${
                  view === "month" ? "bg-teal-700 text-white" : "text-stone-700"
                }`}
              >
                Month
              </button>
              <button
                type="button"
                onClick={() => setView("week")}
                className={`rounded px-2.5 py-1 font-medium ${
                  view === "week" ? "bg-teal-700 text-white" : "text-stone-700"
                }`}
              >
                Week
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Previous period"
              onClick={() => {
                if (view === "month" && month) setMonth(shiftMonth(month, -1));
                else if (weekStart) setWeekStart(addDays(weekStart, -7));
              }}
              className="rounded-md border border-stone-200 p-1.5 text-stone-600 hover:bg-stone-50"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[140px] text-center text-xs font-semibold text-stone-900 tabular-nums">
              {view === "month" && data?.month
                ? formatMonthLabel(data.month)
                : data
                ? `${data.rangeStart} – ${data.rangeEnd}`
                : "Loading…"}
            </span>
            <button
              type="button"
              aria-label="Next period"
              onClick={() => {
                if (view === "month" && month) setMonth(shiftMonth(month, 1));
                else if (weekStart) setWeekStart(addDays(weekStart, 7));
              }}
              className="rounded-md border border-stone-200 p-1.5 text-stone-600 hover:bg-stone-50"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={loadCalendar}
              className="ml-1 inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="grid gap-2 sm:grid-cols-4">
          <select
            aria-label="Filter by location"
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800"
          >
            <option value="">All locations</option>
            {(data?.filters.locations ?? []).map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>

          <select
            aria-label="Filter by collector"
            value={collectorId}
            onChange={(e) => setCollectorId(e.target.value)}
            className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800"
          >
            <option value="">All collectors</option>
            {(data?.filters.collectors ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.fullName}</option>
            ))}
          </select>

          <select
            aria-label="Filter by pickup type"
            value={pickupType}
            onChange={(e) => setPickupType(e.target.value)}
            className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800"
          >
            <option value="">All pickup types</option>
            <option value="routine">Routine Collection</option>
            <option value="scrap">Scrap Booking</option>
            <option value="ewaste">E-Waste Booking</option>
            <option value="smart_bin">Smart Bin Pickup</option>
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800"
          >
            <option value="">All statuses</option>
            <option value="scheduled">Scheduled / Active</option>
            <option value="completed">Completed</option>
            <option value="skipped">Skipped by Resident</option>
            <option value="missed">Missed / Failed</option>
          </select>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded border border-stone-200 bg-stone-100 px-2 py-0.5 font-medium text-stone-600">
            Campus No-Service Day
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-teal-200 bg-[#ECFDF5] px-2 py-0.5 font-medium text-teal-900">
            Scheduled / Active
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-100 px-2 py-0.5 font-medium text-emerald-950">
            Completed
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-orange-300 bg-[#FFF7ED] px-2 py-0.5 font-medium text-orange-950">
            Skipped (Resident)
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-rose-300 bg-rose-50 px-2 py-0.5 font-medium text-rose-900">
            Missed
          </span>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-900">
          {error}
        </div>
      )}

      {/* Selected Pickup Detail / Reschedule / Assign Drawer */}
      {selectedEvent && (
        <section className="rounded-lg border-2 border-teal-700 bg-white p-5">
          <div className="flex items-start justify-between gap-3 border-b border-stone-200 pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-700">
                  {kindLabel(selectedEvent.kind)}
                </span>
                <span className={`rounded border px-2 py-0.5 text-[11px] font-semibold capitalize ${statusPillClass(selectedEvent.status)}`}>
                  {selectedEvent.status.replace("_", " ")}
                </span>
                <h3 className="text-sm font-semibold text-stone-900">{selectedEvent.locationName}</h3>
              </div>
              <p className="mt-1 text-xs text-stone-600 tabular-nums">
                {selectedEvent.date} · {selectedEvent.timeSlot} · {selectedEvent.wasteType}
                {selectedEvent.estimatedWeightKg !== null && ` · Est. ${formatKg(selectedEvent.estimatedWeightKg)}`}
                {selectedEvent.residentName && ` · Resident: ${selectedEvent.residentName}`}
                {selectedEvent.collectorName && ` · Collector: ${selectedEvent.collectorName}`}
              </p>
              {selectedEvent.notes && (
                <p className="mt-1 text-xs text-stone-500">Notes: {selectedEvent.notes}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSelectedEvent(null)}
              aria-label="Close pickup details"
              className="rounded-md p-1 text-stone-500 hover:bg-stone-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {actionMsg && (
            <div className="mt-3 rounded-md border border-teal-200 bg-[#ECFDF5] px-3 py-2 text-xs font-medium text-teal-900">
              {actionMsg}
            </div>
          )}
          {actionErr && (
            <div role="alert" className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900">
              {actionErr}
            </div>
          )}

          {selectedEvent.pickupId ? (
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              {/* Assign Collector */}
              <div className="rounded-md border border-stone-200 bg-[#F8F7F4] p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                  <UserCheck className="h-3.5 w-3.5 text-teal-700" />
                  Assign / Reassign Collector
                </p>
                {selectedEvent.canAssign ? (
                  <div className="mt-2 flex gap-2">
                    <select
                      value={assignCollectorId}
                      onChange={(e) => setAssignCollectorId(e.target.value)}
                      className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {(data?.filters.collectors ?? []).map((c) => (
                        <option key={c.id} value={c.id}>{c.fullName}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={actionBusy || !assignCollectorId}
                      onClick={handleAssign}
                      className="shrink-0 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                    >
                      Assign
                    </button>
                  </div>
                ) : (
                  <p className="mt-1.5 text-xs text-stone-500">
                    Assignment locked for status &ldquo;{selectedEvent.status}&rdquo;.
                  </p>
                )}
              </div>

              {/* Reschedule Pickup */}
              <form onSubmit={handleReschedule} className="rounded-md border border-stone-200 bg-[#F8F7F4] p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                  <Clock className="h-3.5 w-3.5 text-teal-700" />
                  Reschedule Pickup
                </p>
                {selectedEvent.canReschedule ? (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <input
                      type="date"
                      required
                      value={rescheduleDate}
                      onChange={(e) => setRescheduleDate(e.target.value)}
                      className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                    />
                    <select
                      value={rescheduleSlot}
                      onChange={(e) => setRescheduleSlot(e.target.value)}
                      className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {TIME_SLOTS.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={rescheduleReason}
                      onChange={(e) => setRescheduleReason(e.target.value)}
                      placeholder="Reason (optional)"
                      className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-2"
                    />
                    <button
                      type="submit"
                      disabled={actionBusy}
                      className="rounded-md bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 sm:col-span-2"
                    >
                      {actionBusy ? "Saving…" : "Save New Schedule & Notify Resident/Collector"}
                    </button>
                  </div>
                ) : (
                  <p className="mt-1.5 text-xs text-stone-500">
                    Rescheduling is only permitted for requested or assigned pickups.
                  </p>
                )}
              </form>
            </div>
          ) : (
            <p className="mt-3 text-xs text-stone-600">
              {selectedEvent.status === "skipped"
                ? `Individual skip submitted by ${selectedEvent.residentName}. Other locations and future scheduled dates remain active.`
                : "Recurring campus collection route. Individual bookings and smart-bin pickups can be assigned or rescheduled directly from this drawer."}
            </p>
          )}
        </section>
      )}

      {/* Main Layout: Calendar Grid (8 cols) + Unscheduled Pickups Side List (4 cols) */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-lg border border-stone-200 bg-white p-3 lg:col-span-8">
          {loading && !data ? (
            <div className="p-8 text-center text-sm text-stone-500">Loading campus calendar…</div>
          ) : (
            <>
              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-stone-500">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                  <div key={d} className="py-1">{d}</div>
                ))}
              </div>

              <div className="mt-1 grid grid-cols-7 gap-1">
                {view === "month" &&
                  Array.from({ length: firstDow }).map((_, i) => (
                    <div key={`blank-${i}`} className="min-h-[86px] rounded bg-stone-50/40" />
                  ))}

                {(data?.dates ?? []).map((dateStr) => {
                  const isNoService = noServiceSet.has(dateStr);
                  const isToday = data?.todayIST === dateStr;
                  const dayEvents = eventsByDate.get(dateStr) ?? [];
                  const dayNum = Number(dateStr.slice(8, 10));

                  return (
                    <div
                      key={dateStr}
                      className={`min-h-[92px] rounded-md border p-1.5 ${
                        isNoService
                          ? "border-stone-200 bg-stone-50"
                          : isToday
                          ? "border-teal-600 bg-white"
                          : "border-stone-200 bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-[11px] font-semibold tabular-nums ${
                            isToday ? "text-teal-800" : "text-stone-700"
                          }`}
                        >
                          {dayNum}
                        </span>
                        {isNoService && (
                          <span className="rounded bg-stone-200/80 px-1 py-0.5 text-[9px] font-medium text-stone-600">
                            No service
                          </span>
                        )}
                      </div>

                      <div className="mt-1 space-y-1">
                        {dayEvents.slice(0, view === "week" ? 12 : 3).map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => openEvent(ev)}
                            className={`block w-full truncate rounded border px-1.5 py-0.5 text-left text-[10px] font-medium transition hover:opacity-85 ${statusPillClass(
                              ev.status
                            )}`}
                            title={`${kindLabel(ev.kind)} · ${ev.locationName} (${ev.status})`}
                          >
                            {ev.status === "skipped"
                              ? `Skipped: ${ev.residentName || ev.locationName}`
                              : `${kindLabel(ev.kind)}: ${ev.locationName}`}
                          </button>
                        ))}
                        {view === "month" && dayEvents.length > 3 && (
                          <p className="text-[10px] font-medium text-stone-500">
                            +{dayEvents.length - 3} more
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Unscheduled Pickups Side List (Smart-bin triggers without a scheduled time) */}
        <aside className="rounded-lg border border-stone-200 bg-white p-4 lg:col-span-4">
          <div className="flex items-center justify-between border-b border-stone-200 pb-2.5">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">
                Unscheduled Pickups ({data?.unscheduledPickups.length ?? 0})
              </h3>
              <p className="text-[11px] text-stone-500">
                Smart-bin triggers without a scheduled time slot.
              </p>
            </div>
          </div>

          {(data?.unscheduledPickups.length ?? 0) === 0 ? (
            <p className="mt-4 text-xs text-stone-500">
              No unscheduled smart-bin pickups right now.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {data!.unscheduledPickups.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => openEvent(ev)}
                  className="block w-full rounded-md border border-stone-200 bg-[#F8F7F4] p-3 text-left transition hover:border-teal-600 hover:bg-[#ECFDF5]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-stone-900">
                      {ev.locationName}
                    </span>
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold capitalize ${statusPillClass(ev.status)}`}>
                      {ev.status}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-stone-600">
                    {ev.wasteType} · Est. {formatKg(ev.estimatedWeightKg ?? 0)} ·{" "}
                    {ev.collectorName ? `Collector: ${ev.collectorName}` : "Unassigned"}
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-teal-800">
                    Click to assign collector or set schedule →
                  </p>
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
