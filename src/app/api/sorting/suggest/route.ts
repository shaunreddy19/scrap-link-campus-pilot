import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { simulateAiMaterialClassification } from "@/lib/simulators";
import { parseJsonBody } from "@/lib/validation";

const suggestSchema = z.object({
  pickupWasteType: z.enum(["PET", "cardboard", "electronics", "metal", "glass", "organic", "mixed"]),
  notes: z.string().optional().nullable(),
  visualHint: z.string().optional().nullable(),
});

export async function POST(request: Request) {
  const auth = await requireRole(["sorting_staff", "operator"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, suggestSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  const suggestion = simulateAiMaterialClassification(parsed.data);
  return NextResponse.json({ suggestion });
}
