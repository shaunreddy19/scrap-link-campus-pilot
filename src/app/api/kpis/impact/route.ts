import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { computeImpactKpis } from "@/lib/kpi-engine";

export async function GET(request: Request) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const startDate = url.searchParams.get("startDate");
  const endDate = url.searchParams.get("endDate");
  const material = url.searchParams.get("material");
  const sourceParam = url.searchParams.get("source");
  const baselineId = url.searchParams.get("baselineId");

  const source =
    sourceParam === "manual" || sourceParam === "smart_bin" ? sourceParam : null;

  const kpis = await computeImpactKpis({
    campusId: auth.user.campusId,
    startDate,
    endDate,
    material,
    source,
    baselineId,
  });

  return NextResponse.json(kpis);
}
