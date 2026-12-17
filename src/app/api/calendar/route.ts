import { NextResponse } from "next/server";
import { apiError, getCurrentSessionUser } from "@/lib/auth";
import { query } from "@/lib/db";

export type CalendarDayState = "scheduled" | "no_service" | "skipped" | "completed";

export interface CalendarDayDTO {
  date: string; // YYYY-MM-DD
  dayOfMonth: number;
  dayOfWeek: number;
  state: CalendarDayState;
  timeWindow: string | null;
  displayWindow: string;
  wasteStream: string | null;
  skipReason?: string | null;
  pickupId?: string | null;
}

function formatDateISO(year: number, monthIndex: number, day: number): string {
  const m = String(monthIndex + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

function getTodayIST(): string {
  const now = new Date();
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

/**
 * GET /api/calendar?locationId=...&month=YYYY-MM
 * Returns a month calendar for the requested campus location (or the signed-in
 * resident's saved service address, or Hostel A by default in demo preview).
 * States are strictly distinct: scheduled | no_service | skipped | completed.
 */
export async function GET(request: Request) {
  const user = await getCurrentSessionUser(request);
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in required to view your collection calendar.");
  }
  const { searchParams } = new URL(request.url);
  const requestedLoc = searchParams.get("locationId");
  const requestedMonth = searchParams.get("month");

  const campusId = user.campusId;
  const locationId = requestedLoc || user.serviceLocationId || "loc-hostel-brahmaputra";

  const todayIST = getTodayIST();
  const [defaultYear, defaultMonth] = todayIST.split("-").map(Number);

  let year = defaultYear;
  let monthIndex = defaultMonth - 1;
  if (requestedMonth && /^\d{4}-\d{2}$/.test(requestedMonth)) {
    const [y, m] = requestedMonth.split("-").map(Number);
    if (y >= 2024 && y <= 2035 && m >= 1 && m <= 12) {
      year = y;
      monthIndex = m - 1;
    }
  }

  const locRes = await query<{ id: string; name: string; address: string }>(
    "SELECT id, name, address FROM campus_locations WHERE id = $1 AND campus_id = $2",
    [locationId, campusId]
  );
  const location = locRes.rows[0] ?? {
    id: locationId,
    name: "Hostel A — Brahmaputra Block",
    address: "IIIT Guwahati Campus, Bongora",
  };

  const schedRes = await query<{
    day_of_week: number;
    time_window: string | null;
    waste_stream: string;
  }>(
    `SELECT day_of_week, time_window, waste_stream
     FROM collection_schedules
     WHERE location_id = $1 AND active = TRUE`,
    [location.id]
  );
  const schedByDow = new Map<number, { timeWindow: string | null; wasteStream: string }>();
  for (const s of schedRes.rows) {
    schedByDow.set(s.day_of_week, {
      timeWindow: s.time_window,
      wasteStream: s.waste_stream,
    });
  }

  // Fetch skips for the signed-in user (or all demo skips for this location if not signed in)
  const skipMap = new Map<string, string | null>();
  if (user) {
    const skipsRes = await query<{ scheduled_date: string; reason: string | null }>(
      `SELECT TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date, reason
       FROM resident_collection_skips
       WHERE user_id = $1 AND location_id = $2`,
      [user.id, location.id]
    );
    for (const sk of skipsRes.rows) {
      skipMap.set(sk.scheduled_date, sk.reason);
    }
  }

  // Fetch scheduled, completed, or skipped pickups at this location (shared with operator calendar)
  const completedMap = new Map<string, string>();
  const pickupSkipMap = new Map<string, string>();
  const scheduledPickupMap = new Map<string, { id: string; slot: string; wasteType: string }>();
  const pickupsRes = await query<{
    id: string;
    status: string;
    preferred_slot: string;
    waste_type: string;
    day_str: string | null;
  }>(
    `SELECT id, status, preferred_slot, waste_type,
            TO_CHAR(COALESCE(scheduled_date, (created_at AT TIME ZONE 'Asia/Kolkata')::date), 'YYYY-MM-DD') AS day_str
     FROM pickups
     WHERE campus_id = $1
       AND location_id = $2
       AND status IN ('requested', 'assigned', 'en_route', 'collected', 'skipped')
     ORDER BY updated_at DESC`,
    [campusId, location.id]
  );
  for (const p of pickupsRes.rows) {
    if (!p.day_str) continue;
    if (p.status === "collected") completedMap.set(p.day_str, p.id);
    else if (p.status === "skipped") pickupSkipMap.set(p.day_str, p.id);
    else if (!scheduledPickupMap.has(p.day_str)) {
      scheduledPickupMap.set(p.day_str, {
        id: p.id,
        slot: p.preferred_slot,
        wasteType: p.waste_type,
      });
    }
  }

  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const days: CalendarDayDTO[] = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = formatDateISO(year, monthIndex, d);
    const dow = new Date(Date.UTC(year, monthIndex, d)).getUTCDay();
    const rule = schedByDow.get(dow);
    const booked = scheduledPickupMap.get(dateStr);

    let state: CalendarDayState = "no_service";
    let skipReason: string | null = null;
    let pickupId: string | null = null;

    if (completedMap.has(dateStr)) {
      state = "completed";
      pickupId = completedMap.get(dateStr) ?? null;
    } else if (skipMap.has(dateStr) || pickupSkipMap.has(dateStr)) {
      state = "skipped";
      skipReason = skipMap.get(dateStr) ?? "Skipped by resident";
      pickupId = pickupSkipMap.get(dateStr) ?? null;
    } else if (booked) {
      state = "scheduled";
      pickupId = booked.id;
    } else if (rule) {
      state = "scheduled";
    }

    const effectiveWindow = booked?.slot ?? rule?.timeWindow ?? null;
    const effectiveStream = booked
      ? `${booked.wasteType} pickup${rule ? ` + ${rule.wasteStream}` : ""}`
      : rule?.wasteStream ?? null;

    days.push({
      date: dateStr,
      dayOfMonth: d,
      dayOfWeek: dow,
      state,
      timeWindow: effectiveWindow,
      displayWindow:
        state === "no_service"
          ? "No collection scheduled"
          : effectiveWindow || "Time to be confirmed.",
      wasteStream: effectiveStream,
      skipReason,
      pickupId,
    });
  }

  // Compute next upcoming scheduled collection starting from todayIST (looking ahead up to 30 days)
  let nextCollection: {
    date: string;
    timeWindow: string | null;
    displayWindow: string;
    wasteStream: string;
    locationName: string;
  } | null = null;

  const [ty, tm, td] = todayIST.split("-").map(Number);
  for (let offset = 0; offset < 30; offset++) {
    const dt = new Date(Date.UTC(ty, tm - 1, td + offset));
    const dateStr = dt.toISOString().slice(0, 10);
    const dow = dt.getUTCDay();
    const rule = schedByDow.get(dow);
    if (!rule) continue;
    if (skipMap.has(dateStr) || pickupSkipMap.has(dateStr) || completedMap.has(dateStr)) continue;
    nextCollection = {
      date: dateStr,
      timeWindow: rule.timeWindow,
      displayWindow: rule.timeWindow || "Time to be confirmed.",
      wasteStream: rule.wasteStream,
      locationName: location.name,
    };
    break;
  }

  return NextResponse.json({
    month: `${year}-${String(monthIndex + 1).padStart(2, "0")}`,
    todayIST,
    location,
    days,
    nextCollection,
    personalized: Boolean(user),
  });
}
