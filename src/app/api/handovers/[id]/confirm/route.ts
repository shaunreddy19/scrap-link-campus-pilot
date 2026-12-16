import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { newId, recordAudit, withTransaction } from "@/lib/db";

const confirmSchema = z
  .object({
    finalWeightKg: z.coerce.number().positive().max(5000).optional(),
    agreedAmountPaise: z.coerce.number().int().min(0).optional(),
    processorEnergyKwh: z.coerce.number().min(0).max(100000).optional().nullable(),
  })
  .optional();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["operator", "buyer"], request);
  if ("response" in auth) return auth.response;

  let body: { finalWeightKg?: number; agreedAmountPaise?: number; processorEnergyKwh?: number | null } | undefined;
  try {
    const raw = await request.json();
    const parsed = confirmSchema.safeParse(raw);
    if (!parsed.success) {
      return apiError(400, "VALIDATION_ERROR", "Invalid weight or amount.");
    }
    body = parsed.data;
  } catch {
    // empty body is valid — confirms current agreed details
  }

  const { id } = await context.params;

  const result = await withTransaction(async (tx) => {
    const res = await tx.query<{
      id: string;
      campus_id: string;
      batch_id: string;
      buyer_id: string;
      buyer_user_id: string;
      sender_operator_id: string | null;
      requester_id: string;
      material_category: string;
      final_weight_kg: string;
      agreed_amount_paise: number;
      operator_confirmed: boolean;
      buyer_confirmed: boolean;
      details_version: number;
      status: string;
    }>(
      `SELECT h.*, bp.user_id AS buyer_user_id, p.requester_id, mb.material_category
       FROM handovers h
       JOIN buyer_profiles bp ON bp.id = h.buyer_id
       JOIN material_batches mb ON mb.id = h.batch_id
       JOIN pickups p ON p.id = mb.pickup_id
       WHERE h.id = $1 AND h.campus_id = $2
       FOR UPDATE OF h`,
      [id, auth.user.campusId]
    );

    const h = res.rows[0];
    if (!h) return { error: apiError(404, "NOT_FOUND", "Handover not found.") };

    if (auth.user.role === "buyer" && h.buyer_id !== auth.user.buyerProfileId) {
      return {
        error: apiError(403, "FORBIDDEN", "You can only confirm handovers for your own reservations."),
      };
    }

    if (h.status === "cancelled") {
      return {
        error: apiError(409, "INVALID_TRANSITION", "This handover was cancelled."),
      };
    }

    // Idempotent check: if already completed, return the existing transaction cleanly
    if (h.status === "completed") {
      const existingTx = await tx.query<{ id: string; payment_status: string }>(
        "SELECT id, payment_status FROM transactions WHERE handover_id = $1 LIMIT 1",
        [h.id]
      );
      return {
        handoverId: h.id,
        status: "completed",
        operatorConfirmed: true,
        buyerConfirmed: true,
        transactionId: existingTx.rows[0]?.id ?? null,
        paymentStatus: existingTx.rows[0]?.payment_status ?? "pending",
        idempotent: true,
      };
    }

    let finalWeight = Number(h.final_weight_kg);
    let agreedAmount = h.agreed_amount_paise;
    let opConfirmed = h.operator_confirmed;
    let buyerConfirmed = h.buyer_confirmed;
    let detailsVersion = h.details_version;
    let detailsChanged = false;

    if (
      body?.finalWeightKg !== undefined &&
      Math.abs(body.finalWeightKg - finalWeight) > 0.0001
    ) {
      finalWeight = body.finalWeightKg;
      detailsChanged = true;
    }
    if (
      body?.agreedAmountPaise !== undefined &&
      body.agreedAmountPaise !== agreedAmount
    ) {
      agreedAmount = body.agreedAmountPaise;
      detailsChanged = true;
    }

    if (detailsChanged) {
      // Clear prior confirmations when details change
      opConfirmed = false;
      buyerConfirmed = false;
      detailsVersion += 1;
      await tx.query(
        `UPDATE handovers
         SET final_weight_kg = $1, agreed_amount_paise = $2,
             operator_confirmed = FALSE, operator_confirmed_at = NULL, operator_confirmed_by = NULL,
             buyer_confirmed = FALSE, buyer_confirmed_at = NULL, buyer_confirmed_by = NULL,
             details_version = $3, updated_at = NOW()
         WHERE id = $4`,
        [finalWeight, agreedAmount, detailsVersion, h.id]
      );
    }

    if (auth.user.role === "operator") {
      opConfirmed = true;
      await tx.query(
        `UPDATE handovers
         SET sender_operator_id = COALESCE(sender_operator_id, $1),
             operator_confirmed = TRUE, operator_confirmed_at = NOW(), operator_confirmed_by = $1,
             updated_at = NOW()
         WHERE id = $2`,
        [auth.user.id, h.id]
      );
    } else {
      buyerConfirmed = true;
      await tx.query(
        `UPDATE handovers
         SET buyer_confirmed = TRUE, buyer_confirmed_at = NOW(), buyer_confirmed_by = $1,
             updated_at = NOW()
         WHERE id = $2`,
        [auth.user.id, h.id]
      );
      if (body?.processorEnergyKwh !== undefined && body.processorEnergyKwh !== null) {
        await tx.query(
          "UPDATE material_batches SET processor_energy_kwh = $1, updated_at = NOW() WHERE id = $2",
          [body.processorEnergyKwh, h.batch_id]
        );
      }
    }

    await recordAudit(tx, {
      campusId: h.campus_id,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: `handover.confirmed_by_${auth.user.role}`,
      entityType: "handover",
      entityId: h.id,
      payload: { finalWeightKg: finalWeight, agreedAmountPaise: agreedAmount, detailsVersion },
    });

    // If both parties confirmed the same details, complete handover & create exactly one transaction
    if (opConfirmed && buyerConfirmed) {
      await tx.query(
        `UPDATE handovers
         SET status = 'completed', handover_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [h.id]
      );
      await tx.query(
        `UPDATE material_batches
         SET status = 'sold', updated_at = NOW()
         WHERE id = $1`,
        [h.batch_id]
      );

      // Guard against duplicate transaction creation
      const existingTx = await tx.query<{ id: string; payment_status: string }>(
        "SELECT id, payment_status FROM transactions WHERE handover_id = $1 LIMIT 1",
        [h.id]
      );

      let transactionId: string;
      if (existingTx.rows[0]) {
        transactionId = existingTx.rows[0].id;
      } else {
        transactionId = newId("txn");
        await tx.query(
          `INSERT INTO transactions (
             id, campus_id, handover_id, batch_id, buyer_id,
             final_weight_kg, agreed_amount_paise, payment_status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')`,
          [
            transactionId,
            h.campus_id,
            h.id,
            h.batch_id,
            h.buyer_id,
            finalWeight,
            agreedAmount,
          ]
        );

        // Create ledger entries (no real money transfers — pilot ledger only)
        const requesterCreditPaise = Math.round(agreedAmount * 0.2); // 20% hostel sustainability credit
        const campusRevenuePaise = agreedAmount - requesterCreditPaise;

        await tx.query(
          `INSERT INTO ledger_entries (id, campus_id, user_id, transaction_id, entry_type, amount_paise, description, status)
           VALUES
             ($1, $2, $3, $4, 'buyer_payable', $5, $6, 'pending'),
             ($7, $2, $8, $4, 'requester_credit', $9, $10, 'pending'),
             ($11, $2, $12, $4, 'campus_revenue', $13, $14, 'pending')`,
          [
            newId("led"),
            h.campus_id,
            h.buyer_user_id,
            transactionId,
            agreedAmount,
            `Handover payable for ${finalWeight} kg ${h.material_category} (${h.batch_id})`,
            newId("led"),
            h.requester_id,
            requesterCreditPaise,
            `Hostel sustainability recovery credit (20%) for ${finalWeight} kg ${h.material_category}`,
            newId("led"),
            h.sender_operator_id || auth.user.id,
            campusRevenuePaise,
            `Campus MRF recovery revenue (80%) for ${finalWeight} kg ${h.material_category}`,
          ]
        );

        await recordAudit(tx, {
          campusId: h.campus_id,
          actorId: auth.user.id,
          actorRole: auth.user.role,
          eventType: "transaction.created",
          entityType: "transaction",
          entityId: transactionId,
          payload: {
            handoverId: h.id,
            batchId: h.batch_id,
            finalWeightKg: finalWeight,
            agreedAmountPaise: agreedAmount,
          },
        });
      }

      return {
        handoverId: h.id,
        status: "completed",
        operatorConfirmed: true,
        buyerConfirmed: true,
        transactionId,
        paymentStatus: "pending",
      };
    }

    return {
      handoverId: h.id,
      status: "pending_confirmation",
      operatorConfirmed: opConfirmed,
      buyerConfirmed: buyerConfirmed,
      transactionId: null,
      detailsChanged,
    };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result);
}
