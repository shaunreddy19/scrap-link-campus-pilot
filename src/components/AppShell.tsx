"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  Coins,
  Cpu,
  History,
  LayoutDashboard,
  Leaf,
  LogOut,
  MapPin,
  Navigation,
  Package,
  Plus,
  Receipt,
  Settings,
  ShieldAlert,
  Store,
  Truck,
  User,
} from "lucide-react";
import type { Role, SessionUser } from "@/lib/contracts";
import { apiFetch, roleHomePath } from "@/lib/api-client";
import { ScrapLinkLogo } from "./ScrapLinkLogo";

interface NavItem {
  label: string;
  shortLabel?: string;
  href: string;
  matchPath: string;
  matchParam?: { key: string; value: string; defaultMatch?: boolean };
  icon: React.ReactNode;
}

const ROLE_NAV: Record<Role, NavItem[]> = {
  operator: [
    {
      label: "Overview",
      shortLabel: "Overview",
      href: "/operator?tab=overview",
      matchPath: "/operator",
      matchParam: { key: "tab", value: "overview", defaultMatch: true },
      icon: <LayoutDashboard className="h-4 w-4" />,
    },
    {
      label: "Pickups",
      shortLabel: "Pickups",
      href: "/operator?tab=pickups",
      matchPath: "/operator",
      matchParam: { key: "tab", value: "pickups" },
      icon: <ClipboardList className="h-4 w-4" />,
    },
    {
      label: "Calendar",
      shortLabel: "Calendar",
      href: "/operator?tab=calendar",
      matchPath: "/operator",
      matchParam: { key: "tab", value: "calendar" },
      icon: <CalendarDays className="h-4 w-4" />,
    },
    {
      label: "Smart Bins",
      shortLabel: "Bins",
      href: "/operator?tab=smartbins",
      matchPath: "/operator",
      matchParam: { key: "tab", value: "smartbins" },
      icon: <Cpu className="h-4 w-4" />,
    },
    {
      label: "Fleet Map",
      shortLabel: "Map",
      href: "/operator?tab=tracking",
      matchPath: "/operator",
      matchParam: { key: "tab", value: "tracking" },
      icon: <MapPin className="h-4 w-4" />,
    },
    {
      label: "Intake & Verification",
      shortLabel: "Intake",
      href: "/sorting",
      matchPath: "/sorting",
      icon: <ClipboardCheck className="h-4 w-4" />,
    },
    {
      label: "AI Segregation",
      shortLabel: "AI Seg.",
      href: "/ai-segregation",
      matchPath: "/ai-segregation",
      icon: <Cpu className="h-4 w-4" />,
    },
    {
      label: "Batches",
      shortLabel: "Batches",
      href: "/operator?tab=recovery",
      matchPath: "/operator",
      matchParam: { key: "tab", value: "recovery" },
      icon: <Package className="h-4 w-4" />,
    },
    {
      label: "Handovers",
      shortLabel: "Handovers",
      href: "/operator?tab=handovers",
      matchPath: "/operator",
      matchParam: { key: "tab", value: "handovers" },
      icon: <CheckCircle2 className="h-4 w-4" />,
    },
    {
      label: "Organics Demo",
      shortLabel: "Organics",
      href: "/operator?tab=organics",
      matchPath: "/operator",
      matchParam: { key: "tab", value: "organics" },
      icon: <Leaf className="h-4 w-4" />,
    },
    {
      label: "Impact",
      shortLabel: "Impact",
      href: "/operator?tab=impact",
      matchPath: "/operator",
      matchParam: { key: "tab", value: "impact" },
      icon: <BarChart3 className="h-4 w-4" />,
    },
  ],
  collector: [
    {
      label: "Today's Jobs",
      shortLabel: "Jobs",
      href: "/collector?tab=today",
      matchPath: "/collector",
      matchParam: { key: "tab", value: "today", defaultMatch: true },
      icon: <Truck className="h-4 w-4" />,
    },
    {
      label: "Active Trip",
      shortLabel: "Active Trip",
      href: "/collector?tab=trip",
      matchPath: "/collector/trips",
      matchParam: { key: "tab", value: "trip" },
      icon: <Navigation className="h-4 w-4" />,
    },
    {
      label: "History",
      shortLabel: "History",
      href: "/collector?tab=history",
      matchPath: "/collector",
      matchParam: { key: "tab", value: "history" },
      icon: <History className="h-4 w-4" />,
    },
  ],
  requester: [
    {
      label: "Service Home",
      shortLabel: "Home",
      href: "/dashboard",
      matchPath: "/dashboard",
      icon: <LayoutDashboard className="h-4 w-4" />,
    },
    {
      label: "Request Pickup",
      shortLabel: "Request",
      href: "/requester?view=new",
      matchPath: "/requester",
      matchParam: { key: "view", value: "new" },
      icon: <Plus className="h-4 w-4" />,
    },
    {
      label: "My Pickups",
      shortLabel: "Pickups",
      href: "/requester?tab=pickups",
      matchPath: "/requester",
      matchParam: { key: "tab", value: "pickups", defaultMatch: true },
      icon: <ClipboardList className="h-4 w-4" />,
    },
    {
      label: "Wallet",
      shortLabel: "Wallet",
      href: "/requester?tab=wallet",
      matchPath: "/requester",
      matchParam: { key: "tab", value: "wallet" },
      icon: <Coins className="h-4 w-4" />,
    },
  ],
  sorting_staff: [
    {
      label: "AI Segregation",
      shortLabel: "AI Seg.",
      href: "/ai-segregation",
      matchPath: "/ai-segregation",
      icon: <Cpu className="h-4 w-4" />,
    },
    {
      label: "Ready to Verify",
      shortLabel: "Ready",
      href: "/sorting?view=ready",
      matchPath: "/sorting",
      matchParam: { key: "view", value: "ready", defaultMatch: true },
      icon: <ClipboardCheck className="h-4 w-4" />,
    },
    {
      label: "In Progress",
      shortLabel: "In Progress",
      href: "/sorting?view=in_progress",
      matchPath: "/sorting",
      matchParam: { key: "view", value: "in_progress" },
      icon: <Package className="h-4 w-4" />,
    },
    {
      label: "Completed",
      shortLabel: "Completed",
      href: "/sorting?view=completed",
      matchPath: "/sorting",
      matchParam: { key: "view", value: "completed" },
      icon: <CheckCircle2 className="h-4 w-4" />,
    },
  ],
  buyer: [
    {
      label: "Offers",
      shortLabel: "Offers",
      href: "/buyer?tab=offers",
      matchPath: "/buyer",
      matchParam: { key: "tab", value: "offers", defaultMatch: true },
      icon: <Store className="h-4 w-4" />,
    },
    {
      label: "Handovers",
      shortLabel: "Handovers",
      href: "/buyer?tab=handovers",
      matchPath: "/buyer",
      matchParam: { key: "tab", value: "handovers" },
      icon: <CheckCircle2 className="h-4 w-4" />,
    },
    {
      label: "Transactions",
      shortLabel: "Transactions",
      href: "/buyer?tab=transactions",
      matchPath: "/buyer",
      matchParam: { key: "tab", value: "transactions" },
      icon: <Receipt className="h-4 w-4" />,
    },
    {
      label: "Acceptance Criteria",
      shortLabel: "Criteria",
      href: "/buyer?tab=profile",
      matchPath: "/buyer",
      matchParam: { key: "tab", value: "profile" },
      icon: <Settings className="h-4 w-4" />,
    },
  ],
};

