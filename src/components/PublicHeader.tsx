"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ScrapLinkLogo } from "./ScrapLinkLogo";

export function PublicHeader({
  rightAction,
  showAiSegregation,
  showWallet,
}: {
  rightAction?: React.ReactNode;
  showAiSegregation?: boolean;
  showWallet?: boolean;
}) {
  const pathname = usePathname();

  const navLinkClass = (active: boolean) =>
    `rounded-md px-2.5 py-1.5 text-sm font-medium transition ${
      active
        ? "bg-[#ECFDF5] text-teal-800"
        : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="shrink-0 focus-visible:rounded-md">
          <ScrapLinkLogo size={32} />
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
          <Link href="/dashboard" className={navLinkClass(pathname === "/dashboard")}>
            Service Dashboard
          </Link>
          <Link href="/about" className={navLinkClass(pathname === "/about")}>
            About
          </Link>
          <Link href="/roadmap" className={navLinkClass(pathname === "/roadmap")}>
            Bioenergy Roadmap
          </Link>
          {showWallet && (
            <Link href="/requester?tab=wallet" className={navLinkClass(false)}>
              Wallet
            </Link>
          )}
          {showAiSegregation && (
            <Link href="/ai-segregation" className={navLinkClass(pathname === "/ai-segregation")}>
              AI Segregation
            </Link>
          )}
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/about"
            className="rounded-md px-2 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 md:hidden"
          >
            About
          </Link>
          {showWallet && (
            <Link
              href="/requester?tab=wallet"
              className="rounded-md px-2 py-1.5 text-xs font-medium text-teal-800 hover:bg-[#ECFDF5] md:hidden"
            >
              Wallet
            </Link>
          )}
          {rightAction ?? (
            <Link
              href="/signin"
              className="rounded-md bg-teal-700 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-teal-800"
            >
              Sign In
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
