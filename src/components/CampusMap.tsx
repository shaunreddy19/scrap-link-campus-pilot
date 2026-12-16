"use client";

import React from "react";
import type { CampusLocationDTO, SmartBinDTO, VehicleLocationDTO } from "@/lib/contracts";
import { formatIST } from "@/lib/contracts";
import { SimulatedBadge } from "./StatusBadge";

interface Waypoint {
  step: number;
  label: string;
  latitude: number;
  longitude: number;
}

/**
 * Interactive SVG Campus Map for GIT Guwahati.
 * Works completely without Google Maps API keys while plotting real lat/lng coordinates
 * for campus buildings, smart bins, simulated route waypoints, and live e-cart vehicles.
 */
export function CampusMap({
  locations,
  bins,
  vehicles,
  route,
}: {
  locations: CampusLocationDTO[];
  bins: SmartBinDTO[];
  vehicles: VehicleLocationDTO[];
  route: Waypoint[];
}) {
  // Bounding box around GIT Guwahati campus coordinates
  const minLat = 26.1862;
  const maxLat = 26.1914;
  const minLng = 91.6894;
  const maxLng = 91.6948;

  const width = 640;
  const height = 340;

  function project(lat: number, lng: number) {
    const x = ((lng - minLng) / (maxLng - minLng)) * (width - 80) + 40;
    const y = (1 - (lat - minLat) / (maxLat - minLat)) * (height - 70) + 35;
    return {
      x: Math.max(24, Math.min(width - 24, x)),
      y: Math.max(24, Math.min(height - 24, y)),
    };
  }

  const routePoints = route
    .map((wp) => {
      const p = project(wp.latitude, wp.longitude);
      return `${p.x},${p.y}`;
    })
    .join(" ");

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            GIT Guwahati Campus Operations Map
          </h3>
          <p className="text-xs text-slate-600">
            Live collector GPS positions, simulated loop route, and smart bin fill status
          </p>
        </div>
        <SimulatedBadge label="Simulated Campus Route & Telemetry" />
      </div>

      <div className="overflow-x-auto rounded-lg border border-emerald-900/15 bg-emerald-50/40">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full min-w-[480px]"
          role="img"
          aria-label="Simulated Guwahati campus map showing hostels, canteen, MRF, smart bins, and waste collector vehicles"
        >
          {/* Subtle campus grid */}
          <defs>
            <pattern id="campusGrid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path
                d="M 40 0 L 0 0 0 40"
                fill="none"
                stroke="#cbd5e1"
                strokeWidth="0.6"
                strokeDasharray="2 2"
              />
            </pattern>
          </defs>
          <rect width={width} height={height} fill="url(#campusGrid)" />

          {/* Simulated campus road loop */}
          {route.length > 1 && (
            <polyline
              points={routePoints}
              fill="none"
              stroke="#15803d"
              strokeWidth="3"
              strokeDasharray="6 5"
              strokeOpacity="0.65"
            />
          )}

          {/* Campus Locations */}
          {locations.map((loc) => {
            const p = project(loc.latitude, loc.longitude);
            const locBins = bins.filter((b) => b.locationId === loc.id);
            const hasAlert = locBins.some((b) => b.alertActive);
            const hasStale = locBins.some((b) => b.isStale);
            return (
              <g key={loc.id} transform={`translate(${p.x}, ${p.y})`}>
                <rect
                  x="-10"
                  y="-10"
                  width="20"
                  height="20"
                  rx="4"
                  fill={hasAlert ? "#dc2626" : hasStale ? "#d97706" : "#14532d"}
                  stroke="#ffffff"
                  strokeWidth="2"
                />
                <text
                  x="14"
                  y="4"
                  fontSize="11"
                  fontWeight="700"
                  fill="#0f172a"
                >
                  {loc.name}
                </text>
                {locBins.length > 0 && (
                  <text x="14" y="17" fontSize="10" fill={hasAlert ? "#b91c1c" : "#475569"}>
                    {locBins.map((b) => `${b.code}: ${b.currentFillPct}%`).join(" · ")}
                  </text>
                )}
              </g>
            );
          })}

          {/* Collector Vehicles */}
          {vehicles.map((v, idx) => {
            const p = project(v.latitude, v.longitude);
            const offsetY = idx === 0 ? -18 : 20;
            return (
              <g key={v.id} transform={`translate(${p.x}, ${p.y + offsetY})`}>
                <circle r="9" fill="#0369a1" stroke="#ffffff" strokeWidth="2.5" />
                <text x="0" y="3.5" textAnchor="middle" fontSize="9" fontWeight="800" fill="#ffffff">
                  {idx + 1}
                </text>
                <rect
                  x="12"
                  y="-11"
                  width="138"
                  height="22"
                  rx="4"
                  fill="#0c4a6e"
                  fillOpacity="0.92"
                />
                <text x="18" y="3" fontSize="10" fontWeight="600" fill="#ffffff">
                  {v.vehicleCode} · {v.collectorName.split(" ")[0]}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Legend + Last Seen */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-emerald-900" /> Campus Location
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-red-600" /> High-Fill Bin (≥ 80%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-amber-600" /> Stale Bin Sensor
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-sky-700" /> Collector E-Cart
          </span>
        </div>
        {vehicles[0] && (
          <span className="text-slate-500">
            Latest GPS ping: {formatIST(vehicles[0].recordedAt)}
          </span>
        )}
      </div>
    </div>
  );
}
