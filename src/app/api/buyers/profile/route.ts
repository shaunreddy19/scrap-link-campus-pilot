import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { newId, query, recordAudit, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/validation";

const updateProfileSchema = z.object({
  organizationName: z.string().trim().min(2, "Organization name is required."),
  serviceArea: z.string().trim().min(2, "Service area is required."),
  acceptedFeedstocks: z.string().max(400).optional().nullable(),
  prohibitedContaminants: z.string().max(400).optional().nullable(),
  receivingCapacityKgPerDay: z.coerce.number().min(0).max(100000).optional().nullable(),
  requirements: z
    .array(
      z.object({
        materialCategory: z.enum(["PET", "cardboard", "electronics", "metal", "glass", "organic", "mixed"]),
        minWeightKg: z.coerce.number().min(0, "Minimum weight cannot be negative."),
        maxContaminationPct: z.coerce.number().min(0).max(100),
        indicativeRatePaisePerKg: z.coerce.number().int().min(0),
        active: z.boolean().default(true),
      })
    )
    .min(1, "Add at least one accepted material category."),
});

export async function GET(request: Request) {
  const auth = await requireRole(["buyer"], request);
  if ("response" in auth) return auth.response;

  const profileRes = await query<{
    id: string;
    organization_name: string;
    buyer_type: string;
    service_area: string;
    contact_email: string;
    active: boolean;
    accepted_feedstocks: string | null;
    prohibited_contaminants: string | null;
    receiving_capacity_kg_per_day: string | null;
    is_simulated: boolean;
  }>(
    `SELECT id, organization_name, buyer_type, service_area, contact_email, active,
            accepted_feedstocks, prohibited_contaminants, receiving_capacity_kg_per_day, is_simulated
     FROM buyer_profiles
     WHERE user_id = $1`,
    [auth.user.id]
  );

  const profile = profileRes.rows[0];
  if (!profile) {
    return apiError(404, "NOT_FOUND", "Buyer profile not found.");
  }

  const reqsRes = await query<{
    id: string;
    material_category: string;
    min_weight_kg: string;
    max_contamination_pct: string;
    indicative_rate_paise_per_kg: number;
    active: boolean;
  }>(
    `SELECT id, material_category, min_weight_kg, max_contamination_pct, indicative_rate_paise_per_kg, active
     FROM buyer_material_requirements
     WHERE buyer_id = $1
     ORDER BY material_category`,
    [profile.id]
  );

  return NextResponse.json({
    profile: {
      id: profile.id,
      organizationName: profile.organization_name,
      buyerType: profile.buyer_type,
      serviceArea: profile.service_area,
      contactEmail: profile.contact_email,
      active: profile.active,
      acceptedFeedstocks: profile.accepted_feedstocks,
      prohibitedContaminants: profile.prohibited_contaminants,
      receivingCapacityKgPerDay: profile.receiving_capacity_kg_per_day
        ? Number(profile.receiving_capacity_kg_per_day)
        : null,
      isSimulated: Boolean(profile.is_simulated),
      requirements: reqsRes.rows.map((r) => ({
        id: r.id,
        materialCategory: r.material_category,
        minWeightKg: Number(r.min_weight_kg),
        maxContaminationPct: Number(r.max_contamination_pct),
        indicativeRatePaisePerKg: r.indicative_rate_paise_per_kg,
        active: r.active,
      })),
    },
  });
}

export async function PUT(request: Request) {
  const auth = await requireRole(["buyer"], request);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(request, updateProfileSchema);
  if (parsed.errorResponse) return parsed.errorResponse;

  if (!auth.user.buyerProfileId) {
    return apiError(404, "NOT_FOUND", "Buyer profile not found.");
  }

  const {
    organizationName,
    serviceArea,
    acceptedFeedstocks,
    prohibitedContaminants,
    receivingCapacityKgPerDay,
    requirements,
  } = parsed.data;

  await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE buyer_profiles
       SET organization_name = $1,
           service_area = $2,
           accepted_feedstocks = COALESCE($3, accepted_feedstocks),
           prohibited_contaminants = COALESCE($4, prohibited_contaminants),
           receiving_capacity_kg_per_day = COALESCE($5, receiving_capacity_kg_per_day),
           updated_at = NOW()
       WHERE id = $6`,
      [
        organizationName,
        serviceArea,
        acceptedFeedstocks ?? null,
        prohibitedContaminants ?? null,
        receivingCapacityKgPerDay ?? null,
        auth.user.buyerProfileId,
      ]
    );

    // Replace material requirements cleanly
    await tx.query("DELETE FROM buyer_material_requirements WHERE buyer_id = $1", [
      auth.user.buyerProfileId,
    ]);

    const seen = new Set<string>();
    for (const r of requirements) {
      if (seen.has(r.materialCategory)) continue;
      seen.add(r.materialCategory);
      await tx.query(
        `INSERT INTO buyer_material_requirements (
           id, buyer_id, material_category, min_weight_kg, max_contamination_pct, indicative_rate_paise_per_kg, active
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          newId("req"),
          auth.user.buyerProfileId,
          r.materialCategory,
          r.minWeightKg,
          r.maxContaminationPct,
          r.indicativeRatePaisePerKg,
          r.active,
        ]
      );
    }

    await recordAudit(tx, {
      campusId: auth.user.campusId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "buyer.profile_updated",
      entityType: "buyer_profile",
      entityId: auth.user.buyerProfileId!,
      payload: { organizationName, serviceArea, categories: Array.from(seen) },
    });
  });

  return NextResponse.json({ ok: true });
}
