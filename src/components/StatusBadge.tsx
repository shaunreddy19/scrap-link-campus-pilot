"use client";

import React from "react";

const STATUS_STYLES: Record<string, { dot: string; text: string; bg: string; label: string }> = {
  requested: { dot: "bg-amber-600", text: "text-amber-900", bg: "bg-[#FFF7ED] border-amber-200", label: "Requested" },
  assigned: { dot: "bg-sky-600", text: "text-sky-900", bg: "bg-sky-50 border-sky-200", label: "Assigned" },
  en_route: { dot: "bg-teal-600", text: "text-teal-900", bg: "bg-[#ECFDF5] border-teal-200", label: "En route" },
  collected: { dot: "bg-teal-700", text: "text-teal-950", bg: "bg-[#ECFDF5] border-teal-300", label: "Collected" },
  cancelled: { dot: "bg-stone-400", text: "text-stone-700", bg: "bg-stone-100 border-stone-200", label: "Cancelled" },
  skipped: { dot: "bg-stone-400", text: "text-stone-700", bg: "bg-stone-100 border-stone-200", label: "Skipped" },
  failed: { dot: "bg-rose-600", text: "text-rose-900", bg: "bg-rose-50 border-rose-200", label: "Failed" },

  available: { dot: "bg-teal-600", text: "text-teal-900", bg: "bg-[#ECFDF5] border-teal-200", label: "Available" },
  reserved: { dot: "bg-sky-600", text: "text-sky-900", bg: "bg-sky-50 border-sky-200", label: "Reserved" },
  handed_over: { dot: "bg-teal-700", text: "text-teal-950", bg: "bg-[#ECFDF5] border-teal-300", label: "Handed over" },
  sold: { dot: "bg-teal-800", text: "text-teal-950", bg: "bg-[#ECFDF5] border-teal-300", label: "Completed" },
  reject_logged: { dot: "bg-stone-500", text: "text-stone-800", bg: "bg-stone-100 border-stone-200", label: "Reject logged" },

  pending: { dot: "bg-amber-600", text: "text-amber-900", bg: "bg-[#FFF7ED] border-amber-200", label: "Pending" },
  accepted: { dot: "bg-teal-700", text: "text-teal-950", bg: "bg-[#ECFDF5] border-teal-300", label: "Accepted" },
  declined: { dot: "bg-stone-400", text: "text-stone-700", bg: "bg-stone-100 border-stone-200", label: "Declined" },
  closed: { dot: "bg-stone-400", text: "text-stone-600", bg: "bg-stone-100 border-stone-200", label: "Closed" },

  pending_confirmation: {
    dot: "bg-amber-600",
    text: "text-amber-900",
    bg: "bg-[#FFF7ED] border-amber-200",
    label: "Awaiting confirmation",
  },
  completed: { dot: "bg-teal-700", text: "text-teal-950", bg: "bg-[#ECFDF5] border-teal-300", label: "Handover complete" },
  settled: { dot: "bg-teal-800", text: "text-teal-950", bg: "bg-[#ECFDF5] border-teal-300", label: "Payment settled" },

  threshold_reached: { dot: "bg-amber-600", text: "text-amber-900", bg: "bg-[#FFF7ED] border-amber-200", label: "Threshold reached" },
  collector_notified: { dot: "bg-sky-600", text: "text-sky-900", bg: "bg-sky-50 border-sky-200", label: "Collector notified" },
  bin_reset: { dot: "bg-teal-600", text: "text-teal-900", bg: "bg-[#ECFDF5] border-teal-200", label: "Bin reset" },

  smart_bin: { dot: "bg-teal-700", text: "text-teal-900", bg: "bg-[#ECFDF5] border-teal-200", label: "Smart Bin" },
  manual: { dot: "bg-stone-500", text: "text-stone-700", bg: "bg-stone-100 border-stone-200", label: "Manual Request" },

  armed: { dot: "bg-teal-600", text: "text-teal-900", bg: "bg-[#ECFDF5] border-teal-200", label: "Armed" },
  triggered: { dot: "bg-sky-600", text: "text-sky-900", bg: "bg-sky-50 border-sky-200", label: "Active pickup" },
  awaiting_reset: { dot: "bg-amber-600", text: "text-amber-900", bg: "bg-[#FFF7ED] border-amber-200", label: "Awaiting reset" },
  needs_check: { dot: "bg-rose-600", text: "text-rose-900", bg: "bg-rose-50 border-rose-200", label: "Check required" },
};

export function StatusBadge({
  status,
  customLabel,
}: {
  status: string;
  customLabel?: string;
}) {
  const style = STATUS_STYLES[status] ?? {
    dot: "bg-stone-500",
    text: "text-stone-800",
    bg: "bg-stone-100 border-stone-200",
    label: status.replace(/_/g, " "),
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium ${style.bg} ${style.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
      {customLabel || style.label}
    </span>
  );
}

export function SimulatedBadge({ label = "Demo simulation" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-orange-200 bg-[#FFF7ED] px-2 py-0.5 text-[11px] font-medium text-[#9A3412]">
      <span className="h-1.5 w-1.5 rounded-full bg-[#EA580C]" aria-hidden="true" />
      {label}
    </span>
  );
}
