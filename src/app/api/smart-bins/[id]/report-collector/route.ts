import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireRole } from "@/lib/auth";
import { newId, recordAudit, withTransaction } from "@/lib/db";
import { buildScanSummary } from "@/lib/smart-bin-engine";

const reportSchema = z
  .object({
    targetCollectorId: z.string().optional().default("all"),
  })
  .optional();

/**
 * POST /api/smart-bins/[id]/report-collector
 * Sends a Smart Bin weight & camera scan report (and creates an open pickup order if none is active)
 * to a specific collector OR broadcasts to all demo collectors ("all") where the first to accept wins.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(["operator"], request);
  if ("response" in auth) return auth.response;

  let targetMode = "all";
  try {
    const raw = await request.json();
    const parsed = reportSchema.safeParse(raw);
    if (parsed.success && parsed.data?.targetCollectorId) {
      targetMode = parsed.data.targetCollectorId;
    }
  } catch {
    // default to "all"
  }

  const { id } = await context.params;

  const result = await withTransaction(async (tx) => {
    const binRes = await tx.query<{
      id: string;
      campus_id: string;
      location_id: string;
      code: string;
      label: string;
      waste_stream: string;
      location_name: string;
      bin_lat: string | null;
      bin_lng: string | null;
      loc_lat: string;
      loc_lng: string;
      current_weight_kg: string;
      pickup_threshold_kg: string;
      scanner_status: string;
      last_collected_at: string | null;
      active_pickup_id: string | null;
      active_pickup_status: string | null;
    }>(
      `SELECT sb.id, sb.campus_id, sb.location_id, sb.code, sb.label, sb.waste_stream,
              cl.name AS location_name,
              sb.latitude::text AS bin_lat, sb.longitude::text AS bin_lng,
              cl.latitude::text AS loc_lat, cl.longitude::text AS loc_lng,
              sb.current_weight_kg, sb.pickup_threshold_kg,
              sb.scanner_status, sb.last_collected_at,
              op.id AS active_pickup_id,
              op.status AS active_pickup_status
       FROM smart_bins sb
       JOIN campus_locations cl ON cl.id = sb.location_id
       LEFT JOIN pickups op ON op.source_bin_id = sb.id
         AND op.source = 'smart_bin'
         AND op.status IN ('requested', 'assigned', 'en_route')
       WHERE sb.id = $1 AND sb.campus_id = $2
       FOR UPDATE OF sb`,
      [id, auth.user.campusId]
    );

    const bin = binRes.rows[0];
    if (!bin) return { error: apiError(404, "NOT_FOUND", "Smart bin not found.") };

    // Resolve recipient collectors
    const collectorsRes = await tx.query<{ id: string; full_name: string }>(
      targetMode === "all"
        ? `SELECT u.id, u.full_name
           FROM users u
           JOIN campus_memberships m ON m.user_id = u.id
           WHERE m.campus_id = $1 AND m.role = 'collector'
           ORDER BY u.full_name`
        : `SELECT u.id, u.full_name
           FROM users u
           JOIN campus_memberships m ON m.user_id = u.id
           WHERE m.campus_id = $1 AND m.role = 'collector' AND u.id = $2`,
      targetMode === "all" ? [auth.user.campusId] : [auth.user.campusId, targetMode]
    );

    const recipients = collectorsRes.rows;
    if (recipients.length === 0) {
      return {
        error: apiError(400, "VALIDATION_ERROR", "No matching collector found on this campus."),
      };
    }

    const scanInfo = await buildScanSummary(tx, {
      binId: bin.id,
      lastCollectedAt: bin.last_collected_at,
      scannerStatus: bin.scanner_status,
      defaultWasteStream: bin.waste_stream,
    });

    const weightKg = Math.max(0.5, Number(bin.current_weight_kg ?? 0));
    const thresholdKg = Number(bin.pickup_threshold_kg ?? 20);
    const destLat = Number(bin.bin_lat ?? bin.loc_lat);
    const destLng = Number(bin.bin_lng ?? bin.loc_lng);

    let pickupId = bin.active_pickup_id;

    // Ensure there is an open pickup order for this bin so collectors can accept / start it
    if (!pickupId) {
      pickupId = newId("pkp");
      const notesText = `Dispatched from Smart Bin ${bin.code} (${bin.label}). Net weight: ${weightKg.toFixed(1)} kg. ${scanInfo.summary}`;

      await tx.query(
        `INSERT INTO pickups (
           id, campus_id, location_id, requester_id, waste_type,
           estimated_weight_kg, preferred_slot, scheduled_date, is_scheduled, notes, status,
           source, source_bin_id, detected_weight_kg, threshold_kg, scan_summary, scan_status, alert_triggered_at,
           destination_lat, destination_lng
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, 'Immediate Smart-Bin Dispatch', CURRENT_DATE, FALSE, $7, 'requested',
           'smart_bin', $8, $6, $9, $10, $11, NOW(),
           $12, $13
         )`,
        [
          pickupId,
          bin.campus_id,
          bin.location_id,
          auth.user.id,
          scanInfo.primaryWasteType,
          weightKg,
          notesText,
          bin.id,
          thresholdKg,
          scanInfo.summary,
          scanInfo.scanStatus,
          destLat,
          destLng,
        ]
      );

      await tx.query(
        `INSERT INTO pickup_status_history (id, pickup_id, from_status, to_status, changed_by, reason)
         VALUES ($1, $2, NULL, 'requested', $3, $4)`,
        [
          newId("psh"),
          pickupId,
          auth.user.id,
          targetMode === "all"
            ? `Smart Bin report sent to both collectors (${recipients.map((r) => r.full_name).join(", ")})`
            : `Smart Bin report sent to ${recipients[0].full_name}`,
        ]
      );

      await tx.query(
        "UPDATE smart_bins SET arm_state = 'triggered' WHERE id = $1",
        [bin.id]
      );

      // If a single specific collector was chosen, assign directly; if "all", leave 'requested' for first-to-accept!
      if (targetMode !== "all" && recipients.length === 1) {
        await tx.query(
          `INSERT INTO collector_assignments (id, pickup_id, collector_id, assigned_by, status, notes)
           VALUES ($1, $2, $3, $4, 'active', $5)`,
          [newId("asg"), pickupId, recipients[0].id, auth.user.id, `Direct report from ${bin.code}`]
        );
        await tx.query("UPDATE pickups SET status = 'assigned', updated_at = NOW() WHERE id = $1", [
          pickupId,
        ]);
      }
    } else if (targetMode === "all" && bin.active_pickup_status === "assigned") {
      // If operator explicitly broadcasts an already-assigned (not yet en_route) job to both collectors,
      // release the auto-assignment so both collectors compete first-to-accept!
      await tx.query(
        "UPDATE collector_assignments SET status = 'reassigned', ended_at = NOW() WHERE pickup_id = $1 AND status = 'active'",
        [pickupId]
      );
      await tx.query("UPDATE pickups SET status = 'requested', updated_at = NOW() WHERE id = $1", [
        pickupId,
      ]);
    }

    const isBroadcast = targetMode === "all" && recipients.length > 1;
    const title = isBroadcast
      ? `Open Bin Order: ${bin.code} (${weightKg.toFixed(1)} kg)`
      : `Bin Report: ${bin.code} (${weightKg.toFixed(1)} kg / ${thresholdKg.toFixed(0)} kg)`;
    const message = `${bin.location_name} · Bin ${bin.code}. Net weight: ${weightKg.toFixed(1)} kg. ${scanInfo.summary}${
      isBroadcast ? " Tap to accept before another collector claims it." : ""
    }`;

    for (const col of recipients) {
      await tx.query(
        `INSERT INTO notifications (id, campus_id, user_id, pickup_id, bin_id, title, message)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [newId("ntf"), bin.campus_id, col.id, pickupId, bin.id, title, message]
      );
    }

    await recordAudit(tx, {
      campusId: bin.campus_id,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      eventType: "smart_bin.report_sent_to_collector",
      entityType: "smart_bin",
      entityId: bin.id,
      payload: {
        targetMode,
        recipientNames: recipients.map((r) => r.full_name),
        weightKg,
        scanSummary: scanInfo.summary,
        pickupId,
        isBroadcast,
      },
    });

    return {
      ok: true,
      isBroadcast,
      recipientNames: recipients.map((r) => r.full_name),
      binCode: bin.code,
      currentWeightKg: weightKg,
      scanSummary: scanInfo.summary,
      pickupId,
    };
  });

  if ("error" in result && result.error) return result.error;
  return NextResponse.json(result, { status: 201 });
}
