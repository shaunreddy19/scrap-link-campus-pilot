import { newId, recordAudit, type DbClient } from "./db";
import type { ScanCategory, WasteType } from "./contracts";

const CATEGORY_LABELS: Record<Exclude<ScanCategory, "unknown">, string> = {
  PET: "PET bottles",
  cardboard: "cardboard",
  electronics: "electronics",
  metal: "metal",
  glass: "glass",
  organic: "wet food waste (organics)",
  mixed: "mixed recyclables",
};

export interface ScanSummaryResult {
  summary: string;
  scanStatus: "available" | "pending" | "unavailable";
  primaryWasteType: WasteType;
  recentScansCount: number;
}

export async function buildScanSummary(
  tx: DbClient,
  params: {
    binId: string;
    lastCollectedAt: string | null;
    scannerStatus: string;
    defaultWasteStream: string;
  }
): Promise<ScanSummaryResult> {
  const scansRes = await tx.query<{
    predicted_category: ScanCategory;
    status: string;
  }>(
    params.lastCollectedAt
      ? `SELECT predicted_category, status
         FROM smart_bin_scans
         WHERE bin_id = $1 AND scanned_at > $2::timestamptz
         ORDER BY scanned_at ASC`
      : `SELECT predicted_category, status
         FROM smart_bin_scans
         WHERE bin_id = $1
         ORDER BY scanned_at ASC`,
    params.lastCollectedAt ? [params.binId, params.lastCollectedAt] : [params.binId]
  );

  const scans = scansRes.rows;
  const fallbackWaste: WasteType = (
    ["PET", "cardboard", "electronics", "metal", "glass", "organic", "mixed"].includes(
      params.defaultWasteStream
    )
      ? params.defaultWasteStream
      : "mixed"
  ) as WasteType;

  if (scans.length === 0) {
    if (params.scannerStatus === "offline") {
      return {
        summary: "Scan unavailable (camera offline)",
        scanStatus: "unavailable",
        primaryWasteType: fallbackWaste,
        recentScansCount: 0,
      };
    }
    return {
      summary: "Scan pending (no deposit scans recorded yet)",
      scanStatus: "pending",
      primaryWasteType: fallbackWaste,
      recentScansCount: 0,
    };
  }

  const counts = new Map<Exclude<ScanCategory, "unknown">, number>();
  let unclassifiedCount = 0;

  for (const s of scans) {
    if (s.status !== "classified" || s.predicted_category === "unknown") {
      unclassifiedCount += 1;
    } else {
      counts.set(s.predicted_category, (counts.get(s.predicted_category) ?? 0) + 1);
    }
  }

  const detectedCats = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  const primaryWasteType: WasteType =
    detectedCats.length > 0 ? (detectedCats[0][0] as WasteType) : fallbackWaste;

  const parts: string[] = [];
  if (detectedCats.length > 0) {
    const names = detectedCats.map(([cat]) => CATEGORY_LABELS[cat]);
    const joined =
      names.length === 1
        ? names[0]
        : names.length === 2
        ? `${names[0]} and ${names[1]}`
        : `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
    parts.push(`Detected materials: ${joined}.`);
  }
  if (unclassifiedCount > 0) {
    parts.push(
      `${unclassifiedCount} ${unclassifiedCount === 1 ? "item" : "items"} unclassified.`
    );
  }
  if (params.scannerStatus === "offline") {
    parts.push("(Scanner currently offline — showing prior scans.)");
  }

  return {
    summary: parts.join(" "),
    scanStatus: "available",
    primaryWasteType,
    recentScansCount: scans.length,
  };
}

export interface IngestReadingInput {
  binId: string;
  eventId: string;
  netWeightKg: number;
  fillPct?: number | null;
  readingTimestamp?: string;
  isSimulated?: boolean;
  actorId?: string | null;
  actorRole?: string | null;
}

export interface IngestReadingOutcome {
  ignored: boolean;
  ignoreReason?: "duplicate_event" | "older_than_latest";
  binId: string;
  code: string;
  currentWeightKg: number;
  pickupThresholdKg: number;
  armState: string;
  consecutiveAboveThreshold: number;
  stabilityWindowReadings: number;
  pickupTriggered: boolean;
  pickupUpdated: boolean;
  pickupId: string | null;
  assignedCollectorName: string | null;
  rearmed: boolean;
  flaggedNeedsCheck: boolean;
  simulated: boolean;
}

export async function ingestSmartBinReading(
  tx: DbClient,
  input: IngestReadingInput
): Promise<IngestReadingOutcome> {
  // 1. Lock bin row to serialize concurrent sensor pings
  const binRes = await tx.query<{
    id: string;
    campus_id: string;
    location_id: string;
    location_name: string;
    bin_latitude: string | null;
    bin_longitude: string | null;
    loc_latitude: string;
    loc_longitude: string;
    code: string;
    label: string;
    waste_stream: string;
    pickup_threshold_kg: string;
    reset_threshold_kg: string;
    stability_window_readings: number;
    current_weight_kg: string;
    current_fill_pct: string | null;
    consecutive_above_threshold: number;
    consecutive_below_reset: number;
    scanner_status: string;
    arm_state: string;
    last_reading_at: string;
    last_collected_at: string | null;
    preferred_collector_id: string | null;
  }>(
    `SELECT sb.*, cl.name AS location_name,
            sb.latitude::text AS bin_latitude, sb.longitude::text AS bin_longitude,
            cl.latitude::text AS loc_latitude, cl.longitude::text AS loc_longitude
     FROM smart_bins sb
     JOIN campus_locations cl ON cl.id = sb.location_id
     WHERE sb.id = $1
     FOR UPDATE OF sb`,
    [input.binId]
  );

  const bin = binRes.rows[0];
  if (!bin) {
    throw new Error("SMART_BIN_NOT_FOUND");
  }

  const thresholdKg = Number(bin.pickup_threshold_kg);
  const resetKg = Number(bin.reset_threshold_kg);
  const stabilityWindow = Math.max(1, bin.stability_window_readings);

  // 2. Duplicate event check
  const dupRes = await tx.query<{ id: string }>(
    "SELECT id FROM smart_bin_readings WHERE event_id = $1 LIMIT 1",
    [input.eventId]
  );
  if (dupRes.rows[0]) {
    return {
      ignored: true,
      ignoreReason: "duplicate_event",
      binId: bin.id,
      code: bin.code,
      currentWeightKg: Number(bin.current_weight_kg),
      pickupThresholdKg: thresholdKg,
      armState: bin.arm_state,
      consecutiveAboveThreshold: bin.consecutive_above_threshold,
      stabilityWindowReadings: stabilityWindow,
      pickupTriggered: false,
      pickupUpdated: false,
      pickupId: null,
      assignedCollectorName: null,
      rearmed: false,
      flaggedNeedsCheck: false,
      simulated: Boolean(input.isSimulated),
    };
  }

  // 3. Out-of-order timestamp guard
  const readingDate = input.readingTimestamp ? new Date(input.readingTimestamp) : new Date();
  const latestDate = new Date(bin.last_reading_at);
  if (!Number.isNaN(readingDate.getTime()) && readingDate.getTime() < latestDate.getTime() - 1000) {
    // Store in history for auditability without overwriting latest state
    await tx.query(
      `INSERT INTO smart_bin_readings (id, bin_id, event_id, net_weight_kg, fill_pct, alert_triggered, is_simulated, reading_timestamp, recorded_at)
       VALUES ($1, $2, $3, $4, $5, FALSE, $6, $7::timestamptz, NOW())`,
      [
        newId("read"),
        bin.id,
        input.eventId,
        input.netWeightKg,
        input.fillPct ?? null,
        Boolean(input.isSimulated),
        readingDate.toISOString(),
      ]
    );
    return {
      ignored: true,
      ignoreReason: "older_than_latest",
      binId: bin.id,
      code: bin.code,
      currentWeightKg: Number(bin.current_weight_kg),
      pickupThresholdKg: thresholdKg,
      armState: bin.arm_state,
      consecutiveAboveThreshold: bin.consecutive_above_threshold,
      stabilityWindowReadings: stabilityWindow,
      pickupTriggered: false,
      pickupUpdated: false,
      pickupId: null,
      assignedCollectorName: null,
      rearmed: false,
      flaggedNeedsCheck: false,
      simulated: Boolean(input.isSimulated),
    };
  }

  const nextFillPct =
    input.fillPct !== undefined && input.fillPct !== null
      ? input.fillPct
      : bin.current_fill_pct !== null
      ? Number(bin.current_fill_pct)
      : null;
  const weightOverThreshold = input.netWeightKg >= thresholdKg;
  const fillAlert = nextFillPct !== null && nextFillPct >= 80;
  const alertActive = weightOverThreshold || fillAlert;

  // Record reading history
  await tx.query(
    `INSERT INTO smart_bin_readings (id, bin_id, event_id, net_weight_kg, fill_pct, alert_triggered, is_simulated, reading_timestamp, recorded_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, NOW())`,
    [
      newId("read"),
      bin.id,
      input.eventId,
      input.netWeightKg,
      input.fillPct ?? null,
      alertActive,
      Boolean(input.isSimulated),
      readingDate.toISOString(),
    ]
  );

  // Check for existing open automatic pickup
  const openPkpRes = await tx.query<{
    id: string;
    status: string;
    collector_name: string | null;
  }>(
    `SELECT p.id, p.status, u.full_name AS collector_name
     FROM pickups p
     LEFT JOIN collector_assignments ca ON ca.pickup_id = p.id AND ca.status = 'active'
     LEFT JOIN users u ON u.id = ca.collector_id
     WHERE p.source = 'smart_bin'
       AND p.source_bin_id = $1
       AND p.status IN ('requested', 'assigned', 'en_route')
     LIMIT 1`,
    [bin.id]
  );
  const openPickup = openPkpRes.rows[0] ?? null;

  let nextArmState = bin.arm_state;
  let nextAbove = bin.consecutive_above_threshold;
  let nextBelow = bin.consecutive_below_reset;
  let pickupTriggered = false;
  let pickupUpdated = false;
  let pickupId: string | null = openPickup?.id ?? null;
  let assignedCollectorName: string | null = openPickup?.collector_name ?? null;
  let rearmed = false;
  let flaggedNeedsCheck = false;

  const scanInfo = await buildScanSummary(tx, {
    binId: bin.id,
    lastCollectedAt: bin.last_collected_at,
    scannerStatus: bin.scanner_status,
    defaultWasteStream: bin.waste_stream,
  });

  // State Machine
  if (openPickup) {
    // At most one open automatic pickup per bin — update existing job without duplicating
    nextArmState = "triggered";
    await tx.query(
      `UPDATE pickups
       SET detected_weight_kg = $1,
           estimated_weight_kg = $1,
           scan_summary = $2,
           scan_status = $3,
           updated_at = NOW()
       WHERE id = $4`,
      [Math.max(0.1, input.netWeightKg), scanInfo.summary, scanInfo.scanStatus, openPickup.id]
    );
    pickupUpdated = true;
  } else if (bin.arm_state === "awaiting_reset" || bin.arm_state === "needs_check") {
    if (input.netWeightKg < resetKg) {
      nextBelow = input.netWeightKg <= 0.5 ? stabilityWindow : bin.consecutive_below_reset + 1;
      if (nextBelow >= stabilityWindow) {
        nextArmState = "armed";
        nextAbove = 0;
        nextBelow = 0;
        rearmed = true;
        await recordAudit(tx, {
          campusId: bin.campus_id,
          actorId: input.actorId ?? null,
          actorRole: input.actorRole ?? "device",
          eventType: "smart_bin.rearmed",
          entityType: "smart_bin",
          entityId: bin.id,
          payload: { code: bin.code, netWeightKg: input.netWeightKg, resetThresholdKg: resetKg },
        });
        // Append bin_reset milestone to the most recent completed pickup for this bin
        const lastPkp = await tx.query<{ id: string }>(
          `SELECT id FROM pickups
           WHERE source = 'smart_bin' AND source_bin_id = $1 AND status = 'collected'
           ORDER BY updated_at DESC LIMIT 1`,
          [bin.id]
        );
        if (lastPkp.rows[0]) {
          const opRes = await tx.query<{ user_id: string }>(
            "SELECT user_id FROM campus_memberships WHERE campus_id = $1 AND role = 'operator' LIMIT 1",
            [bin.campus_id]
          );
          await tx.query(
            `INSERT INTO pickup_status_history (id, pickup_id, from_status, to_status, changed_by, reason)
             VALUES ($1, $2, 'collected', 'bin_reset', $3, $4)`,
            [
              newId("psh"),
              lastPkp.rows[0].id,
              input.actorId || opRes.rows[0]?.user_id || "user-operator-1",
              `Bin ${bin.code} emptied (${input.netWeightKg.toFixed(1)} kg < ${resetKg.toFixed(1)} kg reset level) and rearmed`,
            ]
          );
        }
      }
    } else {
      // High weight persists after collection -> flag for operator inspection
      nextBelow = 0;
      if (bin.arm_state !== "needs_check") {
        nextArmState = "needs_check";
        flaggedNeedsCheck = true;
        const opRes = await tx.query<{ user_id: string }>(
          "SELECT user_id FROM campus_memberships WHERE campus_id = $1 AND role = 'operator' LIMIT 1",
          [bin.campus_id]
        );
        if (opRes.rows[0]) {
          await tx.query(
            `INSERT INTO notifications (id, campus_id, user_id, bin_id, title, message)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              newId("ntf"),
              bin.campus_id,
              opRes.rows[0].user_id,
              bin.id,
              `Check required: ${bin.code} still heavy after collection`,
              `${bin.location_name} · Bin ${bin.code} still reports ${input.netWeightKg.toFixed(1)} kg after collection (reset level: < ${resetKg.toFixed(1)} kg). Please inspect.`,
            ]
          );
        }
      }
    }
  } else {
    // Armed state: check stability window before triggering automatic pickup
    if (input.netWeightKg >= thresholdKg) {
      nextAbove = bin.consecutive_above_threshold + 1;
      if (nextAbove >= stabilityWindow) {
        // Trigger automatic pickup!
        const opRes = await tx.query<{ user_id: string }>(
          "SELECT user_id FROM campus_memberships WHERE campus_id = $1 AND role = 'operator' LIMIT 1",
          [bin.campus_id]
        );
        const systemActorId = input.actorId || opRes.rows[0]?.user_id || "user-operator-1";

        const newPickupId = newId("pkp");
        const slotLabel = "Immediate Smart-Bin Dispatch";
        const notesText = `Auto-generated from Smart Bin ${bin.code} (${bin.label}). Net weight: ${input.netWeightKg.toFixed(1)} kg (threshold ${thresholdKg.toFixed(1)} kg). ${scanInfo.summary}`;

        const destLat = Number(bin.bin_latitude ?? bin.loc_latitude);
        const destLng = Number(bin.bin_longitude ?? bin.loc_longitude);

        await tx.query(
          `INSERT INTO pickups (
             id, campus_id, location_id, requester_id, waste_type,
             estimated_weight_kg, preferred_slot, scheduled_date, is_scheduled, notes, status,
             source, source_bin_id, detected_weight_kg, threshold_kg, scan_summary, scan_status, alert_triggered_at,
             destination_lat, destination_lng
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, CURRENT_DATE, FALSE, $8, 'requested',
             'smart_bin', $9, $6, $10, $11, $12, NOW(),
             $13, $14
           )`,
          [
            newPickupId,
            bin.campus_id,
            bin.location_id,
            systemActorId,
            scanInfo.primaryWasteType,
            input.netWeightKg,
            slotLabel,
            notesText,
            bin.id,
            thresholdKg,
            scanInfo.summary,
            scanInfo.scanStatus,
            destLat,
            destLng,
          ]
        );

        // Timeline step 1 & 2: threshold reached -> request created
        await tx.query(
          `INSERT INTO pickup_status_history (id, pickup_id, from_status, to_status, changed_by, reason)
           VALUES
             ($1, $2, NULL, 'threshold_reached', $3, $4),
             ($5, $2, 'threshold_reached', 'requested', $3, $6)`,
          [
            newId("psh"),
            newPickupId,
            systemActorId,
            `Bin ${bin.code} reached stable net weight ${input.netWeightKg.toFixed(1)} kg (threshold ${thresholdKg.toFixed(1)} kg)`,
            newId("psh"),
            `Automatic Smart Bin pickup created (${scanInfo.summary})`,
          ]
        );

        // Select an available collector covering this campus/route
        const colRes = await tx.query<{
          id: string;
          full_name: string;
          active_jobs: string;
        }>(
          `SELECT u.id, u.full_name,
                  COUNT(ca.id) FILTER (WHERE ca.status = 'active')::text AS active_jobs
           FROM users u
           JOIN campus_memberships m ON m.user_id = u.id
           LEFT JOIN collector_assignments ca ON ca.collector_id = u.id AND ca.status = 'active'
           WHERE m.campus_id = $1 AND m.role = 'collector'
           GROUP BY u.id
           HAVING COUNT(ca.id) FILTER (WHERE ca.status = 'active') < 5
           ORDER BY (CASE WHEN u.id = $2 THEN 0 ELSE 1 END), COUNT(ca.id) FILTER (WHERE ca.status = 'active') ASC, u.id ASC
           LIMIT 1`,
          [bin.campus_id, bin.preferred_collector_id ?? ""]
        );

        const chosenCollector = colRes.rows[0];
        if (chosenCollector) {
          const assignmentId = newId("asg");
          await tx.query(
            `INSERT INTO collector_assignments (id, pickup_id, collector_id, assigned_by, status, notes)
             VALUES ($1, $2, $3, $4, 'active', $5)`,
            [
              assignmentId,
              newPickupId,
              chosenCollector.id,
              systemActorId,
              `Auto-assigned for Smart Bin ${bin.code}`,
            ]
          );
          await tx.query(
            "UPDATE pickups SET status = 'assigned', updated_at = NOW() WHERE id = $1",
            [newPickupId]
          );
          await tx.query(
            `INSERT INTO pickup_status_history (id, pickup_id, from_status, to_status, changed_by, reason)
             VALUES
               ($1, $2, 'requested', 'assigned', $3, $4),
               ($5, $2, 'assigned', 'collector_notified', $3, $6)`,
            [
              newId("psh"),
              newPickupId,
              systemActorId,
              `Auto-assigned to route collector ${chosenCollector.full_name}`,
              newId("psh"),
              `In-app notification sent to ${chosenCollector.full_name}`,
            ]
          );

          // In-app notification for assigned collector
          const notifMessage = `${bin.location_name} · Bin ${bin.code} is ready for pickup. Weight: ${input.netWeightKg.toFixed(1)} kg. ${scanInfo.summary}`;
          await tx.query(
            `INSERT INTO notifications (id, campus_id, user_id, pickup_id, bin_id, title, message)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              newId("ntf"),
              bin.campus_id,
              chosenCollector.id,
              newPickupId,
              bin.id,
              `Smart Bin Ready: ${bin.code} (${input.netWeightKg.toFixed(1)} kg)`,
              notifMessage,
            ]
          );
          assignedCollectorName = chosenCollector.full_name;
        } else if (opRes.rows[0]) {
          // No collector available -> notify operator
          await tx.query(
            `INSERT INTO notifications (id, campus_id, user_id, pickup_id, bin_id, title, message)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              newId("ntf"),
              bin.campus_id,
              opRes.rows[0].user_id,
              newPickupId,
              bin.id,
              `Unassigned Smart Bin Pickup: ${bin.code}`,
              `${bin.location_name} · Bin ${bin.code} reached ${input.netWeightKg.toFixed(1)} kg, but no collector was available. Queued for manual assignment.`,
            ]
          );
        }

        await recordAudit(tx, {
          campusId: bin.campus_id,
          actorId: systemActorId,
          actorRole: input.actorRole ?? "device",
          eventType: "smart_bin.autopickup_triggered",
          entityType: "pickup",
          entityId: newPickupId,
          payload: {
            binId: bin.id,
            binCode: bin.code,
            netWeightKg: input.netWeightKg,
            thresholdKg,
            assignedCollectorName,
            scanSummary: scanInfo.summary,
            simulated: Boolean(input.isSimulated),
          },
        });

        nextArmState = "triggered";
        pickupTriggered = true;
        pickupId = newPickupId;
      }
    } else {
      nextAbove = 0;
    }
  }

  // Persist updated smart bin state
  await tx.query(
    `UPDATE smart_bins
     SET current_weight_kg = $1,
         current_fill_pct = COALESCE($2, current_fill_pct),
         alert_active = $3,
         consecutive_above_threshold = $4,
         consecutive_below_reset = $5,
         arm_state = $6,
         device_status = 'online',
         last_reading_at = $7::timestamptz,
         is_simulated = $8
     WHERE id = $9`,
    [
      input.netWeightKg,
      input.fillPct ?? null,
      alertActive,
      nextAbove,
      nextBelow,
      nextArmState,
      readingDate.toISOString(),
      Boolean(input.isSimulated),
      bin.id,
    ]
  );

  return {
    ignored: false,
    binId: bin.id,
    code: bin.code,
    currentWeightKg: input.netWeightKg,
    pickupThresholdKg: thresholdKg,
    armState: nextArmState,
    consecutiveAboveThreshold: nextAbove,
    stabilityWindowReadings: stabilityWindow,
    pickupTriggered,
    pickupUpdated,
    pickupId,
    assignedCollectorName,
    rearmed,
    flaggedNeedsCheck,
    simulated: Boolean(input.isSimulated),
  };
}

