import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SCRAP-LINK — Waste Collection & Recovery Operations",
  description:
    "Operational portal for campus and municipal waste pickup, smart-bin monitoring, material verification, buyer matching, and auditable recovery handovers.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F8F7F4] font-sans text-[#1C1917] antialiased">
        {children}
      </body>
    </html>
  );
}
