"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronDown, ChevronUp, Phone } from "lucide-react";
import { PublicHeader } from "@/components/PublicHeader";
import { ScrapLinkLogo } from "@/components/ScrapLinkLogo";
import { apiFetch, canUserAccessPath, roleHomePath } from "@/lib/api-client";
import type { SessionUser } from "@/lib/contracts";

interface DemoAccount {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: string;
  department: string | null;
}

const ROLE_LABELS: Record<string, string> = {
  requester: "Resident",
  operator: "Campus Operator",
  collector: "Collector",
  sorting_staff: "Intake Staff",
  buyer: "Buyer / Processor",
};

export default function SignInPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F8F7F4] p-4">
          <div className="rounded-lg border border-stone-200 bg-white px-5 py-4 text-sm text-stone-600">
            Loading Sign In…
          </div>
        </div>
      }
    >
      <SignInContent />
    </Suspense>
  );
}

function SignInContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = searchParams.get("next");

  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpMeta, setOtpMeta] = useState<{
    demoOtp: string;
    accountName: string;
    role: string;
    maskedPhone: string;
    notice: string;
  } | null>(null);

  const [demoMode, setDemoMode] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [showDemoPhones, setShowDemoPhones] = useState(false);
  const [showPasswordLogin, setShowPasswordLogin] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function redirectAfterAuth(user: SessionUser) {
    if (canUserAccessPath(user, nextParam)) {
      router.replace(nextParam!);
    } else {
      router.replace(roleHomePath(user.role, user.aiSegregationAccess));
    }
    router.refresh();
  }

  useEffect(() => {
    apiFetch<{
      user: SessionUser | null;
      demoMode: boolean;
      demoAccounts: DemoAccount[];
    }>("/api/auth/me").then((res) => {
      if (res.ok && res.data) {
        if (res.data.user) {
          redirectAfterAuth(res.data.user);
          return;
        }
        setDemoMode(res.data.demoMode);
        setDemoAccounts(res.data.demoAccounts);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleContinuePhone(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const res = await apiFetch<{
      demoOtp: string;
      accountName: string;
      role: string;
      maskedPhone: string;
      notice: string;
    }>("/api/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ phone: phone.trim() }),
    });
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error || "Could not verify that phone number.");
      return;
    }
    setOtpMeta(res.data);
    setOtp("");
    setStep("otp");
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const res = await apiFetch<{ user: SessionUser }>("/api/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ phone: phone.trim(), otp: otp.trim() }),
    });
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error || "Invalid OTP code.");
      return;
    }
    redirectAfterAuth(res.data.user);
  }

  async function handlePasswordSignIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const res = await apiFetch<{ user: SessionUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: email.trim(), password }),
    });
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error || "Invalid email or password.");
      return;
    }
    redirectAfterAuth(res.data.user);
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F8F7F4] text-stone-900">
      <PublicHeader />
      <main className="flex flex-1 flex-col items-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-md rounded-lg border border-stone-200 bg-white p-7 shadow-sm">
        {/* Logo */}
        <div className="flex flex-col items-center text-center">
          <ScrapLinkLogo size={40} />
          <p className="mt-3 text-sm text-stone-600">
            {step === "phone"
              ? "Sign in with your phone number to open your workspace."
              : `Enter the verification code sent to ${otpMeta?.maskedPhone || phone}`}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-900"
          >
            {error}
          </div>
        )}

        {!showPasswordLogin ? (
          step === "phone" ? (
            <form onSubmit={handleContinuePhone} className="mt-6 space-y-4">
              <div>
                <label htmlFor="phone-input" className="block text-xs font-semibold text-stone-700">
                  Phone Number
                </label>
                <input
                  id="phone-input"
                  type="tel"
                  required
                  autoFocus
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91-98640-11001"
                  className="mt-1.5 w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 tabular-nums placeholder:text-stone-400"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-md bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-60"
              >
                {busy ? "Checking…" : "Continue"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
              {otpMeta && (
                <div className="rounded-md border border-orange-200 bg-[#FFF7ED] px-3.5 py-2.5 text-xs text-orange-950">
                  <p className="font-semibold">
                    Demo OTP for {otpMeta.accountName} ({ROLE_LABELS[otpMeta.role] ?? otpMeta.role}):{" "}
                    <span className="font-mono text-sm">{otpMeta.demoOtp}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-orange-800">{otpMeta.notice}</p>
                </div>
              )}

              <div>
                <label htmlFor="otp-input" className="block text-xs font-semibold text-stone-700">
                  Verification Code (OTP)
                </label>
                <input
                  id="otp-input"
                  type="text"
                  inputMode="numeric"
                  required
                  autoFocus
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="Enter 6-digit OTP"
                  className="mt-1.5 w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 font-mono text-sm tracking-widest text-stone-900 placeholder:tracking-normal placeholder:font-sans placeholder:text-stone-400"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-md bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-60"
              >
                {busy ? "Verifying…" : "Verify & Sign In"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep("phone");
                  setOtp("");
                  setOtpMeta(null);
                  setError(null);
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 text-xs font-medium text-stone-600 hover:text-stone-900"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Change phone number
              </button>
            </form>
          )
        ) : (
          <form onSubmit={handlePasswordSignIn} className="mt-6 space-y-3.5">
            <div>
              <label htmlFor="email-input" className="block text-xs font-semibold text-stone-700">
                Email Address
              </label>
              <input
                id="email-input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ops.admin@git-guwahati.edu.in"
                className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="password-input" className="block text-xs font-semibold text-stone-700">
                Password
              </label>
              <input
                id="password-input"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3.5 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-md bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {busy ? "Signing in…" : "Sign In"}
            </button>
          </form>
        )}

        {/* Secondary options */}
        <div className="mt-6 border-t border-stone-200 pt-4 text-center">
          <button
            type="button"
            onClick={() => {
              setShowPasswordLogin((v) => !v);
              setError(null);
            }}
            className="text-xs font-medium text-teal-800 hover:underline"
          >
            {showPasswordLogin ? "Sign in with phone number & OTP" : "Use email & password instead"}
          </button>
        </div>

        {/* Demo Mode Phone Directory (always accessible & smoothly scrollable) */}
        {demoMode && !showPasswordLogin && (
          <div className="mt-4 rounded-md border border-stone-200 bg-[#F8F7F4] p-3">
            <button
              type="button"
              onClick={() => setShowDemoPhones((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-semibold text-stone-700"
            >
              <span>Demo phone numbers (OTP: 123456)</span>
              {showDemoPhones ? (
                <ChevronUp className="h-4 w-4 text-stone-500" />
              ) : (
                <ChevronDown className="h-4 w-4 text-stone-500" />
              )}
            </button>

            {showDemoPhones && (
              <div className="mt-2.5 max-h-60 space-y-1.5 overflow-y-auto pr-1">
                {demoAccounts
                  .filter((a) => a.phone)
                  .map((acc) => {
                    const selected = phone.trim() === (acc.phone || "").trim();
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => {
                          setPhone(acc.phone || "");
                          setStep("phone");
                          setOtp("");
                          setOtpMeta(null);
                          setError(null);
                          setShowDemoPhones(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-left text-xs transition ${
                          selected
                            ? "border-teal-700 bg-[#ECFDF5] ring-1 ring-teal-700"
                            : "border-stone-200 bg-white hover:border-teal-600 hover:bg-[#ECFDF5]"
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-stone-900">
                            {ROLE_LABELS[acc.role] ?? acc.role}
                          </span>
                          <span className="ml-1.5 text-stone-600">· {acc.fullName}</span>
                          {acc.department && (
                            <div className="truncate text-[10px] text-stone-500">
                              {acc.department}
                            </div>
                          )}
                        </div>
                        <span className="ml-2 inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-teal-800">
                          <Phone className="h-3 w-3" />
                          {acc.phone}
                        </span>
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
        )}
        </div>
      </main>
    </div>
  );
}