export interface IngestScanInput {
  binId: string;
  eventId: string;
  predictedCategory: ScanCategory;
  confidence?: number | null;
  imageRef?: string | null;
  status?: "classified" | "unknown" | "pending";
  scannedAt?: string;
  isSimulated?: boolean;
}

export async function ingestSmartBinScan(tx: DbClient, input: IngestScanInput) {
  const binRes = await tx.query<{
    id: string;
    campus_id: string;
    code: string;
    waste_stream: string;
    last_collected_at: string | null;
    scanner_status: string;
  }>("SELECT id, campus_id, code, waste_stream, last_collected_at, scanner_status FROM smart_bins WHERE id = $1 FOR UPDATE", [
    input.binId,
  ]);
  const bin = binRes.rows[0];
  if (!bin) throw new Error("SMART_BIN_NOT_FOUND");

  const dup = await tx.query<{ id: string }>(
    "SELECT id FROM smart_bin_scans WHERE event_id = $1 LIMIT 1",
    [input.eventId]
  );
  if (dup.rows[0]) {
    return { ignored: true, reason: "duplicate_event" as const };
  }

  const effectiveStatus =
    input.status ?? (input.predictedCategory === "unknown" ? "unknown" : "classified");
  const scanId = newId("scn");
  const scanTime = input.scannedAt ? new Date(input.scannedAt).toISOString() : new Date().toISOString();

  await tx.query(
    `INSERT INTO smart_bin_scans (id, bin_id, campus_id, event_id, predicted_category, confidence, image_ref, status, is_simulated, scanned_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz)`,
    [
      scanId,
      bin.id,
      bin.campus_id,
      input.eventId,
      input.predictedCategory,
      input.confidence ?? null,
      input.imageRef ?? null,
      effectiveStatus,
      Boolean(input.isSimulated),
      scanTime,
    ]
  );

  // Mark scanner online since a scan arrived
  if (bin.scanner_status === "offline") {
    await tx.query("UPDATE smart_bins SET scanner_status = 'online' WHERE id = $1", [bin.id]);
  }

  const summary = await buildScanSummary(tx, {
    binId: bin.id,
    lastCollectedAt: bin.last_collected_at,
    scannerStatus: "online",
    defaultWasteStream: bin.waste_stream,
  });

  // If an open automatic pickup already exists (e.g., scan arrived late), attach updated summary
  const updatedOpen = await tx.query<{ id: string }>(
    `UPDATE pickups
     SET scan_summary = $1, scan_status = $2, waste_type = $3, updated_at = NOW()
     WHERE source = 'smart_bin'
       AND source_bin_id = $4
       AND status IN ('requested', 'assigned', 'en_route')
     RETURNING id`,
    [summary.summary, summary.scanStatus, summary.primaryWasteType, bin.id]
  );

  return {
    ignored: false,
    scanId,
    binId: bin.id,
    summary: summary.summary,
    scanStatus: summary.scanStatus,
    attachedToPickupId: updatedOpen.rows[0]?.id ?? null,
    simulated: Boolean(input.isSimulated),
  };
}
