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
    `rounded-md px-2.5 py-1.5 text-xs font-medium transition sm:text-sm ${
      active
        ? "bg-[#ECFDF5] text-teal-800"
        : "text-stone-700 hover:bg-stone-100 hover:text-stone-900"
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <Link href="/signin" className="shrink-0 focus-visible:rounded-md">
          <ScrapLinkLogo size={32} />
        </Link>

        <nav className="flex items-center gap-1 sm:gap-2" aria-label="Public navigation">
          <Link href="/about" className={navLinkClass(pathname === "/about")}>
            About SCRAP-LINK
          </Link>
          <Link href="/about-us" className={navLinkClass(pathname === "/about-us")}>
            About Us
          </Link>
          {rightAction}
        </nav>
      </div>
    </header>
  );
}
