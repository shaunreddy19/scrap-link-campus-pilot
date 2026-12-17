"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { PublicHeader } from "@/components/PublicHeader";

const WORKFLOW_STEPS = [
  {
    num: "1",
    title: "Request or detect",
    detail:
      "Residents schedule a scrap or e-waste pickup from the calendar, or a smart bin triggers an automatic pickup at 20 kg.",
  },
  {
    num: "2",
    title: "Collect",
    detail:
      "An assigned collector navigates via Google Maps to the bin or residence and records the measured weight.",
  },
  {
    num: "3",
    title: "Verify material",
    detail:
      "Authorised intake staff review the smart-bin scan, confirm a clean batch or separate mixed packaging, and log contamination.",
  },
  {
    num: "4",
    title: "Hand over",
    detail:
      "Qualified recyclers or bioenergy processors accept the batch and both sides confirm final weight in the digital ledger.",
  },
];

const ROADMAP_SUMMARY = [
  {
    period: "2026–2027",
    title: "Campus Collection & Dry-Waste Recovery",
    detail:
      "Smart bins, GPS-tracked pickups, resident calendar & skip workflow, and AI-assisted sorting for PET, cardboard, and electronics.",
  },
  {
    period: "2027–2028",
    title: "Food-Waste Collection & Biogas (GOBARdhan)",
    detail:
      "Source-separated wet food waste routed exclusively to CBG & bioenergy processors with quality checks and confirmed handovers.",
  },
  {
    period: "2028 Onward",
    title: "Readiness for Modular Waste-to-Power",
    detail:
      "Configurable feedstock criteria to support emerging wet-organic conversion systems, subject to feedstock testing and pilot results.",
  },
];

export default function AboutPage() {
  const [pilotRequested, setPilotRequested] = useState(false);

  return (
    <div className="min-h-screen bg-[#F8F7F4] text-stone-900">
      <PublicHeader />

      {/* Hero */}
      <section className="border-b border-stone-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="max-w-3xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-800">
              About SCRAP-LINK · IIIT Guwahati Campus Pilot
            </p>
            <h1 className="mt-2.5 text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">
              Waste collection and recovery for campuses and cities.
            </h1>
            <p className="mt-4 text-base leading-relaxed text-stone-600">
              SCRAP-LINK coordinates doorstep collection schedules, smart-bin alerts, vehicle
              tracking, AI-assisted segregation, and verified recycler or bioenergy handovers with
              an auditable digital record at every step.
            </p>

            <div className="mt-6 inline-flex flex-wrap items-center gap-2 rounded-lg border border-stone-200 bg-[#F8F7F4] px-3.5 py-2.5 text-xs font-medium text-stone-800">
              <span>Request or detect</span>
              <span className="text-stone-400" aria-hidden="true">→</span>
              <span>Collect</span>
              <span className="text-stone-400" aria-hidden="true">→</span>
              <span>Verify material</span>
              <span className="text-stone-400" aria-hidden="true">→</span>
              <span className="font-semibold text-teal-800">Hand over</span>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                href="/"
                className="inline-flex items-center gap-2 rounded-md bg-teal-700 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-teal-800"
              >
                Open Service Dashboard
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/roadmap"
                className="inline-flex items-center gap-2 rounded-md border border-stone-300 bg-white px-5 py-2.5 text-sm font-medium text-stone-800 transition hover:bg-stone-50"
              >
                Read Bioenergy Roadmap
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <h2 className="text-lg font-semibold text-stone-900">How SCRAP-LINK works</h2>
        <p className="mt-1 text-sm text-stone-600">
          Resident bookings, scheduled doorstep collections, and smart-bin triggers all run on the same operational workflow.
        </p>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {WORKFLOW_STEPS.map((s) => (
            <div key={s.num} className="rounded-lg border border-stone-200 bg-white p-5">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#ECFDF5] text-xs font-semibold text-teal-800 tabular-nums">
                {s.num}
              </span>
              <h3 className="mt-3 text-sm font-semibold text-stone-900">{s.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-stone-600">{s.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pilot Stats & Targets */}
      <section className="border-y border-stone-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <div className="grid gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <h2 className="text-lg font-semibold text-stone-900">Pilot metrics &amp; verification standards</h2>
              <p className="mt-1 text-sm text-stone-600">
                Pilot targets and simulated data are clearly separated from verified measurements in the Impact dashboard.
              </p>

              <div className="mt-5 overflow-x-auto rounded-lg border border-stone-200">
                <table className="min-w-full divide-y divide-stone-200 text-left text-xs">
                  <thead className="bg-[#F8F7F4] font-semibold text-stone-700">
                    <tr>
                      <th className="px-4 py-2.5">Operational metric</th>
                      <th className="px-4 py-2.5">Pilot target</th>
                      <th className="px-4 py-2.5">Verification basis</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200 bg-white text-stone-700">
                    <tr>
                      <td className="px-4 py-3 font-medium text-stone-900">AI-assisted batch purity</td>
                      <td className="px-4 py-3 tabular-nums">&lt; 5% contamination</td>
                      <td className="px-4 py-3">Measured inspection weight vs contaminant weight</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-medium text-stone-900">Unnecessary collection trips</td>
                      <td className="px-4 py-3 tabular-nums">20–25% reduction</td>
                      <td className="px-4 py-3">Compared against saved fixed-route baseline</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-medium text-stone-900">Verified material diversion</td>
                      <td className="px-4 py-3">Audited per batch</td>
                      <td className="px-4 py-3">Counted only on dual-confirmed processor handover</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-lg border border-stone-200 bg-[#F8F7F4] p-5">
                <h3 className="text-sm font-semibold text-stone-900">Start a campus or municipal pilot</h3>
                <p className="mt-1 text-xs leading-relaxed text-stone-600">
                  Explore the working Service Dashboard right now with demo phone login, or note your institution for a guided rollout.
                </p>

                {pilotRequested ? (
                  <div className="mt-4 flex items-start gap-2 rounded-md border border-teal-200 bg-[#ECFDF5] p-3 text-xs text-teal-900">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
                    <span>
                      Pilot interest noted for this demo session. Open the Service Dashboard to test the live resident, collector, and operator screens.
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPilotRequested(true)}
                    className="mt-4 w-full rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
                  >
                    Request a pilot walkthrough
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Future Roadmap Summary */}
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Future roadmap &amp; bioenergy</h2>
            <p className="mt-1 text-sm text-stone-600">
              Expanding from campus dry-waste recovery to source-separated food waste and bioenergy processing.
            </p>
          </div>
          <Link
            href="/roadmap"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-800 hover:underline"
          >
            Full Bioenergy Roadmap
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {ROADMAP_SUMMARY.map((phase) => (
            <div key={phase.period} className="rounded-lg border border-stone-200 bg-white p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-teal-800 tabular-nums">
                {phase.period}
              </p>
              <h3 className="mt-1.5 text-sm font-semibold text-stone-900">{phase.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-stone-600">{phase.detail}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-stone-200 bg-white py-6 text-center text-xs text-stone-500">
        SCRAP-LINK Campus &amp; Municipal Waste Recovery Operations · Units in INR, kg, and IST
      </footer>
    </div>
  );
}
