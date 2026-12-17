"use client";

import React, { useEffect, useState } from "react";
import { Download, Smartphone, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/**
 * Registers the privacy-safe collector service worker (/collector-sw.js)
 * and renders an "Add to Home Screen" button for "SCRAP-LINK Collector".
 * Uses native install prompt when supported (Chrome/Android/Edge) and shows
 * concise phone-specific instructions otherwise (iOS Safari, etc.).
 */
export function CollectorInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [installedMsg, setInstalledMsg] = useState<string | null>(null);
  const [platform, setPlatform] = useState<"ios" | "android" | "other">("other");

  useEffect(() => {
    if (typeof window === "undefined") return;

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsStandalone(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    if (/iphone|ipad|ipod/.test(ua)) setPlatform("ios");
    else if (/android/.test(ua)) setPlatform("android");

    // Register privacy-safe collector service worker scoped strictly to /collector
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/collector-sw.js", { scope: "/collector" })
        .catch(() => {
          // Non-fatal if browser blocks SW in private mode
        });
    }

    function onBeforeInstall(e: Event) {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    }
    function onAppInstalled() {
      setDeferredPrompt(null);
      setIsStandalone(true);
      setInstalledMsg("SCRAP-LINK Collector added to your home screen.");
    }

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  if (isStandalone && !installedMsg) return null;

  async function handleInstallClick() {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setInstalledMsg("SCRAP-LINK Collector added to your home screen.");
      }
      setDeferredPrompt(null);
      return;
    }
    setShowInstructions((v) => !v);
  }

  return (
    <div className="rounded-lg border border-teal-200 bg-[#ECFDF5] p-3.5">
      {installedMsg ? (
        <p className="text-xs font-semibold text-teal-900">{installedMsg}</p>
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-teal-700 text-white">
                <Smartphone className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-stone-900">SCRAP-LINK Collector App</p>
                <p className="text-[11px] text-stone-600">
                  Launch Today&apos;s Jobs directly from your phone home screen.
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <a
                href="https://github.com/shaunreddy19/scrap-link-campus-pilot/releases/download/collector-apk/scrap-link-collector.apk"
                className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Download className="h-3.5 w-3.5" />
                Download APK
              </a>
              <button
                type="button"
                onClick={handleInstallClick}
                className="inline-flex items-center gap-1.5 rounded-md border border-teal-700 bg-white px-2.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50"
              >
                Add to Home Screen
              </button>
            </div>
          </div>

          {showInstructions && (
            <div className="mt-3 rounded-md border border-teal-200 bg-white p-3 text-xs text-stone-700">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-stone-900">How to add on your phone</p>
                <button
                  type="button"
                  onClick={() => setShowInstructions(false)}
                  aria-label="Close instructions"
                  className="rounded p-0.5 text-stone-400 hover:bg-stone-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {platform === "ios" ? (
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</li>
                  <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                  <li>Confirm the name <strong>SCRAP-LINK Collector</strong> and tap <strong>Add</strong>.</li>
                </ol>
              ) : platform === "android" ? (
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>Tap the <strong>⋮</strong> menu in the top-right of Chrome.</li>
                  <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                  <li>Tap <strong>Install</strong> to place <strong>SCRAP-LINK Collector</strong> on your home screen.</li>
                </ol>
              ) : (
                <div className="mt-1.5 space-y-1">
                  <p>
                    <strong>iPhone (Safari):</strong> Tap <strong>Share</strong> → <strong>Add to Home Screen</strong> → <strong>Add</strong>.
                  </p>
                  <p>
                    <strong>Android (Chrome):</strong> Tap <strong>⋮ Menu</strong> → <strong>Install app</strong> / <strong>Add to Home screen</strong>.
                  </p>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
