import fs from "fs";
import path from "path";
import crypto from "crypto";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { PGlite } from "@electric-sql/pglite";

export interface DbClient {
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number }>;
}

interface GlobalDbState {
  pgPool?: Pool;
  pglite?: PGlite;
  initPromise?: Promise<void>;
  txQueue?: Promise<unknown>;
}

const globalForDb = globalThis as unknown as { __scrapLinkDb?: GlobalDbState };
if (!globalForDb.__scrapLinkDb) {
  globalForDb.__scrapLinkDb = {};
}
const state = globalForDb.__scrapLinkDb;

export function hashPassword(password: string): string {
  return crypto
    .createHash("sha256")
    .update(`scraplink-salt:${password}`)
    .digest("hex");
}

function getSqlFile(relativePath: string): string {
  const fullPath = path.join(process.cwd(), relativePath);
  return fs.readFileSync(fullPath, "utf8");
}

async function ensureInitialized(): Promise<void> {
  if (state.initPromise) {
    return state.initPromise;
  }

  state.initPromise = (async () => {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (databaseUrl) {
      if (!state.pgPool) {
        state.pgPool = new Pool({ connectionString: databaseUrl });
      }
      // Run schema migrations & seed idempotently
      const schemaSql = getSqlFile("supabase/migrations/001_schema.sql");
      await state.pgPool.query(schemaSql);
      const { rows } = await state.pgPool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM campuses"
      );
      if (Number(rows[0]?.count ?? 0) === 0) {
        const seedSql = getSqlFile("supabase/seed.sql");
        await state.pgPool.query(seedSql);
      }
      const autoPickupSql = getSqlFile("supabase/migrations/003_smart_bin_autopickup.sql");
      await state.pgPool.query(autoPickupSql);
      const kpiSql = getSqlFile("supabase/migrations/004_kpi_impact_operations.sql");
      await state.pgPool.query(kpiSql);
      const mapsSql = getSqlFile("supabase/migrations/005_iiitg_maps_and_trips.sql");
      await state.pgPool.query(mapsSql);
      const playbackSql = getSqlFile("supabase/migrations/006_demo_trip_playback.sql");
      await state.pgPool.query(playbackSql);
      const organicsSql = getSqlFile("supabase/migrations/007_organics_bioenergy.sql");
      await state.pgPool.query(organicsSql);
      const fiveBuyersSql = getSqlFile("supabase/migrations/008_five_buyers_all_streams.sql");
      await state.pgPool.query(fiveBuyersSql);
      const residentCalSql = getSqlFile("supabase/migrations/009_resident_calendar_otp_ai_access.sql");
      await state.pgPool.query(residentCalSql);
      await syncDemoPasswordHash(async (sql, params) => {
        const res = await state.pgPool!.query(sql, params);
        return { rows: res.rows, rowCount: res.rowCount ?? 0 };
      });
    } else {
      if (!state.pglite) {
        const dataDir =
          process.env.PGLITE_DATA_DIR ||
          (process.env.VERCEL
            ? "/tmp/scraplink-pglite"
            : path.join(process.cwd(), ".data", "pglite"));
        fs.mkdirSync(dataDir, { recursive: true });
        state.pglite = new PGlite(dataDir);
        await state.pglite.waitReady;
      }
      const schemaSql = getSqlFile("supabase/migrations/001_schema.sql");
      await state.pglite.exec(schemaSql);
      const check = await state.pglite.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM campuses"
      );
      if (Number(check.rows[0]?.count ?? 0) === 0) {
        const seedSql = getSqlFile("supabase/seed.sql");
        await state.pglite.exec(seedSql);
      }
      const autoPickupSql = getSqlFile("supabase/migrations/003_smart_bin_autopickup.sql");
      await state.pglite.exec(autoPickupSql);
      const kpiSql = getSqlFile("supabase/migrations/004_kpi_impact_operations.sql");
      await state.pglite.exec(kpiSql);
      const mapsSql = getSqlFile("supabase/migrations/005_iiitg_maps_and_trips.sql");
      await state.pglite.exec(mapsSql);
      const playbackSql = getSqlFile("supabase/migrations/006_demo_trip_playback.sql");
      await state.pglite.exec(playbackSql);
      const organicsSql = getSqlFile("supabase/migrations/007_organics_bioenergy.sql");
      await state.pglite.exec(organicsSql);
      const fiveBuyersSql = getSqlFile("supabase/migrations/008_five_buyers_all_streams.sql");
      await state.pglite.exec(fiveBuyersSql);
      const residentCalSql = getSqlFile("supabase/migrations/009_resident_calendar_otp_ai_access.sql");
      await state.pglite.exec(residentCalSql);
      await syncDemoPasswordHash(async (sql, params) => {
        const res = await state.pglite!.query(sql, params);
        return { rows: res.rows as QueryResultRow[], rowCount: res.affectedRows ?? res.rows.length };
      });
    }
  })().catch((err) => {
    state.initPromise = undefined;
    throw err;
  });

  return state.initPromise;
}

async function syncDemoPasswordHash(
  execQuery: (sql: string, params?: unknown[]) => Promise<{ rows: QueryResultRow[]; rowCount: number }>
) {
  const correctHash = hashPassword("scraplink2026");
  await execQuery(
    "UPDATE users SET password_hash = $1 WHERE is_demo = TRUE AND password_hash <> $1",
    [correctHash]
  );
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params?: unknown[]
): Promise<{ rows: T[]; rowCount: number }> {
  await ensureInitialized();
  if (state.pgPool) {
    const res = await state.pgPool.query<T>(sql, params);
    return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
  }
  const res = await state.pglite!.query<T>(sql, params);
  return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
}

/**
 * Runs a callback inside an ACID PostgreSQL transaction.
 * For PGlite (single embedded connection), serializes concurrent transactions cleanly
 * so simultaneous requests (e.g., dual buyer offer acceptance or concurrent batch creation)
 * observe strict serializable isolation without connection contention.
 */
export async function withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
  await ensureInitialized();

  if (state.pgPool) {
    const client: PoolClient = await state.pgPool.connect();
    try {
      await client.query("BEGIN");
      const txClient: DbClient = {
        async query<R extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]) {
          const res = await client.query<R>(sql, params);
          return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
        },
      };
      const result = await fn(txClient);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  // PGlite transaction queue for true atomic concurrency control
  const prev = state.txQueue ?? Promise.resolve();
  let releaseNext!: () => void;
  const next = new Promise<void>((resolve) => {
    releaseNext = resolve;
  });
  state.txQueue = prev.then(() => next);

  await prev;
  try {
    return await state.pglite!.transaction(async (pgTx) => {
      const txClient: DbClient = {
        async query<R extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]) {
          const res = await pgTx.query<R>(sql, params);
          return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
        },
      };
      return await fn(txClient);
    });
  } finally {
    releaseNext();
  }
}

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString("hex")}`;
}

export async function recordAudit(
  tx: DbClient,
  params: {
    campusId: string;
    actorId: string | null;
    actorRole: string | null;
    eventType: string;
    entityType: string;
    entityId: string;
    payload?: Record<string, unknown>;
  }
): Promise<void> {
  await tx.query(
    `INSERT INTO audit_events (id, campus_id, actor_id, actor_role, event_type, entity_type, entity_id, payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [
      newId("aud"),
      params.campusId,
      params.actorId,
      params.actorRole,
      params.eventType,
      params.entityType,
      params.entityId,
      JSON.stringify(params.payload ?? {}),
    ]
  );
}
