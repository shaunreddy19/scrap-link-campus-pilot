"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  ExternalLink,
  FastForward,
  MapPin,
  Navigation,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { GoogleCampusMap, type LatLngPoint } from "@/components/GoogleCampusMap";
import { SimulatedBadge, StatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api-client";
import { formatINR, formatIST, formatKg, type PickupDetailDTO } from "@/lib/contracts";

interface ComputedRouteResponse {
  pickupId: string;
  source: "google_routes" | "simulated_route" | "internal_pin_fallback";
  simulated: boolean;
  simulatedOrigin: boolean;
  distanceMeters: number;
  distanceKm: number;
  durationSeconds: number;
  durationMinutes: number;
  path: LatLngPoint[];
  origin: LatLngPoint;
  destination: {
    lat: number;
    lng: number;
    name: string;
    address: string;
    binCode: string | null;
    accessInstructions: string | null;
  };
  routeUnavailableReason: string | null;
  googleMapsUrl: string;
}

const DEFAULT_GUWAHATI_START: LatLngPoint = { lat: 26.0912, lng: 91.5715 };

function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function interpolateAlongPath(
  path: LatLngPoint[],
  progressMeters: number
): { point: LatLngPoint; totalMeters: number; arrived: boolean } {
  if (path.length === 0) {
    return { point: DEFAULT_GUWAHATI_START, totalMeters: 0, arrived: false };
  }
  if (path.length === 1) {
    return { point: path[0], totalMeters: 0, arrived: true };
  }

  let totalMeters = 0;
  const segLengths: number[] = [];
  for (let i = 1; i < path.length; i++) {
    const len = haversineMeters(path[i - 1], path[i]);
    segLengths.push(len);
    totalMeters += len;
  }

  if (totalMeters <= 0 || progressMeters >= totalMeters) {
    return { point: path[path.length - 1], totalMeters, arrived: true };
  }

  let remaining = Math.max(0, progressMeters);
  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    if (remaining <= segLen || segLen === 0) {
      const ratio = segLen === 0 ? 0 : remaining / segLen;
      const a = path[i];
      const b = path[i + 1];
      return {
        point: {
          lat: a.lat + (b.lat - a.lat) * ratio,
          lng: a.lng + (b.lng - a.lng) * ratio,
        },
        totalMeters,
        arrived: false,
      };
    }
    remaining -= segLen;
  }

  return { point: path[path.length - 1], totalMeters, arrived: true };
}

export default function CollectorTripPage() {
  return (
    <AppShell
      allowedRoles={["collector"]}
      title="Active Collection Trip"
      subtitle="IIIT Guwahati (Bongora) pickup navigation with Demo Mode playback and Live GPS Mode."
      mobileFirst
    >
      {() => <CollectorTripContent />}
    </AppShell>
  );
}

function CollectorTripContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const pickupId = params.id;

  const isDemoEnv = process.env.NEXT_PUBLIC_DEMO_MODE !== "false";

  const [pickup, setPickup] = useState<PickupDetailDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Explicit Mode: Demo Mode (skips browser geolocation!) vs Live Mode (phone GPS)
  const [tripMode, setTripMode] = useState<"demo" | "live">(isDemoEnv ? "demo" : "live");
  const [liveGpsState, setLiveGpsState] = useState<
    "idle" | "requesting" | "live" | "denied" | "unavailable" | "stopped"
  >("idle");

  // Position, Route & Demo Playback State
  const [collectorPos, setCollectorPos] = useState<LatLngPoint | null>(null);
  const [lastPosUpdate, setLastPosUpdate] = useState<string | null>(null);
  const [pausedNotice, setPausedNotice] = useState(false);
  const [routeData, setRouteData] = useState<ComputedRouteResponse | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [recenterSignal, setRecenterSignal] = useState(0);

  // Demo animation controls (default 20 km/h, normal 1x speed, optional Fast-forward)
  const [demoSpeedKmh, setDemoSpeedKmh] = useState<number>(20);
  const [fastForward, setFastForward] = useState<boolean>(false);
  const [demoPlaying, setDemoPlaying] = useState<boolean>(true);
  const [demoProgressM, setDemoProgressM] = useState<number>(0);
  const [demoArrived, setDemoArrived] = useState<boolean>(false);
  const [resetting, setResetting] = useState<boolean>(false);

  // Collection / failure action state
  const [actionMode, setActionMode] = useState<"collect" | "fail" | null>(null);
  const [measuredWeight, setMeasuredWeight] = useState("");
  const [failReason, setFailReason] = useState("");
  const [busy, setBusy] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const lastRoutedPosRef = useRef<LatLngPoint | null>(null);
  const lastSavedProgressRef = useRef<number>(0);
  const progressRef = useRef<number>(0);

  const stopGpsWatch = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const fetchRoute = useCallback(
    async (origin: LatLngPoint, isSimulated: boolean) => {
      setRouteLoading(true);
      setRouteError(null);
      const res = await apiFetch<ComputedRouteResponse>("/api/routes/compute", {
        method: "POST",
        body: JSON.stringify({
          pickupId,
          originLat: origin.lat,
          originLng: origin.lng,
          isSimulated,
        }),
      });
      setRouteLoading(false);
      if (res.ok && res.data) {
        setRouteData(res.data);
        setRouteError(null);
        lastRoutedPosRef.current = origin;
        return res.data;
      }
      setRouteError(
        res.error || "Directions could not be calculated right now. Destination pin remains visible."
      );
      return null;
    },
    [pickupId]
  );

  const persistLocation = useCallback(
    async (
      pos: LatLngPoint,
      isSimulated: boolean,
      opts?: {
        label?: string;
        demoProgressMeters?: number;
        demoSpeedKmh?: number;
        demoArrived?: boolean;
      }
    ) => {
      const res = await apiFetch<{ recordedAt?: string; stopped?: boolean }>(
        `/api/pickups/${pickupId}/location`,
        {
          method: "POST",
          body: JSON.stringify({
            latitude: pos.lat,
            longitude: pos.lng,
            isSimulated,
            headingLabel: opts?.label,
            demoProgressMeters: opts?.demoProgressMeters,
            demoSpeedKmh: opts?.demoSpeedKmh,
            demoArrived: opts?.demoArrived,
          }),
        }
      );
      if (res.ok && res.data?.stopped) {
        stopGpsWatch();
        setDemoPlaying(false);
        setLiveGpsState("stopped");
      } else {
        setLastPosUpdate(res.data?.recordedAt || new Date().toISOString());
      }
    },
    [pickupId, stopGpsWatch]
  );

  const startLiveGps = useCallback(() => {
    stopGpsWatch();
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLiveGpsState("unavailable");
      return;
    }
    setLiveGpsState("requesting");
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const pt: LatLngPoint = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };
        setLiveGpsState("live");
        setCollectorPos(pt);
        setPausedNotice(false);
        void persistLocation(pt, false, { label: "En route (Live Phone GPS)" });

        const prev = lastRoutedPosRef.current;
        if (!prev || haversineMeters(prev, pt) > 120) {
          void fetchRoute(pt, false);
        }
      },
      (err) => {
        setLiveGpsState(err.code === err.PERMISSION_DENIED ? "denied" : "unavailable");
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
  }, [fetchRoute, persistLocation, stopGpsWatch]);

  // Initialize trip on mount — in Demo Mode, NEVER calls navigator.geolocation!
  const initTrip = useCallback(async () => {
    setLoading(true);
    setError(null);
    const pkpRes = await apiFetch<{ pickup: PickupDetailDTO }>(`/api/pickups/${pickupId}`);
    if (!pkpRes.ok || !pkpRes.data) {
      setError(pkpRes.error || "Could not load this trip.");
      setLoading(false);
      return;
    }

    let current = pkpRes.data.pickup;
    setMeasuredWeight(String(current.detectedWeightKg ?? current.estimatedWeightKg));

    const isActive = current.status === "assigned" || current.status === "en_route";
    if (isActive) {
      const startRes = await apiFetch<{ status: string }>(`/api/pickups/${pickupId}/start`, {
        method: "POST",
      });
      if (startRes.ok) {
        current = { ...current, status: "en_route" };
      }
    }
    setPickup(current);

    const savedStart: LatLngPoint = current.collectorDemoStart
      ? { lat: current.collectorDemoStart.lat, lng: current.collectorDemoStart.lng }
      : DEFAULT_GUWAHATI_START;

    const savedProgress = current.demoPlayback?.progressMeters ?? 0;
    const savedSpeed = current.demoPlayback?.speedKmh ?? 20;
    const savedArrived = Boolean(current.demoPlayback?.arrived);

    setDemoSpeedKmh(savedSpeed);
    setDemoProgressM(savedProgress);
    progressRef.current = savedProgress;
    lastSavedProgressRef.current = savedProgress;
    setDemoArrived(savedArrived);
    if (current.demoPlayback?.updatedAt) {
      setLastPosUpdate(current.demoPlayback.updatedAt);
    }

    setLoading(false);

    if (!isActive) {
      setDemoPlaying(false);
      setLiveGpsState("stopped");
      return;
    }

    if (isDemoEnv) {
      // Demo Mode: strictly use saved Guwahati Bongora starting point, skip browser geolocation!
      setTripMode("demo");
      const computed = await fetchRoute(savedStart, true);
      if (computed) {
        const interp = interpolateAlongPath(computed.path, savedProgress);
        setCollectorPos(interp.point);
        if (interp.arrived || savedArrived) {
          setDemoArrived(true);
          setDemoPlaying(false);
        } else {
          setDemoPlaying(true);
        }
      } else {
        setCollectorPos(savedStart);
      }
    } else {
      setTripMode("live");
      startLiveGps();
    }
  }, [fetchRoute, isDemoEnv, pickupId, startLiveGps]);

  useEffect(() => {
    initTrip();
    return () => stopGpsWatch();
  }, [initTrip, stopGpsWatch]);

  // Smooth Demo Mode animation loop along the Guwahati route polyline
  const routeTotalMeters = useMemo(() => {
    if (!routeData || routeData.path.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < routeData.path.length; i++) {
      total += haversineMeters(routeData.path[i - 1], routeData.path[i]);
    }
    return total;
  }, [routeData]);

  useEffect(() => {
    if (
      tripMode !== "demo" ||
      !demoPlaying ||
      demoArrived ||
      !pickup ||
      pickup.status !== "en_route" ||
      !routeData ||
      routeData.path.length < 2
    ) {
      return;
    }

    const tickMs = 500;
    const multiplier = fastForward ? 5 : 1;
    const metersPerSecond = (demoSpeedKmh * 1000) / 3600;
    const stepMeters = metersPerSecond * multiplier * (tickMs / 1000);

    const timer = setInterval(() => {
      const nextProgress = Math.min(routeTotalMeters, progressRef.current + stepMeters);
      progressRef.current = nextProgress;
      const interp = interpolateAlongPath(routeData.path, nextProgress);

      setDemoProgressM(nextProgress);
      setCollectorPos(interp.point);

      if (interp.arrived) {
        setDemoArrived(true);
        setDemoPlaying(false);
        lastSavedProgressRef.current = nextProgress;
        void persistLocation(interp.point, true, {
          label: `Arrived at ${pickup.locationName} (Simulated)`,
          demoProgressMeters: Number(nextProgress.toFixed(1)),
          demoSpeedKmh,
          demoArrived: true,
        });
      } else if (nextProgress - lastSavedProgressRef.current >= 35) {
        // Persist progress periodically (~every 35m / few seconds) so refresh resumes seamlessly
        lastSavedProgressRef.current = nextProgress;
        void persistLocation(interp.point, true, {
          label: `En route to ${pickup.locationName} (${demoSpeedKmh} km/h Simulated)`,
          demoProgressMeters: Number(nextProgress.toFixed(1)),
          demoSpeedKmh,
          demoArrived: false,
        });
      }
    }, tickMs);

    return () => clearInterval(timer);
  }, [
    tripMode,
    demoPlaying,
    demoArrived,
    pickup,
    routeData,
    routeTotalMeters,
    demoSpeedKmh,
    fastForward,
    persistLocation,
  ]);

  // Detect tab switch in Live Mode
  useEffect(() => {
    function handleVisibility() {
      if (document.hidden && tripMode === "live" && liveGpsState === "live") {
        setPausedNotice(true);
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [tripMode, liveGpsState]);

  async function handleSwitchMode(nextMode: "demo" | "live") {
    setTripMode(nextMode);
    if (nextMode === "live") {
      setDemoPlaying(false);
      startLiveGps();
    } else {
      stopGpsWatch();
      setLiveGpsState("idle");
      const startPt: LatLngPoint = pickup?.collectorDemoStart
        ? { lat: pickup.collectorDemoStart.lat, lng: pickup.collectorDemoStart.lng }
        : DEFAULT_GUWAHATI_START;
      const computed = await fetchRoute(startPt, true);
      if (computed) {
        const interp = interpolateAlongPath(computed.path, progressRef.current);
        setCollectorPos(interp.point);
        setDemoArrived(interp.arrived);
        setDemoPlaying(!interp.arrived);
      }
    }
  }

  async function handleResetDemoTrip() {
    setResetting(true);
    setBanner(null);
    const res = await apiFetch<{
      startLat: number;
      startLng: number;
    }>(`/api/pickups/${pickupId}/demo-reset`, { method: "POST" });
    setResetting(false);
    if (!res.ok || !res.data) {
      setError(res.error || "Could not reset demo trip.");
      return;
    }
    const startPt: LatLngPoint = { lat: res.data.startLat, lng: res.data.startLng };
    progressRef.current = 0;
    lastSavedProgressRef.current = 0;
    setDemoProgressM(0);
    setDemoArrived(false);
    setFastForward(false);
    setDemoSpeedKmh(20);
    setCollectorPos(startPt);
    await fetchRoute(startPt, true);
    setDemoPlaying(true);
    setRecenterSignal((n) => n + 1);
    setBanner("Demo trip reset to Guwahati Bongora road starting point (20 km/h normal playback).");
  }

  async function handleCompleteCollection() {
    setBusy(true);
    setError(null);
    const res = await apiFetch<{ collectedWeightKg: number; earningPaise: number }>(
      `/api/pickups/${pickupId}/collect`,
      {
        method: "POST",
        body: JSON.stringify({ collectedWeightKg: Number(measuredWeight) }),
      }
    );
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error || "Could not mark pickup collected.");
      return;
    }
    stopGpsWatch();
    setDemoPlaying(false);
    setLiveGpsState("stopped");
    setActionMode(null);
    setPickup((p) =>
      p ? { ...p, status: "collected", collectedWeightKg: res.data!.collectedWeightKg } : p
    );
    setBanner(
      `Collection complete (${formatKg(res.data.collectedWeightKg)}). Tracking stopped. Recorded earning: ${formatINR(res.data.earningPaise)}.`
    );
  }

  async function handleFailTrip() {
    setBusy(true);
    setError(null);
    const res = await apiFetch(`/api/pickups/${pickupId}/fail`, {
      method: "POST",
      body: JSON.stringify({ reason: failReason }),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || "Provide a clear reason (at least 5 characters).");
      return;
    }
    stopGpsWatch();
    setDemoPlaying(false);
    setLiveGpsState("stopped");
    setActionMode(null);
    setPickup((p) => (p ? { ...p, status: "failed", failureReason: failReason } : p));
    setBanner("Failed pickup reported and tracking stopped.");
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading Guwahati trip route…
      </div>
    );
  }

  if (error && !pickup) {
    return (
      <div className="space-y-4">
        <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-5 text-sm font-semibold text-rose-900">
          {error}
        </div>
        <button
          type="button"
          onClick={() => router.push("/collector")}
          className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white"
        >
          Back to Today&apos;s Jobs
        </button>
      </div>
    );
  }

  if (!pickup) return null;

  const rawDestLat = pickup.destinationLat ?? pickup.locationLatitude;
  const rawDestLng = pickup.destinationLng ?? pickup.locationLongitude;
  const hasValidDestination =
    typeof rawDestLat === "number" &&
    typeof rawDestLng === "number" &&
    Number.isFinite(rawDestLat) &&
    Number.isFinite(rawDestLng) &&
    Math.abs(rawDestLat) <= 90 &&
    Math.abs(rawDestLng) <= 180 &&
    !(rawDestLat === 0 && rawDestLng === 0);

  const destLat = hasValidDestination ? rawDestLat : null;
  const destLng = hasValidDestination ? rawDestLng : null;
  const originLat = pickup.collectorDemoStart?.lat ?? DEFAULT_GUWAHATI_START.lat;
  const originLng = pickup.collectorDemoStart?.lng ?? DEFAULT_GUWAHATI_START.lng;

  // In Demo Mode, pass explicit Guwahati origin AND destination so Google Maps opens a Guwahati directions preview even from Hyderabad!
  const googleMapsDirUrl = hasValidDestination
    ? tripMode === "demo"
      ? `https://www.google.com/maps/dir/?api=1&origin=${originLat},${originLng}&destination=${destLat},${destLng}&travelmode=driving`
      : `https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}&travelmode=driving`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${pickup.locationName}, ${pickup.locationAddress}`
      )}`;

  const isActiveTrip = pickup.status === "en_route" || pickup.status === "assigned";
  const remainingMeters = Math.max(0, routeTotalMeters - demoProgressM);
  const displayRemainingKm =
    tripMode === "demo" && routeTotalMeters > 0
      ? Number((remainingMeters / 1000).toFixed(2))
      : routeData?.distanceKm ?? null;
  const displayEtaMinutes =
    tripMode === "demo" && routeTotalMeters > 0
      ? remainingMeters <= 5
        ? 0
        : Math.max(1, Math.ceil((remainingMeters / ((demoSpeedKmh * 1000) / 3600)) / 60))
      : routeData?.durationMinutes ?? null;
  const progressPct =
    routeTotalMeters > 0 ? Math.min(100, Math.round((demoProgressM / routeTotalMeters) * 100)) : 0;

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/collector"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" /> Today&apos;s Jobs
        </Link>
        <div className="flex items-center gap-1.5">
          <StatusBadge status={pickup.source || "manual"} />
          <StatusBadge status={pickup.status} />
        </div>
      </div>

      {/* Explicit Mode Switcher: Demo Mode (Guwahati) vs Live Mode (Phone GPS) */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {tripMode === "demo" ? (
            <SimulatedBadge label="Demo Mode · Guwahati Simulated GPS" />
          ) : (
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
              <Radio className="h-3 w-3" /> Live Mode · Phone GPS
            </span>
          )}
        </div>
        {isActiveTrip && (
          <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => handleSwitchMode("demo")}
              className={`rounded-md px-2.5 py-1 ${
                tripMode === "demo" ? "bg-violet-700 text-white" : "text-slate-600"
              }`}
            >
              Demo Mode
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode("live")}
              className={`rounded-md px-2.5 py-1 ${
                tripMode === "live" ? "bg-emerald-800 text-white" : "text-slate-600"
              }`}
            >
              Live GPS
            </button>
          </div>
        )}
      </div>

      {/* Arrived Banner */}
      {isActiveTrip && tripMode === "demo" && demoArrived && (
        <div className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-emerald-950">
            <CheckCircle2 className="h-6 w-6 text-emerald-700 shrink-0" />
            <div>
              <p className="text-sm font-extrabold">Arrived at pickup</p>
              <p className="text-xs text-emerald-900">
                Simulated collector reached {pickup.locationName}
                {pickup.sourceBinCode ? ` (${pickup.sourceBinCode})` : ""}. Record the measured waste weight below.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActionMode("collect")}
            className="rounded-lg bg-emerald-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-900"
          >
            Record Collected Weight
          </button>
        </div>
      )}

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

      {/* Demo Mode Playback Controls (Normal 20 km/h + Optional Fast-Forward + Reset) */}
      {isActiveTrip && tripMode === "demo" && (
        <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-violet-950">
                Guwahati Demo Playback ·{" "}
                <span className="rounded bg-white px-1.5 py-0.5 border border-violet-200">
                  {fastForward
                    ? `Fast-forward 5x (${demoSpeedKmh * 5} km/h playback)`
                    : `${demoSpeedKmh} km/h (1x Normal speed)`}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600">
                Origin: {pickup.collectorDemoStart?.label || "Bongora NH-17 Approach Road"} · Progress: {progressPct}% (saved automatically)
              </p>
            </div>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-violet-200">
            <div
              className="h-full rounded-full bg-emerald-700 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={demoArrived}
              onClick={() => setDemoPlaying((p) => !p)}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-900 disabled:opacity-50"
            >
              {demoPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {demoArrived ? "Arrived" : demoPlaying ? "Pause" : "Resume"}
            </button>

            <button
              type="button"
              disabled={demoArrived}
              onClick={() => setFastForward((f) => !f)}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-50 ${
                fastForward
                  ? "bg-amber-600 text-white"
                  : "border border-violet-300 bg-white text-violet-900 hover:bg-violet-100"
              }`}
            >
              <FastForward className="h-3.5 w-3.5" />
              {fastForward ? "Fast-Forward ON (5x)" : "Fast-Forward Demo"}
            </button>

            <select
              aria-label="Demo speed in km/h"
              value={demoSpeedKmh}
              onChange={(e) => setDemoSpeedKmh(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800"
            >
              <option value={15}>15 km/h</option>
              <option value={20}>20 km/h (Default)</option>
              <option value={30}>30 km/h</option>
            </select>

            <button
              type="button"
              disabled={resetting}
              onClick={handleResetDemoTrip}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {resetting ? "Resetting…" : "Reset Demo Trip"}
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Browser geolocation is skipped in Demo Mode so presenting from another city never changes the Guwahati route. Simulated movement is excluded from live fleet KPIs.
          </p>
        </div>
      )}

      {/* Live Mode GPS Permission / Fallback Banner */}
      {isActiveTrip && tripMode === "live" && (liveGpsState === "denied" || liveGpsState === "unavailable") && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2.5 text-xs text-amber-950">
          <p className="font-bold">
            {liveGpsState === "denied"
              ? "Phone location permission was denied."
              : "Live GPS fix is currently unavailable."}
          </p>
          <p>
            The destination pin and campus access instructions remain visible below. Retry GPS, open Google Maps, or switch to Guwahati Demo Mode.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={startLiveGps}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-800 px-3 py-1.5 font-bold text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry GPS
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode("demo")}
              className="rounded-lg bg-violet-700 px-3 py-1.5 font-bold text-white"
            >
              Switch to Demo Mode
            </button>
          </div>
        </div>
      )}

      {/* Distinct Directions Error Banner (keeps destination visible + Retry + Open in Google Maps) */}
      {routeError && (
        <div
          role="alert"
          className="rounded-xl border border-orange-300 bg-[#FFF7ED] p-4 space-y-2 text-xs text-orange-950"
        >
          <p className="font-bold">Directions request failed: {routeError}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                void fetchRoute(
                  collectorPos ?? { lat: originLat, lng: originLng },
                  tripMode === "demo"
                )
              }
              className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry Directions
            </button>
            <a
              href={googleMapsDirUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-3 py-1.5 font-semibold text-stone-800 hover:bg-stone-50"
            >
              Open in Google Maps <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      )}

      {/* Interactive IIIT Guwahati Map OR Missing Coordinates Alert */}
      {!hasValidDestination ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-5 space-y-2 text-sm text-rose-950"
        >
          <p className="font-bold">Pickup location needs a map pin</p>
          <p className="text-xs text-rose-900">
            This pickup ({pickup.locationName} — {pickup.locationAddress}) does not have saved
            latitude/longitude coordinates yet. Ask the campus operator to update the location pin,
            or search the address in Google Maps below.
          </p>
          <a
            href={googleMapsDirUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            Open in Google Maps <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      ) : (
        <GoogleCampusMap
          mode="trip"
          collectorPosition={collectorPos}
          collectorLabel={
            tripMode === "demo" ? "Simulated collector location" : "Live collector GPS"
          }
          destination={{
            lat: destLat!,
            lng: destLng!,
            name: pickup.locationName,
            address: pickup.locationAddress,
            binCode: pickup.sourceBinCode,
            accessInstructions: pickup.accessInstructions,
          }}
          routePath={routeData?.path ?? []}
          recenterSignal={recenterSignal}
          heightClass="h-[300px] sm:h-[360px]"
        />
      )}

      {/* Distance, ETA & Open in Google Maps */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-slate-50 p-2.5">
            <p className="text-[10px] font-bold uppercase text-slate-500">Remaining Dist.</p>
            <p className="mt-0.5 text-base font-extrabold text-slate-900">
              {routeLoading ? "…" : displayRemainingKm !== null ? `${displayRemainingKm} km` : "—"}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5">
            <p className="text-[10px] font-bold uppercase text-slate-500">Est. ETA</p>
            <p className="mt-0.5 text-base font-extrabold text-emerald-900">
              {routeLoading
                ? "…"
                : demoArrived
                ? "Arrived"
                : displayEtaMinutes !== null
                ? `${displayEtaMinutes} min`
                : "—"}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5">
            <p className="text-[10px] font-bold uppercase text-slate-500">Expected Wt.</p>
            <p className="mt-0.5 text-base font-extrabold text-slate-900">
              {formatKg(pickup.detectedWeightKg ?? pickup.estimatedWeightKg)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span className="flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" />
            Last update: <strong>{lastPosUpdate ? formatIST(lastPosUpdate) : "Starting…"}</strong>
            {pausedNotice && <span className="text-amber-700 font-semibold">(paused while app switched)</span>}
          </span>
          {routeData && (
            <span className="font-semibold text-slate-600">
              {routeData.source === "google_routes" ? "Google Routes API" : "Simulated Guwahati Route"}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setRecenterSignal((n) => n + 1)}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <Navigation className="h-4 w-4 text-emerald-800" />
            Re-centre Map
          </button>
          <a
            href={googleMapsDirUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 py-2.5 text-xs font-bold text-white hover:bg-sky-800"
          >
            Open in Google Maps <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      </div>

      {/* Destination Details */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2 text-sm">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-rose-700 shrink-0" />
          <h2 className="font-bold text-slate-900">
            {pickup.locationName}
            {pickup.sourceBinCode ? ` · Bin ${pickup.sourceBinCode}` : ""}
          </h2>
        </div>
        <p className="text-xs text-slate-600">
          {pickup.locationAddress}
          {destLat !== null && destLng !== null
            ? ` (${destLat.toFixed(5)}, ${destLng.toFixed(5)})`
            : " (Map pin needed)"}
        </p>
        {pickup.accessInstructions && (
          <p className="rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
            <strong>Access Instructions:</strong> {pickup.accessInstructions}
          </p>
        )}
        {pickup.scanSummary && (
          <div className="flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs text-emerald-950">
            <Camera className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-800" />
            <span>
              <strong>Camera Scan:</strong> {pickup.scanSummary}
            </span>
          </div>
        )}
      </div>

      {/* Complete / Fail Actions */}
      {isActiveTrip && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setActionMode((m) => (m === "collect" ? null : "collect"))}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-800 py-3.5 text-sm font-bold text-white hover:bg-emerald-900"
            >
              <CheckCircle2 className="h-4 w-4" /> Mark Collected
            </button>
            <button
              type="button"
              onClick={() => setActionMode((m) => (m === "fail" ? null : "fail"))}
              className="flex items-center justify-center gap-1.5 rounded-xl border-2 border-rose-300 bg-rose-50 py-3.5 text-sm font-bold text-rose-900 hover:bg-rose-100"
            >
              <AlertTriangle className="h-4 w-4" /> Report Failed
            </button>
          </div>

          {actionMode === "collect" && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-2.5">
              <label htmlFor="trip-weight" className="block text-xs font-bold text-slate-900">
                Actual Measured Collected Weight (kg)
              </label>
              <input
                id="trip-weight"
                type="number"
                step="0.1"
                min="0.1"
                value={measuredWeight}
                onChange={(e) => setMeasuredWeight(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-bold"
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleCompleteCollection}
                className="w-full rounded-xl bg-emerald-800 py-3 text-sm font-bold text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                {busy ? "Completing…" : "Confirm Collection & Stop Tracking"}
              </button>
            </div>
          )}

          {actionMode === "fail" && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 space-y-2.5">
              <label htmlFor="trip-fail" className="block text-xs font-bold text-rose-950">
                Reason for Failed Pickup (Required)
              </label>
              <textarea
                id="trip-fail"
                rows={2}
                value={failReason}
                onChange={(e) => setFailReason(e.target.value)}
                placeholder="e.g., Hostel bay locked or blocked"
                className="w-full rounded-lg border border-rose-300 bg-white px-3 py-2 text-sm"
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleFailTrip}
                className="w-full rounded-xl bg-rose-700 py-3 text-sm font-bold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {busy ? "Reporting…" : "Submit Failed Pickup"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
