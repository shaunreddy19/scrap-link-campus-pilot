"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check } from "lucide-react";
import { PublicHeader } from "@/components/PublicHeader";
import { apiFetch, roleHomePath } from "@/lib/api-client";
import type { SessionUser } from "@/lib/contracts";

interface DemoAccount {
  id: string;
  email: string;
  fullName: string;
  role: string;
  department: string | null;
}

const ROLE_DISPLAY: Record<string, { title: string; scope: string }> = {
  requester: { title: "Campus Requester", scope: "Hostels & departments" },
  operator: { title: "Campus Operator", scope: "Operations & dispatch" },
  collector: { title: "Waste Collector", scope: "Mobile pickups & trips" },
  sorting_staff: { title: "Intake & Verification", scope: "MRF intake & batches" },
  buyer: { title: "Buyer / Processor", scope: "Offers & handovers" },
};

const WORKFLOW_STEPS = [
  {
    num: "1",
    title: "Request or detect",
    detail: "Hostels schedule a pickup manually, or a smart bin triggers one automatically at 20 kg.",
  },
  {
    num: "2",
    title: "Collect",
    detail: "An assigned collector navigates to the bin or pickup bay and records the measured weight.",
  },
  {
    num: "3",
    title: "Verify material",
    detail: "Intake staff review the smart-bin scan, confirm a clean batch or separate mixed packaging, and log contamination.",
  },
  {
    num: "4",
    title: "Hand over",
    detail: "Qualified recyclers or bioenergy processors accept the batch and both sides confirm final weight in the digital ledger.",
  },
];

