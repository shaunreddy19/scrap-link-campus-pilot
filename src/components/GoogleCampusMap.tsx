"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Crosshair, ExternalLink, MapPin } from "lucide-react";
import type { CampusLocationDTO, SmartBinDTO, VehicleLocationDTO } from "@/lib/contracts";
import { formatIST, formatKg } from "@/lib/contracts";
import { SimulatedBadge, StatusBadge } from "./StatusBadge";

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface TripMapDestination {
  lat: number;
  lng: number;
  name: string;
  address?: string;
  binCode?: string | null;
  accessInstructions?: string | null;
}

interface GoogleMapsApi {
  maps: {
    Map: new (el: HTMLElement, opts: Record<string, unknown>) => {
      fitBounds: (bounds: unknown, padding?: number) => void;
      setCenter: (center: LatLngPoint) => void;
      setZoom: (zoom: number) => void;
      setMapTypeId: (mapTypeId: string) => void;
    };
    Marker: new (opts: Record<string, unknown>) => {
      setMap: (map: unknown) => void;
      addListener: (event: string, cb: () => void) => void;
    };
    Polyline: new (opts: Record<string, unknown>) => {
      setMap: (map: unknown) => void;
    };
    LatLngBounds: new () => {
      extend: (pt: LatLngPoint) => void;
    };
    SymbolPath: { CIRCLE: unknown };
  };
}

declare global {
  interface Window {
    google?: GoogleMapsApi;
    __scrapLinkMapsPromise?: Promise<boolean>;
    gm_authFailure?: () => void;
  }
}

const IIITG_CENTER: LatLngPoint = { lat: 26.0812, lng: 91.5619 };
const LGBI_AIRPORT_REF: LatLngPoint = { lat: 26.0932, lng: 91.5735 };
const MAP_VIEW_STORAGE_KEY = "scraplink_map_view_type";

type MapViewType = "map" | "satellite";

