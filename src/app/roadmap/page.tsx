"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, ClipboardCheck, Flame, Split, Truck } from "lucide-react";
import { PublicHeader } from "@/components/PublicHeader";

const FLOW_STEPS = [
  {
    step: "01",
    title: "Hostel Mess Source Separation",
    desc: "Hostel A mess separates wet food scraps from wrappers and cutlery into Smart Bin SB-ORG-01.",
  },
  {
    step: "02",
    title: "Stable 20 kg Smart-Bin Trigger",
    desc: "Load cell confirms stable 20 kg net weight and dispatches the route collector automatically.",
  },
  {
    step: "03",
    title: "Collector Start Trip & Weighing",
    desc: "Collector navigates to Hostel A, collects the load, and records the measured 20 kg pickup.",
  },
  {
    step: "04",
    title: "MRF Inspection & Contamination Check",
    desc: "Intake staff remove 1 kg of stray packaging, create a 19 kg Organics batch, and log measured contamination.",
  },
  {
    step: "05",
    title: "Bioenergy Processor Matching",
    desc: "Batches meeting the CBG processor's contamination limit qualify for offers; excess contamination triggers re-sorting or alternate routing.",
  },
  {
    step: "06",
    title: "Dual-Confirmed Handover & Impact",
    desc: "Only after both campus operator and CBG processor confirm handover does verified organic diversion update on the KPI dashboard.",
  },
];