export default function HomePage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [pilotRequested, setPilotRequested] = useState(false);

  useEffect(() => {
    apiFetch<{
      user: SessionUser | null;
      demoMode: boolean;
      demoAccounts: DemoAccount[];
    }>("/api/auth/me").then((res) => {
      if (res.ok && res.data) {
        setDemoMode(res.data.demoMode);
        setDemoAccounts(res.data.demoAccounts);
        setCurrentUser(res.data.user);
      }
      setLoading(false);
    });
  }, []);

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await apiFetch<{ user: SessionUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setSubmitting(false);
    if (!res.ok || !res.data) {
      setError(res.error || "Sign in failed. Check your email and password.");
      return;
    }
    router.push(roleHomePath(res.data.user.role));
    router.refresh();
  }

  async function handleDemoSignIn(demoUserId: string) {
    setError(null);
    setSubmitting(true);
    const res = await apiFetch<{ user: SessionUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ demoUserId }),
    });
    setSubmitting(false);
    if (!res.ok || !res.data) {
      setError(res.error || "Could not sign in with demo account.");
      return;
    }
    router.push(roleHomePath(res.data.user.role));
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-[#F8F7F4] text-stone-900">
      <PublicHeader
        rightAction={
          currentUser ? (
            <button
              type="button"
              onClick={() => router.push(roleHomePath(currentUser.role))}
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800"
            >
              Open Dashboard
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : undefined
        }
      />

      {/* Restrained Hero */}
      <section className="border-b border-stone-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="max-w-3xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-800">
              IIIT Guwahati Campus Pilot · Guwahati, Assam
            </p>
            <h1 className="mt-2.5 text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">
              Waste collection and recovery for campuses and cities.
            </h1>
            <p className="mt-4 text-base leading-relaxed text-stone-600">
              Coordinate manual and smart-bin pickups, verify material quality at intake, match
              batches to qualified recyclers or biogas processors, and maintain an auditable record
              of every handover.
            </p>

            {/* One short operational sequence */}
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
              <a
                href="#for-institutions"
                className="inline-flex items-center gap-2 rounded-md bg-teal-700 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-teal-800"
              >
                Request a pilot
              </a>
              <a
                href="#sign-in"
                className="inline-flex items-center gap-2 rounded-md border border-stone-300 bg-white px-5 py-2.5 text-sm font-medium text-stone-800 transition hover:bg-stone-50"
              >
                Explore demo
                <ArrowRight className="h-4 w-4 text-stone-500" />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <h2 className="text-lg font-semibold text-stone-900">How SCRAP-LINK works</h2>
        <p className="mt-1 text-sm text-stone-600">
          Manual pickup requests and smart-bin triggers follow the same operational workflow.
        </p>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {WORKFLOW_STEPS.map((s) => (
            <div
              key={s.num}
              className="rounded-lg border border-stone-200 bg-white p-5"
            >
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#ECFDF5] text-xs font-semibold text-teal-800 tabular-nums">
                {s.num}
              </span>
              <h3 className="mt-3 text-sm font-semibold text-stone-900">{s.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-stone-600">{s.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* For Institutions */}
      <section id="for-institutions" className="border-y border-stone-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <div className="grid gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <h2 className="text-lg font-semibold text-stone-900">For campuses and institutions</h2>
              <p className="mt-1 text-sm text-stone-600">
                Built for hostels, canteens, sorting facilities, and municipal recovery hubs that
                need auditable records without complex setup.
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
                <h3 className="text-sm font-semibold text-stone-900">Start a campus pilot</h3>
                <p className="mt-1 text-xs leading-relaxed text-stone-600">
                  Test the full IIIT Guwahati campus demo right now using the role accounts below,
                  or register your institution for a guided rollout.
                </p>

                {pilotRequested ? (
                  <div className="mt-4 flex items-start gap-2 rounded-md border border-teal-200 bg-[#ECFDF5] p-3 text-xs text-teal-900">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
                    <span>
                      Pilot interest noted for this demo session. Sign in below to walk through the
                      live operator and collector screens.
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

                <div className="mt-4 border-t border-stone-200 pt-3 text-xs text-stone-600">
                  Planning wet-waste diversion?{" "}
                  <Link href="/roadmap" className="font-medium text-teal-800 underline">
                    Read the Bioenergy Roadmap
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Sign In & Demo Role Access */}
      <section id="sign-in" className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Standard Sign-In */}
          <div className="rounded-lg border border-stone-200 bg-white p-6 lg:col-span-5">
            <h2 className="text-base font-semibold text-stone-900">Sign in to SCRAP-LINK</h2>
            <p className="mt-1 text-xs text-stone-600">
              Permissions are enforced server-side from your campus membership.
            </p>

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900"
              >
                {error}
              </div>
            )}

            <form onSubmit={handlePasswordLogin} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="email" className="block text-xs font-medium text-stone-700">
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ops.admin@git-guwahati.edu.in"
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400"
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
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {submitting ? "Signing in…" : "Sign In"}
              </button>
            </form>
          </div>

          {/* Demo Role Shortcuts */}
          <div className="rounded-lg border border-stone-200 bg-white p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-stone-900">Explore demo accounts</h2>
                <p className="mt-0.5 text-xs text-stone-600">
                  {demoMode
                    ? "Select a role to open its workspace. Password for manual sign-in: scraplink2026"
                    : "Demo shortcuts are disabled in this environment."}
                </p>
              </div>
              {demoMode && (
                <span className="rounded-md border border-orange-200 bg-[#FFF7ED] px-2 py-0.5 text-[11px] font-medium text-[#9A3412]">
                  Demo environment
                </span>
              )}
            </div>

            {loading ? (
              <p className="mt-4 text-xs text-stone-500">Loading demo accounts…</p>
            ) : !demoMode ? (
              <p className="mt-4 text-xs text-stone-600">Use your institutional account on the left.</p>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-lg border border-stone-200">
                <table className="min-w-full divide-y divide-stone-200 text-left text-xs">
                  <thead className="bg-[#F8F7F4] font-semibold text-stone-700">
                    <tr>
                      <th className="px-3.5 py-2.5">Role</th>
                      <th className="px-3.5 py-2.5">Account</th>
                      <th className="px-3.5 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200 bg-white">
                    {demoAccounts.map((acc) => {
                      const info = ROLE_DISPLAY[acc.role] ?? { title: acc.role, scope: "" };
                      return (
                        <tr key={acc.id} className="hover:bg-[#F8F7F4]/70">
                          <td className="px-3.5 py-2.5">
                            <span className="font-semibold text-stone-900">{info.title}</span>
                            <div className="text-[11px] text-stone-500">{info.scope}</div>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <span className="font-medium text-stone-900">{acc.fullName}</span>
                            <div className="text-[11px] text-stone-500">
                              {acc.department || acc.email}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleDemoSignIn(acc.id)}
                              className="rounded-md border border-teal-700 bg-white px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-[#ECFDF5] disabled:opacity-50"
                            >
                              Open
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      <footer className="border-t border-stone-200 bg-white py-6 text-center text-xs text-stone-500">
        SCRAP-LINK Campus &amp; Municipal Waste Recovery Operations · Units in INR, kg, and IST
      </footer>
    </div>
  );
}
