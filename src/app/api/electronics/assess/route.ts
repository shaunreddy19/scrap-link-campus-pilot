import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { query } from "@/lib/db";
import { evaluateElectronicsDevice, type ElectronicsReferenceRow } from "@/lib/simulators";
import { parseJsonBody } from "@/lib/validation";

const assessSchema = z.object({
  deviceModel: z.string().trim().min(2, "Enter a device model name."),
  condition: z.enum(["working", "minor_fault", "major_fault", "damaged", "scrap"]),
});

export async function GET(request: Request) {
  const auth = await requireRole(["sorting_staff", "operator"], request);
  if ("response" in auth) return auth.response;

  const { rows } = await query<ElectronicsReferenceRow>(
    "SELECT device_model, normalized_model, category, base_min_paise, base_max_paise, notes FROM electronics_reference_prices ORDER BY device_model"
  );

  return NextResponse.json({
    catalogue: rows.map((r) => ({
      deviceModel: r.device_model,
      category: r.category,
      baseMinPaise: r.base_min_paise,
      baseMaxPaise: r.base_max_paise,
      notes: r.notes,
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireRole(["sorting_staff", "operator"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, assessSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { rows } = await query<ElectronicsReferenceRow>(
    "SELECT device_model, normalized_model, category, base_min_paise, base_max_paise, notes FROM electronics_reference_prices"
  );

  const assessment = evaluateElectronicsDevice(
    parsed.data.deviceModel,
    parsed.data.condition,
    rows
  );

  return NextResponse.json({ assessment });
}
