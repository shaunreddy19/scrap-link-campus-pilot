import { newId, recordAudit, type DbClient } from "./db";

export interface MatchResult {
  buyerId: string;
  organizationName: string;
  offerId: string;
  matchReasons: string[];
  proposedAmountPaise: number;
}

/**
 * Rule-based buyer matching for a sellable material batch.
 * Matches on:
 *  1. Material category
 *  2. Minimum weight (batch.net_weight_kg >= req.min_weight_kg)
 *  3. Maximum contamination (batch.contamination_pct <= req.max_contamination_pct)
 *  4. Service area (buyer.service_area === campus.service_area)
 *
 * Creates/reopens pending offers for every qualifying buyer and records match reasons.
 */
export async function generateOffersForBatch(
  tx: DbClient,
  params: {
    batchId: string;
    campusId: string;
    actorId: string;
    actorRole: string;
  }
): Promise<MatchResult[]> {
  const batchRes = await tx.query<{
    id: string;
    campus_id: string;
    batch_type: string;
    material_category: string;
    net_weight_kg: string;
    contamination_pct: string;
    status: string;
    service_area: string;
  }>(
    `SELECT mb.id, mb.campus_id, mb.batch_type, mb.material_category, mb.net_weight_kg,
            mb.contamination_pct, mb.status, c.service_area
     FROM material_batches mb
     JOIN campuses c ON c.id = mb.campus_id
     WHERE mb.id = $1`,
    [params.batchId]
  );

  const batch = batchRes.rows[0];
  if (!batch || batch.batch_type !== "sellable" || batch.status !== "available") {
    return [];
  }

  const netWeight = Number(batch.net_weight_kg);
  const contamination = Number(batch.contamination_pct);

  const isBioMaterial = batch.material_category === "organic";

  const buyersRes = await tx.query<{
    buyer_id: string;
    organization_name: string;
    service_area: string;
    min_weight_kg: string;
    max_contamination_pct: string;
    indicative_rate_paise_per_kg: number;
  }>(
    `SELECT bp.id AS buyer_id, bp.organization_name, bp.service_area,
            bmr.min_weight_kg, bmr.max_contamination_pct, bmr.indicative_rate_paise_per_kg
     FROM buyer_profiles bp
     JOIN buyer_material_requirements bmr ON bmr.buyer_id = bp.id
     WHERE bp.active = TRUE
       AND bmr.active = TRUE
       AND bmr.material_category = $1
       AND LOWER(bp.service_area) = LOWER($2)
       AND $3::numeric >= bmr.min_weight_kg
       AND $4::numeric <= bmr.max_contamination_pct
       AND (
         ($5::boolean = TRUE AND bp.buyer_type = 'bioenergy_processor')
         OR ($5::boolean = FALSE AND bp.buyer_type <> 'bioenergy_processor')
       )
     ORDER BY bmr.indicative_rate_paise_per_kg DESC`,
    [batch.material_category, batch.service_area, netWeight, contamination, isBioMaterial]
  );

  const results: MatchResult[] = [];

  for (const b of buyersRes.rows) {
    const reasons = [
      `Accepts ${batch.material_category}`,
      `Weight ${netWeight.toFixed(1)} kg meets minimum ${Number(b.min_weight_kg).toFixed(1)} kg`,
      `Contamination ${contamination.toFixed(1)}% within limit ${Number(b.max_contamination_pct).toFixed(1)}%`,
      `Service area matches ${b.service_area}`,
    ];
    const proposedAmountPaise = Math.round(netWeight * b.indicative_rate_paise_per_kg);

    const existing = await tx.query<{ id: string; status: string }>(
      "SELECT id, status FROM offers WHERE batch_id = $1 AND buyer_id = $2",
      [batch.id, b.buyer_id]
    );

    let offerId: string;
    if (existing.rows[0]) {
      offerId = existing.rows[0].id;
      // Re-open closed offers when rematching after a released reservation; preserve declined
      if (existing.rows[0].status === "closed") {
        await tx.query(
          `UPDATE offers
           SET status = 'pending', match_reasons = $1::jsonb, proposed_amount_paise = $2,
               responded_at = NULL, updated_at = NOW()
           WHERE id = $3`,
          [JSON.stringify(reasons), proposedAmountPaise, offerId]
        );
      } else if (existing.rows[0].status === "pending") {
        await tx.query(
          `UPDATE offers
           SET match_reasons = $1::jsonb, proposed_amount_paise = $2, updated_at = NOW()
           WHERE id = $3`,
          [JSON.stringify(reasons), proposedAmountPaise, offerId]
        );
      } else {
        continue;
      }
    } else {
      offerId = newId("off");
      await tx.query(
        `INSERT INTO offers (id, batch_id, buyer_id, status, match_reasons, proposed_amount_paise)
         VALUES ($1, $2, $3, 'pending', $4::jsonb, $5)`,
        [offerId, batch.id, b.buyer_id, JSON.stringify(reasons), proposedAmountPaise]
      );
    }

    results.push({
      buyerId: b.buyer_id,
      organizationName: b.organization_name,
      offerId,
      matchReasons: reasons,
      proposedAmountPaise,
    });
  }

  await recordAudit(tx, {
    campusId: params.campusId,
    actorId: params.actorId,
    actorRole: params.actorRole,
    eventType: "batch.matched",
    entityType: "material_batch",
    entityId: batch.id,
    payload: { matchedBuyersCount: results.length, buyerIds: results.map((r) => r.buyerId) },
  });

  return results;
}
