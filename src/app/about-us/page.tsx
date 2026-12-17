import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PublicHeader } from "@/components/PublicHeader";

const TEAM_MEMBERS = [
  {
    name: "Sahil Kumar Tripathy",
    role: "Strategy, Research & Hardware Development",
    institution: "IIIT Guwahati",
  },
  {
    name: "Aravind Gupta",
    role: "Prototype & Hardware Development",
    institution: "KIIT, Bhubaneswar",
  },
  {
    name: "Shaun Katakam",
    role: "Technology & Software Development",
    institution: "MIT, Bangalore",
  },
];

export default function AboutUsPage() {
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

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <section className="rounded-lg border border-stone-200 bg-white p-6 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-800">
            About Us
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">
            Meet the SCRAP-LINK Team
          </h1>
          <p className="mt-2 text-sm text-stone-600">
            Building practical waste collection, smart-bin automation, and verified material recovery for campuses and cities.
          </p>

          {/* Three members in one row on desktop, stacked on mobile */}
          <div className="mt-7 grid grid-cols-1 gap-4 md:grid-cols-3">
            {TEAM_MEMBERS.map((member) => (
              <div
                key={member.name}
                className="rounded-lg border border-stone-200 bg-[#F8F7F4] p-5"
              >
                <h2 className="text-base font-semibold text-stone-900">{member.name}</h2>
                <p className="mt-1.5 text-sm font-medium text-teal-800">{member.role}</p>
                <p className="mt-2 text-xs text-stone-600">{member.institution}</p>
              </div>
            ))}
          </div>

          <div className="mt-8 border-t border-stone-200 pt-5">
            <Link
              href="/signin"
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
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
