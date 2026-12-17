import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { query } from "@/lib/db";

export interface OperatorCalendarEventDTO {
  id: string;
  kind: "routine" | "scrap" | "ewaste" | "smart_bin";
  date: string; // YYYY-MM-DD
  timeSlot: string;
  locationId: string;
  locationName: string;
  wasteType: string;
  status: "scheduled" | "assigned" | "en_route" | "completed" | "skipped" | "missed" | "cancelled";
  pickupId: string | null;
  collectorId: string | null;
  collectorName: string | null;
  residentName: string | null;
  estimatedWeightKg: number | null;
  collectedWeightKg: number | null;
  notes: string | null;
  canReschedule: boolean;
  canAssign: boolean;
}

function getTodayIST(): string {
  const istMs = Date.now() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

/**
 * GET /api/operator/calendar
 * Returns month or week calendar data for the operator's campus using the exact same
 * collection_schedules, resident_collection_skips, and pickups tables as the resident calendar.
 * Also returns unscheduled smart-bin pickups in a dedicated side list.
 */
export async function GET(request: Request) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  const { searchParams } = new URL(request.url);
  const view = searchParams.get("view") === "week" ? "week" : "month";
  const todayIST = getTodayIST();
  const [defY, defM] = todayIST.split("-").map(Number);

  let rangeStart: string;
  let rangeEnd: string;
  let monthLabel = `${defY}-${String(defM).padStart(2, "0")}`;

  if (view === "week") {
    const reqStart = searchParams.get("weekStart");
    if (reqStart && /^\d{4}-\d{2}-\d{2}$/.test(reqStart)) {
      rangeStart = reqStart;
    } else {
      const [ty, tm, td] = todayIST.split("-").map(Number);
      const dow = new Date(Date.UTC(ty, tm - 1, td)).getUTCDay();
      rangeStart = addDays(todayIST, -dow);
    }
    rangeEnd = addDays(rangeStart, 6);
    monthLabel = rangeStart.slice(0, 7);
  } else {
    const reqMonth = searchParams.get("month");
    let year = defY;
    let monthIdx = defM - 1;
    if (reqMonth && /^\d{4}-\d{2}$/.test(reqMonth)) {
      const [y, m] = reqMonth.split("-").map(Number);
      if (y >= 2024 && y <= 2035 && m >= 1 && m <= 12) {
        year = y;
        monthIdx = m - 1;
      }
    }
    monthLabel = `${year}-${String(monthIdx + 1).padStart(2, "0")}`;
    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    rangeStart = `${monthLabel}-01`;
    rangeEnd = `${monthLabel}-${String(lastDay).padStart(2, "0")}`;
  }

  const filterLocation = searchParams.get("locationId") || "";
  const filterCollector = searchParams.get("collectorId") || "";
  const filterType = searchParams.get("type") || "";
  const filterStatus = searchParams.get("status") || "";

  const [locsRes, colsRes, schedRes, skipsRes, pickupsRes] = await Promise.all([
    query<{ id: string; name: string }>(
      "SELECT id, name FROM campus_locations WHERE campus_id = $1 AND active = TRUE ORDER BY name ASC",
      [auth.user.campusId]
    ),
    query<{ id: string; full_name: string }>(
      `SELECT u.id, u.full_name
       FROM users u
       JOIN campus_memberships m ON m.user_id = u.id
       WHERE m.campus_id = $1 AND m.role = 'collector'
       ORDER BY u.full_name ASC`,
      [auth.user.campusId]
    ),
    query<{
      id: string;
      location_id: string;
      location_name: string;
      day_of_week: number;
      time_window: string | null;
      waste_stream: string;
    }>(
      `SELECT cs.id, cs.location_id, cl.name AS location_name,
              cs.day_of_week, cs.time_window, cs.waste_stream
       FROM collection_schedules cs
       JOIN campus_locations cl ON cl.id = cs.location_id
       WHERE cs.campus_id = $1 AND cs.active = TRUE`,
      [auth.user.campusId]
    ),
    query<{
      id: string;
      user_id: string;
      resident_name: string;
      location_id: string;
      location_name: string;
      scheduled_date: string;
      reason: string | null;
    }>(
      `SELECT rcs.id, rcs.user_id, u.full_name AS resident_name,
              rcs.location_id, cl.name AS location_name,
              TO_CHAR(rcs.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
              rcs.reason
       FROM resident_collection_skips rcs
       JOIN users u ON u.id = rcs.user_id
       JOIN campus_locations cl ON cl.id = rcs.location_id
       WHERE rcs.campus_id = $1
         AND rcs.scheduled_date >= $2::date
         AND rcs.scheduled_date <= $3::date`,
      [auth.user.campusId, rangeStart, rangeEnd]
    ),
    query<{
      id: string;
      location_id: string;
      location_name: string;
      requester_name: string;
      waste_type: string;
      estimated_weight_kg: string;
      collected_weight_kg: string | null;
      preferred_slot: string;
      scheduled_date: string | null;
      is_scheduled: boolean;
      notes: string | null;
      status: string;
      source: string;
      collector_id: string | null;
      collector_name: string | null;
    }>(
      `SELECT
         p.id, p.location_id, cl.name AS location_name,
         req.full_name AS requester_name,
         p.waste_type, p.estimated_weight_kg, p.collected_weight_kg,
         p.preferred_slot, TO_CHAR(p.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
         p.is_scheduled, p.notes, p.status, p.source,
         ca.collector_id, col.full_name AS collector_name
       FROM pickups p
       JOIN campus_locations cl ON cl.id = p.location_id
       JOIN users req ON req.id = p.requester_id
       LEFT JOIN collector_assignments ca ON ca.pickup_id = p.id AND ca.status = 'active'
       LEFT JOIN users col ON col.id = ca.collector_id
       WHERE p.campus_id = $1
       ORDER BY p.created_at DESC`,
      [auth.user.campusId]
    ),
  ]);

  // Determine campus-wide no-service days of week (any dow with 0 active schedules)
  const activeDows = new Set(schedRes.rows.map((s) => s.day_of_week));

  // Build date list for range
  const dates: string[] = [];
  let cursor = rangeStart;
  while (cursor <= rangeEnd) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }

  const noServiceDates = dates.filter((d) => {
    const [y, m, day] = d.split("-").map(Number);
    const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    return !activeDows.has(dow);
  });

  // Index resident skips by locationId + date
  const skipsByLocDate = new Map<string, typeof skipsRes.rows>();
  for (const sk of skipsRes.rows) {
    const key = `${sk.location_id}:${sk.scheduled_date}`;
    const arr = skipsByLocDate.get(key) ?? [];
    arr.push(sk);
    skipsByLocDate.set(key, arr);
  }

  const events: OperatorCalendarEventDTO[] = [];

  // 1. Add routine collections & individual resident skip markers
  for (const d of dates) {
    const [y, m, day] = d.split("-").map(Number);
    const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    const rules = schedRes.rows.filter((r) => r.day_of_week === dow);
    for (const rule of rules) {
      const key = `${rule.location_id}:${d}`;
      const skips = skipsByLocDate.get(key) ?? [];
      // Keep the location's routine schedule active; show each resident's skip as an individual skipped entry
      events.push({
        id: `routine-${rule.id}-${d}`,
        kind: "routine",
        date: d,
        timeSlot: rule.time_window || "Time to be confirmed.",
        locationId: rule.location_id,
        locationName: rule.location_name,
        wasteType: rule.waste_stream,
        status: "scheduled",
        pickupId: null,
        collectorId: null,
        collectorName: null,
        residentName: null,
        estimatedWeightKg: null,
        collectedWeightKg: null,
        notes: "Recurring campus collection route",
        canReschedule: false,
        canAssign: false,
      });

      for (const sk of skips) {
        events.push({
          id: `skip-${sk.id}`,
          kind: "routine",
          date: d,
          timeSlot: rule.time_window || "Time to be confirmed.",
          locationId: sk.location_id,
          locationName: sk.location_name,
          wasteType: rule.waste_stream,
          status: "skipped",
          pickupId: null,
          collectorId: null,
          collectorName: null,
          residentName: sk.resident_name,
          estimatedWeightKg: null,
          collectedWeightKg: null,
          notes: sk.reason || "Skipped by resident",
          canReschedule: false,
          canAssign: false,
        });
      }
    }
  }

  // 2. Partition pickups into scheduled calendar events vs unscheduled smart-bin jobs
  const unscheduledPickups: OperatorCalendarEventDTO[] = [];

  for (const p of pickupsRes.rows) {
    const isUnscheduledSmartBin =
      p.source === "smart_bin" &&
      (!p.is_scheduled ||
        !p.scheduled_date ||
        !p.preferred_slot ||
        p.preferred_slot.toLowerCase().includes("immediate"));

    const kind: OperatorCalendarEventDTO["kind"] =
      p.source === "smart_bin"
        ? "smart_bin"
        : p.waste_type === "electronics"
        ? "ewaste"
        : "scrap";

    const mappedStatus: OperatorCalendarEventDTO["status"] =
      p.status === "collected"
        ? "completed"
        : p.status === "failed"
        ? "missed"
        : p.status === "skipped"
        ? "skipped"
        : p.status === "cancelled"
        ? "cancelled"
        : p.status === "en_route"
        ? "en_route"
        : p.status === "assigned"
        ? "assigned"
        : "scheduled";

    const item: OperatorCalendarEventDTO = {
      id: p.id,
      kind,
      date: p.scheduled_date || todayIST,
      timeSlot: p.preferred_slot || "Unscheduled",
      locationId: p.location_id,
      locationName: p.location_name,
      wasteType: p.waste_type,
      status: mappedStatus,
      pickupId: p.id,
      collectorId: p.collector_id,
      collectorName: p.collector_name,
      residentName: p.requester_name,
      estimatedWeightKg: Number(p.estimated_weight_kg),
      collectedWeightKg: p.collected_weight_kg !== null ? Number(p.collected_weight_kg) : null,
      notes: p.notes,
      canReschedule: p.status === "requested" || p.status === "assigned",
      canAssign: p.status === "requested" || p.status === "assigned",
    };

    if (isUnscheduledSmartBin && !["completed", "cancelled"].includes(mappedStatus)) {
      unscheduledPickups.push(item);
      continue;
    }

    if (p.scheduled_date && p.scheduled_date >= rangeStart && p.scheduled_date <= rangeEnd) {
      events.push(item);
    }
  }

  // Apply operator filters
  const applyFilters = (ev: OperatorCalendarEventDTO) => {
    if (filterLocation && ev.locationId !== filterLocation) return false;
    if (filterCollector && ev.collectorId !== filterCollector) return false;
    if (filterType && ev.kind !== filterType) return false;
    if (filterStatus) {
      if (filterStatus === "scheduled") {
        if (!["scheduled", "assigned", "en_route"].includes(ev.status)) return false;
      } else if (ev.status !== filterStatus) {
        return false;
      }
    }
    return true;
  };

  return NextResponse.json({
    view,
    month: monthLabel,
    rangeStart,
    rangeEnd,
    todayIST,
    dates,
    noServiceDates,
    events: events.filter(applyFilters),
    unscheduledPickups: unscheduledPickups.filter((ev) => {
      if (filterLocation && ev.locationId !== filterLocation) return false;
      if (filterCollector && ev.collectorId !== filterCollector) return false;
      return true;
    }),
    filters: {
      locations: locsRes.rows,
      collectors: colsRes.rows.map((c) => ({ id: c.id, fullName: c.full_name })),
    },
  });
}