const ROLE_LABELS: Record<Role, string> = {
  requester: "Campus Requester",
  operator: "Campus Operator",
  collector: "Collector",
  sorting_staff: "Intake Staff",
  buyer: "Buyer / Processor",
};

export function AppShell({
  allowedRoles,
  allowAiSegregationAccess = false,
  title,
  subtitle,
  mobileFirst = false,
  headerAction,
  children,
}: {
  allowedRoles: Role[];
  allowAiSegregationAccess?: boolean;
  title: string;
  subtitle?: string;
  mobileFirst?: boolean;
  headerAction?: React.ReactNode;
  children: (user: SessionUser) => React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [searchStr, setSearchStr] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setSearchStr(window.location.search);
    }
  }, [pathname]);

  useEffect(() => {
    let active = true;
    apiFetch<{ user: SessionUser | null }>("/api/auth/me").then((res) => {
      if (!active) return;
      if (res.ok && res.data?.user) {
        setUser(res.data.user);
      } else {
        setUser(null);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleLogout() {
    setSigningOut(true);
    await apiFetch("/api/auth/logout", { method: "POST" });
    router.push("/signin");
    router.refresh();
  }

  function isItemActive(item: NavItem): boolean {
    if (item.matchPath === "/collector/trips" && pathname.startsWith("/collector/trips")) {
      return true;
    }
    if (pathname !== item.matchPath) return false;
    if (!item.matchParam) return true;
    const params = new URLSearchParams(searchStr);
    const val = params.get(item.matchParam.key);
    if (!val && item.matchParam.defaultMatch) {
      // Ensure no other competing param like ?view=new is active
      if (item.matchPath === "/requester" && params.get("view") === "new") return false;
      return true;
    }
    return val === item.matchParam.value;
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F7F4]">
        <div className="rounded-lg border border-stone-200 bg-white px-5 py-4 text-sm text-stone-600">
          Loading workspace…
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F7F4] p-4">
        <div className="w-full max-w-md rounded-lg border border-stone-200 bg-white p-6 text-center">
          <div className="flex justify-center">
            <ScrapLinkLogo size={36} showText={false} />
          </div>
          <h1 className="mt-4 text-base font-semibold text-stone-900">Sign in required</h1>
          <p className="mt-1 text-sm text-stone-600">
            Sign in with your SCRAP-LINK account to open this workspace.
          </p>
          <Link
            href="/signin"
            className="mt-5 inline-flex items-center justify-center rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
          >
            Go to Sign In
          </Link>
        </div>
      </div>
    );
  }

  const hasAccess =
    allowedRoles.includes(user.role) ||
    (allowAiSegregationAccess && Boolean(user.aiSegregationAccess));

  if (!hasAccess) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F7F4] p-4">
        <div className="w-full max-w-lg rounded-lg border border-rose-200 bg-white p-6">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" />
            <div>
              <h1 className="text-base font-semibold text-stone-900">Access denied</h1>
              <p className="mt-1 text-sm text-stone-600">
                Your account (<strong>{user.fullName}</strong>, {ROLE_LABELS[user.role]}) cannot
                access <code className="rounded bg-stone-100 px-1 py-0.5 text-xs">{pathname}</code>.
              </p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <Link
                  href={roleHomePath(user.role)}
                  className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
                >
                  Return to my workspace
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
                >
                  Switch account
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const navItems = ROLE_NAV[user.role] ?? [];
  const mobileBottomItems = navItems.slice(0, 5);

  if (mobileFirst) {
    return (
      <div className="min-h-screen bg-[#F8F7F4] pb-20">
        <header className="sticky top-0 z-20 border-b border-stone-200 bg-white">
          <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
            <Link href={roleHomePath(user.role)}>
              <ScrapLinkLogo size={28} subtitle={`${user.fullName} · ${ROLE_LABELS[user.role]}`} />
            </Link>
            <div className="relative">
              <button
                type="button"
                onClick={() => setAccountOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-md border border-stone-200 bg-[#F8F7F4] px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
              >
                <User className="h-3.5 w-3.5" />
                Account
                <ChevronDown className="h-3 w-3" />
              </button>
              {accountOpen && (
                <div className="absolute right-0 mt-1.5 w-52 rounded-lg border border-stone-200 bg-white p-2 shadow-md">
                  <div className="border-b border-stone-100 px-2.5 py-2 text-xs">
                    <p className="font-semibold text-stone-900">{user.fullName}</p>
                    <p className="text-stone-500">{user.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    disabled={signingOut}
                    className="mt-1 flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {signingOut ? "Signing out…" : "Sign out / Switch role"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-2xl px-4 py-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold text-stone-900">{title}</h1>
              {subtitle && <p className="mt-0.5 text-xs text-stone-600">{subtitle}</p>}
            </div>
            {headerAction}
          </div>
          {children(user)}
        </main>

        {/* Thumb-friendly mobile bottom navigation */}
        <nav
          aria-label="Collector navigation"
          className="fixed bottom-0 left-0 right-0 z-30 border-t border-stone-200 bg-white"
        >
          <div className="mx-auto grid max-w-2xl grid-cols-3">
            {mobileBottomItems.map((item) => {
              const active = isItemActive(item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setSearchStr(item.href.includes("?") ? item.href.slice(item.href.indexOf("?")) : "")}
                  className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium ${
                    active ? "bg-[#ECFDF5] text-teal-800" : "text-stone-600"
                  }`}
                >
                  {item.icon}
                  <span>{item.shortLabel || item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F8F7F4] lg:flex-row">
      {/* Slim Desktop Sidebar */}
      <aside className="hidden border-r border-stone-200 bg-white lg:flex lg:w-60 lg:shrink-0 lg:flex-col lg:justify-between">
        <div className="p-4">
          <Link href={roleHomePath(user.role)} className="block px-1.5 py-1">
            <ScrapLinkLogo size={30} subtitle={ROLE_LABELS[user.role]} />
          </Link>

          <nav className="mt-6 space-y-0.5" aria-label="Workspace navigation">
            {navItems.map((item) => {
              const active = isItemActive(item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() =>
                    setSearchStr(item.href.includes("?") ? item.href.slice(item.href.indexOf("?")) : "")
                  }
                  className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition ${
                    active
                      ? "bg-[#ECFDF5] text-teal-800"
                      : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                  }`}
                >
                  <span className={active ? "text-teal-700" : "text-stone-400"}>{item.icon}</span>
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="mt-4 border-t border-stone-200 pt-3">
            <Link
              href="/about"
              className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-stone-600 transition hover:bg-stone-100 hover:text-stone-900"
            >
              About SCRAP-LINK
            </Link>
          </div>
        </div>

        {/* Account Menu at bottom of sidebar */}
        <div className="border-t border-stone-200 p-3">
          <button
            type="button"
            onClick={() => setAccountOpen((o) => !o)}
            className="flex w-full items-center justify-between rounded-md px-2 py-2 text-left hover:bg-stone-100"
          >
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-stone-900">{user.fullName}</p>
              <p className="truncate text-[11px] text-stone-500">
                {user.department || user.campusName}
              </p>
            </div>
            <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
          </button>

          {accountOpen && (
            <div className="mt-1.5 space-y-1 rounded-md border border-stone-200 bg-[#F8F7F4] p-2">
              <p className="px-2 text-[11px] text-stone-500 truncate">{user.email}</p>
              <p className="px-2 text-[10px] text-stone-400">Units: INR · kg · IST</p>
              <button
                type="button"
                onClick={handleLogout}
                disabled={signingOut}
                className="flex w-full items-center gap-2 rounded-md bg-white border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                {signingOut ? "Signing out…" : "Sign out / Switch role"}
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Top Bar for non-collector roles */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3 lg:hidden">
        <Link href={roleHomePath(user.role)}>
          <ScrapLinkLogo size={26} subtitle={ROLE_LABELS[user.role]} />
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          disabled={signingOut}
          className="inline-flex items-center gap-1.5 rounded-md border border-stone-200 bg-[#F8F7F4] px-2.5 py-1.5 text-xs font-medium text-stone-700"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 overflow-x-hidden px-4 py-6 pb-20 sm:px-6 lg:px-8 lg:pb-8">
        <div className="mx-auto max-w-6xl">
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-4">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-stone-900">{title}</h1>
              {subtitle && <p className="mt-0.5 text-sm text-stone-600">{subtitle}</p>}
            </div>
            {headerAction}
          </div>
          {children(user)}
        </div>
      </main>

      {/* Mobile Bottom Nav for non-collector roles */}
      <nav
        aria-label="Mobile workspace navigation"
        className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-stone-200 bg-white lg:hidden"
      >
        {mobileBottomItems.map((item) => {
          const active = isItemActive(item);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() =>
                setSearchStr(item.href.includes("?") ? item.href.slice(item.href.indexOf("?")) : "")
              }
              className={`flex flex-1 flex-col items-center justify-center gap-1 py-2 text-[10px] font-medium ${
                active ? "bg-[#ECFDF5] text-teal-800" : "text-stone-600"
              }`}
            >
              {item.icon}
              <span className="truncate">{item.shortLabel || item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