function loadGoogleMapsScript(apiKey: string): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.google?.maps) return Promise.resolve(true);
  if (window.__scrapLinkMapsPromise) return window.__scrapLinkMapsPromise;

  window.__scrapLinkMapsPromise = new Promise<boolean>((resolve) => {
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly`;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean(window.google?.maps));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });

  return window.__scrapLinkMapsPromise;
}

type SelectedItem =
  | { kind: "bin"; bin: SmartBinDTO }
  | { kind: "location"; location: CampusLocationDTO }
  | { kind: "vehicle"; vehicle: VehicleLocationDTO }
  | null;

export function GoogleCampusMap({
  mode,
  locations = [],
  bins = [],
  vehicles = [],
  routePath = [],
  collectorPosition = null,
  collectorLabel = "Simulated collector location",
  destination = null,
  recenterSignal = 0,
  heightClass = "h-[360px]",
}: {
  mode: "operator" | "trip";
  locations?: CampusLocationDTO[];
  bins?: SmartBinDTO[];
  vehicles?: VehicleLocationDTO[];
  routePath?: LatLngPoint[];
  collectorPosition?: LatLngPoint | null;
  collectorLabel?: string;
  destination?: TripMapDestination | null;
  recenterSignal?: number;
  heightClass?: string;
}) {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() || "";
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<ReturnType<GoogleMapsApi["maps"]["Map"]["prototype"]["constructor"]> | null>(null);
  const overlaysRef = useRef<Array<{ setMap: (m: unknown) => void }>>([]);
  const hasFitBoundsRef = useRef(false);
  const lastRecenterRef = useRef(0);

  const [googleReady, setGoogleReady] = useState(false);
  const [mapsLoadFailed, setMapsLoadFailed] = useState(false);
  const [selected, setSelected] = useState<SelectedItem>(null);
  const [localRecenter, setLocalRecenter] = useState(0);
  const [mapView, setMapView] = useState<MapViewType>("map");

  // Restore user's selected Map | Satellite preference after page refresh
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(MAP_VIEW_STORAGE_KEY);
      if (saved === "satellite" || saved === "map") {
        setMapView(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  function handleSelectMapView(next: MapViewType) {
    setMapView(next);
    try {
      window.localStorage.setItem(MAP_VIEW_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }

  useEffect(() => {
    if (!apiKey) return;
    let active = true;
    const prevAuthFail = window.gm_authFailure;
    window.gm_authFailure = () => {
      if (active) {
        setGoogleReady(false);
        setMapsLoadFailed(true);
      }
      prevAuthFail?.();
    };
    loadGoogleMapsScript(apiKey).then((ok) => {
      if (!active) return;
      if (ok) {
        setGoogleReady(true);
        setMapsLoadFailed(false);
      } else {
        setGoogleReady(false);
        setMapsLoadFailed(true);
      }
    });
    return () => {
      active = false;
      window.gm_authFailure = prevAuthFail;
    };
  }, [apiKey]);

  // Render real Google Map when key is present & loaded
  useEffect(() => {
    if (!googleReady || !window.google?.maps || !mapContainerRef.current) return;
    const gmaps = window.google.maps;

    if (!mapInstanceRef.current) {
      mapInstanceRef.current = new gmaps.Map(mapContainerRef.current, {
        center: destination ? { lat: destination.lat, lng: destination.lng } : IIITG_CENTER,
        zoom: mode === "trip" ? 15 : 14,
        mapTypeId: mapView === "satellite" ? "hybrid" : "roadmap",
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
      });
    }
    const map = mapInstanceRef.current as {
      fitBounds: (b: unknown, p?: number) => void;
      setCenter: (c: LatLngPoint) => void;
      setZoom: (z: number) => void;
      setMapTypeId: (id: string) => void;
    };
    map.setMapTypeId(mapView === "satellite" ? "hybrid" : "roadmap");

    // Clear previous markers & polylines
    for (const ov of overlaysRef.current) ov.setMap(null);
    overlaysRef.current = [];

    const bounds = new gmaps.LatLngBounds();
    let hasBounds = false;

    if (mode === "operator") {
      // Verified IIIT Guwahati Campus Pin
      const campusPin = new gmaps.Marker({
        map,
        position: IIITG_CENTER,
        title: "IIIT Guwahati Campus (Bongora, Assam)",
        label: { text: "IIITG", color: "#ffffff", fontSize: "10px", fontWeight: "700" },
      });
      overlaysRef.current.push(campusPin);
      bounds.extend(IIITG_CENTER);
      hasBounds = true;

      for (const loc of locations) {
        const pt = { lat: loc.latitude, lng: loc.longitude };
        const m = new gmaps.Marker({
          map,
          position: pt,
          title: `${loc.name}${loc.isDemoPin ? " (Demo location)" : ""}`,
          icon: {
            path: gmaps.SymbolPath.CIRCLE,
            scale: 8,
            fillColor: "#14532d",
            fillOpacity: 0.95,
            strokeColor: "#ffffff",
            strokeWidth: 2,
          },
        });
        m.addListener("click", () => setSelected({ kind: "location", location: loc }));
        overlaysRef.current.push(m);
        bounds.extend(pt);
      }

      for (const bin of bins) {
        const pt = { lat: bin.latitude, lng: bin.longitude };
        const color =
          bin.armState === "needs_check" || bin.alertActive || bin.currentWeightKg >= bin.pickupThresholdKg
            ? "#dc2626"
            : bin.isStale
            ? "#d97706"
            : "#15803d";
        const m = new gmaps.Marker({
          map,
          position: pt,
          title: `${bin.code} — ${bin.currentWeightKg} kg / ${bin.pickupThresholdKg} kg`,
          icon: {
            path: gmaps.SymbolPath.CIRCLE,
            scale: 9,
            fillColor: color,
            fillOpacity: 1,
            strokeColor: "#ffffff",
            strokeWidth: 2.5,
          },
        });
        m.addListener("click", () => setSelected({ kind: "bin", bin }));
        overlaysRef.current.push(m);
        bounds.extend(pt);
      }

      for (const v of vehicles) {
        const pt = { lat: v.latitude, lng: v.longitude };
        const m = new gmaps.Marker({
          map,
          position: pt,
          title: `${v.vehicleCode} · ${v.collectorName}`,
          icon: {
            path: gmaps.SymbolPath.CIRCLE,
            scale: 9,
            fillColor: "#0284c7",
            fillOpacity: 1,
            strokeColor: "#ffffff",
            strokeWidth: 2.5,
          },
        });
        m.addListener("click", () => setSelected({ kind: "vehicle", vehicle: v }));
        overlaysRef.current.push(m);
        bounds.extend(pt);
      }
    } else {
      // Trip mode: collector blue marker, destination pin, and route polyline
      if (destination) {
        const destPt = { lat: destination.lat, lng: destination.lng };
        const destMarker = new gmaps.Marker({
          map,
          position: destPt,
          title: destination.binCode
            ? `${destination.name} (${destination.binCode})`
            : destination.name,
        });
        overlaysRef.current.push(destMarker);
        bounds.extend(destPt);
        hasBounds = true;
      }

      if (collectorPosition) {
        const colMarker = new gmaps.Marker({
          map,
          position: collectorPosition,
          title: collectorLabel,
          icon: {
            path: gmaps.SymbolPath.CIRCLE,
            scale: 9,
            fillColor: "#2563eb",
            fillOpacity: 1,
            strokeColor: "#ffffff",
            strokeWidth: 3,
          },
        });
        overlaysRef.current.push(colMarker);
        bounds.extend(collectorPosition);
        hasBounds = true;
      }

      if (routePath.length >= 2) {
        // High-contrast casing under route line so it stays crisp over satellite imagery
        if (mapView === "satellite") {
          const casing = new gmaps.Polyline({
            map,
            path: routePath,
            strokeColor: "#ffffff",
            strokeOpacity: 0.9,
            strokeWeight: 8,
          });
          overlaysRef.current.push(casing);
        }
        const line = new gmaps.Polyline({
          map,
          path: routePath,
          strokeColor: mapView === "satellite" ? "#22c55e" : "#15803d",
          strokeOpacity: 0.95,
          strokeWeight: 5,
        });
        overlaysRef.current.push(line);
        for (const p of routePath) bounds.extend(p);
      }
    }

    const recenterTriggered = recenterSignal + localRecenter !== lastRecenterRef.current;
    if (hasBounds && (!hasFitBoundsRef.current || recenterTriggered || mode === "operator")) {
      map.fitBounds(bounds, 56);
      hasFitBoundsRef.current = true;
      lastRecenterRef.current = recenterSignal + localRecenter;
    }
  }, [googleReady, mapView, mode, locations, bins, vehicles, routePath, collectorPosition, collectorLabel, destination, recenterSignal, localRecenter]);

  // Fallback SVG projection covering IIIT Guwahati (Bongora) + Airport Road approach
  const allPoints: LatLngPoint[] = [
    IIITG_CENTER,
    LGBI_AIRPORT_REF,
    ...locations.map((l) => ({ lat: l.latitude, lng: l.longitude })),
    ...bins.map((b) => ({ lat: b.latitude, lng: b.longitude })),
    ...vehicles.map((v) => ({ lat: v.latitude, lng: v.longitude })),
    ...routePath,
    ...(collectorPosition ? [collectorPosition] : []),
    ...(destination ? [{ lat: destination.lat, lng: destination.lng }] : []),
  ];

  const minLat = Math.min(...allPoints.map((p) => p.lat)) - 0.002;
  const maxLat = Math.max(...allPoints.map((p) => p.lat)) + 0.002;
  const minLng = Math.min(...allPoints.map((p) => p.lng)) - 0.0025;
  const maxLng = Math.max(...allPoints.map((p) => p.lng)) + 0.0025;

  const svgW = 680;
  const svgH = 360;
  const project = (pt: LatLngPoint) => ({
    x: ((pt.lng - minLng) / Math.max(0.0001, maxLng - minLng)) * (svgW - 90) + 45,
    y: (1 - (pt.lat - minLat) / Math.max(0.0001, maxLat - minLat)) * (svgH - 70) + 35,
  });

  const polylinePts = routePath
    .map((p) => {
      const xy = project(p);
      return `${xy.x},${xy.y}`;
    })
    .join(" ");

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            {mode === "operator"
              ? "IIIT Guwahati (Bongora) Live Operations Map"
              : "IIIT Guwahati — Active Trip Navigation"}
          </h3>
          <p className="text-xs text-slate-600">
            {googleReady
              ? "Live Google Maps JavaScript API · Bongora Campus & Airport Approach"
              : "Interactive IIIT Guwahati Bongora map · Add NEXT_PUBLIC_GOOGLE_MAPS_API_KEY for live Google Maps tiles"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Map | Satellite segmented toggle — one tap, never overlaps route or trip buttons */}
          <div
            role="group"
            aria-label="Map layer view"
            className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 text-xs font-bold"
          >
            <button
              type="button"
              aria-pressed={mapView === "map"}
              onClick={() => handleSelectMapView("map")}
              className={`rounded-md px-2.5 py-1 transition ${
                mapView === "map"
                  ? "bg-emerald-800 text-white shadow-xs"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              Map
            </button>
            <button
              type="button"
              aria-pressed={mapView === "satellite"}
              onClick={() => handleSelectMapView("satellite")}
              className={`rounded-md px-2.5 py-1 transition ${
                mapView === "satellite"
                  ? "bg-emerald-800 text-white shadow-xs"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              Satellite
            </button>
          </div>
          {googleReady ? (
            <span className="rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
              Google Maps ({mapView === "satellite" ? "Satellite" : "Map"})
            </span>
          ) : (
            <SimulatedBadge
              label={
                mapView === "satellite"
                  ? "Fallback Satellite View (No Maps Key)"
                  : "Fallback Map View (No Maps Key)"
              }
            />
          )}
          <button
            type="button"
            onClick={() => setLocalRecenter((n) => n + 1)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Crosshair className="h-3.5 w-3.5" /> Re-centre
          </button>
        </div>
      </div>

      {/* Distinct alert if Google Maps script or key/domain auth failed */}
      {apiKey && mapsLoadFailed && (
        <div
          role="alert"
          className="rounded-lg border border-orange-300 bg-[#FFF7ED] p-3 text-xs text-orange-950 space-y-1.5"
        >
          <p className="font-semibold">
            Google Maps could not load on this domain or network.
          </p>
          <p className="text-orange-900">
            Showing the campus fallback map so you can continue.
            {destination?.address ? ` Destination: ${destination.name} — ${destination.address}.` : ""}
          </p>
          {destination && (
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${destination.lat},${destination.lng}&travelmode=driving`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-teal-800 underline"
            >
              Open destination in Google Maps <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {/* Real Google Maps Container OR Fallback Interactive SVG Map */}
      {apiKey && googleReady && !mapsLoadFailed ? (
        <div
          ref={mapContainerRef}
          style={{ minHeight: 300 }}
          className={`min-h-[300px] w-full rounded-lg border border-slate-200 ${heightClass}`}
        />
      ) : (
        <div
          style={{ minHeight: 260 }}
          className={`overflow-hidden rounded-lg border ${
            mapView === "satellite"
              ? "border-slate-700 bg-[#17281f]"
              : "border-emerald-900/15 bg-emerald-50/40"
          }`}
        >
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="h-auto min-h-[240px] w-full"
            role="img"
            aria-label={`IIIT Guwahati Bongora ${mapView} view with nearby airport approach road, smart bins, and collector positions`}
          >
            <defs>
              <pattern id="iiitgGrid" width="36" height="36" patternUnits="userSpaceOnUse">
                <path
                  d="M 36 0 L 0 0 0 36"
                  fill="none"
                  stroke={mapView === "satellite" ? "#264033" : "#cbd5e1"}
                  strokeWidth="0.6"
                  strokeDasharray="2 2"
                />
              </pattern>
            </defs>
            <rect width={svgW} height={svgH} fill={mapView === "satellite" ? "#162920" : "transparent"} />
            <rect width={svgW} height={svgH} fill="url(#iiitgGrid)" />

            {/* Subtle aerial terrain patches in Satellite fallback mode */}
            {mapView === "satellite" && (
              <g opacity="0.35">
                <ellipse cx="140" cy="95" rx="95" ry="48" fill="#1e3a2b" />
                <ellipse cx="520" cy="240" rx="115" ry="60" fill="#1b3527" />
                <ellipse cx="330" cy="180" rx="85" ry="52" fill="#214331" />
              </g>
            )}

            {/* Airport approach road reference */}
            {(() => {
              const ap = project(LGBI_AIRPORT_REF);
              const gate = project({ lat: 26.0835, lng: 91.5632 });
              return (
                <g>
                  <line
                    x1={ap.x}
                    y1={ap.y}
                    x2={gate.x}
                    y2={gate.y}
                    stroke={mapView === "satellite" ? "#cbd5e1" : "#94a3b8"}
                    strokeWidth="4"
                    strokeDasharray="8 4"
                  />
                  <text
                    x={ap.x - 140}
                    y={ap.y - 6}
                    fontSize="10"
                    fontWeight="700"
                    fill={mapView === "satellite" ? "#e2e8f0" : "#475569"}
                  >
                    ✈ Towards Guwahati Airport (NH-17)
                  </text>
                </g>
              );
            })()}

            {/* Verified IIIT Guwahati Campus boundary ring */}
            {(() => {
              const c = project(IIITG_CENTER);
              return (
                <g>
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r="62"
                    fill={mapView === "satellite" ? "#22c55e" : "#dcfce7"}
                    fillOpacity={mapView === "satellite" ? "0.18" : "0.45"}
                    stroke={mapView === "satellite" ? "#4ade80" : "#15803d"}
                    strokeWidth="1.5"
                    strokeDasharray="4 4"
                  />
                  <text
                    x={c.x - 55}
                    y={c.y + 74}
                    fontSize="10"
                    fontWeight="700"
                    fill={mapView === "satellite" ? "#bbf7d0" : "#14532d"}
                  >
                    IIIT Guwahati Campus (Bongora)
                  </text>
                </g>
              );
            })()}

            {/* Active Route Polyline (with high-contrast white casing in Satellite view) */}
            {routePath.length >= 2 && (
              <g>
                {mapView === "satellite" && (
                  <polyline
                    points={polylinePts}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="7.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeOpacity="0.88"
                  />
                )}
                <polyline
                  points={polylinePts}
                  fill="none"
                  stroke={mapView === "satellite" ? "#22c55e" : "#15803d"}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            )}

            {/* Operator Mode Markers */}
            {mode === "operator" &&
              locations.map((loc) => {
                const p = project({ lat: loc.latitude, lng: loc.longitude });
                return (
                  <g
                    key={loc.id}
                    transform={`translate(${p.x}, ${p.y})`}
                    className="cursor-pointer"
                    onClick={() => setSelected({ kind: "location", location: loc })}
                  >
                    <rect
                      x="-8"
                      y="-8"
                      width="16"
                      height="16"
                      rx="4"
                      fill={mapView === "satellite" ? "#16a34a" : "#14532d"}
                      stroke="#ffffff"
                      strokeWidth="2.5"
                    />
                    <text
                      x="12"
                      y="3"
                      fontSize="10.5"
                      fontWeight="700"
                      fill={mapView === "satellite" ? "#f8fafc" : "#0f172a"}
                    >
                      {loc.name}
                    </text>
                    {loc.isDemoPin && (
                      <text
                        x="12"
                        y="14"
                        fontSize="9"
                        fill={mapView === "satellite" ? "#cbd5e1" : "#64748b"}
                      >
                        Demo location
                      </text>
                    )}
                  </g>
                );
              })}

            {mode === "operator" &&
              bins.map((b, idx) => {
                const p = project({ lat: b.latitude, lng: b.longitude });
                const fill =
                  b.armState === "needs_check" || b.alertActive || b.currentWeightKg >= b.pickupThresholdKg
                    ? "#ef4444"
                    : b.isStale
                    ? "#f59e0b"
                    : "#22c55e";
                return (
                  <g
                    key={b.id}
                    transform={`translate(${p.x - 14}, ${p.y + (idx % 2 === 0 ? -12 : 12)})`}
                    className="cursor-pointer"
                    onClick={() => setSelected({ kind: "bin", bin: b })}
                  >
                    <circle r="7.5" fill={fill} stroke="#ffffff" strokeWidth="2.5" />
                    <text
                      x="-38"
                      y="3"
                      fontSize="9.5"
                      fontWeight="700"
                      fill={mapView === "satellite" ? "#ffffff" : fill}
                    >
                      {b.code}
                    </text>
                  </g>
                );
              })}

            {mode === "operator" &&
              vehicles.map((v, idx) => {
                const p = project({ lat: v.latitude, lng: v.longitude });
                return (
                  <g
                    key={v.id}
                    transform={`translate(${p.x}, ${p.y})`}
                    className="cursor-pointer"
                    onClick={() => setSelected({ kind: "vehicle", vehicle: v })}
                  >
                    <circle r="9" fill="#2563eb" stroke="#ffffff" strokeWidth="2.5" />
                    <text x="0" y="3" textAnchor="middle" fontSize="9" fontWeight="800" fill="#ffffff">
                      {idx + 1}
                    </text>
                    <rect x="12" y="-10" width="128" height="20" rx="4" fill="#1e3a8a" fillOpacity="0.95" />
                    <text x="17" y="3" fontSize="9.5" fontWeight="600" fill="#ffffff">
                      {v.vehicleCode} · {v.collectorName.split(" ")[0]}
                    </text>
                  </g>
                );
              })}

            {/* Trip Mode Markers */}
            {mode === "trip" && destination && (() => {
              const dp = project({ lat: destination.lat, lng: destination.lng });
              return (
                <g transform={`translate(${dp.x}, ${dp.y})`}>
                  <circle r="10.5" fill="#ef4444" stroke="#ffffff" strokeWidth="3" />
                  <rect
                    x="13"
                    y="-11"
                    width="175"
                    height="20"
                    rx="4"
                    fill={mapView === "satellite" ? "#7f1d1d" : "#fef2f2"}
                    stroke={mapView === "satellite" ? "#fca5a5" : "#fecaca"}
                    strokeWidth="1"
                  />
                  <text
                    x="18"
                    y="3"
                    fontSize="10.5"
                    fontWeight="800"
                    fill={mapView === "satellite" ? "#ffffff" : "#7f1d1d"}
                  >
                    {destination.binCode ? `${destination.binCode} · ` : ""}
                    {destination.name}
                  </text>
                </g>
              );
            })()}

            {mode === "trip" && collectorPosition && (() => {
              const cp = project(collectorPosition);
              return (
                <g transform={`translate(${cp.x}, ${cp.y})`}>
                  <circle r="13" fill="#3b82f6" fillOpacity="0.25" />
                  <circle r="7" fill="#2563eb" stroke="#ffffff" strokeWidth="2.5" />
                  <rect x="11" y="-11" width="168" height="20" rx="4" fill="#1e40af" fillOpacity="0.92" />
                  <text x="16" y="3" fontSize="9.5" fontWeight="700" fill="#ffffff">
                    {collectorLabel}
                  </text>
                </g>
              );
            })()}
          </svg>
        </div>
      )}

      {/* Interactive Selected Marker Details (Operator Mode) */}
      {mode === "operator" && selected && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs flex flex-wrap items-center justify-between gap-3">
          {selected.kind === "bin" && (
            <>
              <div>
                <div className="flex items-center gap-2">
                  <strong className="text-slate-900">
                    {selected.bin.code} — {selected.bin.label}
                  </strong>
                  <StatusBadge status={selected.bin.armState} />
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                    Demo placement
                  </span>
                </div>
                <p className="mt-0.5 text-slate-700">
                  Weight: <strong>{formatKg(selected.bin.currentWeightKg)}</strong> /{" "}
                  {formatKg(selected.bin.pickupThresholdKg)} · Scan: {selected.bin.scanSummary}
                </p>
              </div>
              {selected.bin.activePickup && (
                <Link
                  href={`/requester/pickups/${selected.bin.activePickup.id}`}
                  className="rounded-lg bg-emerald-800 px-3 py-1.5 font-bold text-white hover:bg-emerald-900"
                >
                  Open Active Pickup →
                </Link>
              )}
            </>
          )}
          {selected.kind === "location" && (
            <>
              <div>
                <div className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 text-emerald-800" />
                  <strong className="text-slate-900">{selected.location.name}</strong>
                  {selected.location.isDemoPin && (
                    <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-900">
                      Demo campus pin
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-slate-600">
                  {selected.location.latitude.toFixed(5)}, {selected.location.longitude.toFixed(5)} ·{" "}
                  {selected.location.accessInstructions || selected.location.address}
                </p>
              </div>
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${selected.location.latitude},${selected.location.longitude}&travelmode=driving`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1 font-bold text-sky-900"
              >
                Open in Google Maps <ExternalLink className="h-3 w-3" />
              </a>
            </>
          )}
          {selected.kind === "vehicle" && (
            <div>
              <strong className="text-slate-900">
                {selected.vehicle.vehicleCode} · {selected.vehicle.collectorName}
              </strong>
              <p className="mt-0.5 text-slate-600">
                {selected.vehicle.headingLabel} · Last ping: {formatIST(selected.vehicle.recordedAt)}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Collector
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-red-600" /> Destination / Alert Bin
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-900" /> IIITG Demo Pin
          </span>
        </div>
        <span>IIIT Guwahati, Bongora (26.0812° N, 91.5619° E)</span>
      </div>
    </div>
  );
}