export default function BioenergyRoadmapPage() {
  return (
    <div className="min-h-screen bg-[#F8F7F4] text-stone-900">
      <PublicHeader />

      {/* Restrained Hero */}
      <section className="border-b border-stone-200 bg-white px-4 py-12 sm:px-6 sm:py-16">
        <div className="mx-auto max-w-6xl">
          <div className="max-w-3xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-800">
              Bioenergy Roadmap · IIIT Guwahati Campus Pilot
            </p>

            <h1 className="mt-2.5 text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">
              Beyond Sorting: From Food Waste to Bioenergy
            </h1>

            <p className="mt-4 text-base leading-relaxed text-stone-600">
              SCRAP-LINK helps campuses, businesses, and food-delivery hubs separate wet food waste
              from packaging and send each material to the right processor. Every batch carries a
              digital record of its source, weight, quality, and handover.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a
                href="#organic-batch-flow"
                className="inline-flex items-center gap-2 rounded-md bg-teal-700 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-teal-800"
              >
                See how an organic batch moves
                <ArrowRight className="h-4 w-4" />
              </a>
              <Link
                href="/operator?tab=organics"
                className="inline-flex items-center gap-2 rounded-md border border-stone-300 bg-white px-5 py-2.5 text-sm font-medium text-stone-800 hover:bg-stone-50"
              >
                Open Operator Organics Demo
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Three Core Cards */}
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="grid gap-4 md:grid-cols-3">
          <article className="rounded-lg border border-stone-200 bg-white p-6">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#ECFDF5] text-teal-800">
              <Split className="h-4 w-4" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-stone-900">
              Separate Food From Packaging
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              Leftover food often arrives mixed with wrappers, containers, and cutlery. Separating
              these materials at the source makes food waste easier to process and keeps packaging
              cleaner for recycling.
            </p>
          </article>

          <article className="rounded-lg border border-stone-200 bg-white p-6">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#FFF7ED] text-[#C2410C]">
              <ClipboardCheck className="h-4 w-4" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-stone-900">
              Check Quality Before Dispatch
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              Use AI-assisted inspection to flag visible contamination. Staff verify the batch and
              record the measured contamination. Our pilot target is below 5% contamination for
              AI-assisted batches, with acceptance based on each processor&rsquo;s own requirements.
            </p>
          </article>

          <article className="rounded-lg border border-stone-200 bg-white p-6">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#ECFDF5] text-teal-800">
              <Truck className="h-4 w-4" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-stone-900">
              Send Each Stream to the Right Processor
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              Route recyclable plastics to recyclers, suitable electronics to refurbishers or
              authorised recyclers, and accepted food-waste batches to biogas processors. The batch
              record shows where the material went and who received it.
            </p>
          </article>
        </div>
      </section>

      {/* Three-Phase Roadmap */}
      <section className="border-y border-stone-200 bg-white px-4 py-12 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-lg font-semibold text-stone-900">
            Three-Phase Bioenergy &amp; Recovery Roadmap
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            Vendor-neutral rollout distinguishing active pilot workflows from planned integrations
            and future readiness.
          </p>

          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <div className="flex flex-col justify-between rounded-lg border-2 border-teal-700 bg-[#ECFDF5]/50 p-5">
              <div>
                <span className="inline-block rounded-md bg-teal-700 px-2 py-0.5 text-[11px] font-medium text-white">
                  Active Pilot
                </span>
                <h3 className="mt-3 text-sm font-semibold text-stone-900">
                  2026–2027 | Campus Collection and Dry-Waste Recovery
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-stone-700">
                  Pilot smart bins, GPS-tracked pickups, and AI-assisted sorting at campuses. Start
                  with PET and electronics. Measure unnecessary trips against a comparable baseline,
                  with a pilot target of 20–25% fewer unnecessary trips. Report actual fuel use and
                  emissions separately.
                </p>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-orange-200 bg-[#FFF7ED]/70 p-5">
              <div>
                <span className="inline-block rounded-md border border-orange-300 bg-white px-2 py-0.5 text-[11px] font-medium text-[#9A3412]">
                  Planned Integration
                </span>
                <h3 className="mt-3 text-sm font-semibold text-stone-900">
                  2027–2028 | Food-Waste Collection and Biogas
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-stone-700">
                  Expand to hostel messes, canteens, and selected commercial or quick-commerce hubs.
                  Match source-separated food waste to suitable CBG processors within the GOBARdhan
                  ecosystem. Track accepted weight, rejected loads, and confirmed handovers.
                </p>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-stone-200 bg-[#F8F7F4] p-5">
              <div>
                <span className="inline-block rounded-md border border-stone-300 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-700">
                  Future Readiness
                </span>
                <h3 className="mt-3 text-sm font-semibold text-stone-900">
                  2028 Onward | Readiness for Modular Waste-to-Power
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-stone-700">
                  Make processor requirements configurable so the same collection and batch workflow
                  can support emerging systems that may convert suitable wet organics into on-site
                  electricity and capture CO₂. Subject to feedstock testing and pilot results.
                </p>
              </div>
            </div>
          </div>

          {/* Why wet waste takes a different route */}
          <div className="mt-6 rounded-lg border border-stone-200 bg-[#F8F7F4] p-5">
            <div className="flex items-start gap-3">
              <Flame className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" />
              <div>
                <h3 className="text-sm font-semibold text-stone-900">
                  Why wet waste takes a different route
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-stone-700">
                  Under India&rsquo;s <strong>SAMARTH</strong> (National Mission on Use of Biomass
                  in Thermal Power Plants, Ministry of Power), agro-residue pellets for co-firing
                  require low moisture (typically &le; 14% moisture) and cannot use wet kitchen
                  waste. Source-separated wet food scraps instead suit anaerobic digestion under the{" "}
                  <strong>GOBARdhan</strong> (Department of Drinking Water &amp; Sanitation,
                  Ministry of Jal Shakti) ecosystem for biogas and CBG recovery.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-4 text-xs font-medium text-teal-800">
                  <a href="https://samarth.powermin.gov.in/" target="_blank" rel="noreferrer" className="underline">
                    SAMARTH Reference ↗
                  </a>
                  <a href="https://gobardhan.co.in/" target="_blank" rel="noreferrer" className="underline">
                    GOBARdhan Reference ↗
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Organic Batch Flow */}
      <section id="organic-batch-flow" className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">
              How an Organic Batch Moves Through SCRAP-LINK
            </h2>
            <p className="mt-1 text-sm text-stone-600">
              Connected IIIT Guwahati campus demo using simulated CBG processor and mess bin data.
            </p>
          </div>
          <Link
            href="/operator?tab=organics"
            className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
          >
            <CheckCircle2 className="h-4 w-4" />
            Open Operator Organics Demo
          </Link>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FLOW_STEPS.map((s) => (
            <div key={s.step} className="rounded-lg border border-stone-200 bg-white p-5">
              <span className="font-mono text-xs font-semibold text-teal-800 tabular-nums">
                STEP {s.step}
              </span>
              <h3 className="mt-2 text-sm font-semibold text-stone-900">{s.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-stone-600">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
