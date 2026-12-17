"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Cpu,
  LogOut,
  MapPin,
  Package,
  Phone,
  SkipForward,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import { PublicHeader } from "@/components/PublicHeader";
import { GoogleCampusMap } from "@/components/GoogleCampusMap";
import { SimulatedBadge } from "@/components/StatusBadge";
import { apiFetch, roleHomePath } from "@/lib/api-client";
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

interface DemoAccount {
  id: string;
  email: string;
  fullName: string;
  role: string;
  department: string | null;
}

interface DemoPhone {
  phone: string;
  fullName: string;
  role: string;
  department: string | null;
}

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

const ROLE_DISPLAY: Record<string, string> = {
  requester: "Resident / Requester",
  operator: "Campus Operator (Admin)",
  collector: "Waste Collector",
  sorting_staff: "Intake & Verification",
  buyer: "Buyer / Processor",
};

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

export default function ServiceDashboardHomePage() {
  const router = useRouter();

  // Auth & demo accounts
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [demoMode, setDemoMode] = useState(true);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [demoPhones, setDemoPhones] = useState<DemoPhone[]>([]);
  const [loading, setLoading] = useState(true);

  // Public tracking data
  const [locations, setLocations] = useState<CampusLocationDTO[]>([]);
  const [bins, setBins] = useState<SmartBinDTO[]>([]);
  const [vehicles, setVehicles] = useState<VehicleLocationDTO[]>([]);

  // Calendar & selected address
  const [selectedLocationId, setSelectedLocationId] = useState("loc-hostel-brahmaputra");
  const [calendarMonth, setCalendarMonth] = useState<string>("");
  const [calendarData, setCalendarData] = useState<CalendarResponse | null>(null);
  const [selectedDay, setSelectedDay] = useState<CalendarDayDTO | null>(null);

  // Wallet preview (when signed in)
  const [walletSummary, setWalletSummary] = useState<{
    totalPaise: number;
    totalSettledPaise: number;
    totalPendingPaise: number;
  } | null>(null);

  // Active resident action modal: skip | scrap | ewaste | null
  const [activeAction, setActiveAction] = useState<"skip" | "scrap" | "ewaste" | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Skip form state
  const [skipDate, setSkipDate] = useState("");
  const [skipReason, setSkipReason] = useState("");

  // Book Scrap form state
  const [scrapDate, setScrapDate] = useState("");
  const [scrapSlot, setScrapSlot] = useState(TIME_SLOTS[0]);
  const [scrapType, setScrapType] = useState<"PET" | "cardboard" | "metal" | "glass" | "organic" | "mixed">("PET");
  const [scrapWeight, setScrapWeight] = useState("10");
  const [scrapNotes, setScrapNotes] = useState("");

  // Book E-Waste form state
  const [ewasteType, setEwasteType] = useState(EWASTE_CATEGORIES[0]);
  const [ewasteModel, setEwasteModel] = useState("");
  const [ewasteQty, setEwasteQty] = useState("1");
  const [ewasteWeight, setEwasteWeight] = useState("3");
  const [ewasteSlot, setEwasteSlot] = useState(TIME_SLOTS[1]);
  const [ewasteDate, setEwasteDate] = useState("");

  // Sign-in state (Phone + Demo OTP vs Password)
  const [authTab, setAuthTab] = useState<"otp" | "password" | "roles">("otp");
  const [phoneInput, setPhoneInput] = useState("+91-98640-11001");
  const [otpRequested, setOtpRequested] = useState<{
    demoOtp: string;
    accountName: string;
    role: string;
    notice: string;
  } | null>(null);
  const [otpInput, setOtpInput] = useState("");
  const [emailInput, setEmailInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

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

  const loadAll = useCallback(async () => {
    const [meRes, dashRes] = await Promise.all([
      apiFetch<{ user: SessionUser | null; demoMode: boolean; demoAccounts: DemoAccount[] }>(
        "/api/auth/me"
      ),
      apiFetch<{
        locations: CampusLocationDTO[];
        bins: SmartBinDTO[];
        vehicles: VehicleLocationDTO[];
        demoPhones: DemoPhone[];
      }>("/api/public/dashboard"),
    ]);

    let locToUse = "loc-hostel-brahmaputra";
    if (meRes.ok && meRes.data) {
      setCurrentUser(meRes.data.user);
      setDemoMode(meRes.data.demoMode);
      setDemoAccounts(meRes.data.demoAccounts);
      if (meRes.data.user?.serviceLocationId) {
        locToUse = meRes.data.user.serviceLocationId;
        setSelectedLocationId(locToUse);
      }
      if (meRes.data.user) {
        const ledRes = await apiFetch<{
          summary: { totalPaise: number; totalSettledPaise: number; totalPendingPaise: number };
        }>("/api/ledger");
        if (ledRes.ok && ledRes.data) {
          setWalletSummary(ledRes.data.summary);
        }
      } else {
        setWalletSummary(null);
      }
    }

    if (dashRes.ok && dashRes.data) {
      setLocations(dashRes.data.locations);
      setBins(dashRes.data.bins);
      setVehicles(dashRes.data.vehicles);
      setDemoPhones(dashRes.data.demoPhones);
    }

    await loadCalendar(locToUse);
    setLoading(false);
  }, [loadCalendar]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleLocationChange(newLocId: string) {
    setSelectedLocationId(newLocId);
    setSelectedDay(null);
    if (currentUser) {
      await apiFetch("/api/auth/address", {
        method: "PATCH",
        body: JSON.stringify({ locationId: newLocId }),
      });
    }
    await loadCalendar(newLocId, calendarMonth || undefined);
  }

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    const res = await apiFetch<{
      demoOtp: string;
      accountName: string;
      role: string;
      notice: string;
    }>("/api/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ phone: phoneInput }),
    });
    setAuthBusy(false);
    if (!res.ok || !res.data) {
      setAuthError(res.error || "Could not send demo OTP.");
      return;
    }
    setOtpRequested(res.data);
    setOtpInput(res.data.demoOtp);
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    const res = await apiFetch<{ user: SessionUser }>("/api/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ phone: phoneInput, otp: otpInput }),
    });
    setAuthBusy(false);
    if (!res.ok || !res.data) {
      setAuthError(res.error || "OTP verification failed.");
      return;
    }
    setOtpRequested(null);
    setActionSuccess(`Signed in as ${res.data.user.fullName}. Your schedule, bookings, and wallet are now personalised.`);
    await loadAll();
  }

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    const res = await apiFetch<{ user: SessionUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: emailInput, password: passwordInput }),
    });
    setAuthBusy(false);
    if (!res.ok || !res.data) {
      setAuthError(res.error || "Sign in failed.");
      return;
    }
    router.push(roleHomePath(res.data.user.role));
    router.refresh();
  }

  async function handleDemoRoleLogin(demoUserId: string) {
    setAuthError(null);
    setAuthBusy(true);
    const res = await apiFetch<{ user: SessionUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ demoUserId }),
    });
    setAuthBusy(false);
    if (!res.ok || !res.data) {
      setAuthError(res.error || "Demo sign-in failed.");
      return;
    }
    if (res.data.user.role === "requester") {
      await loadAll();
    } else {
      router.push(roleHomePath(res.data.user.role));
      router.refresh();
    }
  }

  async function handleSignOut() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    setCurrentUser(null);
    setWalletSummary(null);
    setActionSuccess(null);
    await loadAll();
  }

  function openResidentAction(kind: "skip" | "scrap" | "ewaste", presetDate?: string) {
    setActionError(null);
    setActionSuccess(null);
    if (!currentUser) {
      setAuthTab("otp");
      document.getElementById("sign-in")?.scrollIntoView({ behavior: "smooth" });
      setActionError("Sign in with your demo phone number and OTP below to complete resident actions.");
      return;
    }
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

  // Calendar grid leading blanks
  const firstDow = calendarData?.days[0]?.dayOfWeek ?? 0;
  const scheduledDates = (calendarData?.days ?? []).filter((d) => d.state === "scheduled");

  return (
    <div className="min-h-screen bg-[#F8F7F4] text-stone-900">
      <PublicHeader
        showWallet={Boolean(currentUser && (currentUser.role === "requester" || currentUser.role === "operator"))}
        showAiSegregation={Boolean(currentUser?.aiSegregationAccess)}
        rightAction={
          currentUser ? (
            <div className="flex items-center gap-2">
              <Link
                href={roleHomePath(currentUser.role)}
                className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 sm:text-sm"
              >
                {currentUser.role === "requester" ? "My Pickups" : "Role Console"}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                title="Sign out"
                className="rounded-md border border-stone-300 bg-white p-1.5 text-stone-600 hover:bg-stone-50"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : undefined
        }
      />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {/* Top Resident / Service Control Strip */}
        <section className="rounded-lg border border-stone-200 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight text-stone-900">
                  {currentUser
                    ? `Welcome, ${currentUser.fullName}`
                    : "IIIT Guwahati Waste Service Dashboard"}
                </h1>
                <SimulatedBadge label={currentUser ? ROLE_DISPLAY[currentUser.role] : "Interactive Demo Preview"} />
              </div>
              <p className="mt-1 text-xs text-stone-600">
                {currentUser
                  ? "Your collection calendar, next pickup window, bookings, and wallet are personalised to your saved service address."
                  : "Live smart-bin locations, simulated collection vehicle tracking, and doorstep pickup calendar. Sign in with a demo phone & OTP to personalise."}
              </p>
            </div>

            {/* Service Address Selector */}
            <div className="w-full sm:w-72">
              <label htmlFor="service-address" className="block text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                {currentUser ? "Saved Service Address" : "Preview Collection Zone"}
              </label>
              <select
                id="service-address"
                value={selectedLocationId}
                onChange={(e) => handleLocationChange(e.target.value)}
                className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
              >
                {(locations.length > 0
                  ? locations.filter((l) => l.locationType !== "sorting_center" && l.locationType !== "gate")
                  : [{ id: "loc-hostel-brahmaputra", name: "Hostel A — Brahmaputra Block" }]
                ).map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Next Collection Window + Wallet + 3 Primary Resident Actions */}
          <div className="mt-5 grid gap-3 lg:grid-cols-12">
            {/* Next Collection Card */}
            <div className="rounded-md border border-stone-200 bg-[#F8F7F4] p-4 lg:col-span-5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                Next Scheduled Collection
              </p>
              {calendarData?.nextCollection ? (
                <div className="mt-1.5">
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
                <p className="mt-1.5 text-sm font-medium text-stone-700">
                  No upcoming scheduled collection found.
                </p>
              )}
            </div>

            {/* Wallet Summary Card */}
            <div className="flex items-center justify-between rounded-md border border-stone-200 bg-[#F8F7F4] p-4 lg:col-span-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                  Resident Wallet
                </p>
                <p className="mt-1 text-lg font-semibold text-teal-800 tabular-nums">
                  {walletSummary ? formatINR(walletSummary.totalPaise) : "Demo Credits"}
                </p>
                <p className="text-[11px] text-stone-500">
                  {walletSummary
                    ? `${formatINR(walletSummary.totalSettledPaise)} settled`
                    : "Sign in to view balance"}
                </p>
              </div>
              <Link
                href={currentUser ? "/requester?tab=wallet" : "#sign-in"}
                className="inline-flex items-center gap-1 rounded-md border border-teal-700 bg-white px-2.5 py-1.5 text-xs font-medium text-teal-800 hover:bg-[#ECFDF5]"
              >
                <Wallet className="h-3.5 w-3.5" />
                Wallet
              </Link>
            </div>

            {/* 3 Primary Action Buttons */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:col-span-4 lg:grid-cols-1 xl:grid-cols-3">
              <button
                type="button"
                onClick={() => openResidentAction("skip")}
                className="flex items-center justify-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-2.5 text-xs font-semibold text-stone-800 transition hover:bg-stone-50"
              >
                <SkipForward className="h-4 w-4 text-orange-700" />
                Skip a Collection
              </button>
              <button
                type="button"
                onClick={() => openResidentAction("scrap")}
                className="flex items-center justify-center gap-1.5 rounded-md bg-teal-700 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-teal-800"
              >
                <Package className="h-4 w-4" />
                Book Scrap Pickup
              </button>
              <button
                type="button"
                onClick={() => openResidentAction("ewaste")}
                className="flex items-center justify-center gap-1.5 rounded-md border border-teal-700 bg-[#ECFDF5] px-3 py-2.5 text-xs font-semibold text-teal-900 transition hover:bg-teal-100"
              >
                <Cpu className="h-4 w-4 text-teal-800" />
                Book E-Waste Pickup
              </button>
            </div>
          </div>

          {actionSuccess && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-teal-200 bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-medium text-teal-900">
              <span>{actionSuccess}</span>
              {currentUser?.role === "requester" && (
                <Link href="/requester" className="font-semibold underline">
                  View in My Pickups →
                </Link>
              )}
            </div>
          )}

          {actionError && !activeAction && (
            <div role="alert" className="mt-4 rounded-md border border-orange-200 bg-[#FFF7ED] px-3.5 py-2.5 text-xs font-medium text-orange-900">
              {actionError}
            </div>
          )}
        </section>

        {/* Inline Action Modal / Drawer for Skip, Book Scrap, Book E-Waste */}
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
                    placeholder="e.g., Out of hostel / minimal waste this cycle"
                    className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-3">
                  <p className="text-xs text-stone-600">
                    Only this selected date will be skipped. Future scheduled collections remain active and the operator/collector will be notified.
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
                    Scrap Details / Pickup Instructions
                  </label>
                  <input
                    id="scrap-notes"
                    type="text"
                    value={scrapNotes}
                    onChange={(e) => setScrapNotes(e.target.value)}
                    placeholder="e.g., 2 bags of rinsed PET bottles near ground-floor lobby"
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
                    placeholder="e.g., Dell Latitude 5420 laptop (minor battery fault) + charger"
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
                    Routed into the campus pickup queue as <strong>electronics</strong> for assessment, refurbishment, or authorised recycling.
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

        {/* Main Working Grid: Live Tracking Map + Location-Based Collection Calendar */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left 7 cols: Smart Bins & Collection Vehicles Map */}
          <section className="space-y-4 lg:col-span-7">
            <div className="rounded-lg border border-stone-200 bg-white p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
                    <MapPin className="h-4 w-4 text-teal-700" />
                    Live Smart Bins &amp; Collection Vehicle Map
                  </h2>
                  <p className="text-xs text-stone-600">
                    IIIT Guwahati (Bongora) · Smart bin installations and active collection vehicles.
                  </p>
                </div>
                <SimulatedBadge label="Simulated IIITG Tracking" />
              </div>

              <GoogleCampusMap
                mode="operator"
                locations={locations}
                bins={bins}
                vehicles={vehicles}
              />

              {/* Compact Vehicle Last-Updated Strip */}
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
            </div>
          </section>

          {/* Right 5 cols: Location-Based Collection Calendar */}
          <section className="rounded-lg border border-stone-200 bg-white p-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
                  <CalendarDays className="h-4 w-4 text-teal-700" />
                  Collection Calendar
                </h2>
                <p className="text-xs text-stone-600">
                  {calendarData?.location.name ?? "Select a service address"}
                </p>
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
                    className="rounded-md border border-stone-200 p-1.5 text-stone-600 hover:bg-stone-50"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="min-w-[110px] text-center text-xs font-semibold text-stone-800">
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
                    className="rounded-md border border-stone-200 p-1.5 text-stone-600 hover:bg-stone-50"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Distinct Legend */}
            <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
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

            {/* Weekday Header */}
            <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-stone-500">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div key={d} className="py-1">{d}</div>
              ))}
            </div>

            {/* Month Grid */}
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: firstDow }).map((_, i) => (
                <div key={`blank-${i}`} className="h-10" />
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
                    className={`relative flex h-10 flex-col items-center justify-center rounded-md border text-xs tabular-nums transition ${stateStyle} ${
                      isSelected ? "ring-2 ring-teal-700" : ""
                    }`}
                  >
                    <span>{day.dayOfMonth}</span>
                    {isToday && (
                      <span className="h-1 w-1 rounded-full bg-stone-900" aria-label="Today" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Selected Day Details */}
            <div className="mt-4 rounded-md border border-stone-200 bg-[#F8F7F4] p-3 text-xs">
              {selectedDay ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-stone-900 tabular-nums">{selectedDay.date}</span>
                    <span className="rounded bg-white px-2 py-0.5 text-[11px] font-medium capitalize text-stone-700 border border-stone-200">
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
                        onClick={() => openResidentAction("skip", selectedDay.date)}
                        className="rounded-md border border-orange-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-orange-900 hover:bg-[#FFF7ED]"
                      >
                        Skip this date
                      </button>
                      <button
                        type="button"
                        onClick={() => openResidentAction("scrap", selectedDay.date)}
                        className="rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800"
                      >
                        Book scrap on this date
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-stone-600">
                  Select any date on the calendar to inspect its collection window, skip a scheduled visit, or book a pickup.
                </p>
              )}
            </div>

            {/* Compact Smart Bins Summary */}
            <div className="mt-4 border-t border-stone-200 pt-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                Smart Bins on Campus ({bins.length})
              </p>
              <div className="mt-2 space-y-1.5">
                {bins.slice(0, 4).map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between text-xs text-stone-700"
                  >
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

        {/* Sign-In & Demo Role Access Section */}
        <section id="sign-in" className="rounded-lg border border-stone-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-3">
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                {currentUser ? "Switch Demo Account or Sign In" : "Sign In to Personalise Your Dashboard"}
              </h2>
              <p className="text-xs text-stone-600">
                {demoMode
                  ? "Use Demo Phone + OTP (resident or staff), Email/Password, or 1-click Demo Role shortcuts."
                  : "Sign in with your institutional account."}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {demoMode && (
                <button
                  type="button"
                  onClick={() => { setAuthTab("otp"); setAuthError(null); }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                    authTab === "otp"
                      ? "bg-teal-700 text-white"
                      : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                  }`}
                >
                  Demo Phone &amp; OTP
                </button>
              )}
              <button
                type="button"
                onClick={() => { setAuthTab("password"); setAuthError(null); }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                  authTab === "password"
                    ? "bg-teal-700 text-white"
                    : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                }`}
              >
                Email &amp; Password
              </button>
              {demoMode && (
                <button
                  type="button"
                  onClick={() => { setAuthTab("roles"); setAuthError(null); }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                    authTab === "roles"
                      ? "bg-teal-700 text-white"
                      : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                  }`}
                >
                  All Demo Roles ({demoAccounts.length})
                </button>
              )}
            </div>
          </div>

          {authError && (
            <div role="alert" className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900">
              {authError}
            </div>
          )}

          {authTab === "otp" && demoMode && (
            <div className="mt-4 grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-6">
                {!otpRequested ? (
                  <form onSubmit={handleRequestOtp} className="space-y-3">
                    <div>
                      <label htmlFor="demo-phone" className="block text-xs font-medium text-stone-700">
                        Seeded Demo Phone Number
                      </label>
                      <div className="mt-1 flex gap-2">
                        <input
                          id="demo-phone"
                          type="tel"
                          required
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          placeholder="+91-98640-11001"
                          className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm tabular-nums"
                        />
                        <button
                          type="submit"
                          disabled={authBusy}
                          className="shrink-0 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                        >
                          {authBusy ? "Sending…" : "Send Demo OTP"}
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-stone-500">
                      Demo OTP flow — no live SMS provider is configured. Production deployments use standard sign-in or an approved SMS OTP gateway.
                    </p>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyOtp} className="space-y-3">
                    <div className="rounded-md border border-orange-200 bg-[#FFF7ED] p-3 text-xs text-orange-950">
                      <p className="font-semibold">
                        Demo OTP for {otpRequested.accountName} ({ROLE_DISPLAY[otpRequested.role] ?? otpRequested.role}):{" "}
                        <span className="font-mono text-sm">{otpRequested.demoOtp}</span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-orange-800">{otpRequested.notice}</p>
                    </div>
                    <div>
                      <label htmlFor="demo-otp" className="block text-xs font-medium text-stone-700">
                        Enter 6-Digit Demo OTP
                      </label>
                      <div className="mt-1 flex gap-2">
                        <input
                          id="demo-otp"
                          type="text"
                          required
                          value={otpInput}
                          onChange={(e) => setOtpInput(e.target.value)}
                          placeholder="123456"
                          className="w-full rounded-md border border-stone-300 px-3 py-2 font-mono text-sm"
                        />
                        <button
                          type="submit"
                          disabled={authBusy}
                          className="shrink-0 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                        >
                          {authBusy ? "Verifying…" : "Verify & Sign In"}
                        </button>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOtpRequested(null)}
                      className="text-xs font-medium text-stone-600 underline"
                    >
                      Use a different phone number
                    </button>
                  </form>
                )}
              </div>

              <div className="lg:col-span-6">
                <p className="text-xs font-semibold text-stone-700">Seeded Demo Phone Directory</p>
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  {demoPhones.slice(0, 6).map((dp) => (
                    <button
                      key={dp.phone}
                      type="button"
                      onClick={() => {
                        setPhoneInput(dp.phone);
                        setOtpRequested(null);
                      }}
                      className="flex items-center justify-between rounded-md border border-stone-200 bg-[#F8F7F4] px-2.5 py-2 text-left text-xs hover:border-teal-500 hover:bg-[#ECFDF5]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-stone-900">{dp.fullName}</p>
                        <p className="truncate text-[11px] text-stone-500">{ROLE_DISPLAY[dp.role] ?? dp.role}</p>
                      </div>
                      <span className="ml-2 shrink-0 inline-flex items-center gap-1 font-mono text-[11px] text-teal-800">
                        <Phone className="h-3 w-3" />
                        {dp.phone}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {authTab === "password" && (
            <form onSubmit={handlePasswordLogin} className="mt-4 grid max-w-xl gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="email" className="block text-xs font-medium text-stone-700">
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="ops.admin@git-guwahati.edu.in"
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="password" className="block text-xs font-medium text-stone-700">
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="scraplink2026"
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={authBusy}
                  className="rounded-md bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {authBusy ? "Signing in…" : "Sign In"}
                </button>
              </div>
            </form>
          )}

          {authTab === "roles" && demoMode && (
            <div className="mt-4 overflow-x-auto rounded-md border border-stone-200">
              <table className="min-w-full divide-y divide-stone-200 text-left text-xs">
                <thead className="bg-[#F8F7F4] font-semibold text-stone-700">
                  <tr>
                    <th className="px-3.5 py-2">Role</th>
                    <th className="px-3.5 py-2">Account</th>
                    <th className="px-3.5 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200 bg-white">
                  {loading ? (
                    <tr>
                      <td colSpan={3} className="px-3.5 py-3 text-stone-500">Loading demo accounts…</td>
                    </tr>
                  ) : (
                    demoAccounts.map((acc) => (
                      <tr key={acc.id} className="hover:bg-[#F8F7F4]/70">
                        <td className="px-3.5 py-2 font-medium text-stone-900">
                          {ROLE_DISPLAY[acc.role] ?? acc.role}
                        </td>
                        <td className="px-3.5 py-2">
                          <span className="font-medium text-stone-900">{acc.fullName}</span>
                          <span className="ml-2 text-stone-500">{acc.department || acc.email}</span>
                        </td>
                        <td className="px-3.5 py-2 text-right">
                          <button
                            type="button"
                            disabled={authBusy}
                            onClick={() => handleDemoRoleLogin(acc.id)}
                            className="rounded-md border border-teal-700 bg-white px-3 py-1 text-xs font-medium text-teal-800 hover:bg-[#ECFDF5]"
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <footer className="mt-8 border-t border-stone-200 bg-white py-5 text-center text-xs text-stone-500">
        SCRAP-LINK Campus &amp; Municipal Waste Recovery Operations ·{" "}
        <Link href="/about" className="text-teal-800 underline">About</Link> ·{" "}
        <Link href="/roadmap" className="text-teal-800 underline">Bioenergy Roadmap</Link>
      </footer>
    </div>
  );
}
