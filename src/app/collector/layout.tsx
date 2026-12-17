import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "SCRAP-LINK Collector",
  description:
    "Mobile field app for SCRAP-LINK waste collectors — Today's Jobs, Active Trip, and Collection History.",
  manifest: "/collector-manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "SCRAP-LINK Collector",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/icons/collector-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/collector-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/collector-192.png", sizes: "192x192", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#0F766E",
  width: "device-width",
  initialScale: 1,
};

export default function CollectorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
