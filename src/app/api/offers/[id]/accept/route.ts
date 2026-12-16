import { NextResponse } from "next/server";
import { apiError, requireRole } from "@/lib/auth";
import { newId, recordAudit, withTransaction } from "@/lib/db";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["buyer"], request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const buyerId = auth.user.buyerProfileId;
  if (!buyerId) {
    return apiError(403, "FORBIDDEN", "No active buyer profile associated with this account.");
  }

  try {
    const result = await withTransaction(async (tx) => {
      const offerRes = await tx.query<{
        id: string;
        batch_id: string;
        buyer_id: string;
        status: string;
        proposed_amount_paise: number;
      }>("SELECT id, batch_id, buyer_id, status, proposed_amount_paise FROM offers WHERE id = $1 FOR UPDATE", [
        id,
      ]);

      const offer = offerRes.rows[0];
      if (!offer) {
        return { error: apiError(404, "NOT_FOUND", "Offer not found.") };
      }
      if (offer.buyer_id !== buyerId) {
        return {
          error: apiError(403, "FORBIDDEN", "You can only respond to offers issued to your organization."),
        };
      }

      // Lock the material batch row to guarantee atomic single reservation
      const batchRes = await tx.query<{
        id: string;
        campus_id: string;
        material_category: string;
        net_weight_kg: string;
        contamination_pct: string;
        status: string;
        reserved_by_buyer_id: string | null;
        service_area: string;
      }>(
        `SELECT mb.id, mb.campus_id, mb.material_category, mb.net_weight_kg,
                mb.contamination_pct, mb.status, mb.reserved_by_buyer_id, c.service_area
         FROM material_batches mb
         JOIN campuses c ON c.id = mb.campus_id
         WHERE mb.id = $1
         FOR UPDATE`,
        [offer.batch_id]
      );
      const batch = batchRes.rows[0];
      if (!batch) return { error: apiError(404, "NOT_FOUND", "Associated batch not found.") };

      // Idempotent handling: if this buyer already holds the reservation, return it cleanly
      if (offer.status === "accepted" && batch.reserved_by_buyer_id === buyerId) {
        const existingHandover = await tx.query<{ id: string }>(
          "SELECT id FROM handovers WHERE batch_id = $1 AND status <> 'cancelled' LIMIT 1",
          [batch.id]
        );
        return {
          offerId: offer.id,
          batchId: batch.id,
          status: "accepted",
          handoverId: existingHandover.rows[0]?.id ?? null,
          idempotent: true,
        };
      }

      // Another buyer already reserved the batch
      if (batch.status !== "available" || offer.status === "closed") {
        return {
          error: apiError(
            409,
            "CONFLICT",
            "This batch was already reserved by another buyer. Your offer has been closed."
          ),
        };
      }

      if (offer.status === "declined") {
        return {
          error: apiError(409, "INVALID_TRANSITION", "Cannot accept an offer you already declined."),
        };
      }

      // Re-verify buyer eligibility against current requirements
      const eligRes = await tx.query<{ id: string }>(
        `SELECT bmr.id
         FROM buyer_profiles bp
         JOIN buyer_material_requirements bmr ON bmr.buyer_id = bp.id
         WHERE bp.id = $1
           AND bp.active = TRUE
           AND bmr.active = TRUE
           AND bmr.material_category = $2
           AND LOWER(bp.service_area) = LOWER($3)
           AND $4::numeric >= bmr.min_weight_kg
           AND $5::numeric <= bmr.max_contamination_pct`,
        [
          buyerId,
          batch.material_category,
          batch.service_area,
          Number(batch.net_weight_kg),
          Number(batch.contamination_pct),
        ]
      );
      if (!eligRes.rows[0]) {
        return {
          error: apiError(
            403,
            "FORBIDDEN",
            "Your buyer profile no longer meets the eligibility criteria for this batch."
          ),
        };
      }

      // Atomic reservation: accept this offer, close competing offers, reserve batch, create handover
      await tx.query(
        "UPDATE offers SET status = 'accepted', responded_at = NOW(), updated_at = NOW() WHERE id = $1",
        [offer.id]
      );
      await tx.query(
        "UPDATE offers SET status = 'closed', updated_at = NOW() WHERE batch_id = $1 AND id <> $2 AND status = 'pending'",
        [batch.id, offer.id]
      );
      await tx.query(
        `UPDATE material_batches
         SET status = 'reserved', reserved_by_buyer_id = $1, reserved_at = NOW(), updated_at = NOW()
         WHERE id = $2`,
        [buyerId, batch.id]
      );

      // Remove any previously cancelled handover for this batch before creating the new one
      await tx.query("DELETE FROM handovers WHERE batch_id = $1 AND status = 'cancelled'", [
        batch.id,
      ]);

      // Find campus operator as default sender
      const opRes = await tx.query<{ user_id: string }>(
        "SELECT user_id FROM campus_memberships WHERE campus_id = $1 AND role = 'operator' LIMIT 1",
        [batch.campus_id]
      );

      const handoverId = newId("hnd");
      await tx.query(
        `INSERT INTO handovers (
           id, campus_id, batch_id, offer_id, sender_operator_id, buyer_id,
           measured_weight_kg, final_weight_kg, agreed_amount_paise, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, 'pending_confirmation')`,
        [
          handoverId,
          batch.campus_id,
          batch.id,
          offer.id,
          opRes.rows[0]?.user_id ?? null,
          buyerId,
          Number(batch.net_weight_kg),
          offer.proposed_amount_paise,
        ]
      );

      await recordAudit(tx, {
        campusId: batch.campus_id,
        actorId: auth.user.id,
        actorRole: auth.user.role,
        eventType: "offer.accepted",
        entityType: "material_batch",
        entityId: batch.id,
        payload: { offerId: offer.id, buyerId, handoverId, agreedAmountPaise: offer.proposed_amount_paise },
      });

      return { offerId: offer.id, batchId: batch.id, status: "accepted", handoverId };
    });

    if ("error" in result && result.error) return result.error;
    return NextResponse.json(result);
  } catch (err: unknown) {
    // Handle PostgreSQL unique index violation (23505) on idx_one_accepted_offer_per_batch
    const pgCode = (err as { code?: string })?.code;
    if (pgCode === "23505") {
      return apiError(
        409,
        "CONFLICT",
        "This batch was already reserved by another buyer. Your offer has been closed."
      );
    }
    console.error("Offer accept error:", err);
    return apiError(500, "INTERNAL_ERROR", "Failed to accept offer.");
  }
}
