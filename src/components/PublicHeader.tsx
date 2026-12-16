"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ScrapLinkLogo } from "./ScrapLinkLogo";

export function PublicHeader({
  rightAction,
}: {
  rightAction?: React.ReactNode;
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
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link href="/" className="focus-visible:rounded-md">
          <ScrapLinkLogo size={32} />
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
          <Link href="/#how-it-works" className={navLinkClass(false)}>
            How It Works
          </Link>
          <Link href="/#for-institutions" className={navLinkClass(false)}>
            For Institutions
          </Link>
          <Link href="/roadmap" className={navLinkClass(pathname === "/roadmap")}>
            Bioenergy Roadmap
          </Link>
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/roadmap"
            className="rounded-md px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 md:hidden"
          >
            Roadmap
          </Link>
          {rightAction ?? (
            <Link
              href="/#sign-in"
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
