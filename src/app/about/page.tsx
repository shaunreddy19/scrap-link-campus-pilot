import React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { PublicHeader } from "@/components/PublicHeader";

const WORKFLOW_STEPS = [
  {
    num: "1",
    title: "Request or detect a pickup",
    detail:
      "Residents schedule a pickup from their collection calendar, or a campus smart bin automatically triggers a job at its weight threshold.",
  },
  {
    num: "2",
    title: "Collect the waste",
    detail:
      "Assigned collectors follow tracked campus routes, record measured collection weights, and keep residents and operators updated.",
  },
  {
    num: "3",
    title: "Verify the material",
    detail:
      "Authorised intake staff review smart-bin scans, confirm single-stream batches or separate mixed materials, and log contamination.",
  },
  {
    num: "4",
    title: "Confirm delivery to a recovery partner",
    detail:
      "Qualified recyclers, refurbishers, or biogas processors accept eligible batches and both sides confirm final weight at handover.",
  },
];

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-[#F8F7F4] text-stone-900">
      <PublicHeader
        rightAction={
          <Link
            href="/signin"
            className="inline-flex items-center gap-1 rounded-md border border-teal-700 bg-white px-2.5 py-1.5 text-xs font-medium text-teal-800 hover:bg-[#ECFDF5] sm:text-sm"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Sign In
          </Link>
        }
      />

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-10 sm:px-6">
        {/* Introduction */}
        <section className="rounded-lg border border-stone-200 bg-white p-6 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-800">
            SCRAP-LINK Overview
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">
            About SCRAP-LINK
          </h1>
          <p className="mt-4 max-w-3xl text-sm leading-relaxed text-stone-700 sm:text-base">
            SCRAP-LINK helps campuses, communities, and waste-management operators coordinate
            pickups, track collection vehicles and smart bins, and send recovered materials to
            suitable recyclers, refurbishers, or biogas processors. Each batch can be traced from
            collection through verification and confirmed handover.
          </p>

          {/* Four-Step Workflow */}
          <div className="mt-7">
            <h2 className="text-sm font-semibold text-stone-900">How the workflow operates</h2>
            <p className="mt-1 text-xs text-stone-600">
              Request or detect a pickup → Collect the waste → Verify the material → Confirm delivery to a recovery partner.
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {WORKFLOW_STEPS.map((step) => (
                <div
                  key={step.num}
                  className="rounded-md border border-stone-200 bg-[#F8F7F4] p-4"
                >
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#ECFDF5] text-xs font-semibold text-teal-800 tabular-nums">
                    {step.num}
                  </span>
                  <h3 className="mt-2.5 text-sm font-semibold text-stone-900">{step.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-stone-600">{step.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* IIIT Guwahati Campus Demo & Bioenergy Roadmap */}
        <section className="rounded-lg border border-stone-200 bg-white p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-stone-900">
              IIIT Guwahati Campus Demo
            </h2>
            <span className="rounded-md border border-orange-200 bg-[#FFF7ED] px-2.5 py-0.5 text-[11px] font-medium text-[#9A3412]">
              Pilot Demo · Simulated Telemetry
            </span>
          </div>
          <p className="mt-2.5 text-sm leading-relaxed text-stone-600">
            The current pilot demonstrates doorstep collection calendars, smart-bin weight and scan
            triggers, simulated GPS vehicle tracking around IIIT Guwahati (Bongora, Assam),
            AI-assisted intake verification, and dual-confirmed handovers. Smart-bin readings,
            vehicle routes, demo credits, and pilot targets (&lt; 5% contamination for AI-assisted
            batches; 20–25% fewer unnecessary trips against a fixed-route baseline) are clearly
            labelled as simulated or planned targets until live field hardware and payout providers
            are connected.
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Link
              href="/roadmap"
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
            >
              View Bioenergy Roadmap (Planned Integration)
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/about-us"
              className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50"
            >
              Meet the Team
            </Link>
            <Link
              href="/signin"
              className="inline-flex items-center gap-1.5 rounded-md border border-teal-700 bg-white px-4 py-2 text-sm font-medium text-teal-800 hover:bg-[#ECFDF5]"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Sign In
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
