"use client";

import React from "react";

/**
 * Approved SCRAP-LINK logo mark:
 * Teal sorting tray, mint diamond, and apricot hexagon.
 */
export function ScrapLinkLogo({
  size = 32,
  showText = true,
  subtitle,
}: {
  size?: number;
  showText?: boolean;
  subtitle?: string;
}) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="36" height="36" rx="8" fill="#0F766E" />
        {/* Mint diamond (recyclables / clean stream) */}
        <polygon points="13,7 17.5,11.5 13,16 8.5,11.5" fill="#6EE7B7" />
        {/* Apricot hexagon (bioenergy / recovery stream) */}
        <polygon points="24,8 27.5,10 27.5,14 24,16 20.5,14 20.5,10" fill="#FB923C" />
        {/* Teal/white sorting tray base */}
        <path
          d="M7 19.5H29L26.8 27.2C26.5 28.2 25.6 29 24.5 29H11.5C10.4 29 9.5 28.2 9.2 27.2L7 19.5Z"
          fill="#FFFFFF"
          fillOpacity="0.95"
        />
        <rect x="13" y="23" width="10" height="2.2" rx="1.1" fill="#0F766E" />
      </svg>
      {showText && (
        <span className="flex flex-col leading-none">
          <span className="text-[15px] font-semibold tracking-tight text-stone-900">
            SCRAP-LINK
          </span>
          {subtitle && (
            <span className="mt-0.5 text-[11px] font-medium text-stone-500">
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
