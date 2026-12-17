"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Cpu,
  MapPin,
  Package,
  SkipForward,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { GoogleCampusMap } from "@/components/GoogleCampusMap";
import { SimulatedBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api-client";
import {
  formatINR,
  formatIST,
  formatKg,
  type CampusLocationDTO,
  type SessionUser,
  type SmartBinDTO,
  type VehicleLocationDTO,
} from "@/lib/contracts";
import type { CalendarDayDTO } from "@/app/api/calendar/route";

interface CalendarResponse {
  month: string;
  todayIST: string;
  location: { id: string; name: string; address: string };
  days: CalendarDayDTO[];
  nextCollection: {
    date: string;
    timeWindow: string | null;
    displayWindow: string;
    wasteStream: string;
    locationName: string;
  } | null;
  personalized: boolean;
}

const TIME_SLOTS = [
  "08:30 - 10:00 IST",
  "10:00 - 11:30 IST",
  "14:00 - 15:30 IST",
  "16:00 - 17:30 IST",
];

const EWASTE_CATEGORIES = [
  "Laptop / Desktop Computer",
  "Mobile Phone / Tablet",
  "Monitor / LED Display",
  "Printer / Scanner / Peripheral",
  "Networking Switch / Router / UPS",
  "Cables, Chargers & Small Electronics",
];

function shiftMonth(monthStr: string, delta: number): string {
  const [y, m] = monthStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatMonthHeading(monthStr: string): string {
  const [y, m] = monthStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default function ResidentDashboardPage() {
  return (
    <AppShell
      allowedRoles={["requester", "operator"]}
      title="Service Dashboard"
      subtitle="Live smart-bin and vehicle tracking, personalised collection calendar, pickup bookings, and wallet."
    >
      {(user) => <ResidentDashboardContent user={user} />}
    </AppShell>
  );
}

function ResidentDashboardContent({ user }: { user: SessionUser }) {
  const [locations, setLocations] = useState<CampusLocationDTO[]>([]);
  const [bins, setBins] = useState<SmartBinDTO[]>([]);
  const [vehicles, setVehicles] = useState<VehicleLocationDTO[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState(
    user.serviceLocationId || "loc-hostel-brahmaputra"
  );
  const [calendarMonth, setCalendarMonth] = useState("");
  const [calendarData, setCalendarData] = useState<CalendarResponse | null>(null);
  const [selectedDay, setSelectedDay] = useState<CalendarDayDTO | null>(null);
  const [walletSummary, setWalletSummary] = useState<{
    totalPaise: number;
    totalSettledPaise: number;
    totalPendingPaise: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const [activeAction, setActiveAction] = useState<"skip" | "scrap" | "ewaste" | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [skipDate, setSkipDate] = useState("");
  const [skipReason, setSkipReason] = useState("");

  const [scrapDate, setScrapDate] = useState("");
  const [scrapSlot, setScrapSlot] = useState(TIME_SLOTS[0]);
  const [scrapType, setScrapType] = useState<"PET" | "cardboard" | "metal" | "glass" | "organic" | "mixed">("PET");
  const [scrapWeight, setScrapWeight] = useState("10");
  const [scrapNotes, setScrapNotes] = useState("");

  const [ewasteType, setEwasteType] = useState(EWASTE_CATEGORIES[0]);
  const [ewasteModel, setEwasteModel] = useState("");
  const [ewasteQty, setEwasteQty] = useState("1");
  const [ewasteWeight, setEwasteWeight] = useState("3");
  const [ewasteSlot, setEwasteSlot] = useState(TIME_SLOTS[1]);
  const [ewasteDate, setEwasteDate] = useState("");

  const loadCalendar = useCallback(async (locId: string, month?: string) => {
    const qs = new URLSearchParams({ locationId: locId });
    if (month) qs.set("month", month);
    const res = await apiFetch<CalendarResponse>(`/api/calendar?${qs.toString()}`);
    if (res.ok && res.data) {
      setCalendarData(res.data);
      if (!month) setCalendarMonth(res.data.month);
      if (res.data.nextCollection) {
        setSkipDate((prev) => prev || res.data!.nextCollection!.date);
        setScrapDate((prev) => prev || res.data!.nextCollection!.date);
        setEwasteDate((prev) => prev || res.data!.nextCollection!.date);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const [dashRes, ledRes] = await Promise.all([
        apiFetch<{
          locations: CampusLocationDTO[];
          bins: SmartBinDTO[];
          vehicles: VehicleLocationDTO[];
        }>("/api/public/dashboard"),
        apiFetch<{
          summary: { totalPaise: number; totalSettledPaise: number; totalPendingPaise: number };
        }>("/api/ledger"),
      ]);
      if (!active) return;
      if (dashRes.ok && dashRes.data) {
        setLocations(dashRes.data.locations);
        setBins(dashRes.data.bins);
        setVehicles(dashRes.data.vehicles);
      }
      if (ledRes.ok && ledRes.data) {
        setWalletSummary(ledRes.data.summary);
      }
      await loadCalendar(selectedLocationId);
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [loadCalendar, selectedLocationId]);

  async function handleLocationChange(newLocId: string) {
    setSelectedLocationId(newLocId);
    setSelectedDay(null);
    await apiFetch("/api/auth/address", {
      method: "PATCH",
      body: JSON.stringify({ locationId: newLocId }),
    });
    await loadCalendar(newLocId, calendarMonth || undefined);
  }

  function openAction(kind: "skip" | "scrap" | "ewaste", presetDate?: string) {
    setActionError(null);
    setActionSuccess(null);
    if (presetDate) {
      if (kind === "skip") setSkipDate(presetDate);
      if (kind === "scrap") setScrapDate(presetDate);
      if (kind === "ewaste") setEwasteDate(presetDate);
    }
    setActiveAction(kind);
  }

  async function handleSkipSubmit(e: React.FormEvent) {
    e.preventDefault();
    setActionBusy(true);
    setActionError(null);
    const res = await apiFetch<{ scheduledDate: string; locationName: string }>("/api/calendar/skip", {
      method: "POST",
      body: JSON.stringify({
        locationId: selectedLocationId,
        scheduledDate: skipDate,
        reason: skipReason || undefined,
      }),
    });
    setActionBusy(false);
    if (!res.ok || !res.data) {
      setActionError(res.error || "Could not skip that date.");
      return;
    }
    setActiveAction(null);
    setSkipReason("");
    setActionSuccess(
      `Skipped collection on ${res.data.scheduledDate} for ${res.data.locationName}. Operator & collector notified; future scheduled dates remain active.`
    );
    await loadCalendar(selectedLocationId, calendarMonth || undefined);
  }

  async function handleScrapSubmit(e: React.FormEvent) {
    e.preventDefault();
    setActionBusy(true);
    setActionError(null);
    const res = await apiFetch<{ id: string }>("/api/pickups", {
      method: "POST",
      body: JSON.stringify({
        locationId: selectedLocationId,
        wasteType: scrapType,
        estimatedWeightKg: Number(scrapWeight),
        preferredSlot: scrapSlot,
        scheduledDate: scrapDate || undefined,
        isScheduled: Boolean(scrapDate),
        notes: scrapNotes.trim() || `Resident scrap booking (${scrapType})`,
      }),
    });
    setActionBusy(false);
    if (!res.ok || !res.data) {
      setActionError(res.error || "Could not book scrap pickup.");
      return;
    }
    setActiveAction(null);
    setScrapNotes("");
    setActionSuccess(`Scrap pickup booked (${res.data.id}) and sent to the campus operator queue.`);
  }

  async function handleEwasteSubmit(e: React.FormEvent) {
    e.preventDefault();
    setActionBusy(true);
    setActionError(null);
    const structuredNotes = `E-WASTE | Type: ${ewasteType} | Device/Details: ${
      ewasteModel.trim() || "Standard campus electronics"
    } | Qty: ${ewasteQty} unit(s) | Route for electronics assessment, refurbishment, or authorised recycling.`;
    const res = await apiFetch<{ id: string }>("/api/pickups", {
      method: "POST",
      body: JSON.stringify({
        locationId: selectedLocationId,
        wasteType: "electronics",
        estimatedWeightKg: Number(ewasteWeight),
        preferredSlot: ewasteSlot,
        scheduledDate: ewasteDate || undefined,
        isScheduled: Boolean(ewasteDate),
        notes: structuredNotes,
      }),
    });
    setActionBusy(false);
    if (!res.ok || !res.data) {
      setActionError(res.error || "Could not book e-waste pickup.");
      return;
    }
    setActiveAction(null);
    setEwasteModel("");
    setActionSuccess(`E-Waste pickup booked (${res.data.id}) and routed to the operator queue for electronics assessment.`);
  }

  const firstDow = calendarData?.days[0]?.dayOfWeek ?? 0;
  const scheduledDates = (calendarData?.days ?? []).filter((d) => d.state === "scheduled");

  if (loading) {
    return (
      <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
        Loading your service dashboard…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Resident Address, Next Pickup, Wallet, and 3 Primary Actions */}
      <section className="rounded-lg border border-stone-200 bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="w-full sm:w-80">
            <label htmlFor="service-address" className="block text-[11px] font-semibold uppercase tracking-wide text-stone-500">
              Saved Service Address
            </label>
            <select
              id="service-address"
              value={selectedLocationId}
              onChange={(e) => handleLocationChange(e.target.value)}
              className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
            >
              {locations
                .filter((l) => l.locationType !== "sorting_center" && l.locationType !== "gate")
                .map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openAction("skip")}
              className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-50"
            >
              <SkipForward className="h-4 w-4 text-orange-700" />
              Skip a Collection
            </button>
            <button
              type="button"
              onClick={() => openAction("scrap")}
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Package className="h-4 w-4" />
              Book Scrap Pickup
            </button>
            <button
              type="button"
              onClick={() => openAction("ewaste")}
              className="inline-flex items-center gap-1.5 rounded-md border border-teal-700 bg-[#ECFDF5] px-3.5 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100"
            >
              <Cpu className="h-4 w-4 text-teal-800" />
              Book E-Waste Pickup
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-md border border-stone-200 bg-[#F8F7F4] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
              Next Collection for Your Address
            </p>
            {calendarData?.nextCollection ? (
              <div className="mt-1">
                <p className="text-base font-semibold text-stone-900 tabular-nums">
                  {calendarData.nextCollection.date} ·{" "}
                  <span className={calendarData.nextCollection.timeWindow ? "text-teal-800" : "text-orange-800"}>
                    {calendarData.nextCollection.displayWindow}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-stone-600">
                  {calendarData.nextCollection.locationName} · {calendarData.nextCollection.wasteStream}
                </p>
              </div>
            ) : (
              <p className="mt-1 text-sm text-stone-600">No upcoming scheduled collection.</p>
            )}
          </div>

          <div className="flex items-center justify-between rounded-md border border-stone-200 bg-[#F8F7F4] p-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                Resident Wallet (Demo Credits)
              </p>
              <p className="mt-1 text-xl font-semibold text-teal-800 tabular-nums">
                {walletSummary ? formatINR(walletSummary.totalPaise) : "₹0.00"}
              </p>
              <p className="text-[11px] text-stone-500">
                {walletSummary ? `${formatINR(walletSummary.totalSettledPaise)} paid · ${formatINR(walletSummary.totalPendingPaise)} pending` : ""}
              </p>
            </div>
            <Link
              href="/requester?tab=wallet"
              className="inline-flex items-center gap-1.5 rounded-md border border-teal-700 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-[#ECFDF5]"
            >
              <Wallet className="h-3.5 w-3.5" />
              Open Wallet
            </Link>
          </div>
        </div>

        {actionSuccess && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-teal-200 bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-medium text-teal-900">
            <span>{actionSuccess}</span>
            <Link href="/requester" className="font-semibold underline">
              View in My Pickups →
            </Link>
          </div>
        )}
      </section>

      {/* Action Form Panel */}
      {activeAction && (
        <section className="rounded-lg border-2 border-teal-700 bg-white p-5">
          <div className="flex items-center justify-between border-b border-stone-200 pb-3">
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                {activeAction === "skip"
                  ? "Skip a Scheduled Collection"
                  : activeAction === "scrap"
                  ? "Book Scrap Pickup"
                  : "Book E-Waste Pickup"}
              </h2>
              <p className="text-xs text-stone-600">
                Service Address: <strong>{calendarData?.location.name}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveAction(null)}
              aria-label="Close form"
              className="rounded-md p-1 text-stone-500 hover:bg-stone-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {actionError && (
            <div role="alert" className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900">
              {actionError}
            </div>
          )}

          {activeAction === "skip" && (
            <form onSubmit={handleSkipSubmit} className="mt-4 grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="skip-date" className="block text-xs font-medium text-stone-700">
                  Scheduled Date to Skip
                </label>
                <select
                  id="skip-date"
                  required
                  value={skipDate}
                  onChange={(e) => setSkipDate(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm tabular-nums"
                >
                  {scheduledDates.map((d) => (
                    <option key={d.date} value={d.date}>
                      {d.date} ({d.displayWindow})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="skip-reason" className="block text-xs font-medium text-stone-700">
                  Reason (optional)
                </label>
                <input
                  id="skip-reason"
                  type="text"
                  value={skipReason}
                  onChange={(e) => setSkipReason(e.target.value)}
                  placeholder="e.g., Away from campus this cycle"
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-3">
                <p className="text-xs text-stone-600">
                  Only this date will be skipped. Future scheduled dates remain active.
                </p>
                <button
                  type="submit"
                  disabled={actionBusy || !skipDate}
                  className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {actionBusy ? "Updating…" : "Confirm Skip"}
                </button>
              </div>
            </form>
          )}

          {activeAction === "scrap" && (
            <form onSubmit={handleScrapSubmit} className="mt-4 grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="scrap-date" className="block text-xs font-medium text-stone-700">
                  Preferred Date
                </label>
                <input
                  id="scrap-date"
                  type="date"
                  required
                  value={scrapDate}
                  onChange={(e) => setScrapDate(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="scrap-slot" className="block text-xs font-medium text-stone-700">
                  Available Time Slot
                </label>
                <select
                  id="scrap-slot"
                  value={scrapSlot}
                  onChange={(e) => setScrapSlot(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  {TIME_SLOTS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="scrap-type" className="block text-xs font-medium text-stone-700">
                  Scrap Material
                </label>
                <select
                  id="scrap-type"
                  value={scrapType}
                  onChange={(e) => setScrapType(e.target.value as typeof scrapType)}
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="PET">PET Plastic Bottles</option>
                  <option value="cardboard">Cardboard &amp; Paper</option>
                  <option value="metal">Metal Scrap</option>
                  <option value="glass">Glass</option>
                  <option value="organic">Organics / Food Waste</option>
                  <option value="mixed">Mixed Dry Scrap</option>
                </select>
              </div>
              <div>
                <label htmlFor="scrap-weight" className="block text-xs font-medium text-stone-700">
                  Estimated Weight (kg)
                </label>
                <input
                  id="scrap-weight"
                  type="number"
                  min="0.5"
                  step="0.5"
                  required
                  value={scrapWeight}
                  onChange={(e) => setScrapWeight(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="scrap-notes" className="block text-xs font-medium text-stone-700">
                  Scrap Details / Pickup Notes
                </label>
                <input
                  id="scrap-notes"
                  type="text"
                  value={scrapNotes}
                  onChange={(e) => setScrapNotes(e.target.value)}
                  placeholder="e.g., 2 bags of rinsed PET bottles near lobby"
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end sm:col-span-3">
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="rounded-md bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {actionBusy ? "Booking…" : "Submit Scrap Pickup"}
                </button>
              </div>
            </form>
          )}

          {activeAction === "ewaste" && (
            <form onSubmit={handleEwasteSubmit} className="mt-4 grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="ewaste-type" className="block text-xs font-medium text-stone-700">
                  Type of E-Waste
                </label>
                <select
                  id="ewaste-type"
                  value={ewasteType}
                  onChange={(e) => setEwasteType(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  {EWASTE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="ewaste-model" className="block text-xs font-medium text-stone-700">
                  Device Model / Item Details
                </label>
                <input
                  id="ewaste-model"
                  type="text"
                  required
                  value={ewasteModel}
                  onChange={(e) => setEwasteModel(e.target.value)}
                  placeholder="e.g., Dell Latitude 5420 laptop (battery fault) + charger"
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="ewaste-qty" className="block text-xs font-medium text-stone-700">
                  Quantity (units)
                </label>
                <input
                  id="ewaste-qty"
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={ewasteQty}
                  onChange={(e) => setEwasteQty(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="ewaste-weight" className="block text-xs font-medium text-stone-700">
                  Est. Total Weight (kg)
                </label>
                <input
                  id="ewaste-weight"
                  type="number"
                  min="0.5"
                  step="0.5"
                  required
                  value={ewasteWeight}
                  onChange={(e) => setEwasteWeight(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="ewaste-slot" className="block text-xs font-medium text-stone-700">
                  Pickup Time Slot
                </label>
                <select
                  id="ewaste-slot"
                  value={ewasteSlot}
                  onChange={(e) => setEwasteSlot(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  {TIME_SLOTS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-3">
                <p className="text-xs text-stone-600">
                  Routed into the operator queue as <strong>electronics</strong> for assessment, refurbishment, or authorised recycling.
                </p>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="rounded-md bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {actionBusy ? "Submitting…" : "Submit E-Waste Pickup"}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Tracking Map + Collection Calendar */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-stone-200 bg-white p-4 lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-stone-900">
                <MapPin className="h-4 w-4 text-teal-700" />
                Smart Bins &amp; Collection Vehicle Map
              </h2>
              <p className="text-xs text-stone-600">
                IIIT Guwahati (Bongora) · Live smart-bin installations and moving collection vehicles.
              </p>
            </div>
            <SimulatedBadge label="Simulated IIITG Tracking" />
          </div>

          <GoogleCampusMap mode="operator" locations={locations} bins={bins} vehicles={vehicles} />

          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {vehicles.map((v) => (
              <div
                key={v.id}
                className="flex items-center justify-between rounded-md border border-stone-200 bg-[#F8F7F4] px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 font-semibold text-stone-900">
                    <Truck className="h-3.5 w-3.5 text-teal-700" />
                    {v.vehicleCode} · {v.collectorName}
                  </p>
                  <p className="truncate text-[11px] text-stone-600">
                    {v.headingLabel || "On campus route"}
                  </p>
                </div>
                <div className="text-right text-[11px] text-stone-500 tabular-nums">
                  <div>Updated {formatIST(v.recordedAt)}</div>
                  {v.isSimulated && <span className="text-orange-700">Simulated</span>}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white p-4 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-stone-900">
                <CalendarDays className="h-4 w-4 text-teal-700" />
                Collection Calendar
              </h2>
              <p className="text-xs text-stone-600">{calendarData?.location.name}</p>
            </div>
            {calendarMonth && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => {
                    const prev = shiftMonth(calendarMonth, -1);
                    setCalendarMonth(prev);
                    loadCalendar(selectedLocationId, prev);
                  }}
                  className="rounded-md border border-stone-200 p-1 text-stone-600 hover:bg-stone-50"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="min-w-[105px] text-center text-xs font-semibold text-stone-800">
                  {formatMonthHeading(calendarMonth)}
                </span>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => {
                    const next = shiftMonth(calendarMonth, 1);
                    setCalendarMonth(next);
                    loadCalendar(selectedLocationId, next);
                  }}
                  className="rounded-md border border-stone-200 p-1 text-stone-600 hover:bg-stone-50"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
            <span className="inline-flex items-center gap-1 rounded border border-teal-200 bg-[#ECFDF5] px-2 py-0.5 font-medium text-teal-900">
              <span className="h-2 w-2 rounded-full bg-teal-600" /> Scheduled
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-stone-200 bg-stone-50 px-2 py-0.5 font-medium text-stone-600">
              <span className="h-2 w-2 rounded-full bg-stone-300" /> No service
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-orange-200 bg-[#FFF7ED] px-2 py-0.5 font-medium text-orange-900">
              <span className="h-2 w-2 rounded-full bg-orange-500" /> Skipped
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-100 px-2 py-0.5 font-medium text-emerald-950">
              <span className="h-2 w-2 rounded-full bg-emerald-700" /> Completed
            </span>
          </div>

          <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-stone-500">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="py-1">{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: firstDow }).map((_, i) => (
              <div key={`blank-${i}`} className="h-9" />
            ))}
            {(calendarData?.days ?? []).map((day) => {
              const isSelected = selectedDay?.date === day.date;
              const isToday = calendarData?.todayIST === day.date;
              const stateStyle =
                day.state === "completed"
                  ? "border-emerald-300 bg-emerald-100 text-emerald-950 font-semibold"
                  : day.state === "skipped"
                  ? "border-orange-300 bg-[#FFF7ED] text-orange-900 font-semibold"
                  : day.state === "scheduled"
                  ? "border-teal-200 bg-[#ECFDF5] text-teal-900 font-semibold hover:bg-teal-100"
                  : "border-stone-100 bg-stone-50 text-stone-400";

              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => setSelectedDay(day)}
                  className={`relative flex h-9 flex-col items-center justify-center rounded-md border text-xs tabular-nums transition ${stateStyle} ${
                    isSelected ? "ring-2 ring-teal-700" : ""
                  }`}
                >
                  <span>{day.dayOfMonth}</span>
                  {isToday && <span className="h-1 w-1 rounded-full bg-stone-900" />}
                </button>
              );
            })}
          </div>

          <div className="mt-4 rounded-md border border-stone-200 bg-[#F8F7F4] p-3 text-xs">
            {selectedDay ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-stone-900 tabular-nums">{selectedDay.date}</span>
                  <span className="rounded border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-medium capitalize text-stone-700">
                    {selectedDay.state.replace("_", " ")}
                  </span>
                </div>
                <p className="text-stone-700">
                  Window: <strong>{selectedDay.displayWindow}</strong>
                </p>
                {selectedDay.wasteStream && (
                  <p className="text-stone-600">Stream: {selectedDay.wasteStream}</p>
                )}
                {selectedDay.skipReason && (
                  <p className="text-orange-800">Skip note: {selectedDay.skipReason}</p>
                )}
                {selectedDay.state === "scheduled" && (
                  <div className="flex gap-2 pt-1.5">
                    <button
                      type="button"
                      onClick={() => openAction("skip", selectedDay.date)}
                      className="rounded-md border border-orange-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-orange-900 hover:bg-[#FFF7ED]"
                    >
                      Skip this date
                    </button>
                    <button
                      type="button"
                      onClick={() => openAction("scrap", selectedDay.date)}
                      className="rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800"
                    >
                      Book scrap
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-stone-600">
                Select any date to inspect its collection window, skip a scheduled visit, or book a pickup.
              </p>
            )}
          </div>

          <div className="mt-4 border-t border-stone-200 pt-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
              Smart Bins on Campus ({bins.length})
            </p>
            <div className="mt-2 space-y-1.5">
              {bins.slice(0, 4).map((b) => (
                <div key={b.id} className="flex items-center justify-between text-xs text-stone-700">
                  <span className="truncate font-medium text-stone-900">
                    {b.code} · {b.locationName}
                  </span>
                  <span className="shrink-0 tabular-nums text-stone-600">
                    {formatKg(b.currentWeightKg ?? 0)} / {formatKg(b.pickupThresholdKg ?? 20)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
