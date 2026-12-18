#!/usr/bin/env node

import { getSql, loadLocalEnv } from "../shared/database.js";
import { getR2Config } from "../shared/cloudflare-r2.js";

// Neon is opgehoogd naar 1 GB. De oude 512 MB gaf een scheef gebruikt-percentage
// (en daarmee een te laat of juist vals alarm) in dit rapport.
const DEFAULT_LIMIT_BYTES = 1024 * 1024 * 1024;
const LIMIT_BYTES = Number(process.env.NEON_STORAGE_LIMIT_BYTES || process.env.DATABASE_STORAGE_LIMIT_BYTES || DEFAULT_LIMIT_BYTES);
// Pressure mode vanaf 70%: eerder afgeleide caches opruimen houdt de database
// ruim onder de gratis 1 GB-limiet en voorkomt zware nood-vacuums.
const WARNING_RATIO = Number(process.env.NEON_STORAGE_WARNING_RATIO || 0.7);
const CRITICAL_RATIO = Number(process.env.NEON_STORAGE_CRITICAL_RATIO || 0.95);
const APPLY = process.argv.includes("--apply");
const FAIL_ON_CRITICAL = process.env.NEON_STORAGE_FAIL_ON_CRITICAL !== "false";
const ARCHIVES_VERIFIED = process.env.NEON_STORAGE_ARCHIVES_VERIFIED === "true";

function formatLimit(bytes) {
  if (bytes >= 1024 * 1024 * 1024) return `${Number((bytes / 1024 / 1024 / 1024).toFixed(2))} GB`;
  return `${Math.round(bytes / 1024 / 1024)} MB`;
}

loadLocalEnv(process.cwd());
const sql = getSql();
if (!sql) {
  process.stderr.write("DATABASE_URL of POSTGRES_URL ontbreekt.\n");
  process.exit(2);
}

async function measure() {
  const [database] = await sql.query(`
    select pg_database_size(current_database())::bigint as bytes,
      pg_size_pretty(pg_database_size(current_database())) as pretty
  `);
  const tables = await sql.query(`
    select relname as table_name,
      n_live_tup::bigint as rows,
      n_dead_tup::bigint as dead_rows,
      pg_total_relation_size(relid)::bigint as bytes,
      pg_size_pretty(pg_total_relation_size(relid)) as total_size
    from pg_stat_user_tables
    order by pg_total_relation_size(relid) desc
    limit 20
  `);
  const segments = await sql.query(`
    select segment_group, count(*)::int as rows,
      coalesce(sum(payload_bytes), 0)::bigint as payload_bytes,
      pg_size_pretty(coalesce(sum(payload_bytes), 0)) as payload_size,
      min(updated_at) as oldest, max(updated_at) as newest
    from app_state_segments
    group by segment_group
    order by coalesce(sum(payload_bytes), 0) desc
  `);
  const bytes = Number(database?.bytes || 0);
  return {
    database: {
      bytes,
      pretty: database?.pretty || "0 bytes",
      limitBytes: LIMIT_BYTES,
      limitPretty: formatLimit(LIMIT_BYTES),
      usedPercent: Number(((bytes / LIMIT_BYTES) * 100).toFixed(2)),
      status: bytes >= LIMIT_BYTES * CRITICAL_RATIO ? "critical" : bytes >= LIMIT_BYTES * WARNING_RATIO ? "warning" : "healthy",
    },
    tables,
    appStateSegments: segments,
  };
}

const before = await measure();
const cleanup = [];
// Een volle database mag het opruimen niet blokkeren: anders kan de
// herstelworkflow precies datgene niet doen wat de opslaglimiet moet oplossen
// (dat gebeurde bij 1024 MB: elke run stopte op deze gate). Canonieke rijen
// (wedstrijden, uitslagen, H2H, odds, snapshots) worden hier nooit verwijderd;
// alleen afgeleide caches en audit-historie.
const archiveGate = {
  archivesVerified: ARCHIVES_VERIFIED,
  r2Configured: getR2Config().configured,
  canonicalCompactionBlocked: APPLY && before.database.status === "critical" && (!ARCHIVES_VERIFIED || !getR2Config().configured),
};
if (APPLY) {
  // These rows are derived caches or monitoring history. Canonical football and model data is retained.
  const pressureBeforeCleanup = before.database.bytes >= LIMIT_BYTES * WARNING_RATIO;
  const criticalBeforeCleanup = before.database.status === "critical";
  const backupRetention = pressureBeforeCleanup ? 1 : 3;
  const appStateRetentionDays = criticalBeforeCleanup ? 1 : pressureBeforeCleanup ? 2 : 3;
  // Bij critical is de nood hoog: bewaar alleen wat de eerstvolgende runs nodig hebben.
  const auditRetentionDays = criticalBeforeCleanup ? 30 : 400;
  const appStateCacheDays = criticalBeforeCleanup ? 1 : 2;
  cleanup.push({
    target: "stale prediction snapshot cache chunks",
    rows: Number((await sql.query(`
      with deleted as (
        delete from app_state_segments
        where segment_group = 'predictionSnapshots'
          and updated_at < now() - ($1::text || ' days')::interval
        returning 1
      ) select count(*)::int as rows from deleted
    `, [appStateRetentionDays]))[0]?.rows || 0),
  });
  if (pressureBeforeCleanup) {
    cleanup.push({
      target: "non-canonical app state cache older than pressure window",
      rows: Number((await sql.query(`
        with deleted as (
          delete from app_state_segments
          where segment_group in ('root', 'matches', 'predictions')
            and updated_at < now() - ($1::int || ' days')::interval
          returning 1
        ) select count(*)::int as rows from deleted
      `, [appStateCacheDays]))[0]?.rows || 0),
    });
  }
  cleanup.push({
    target: "old prediction source audit rows beyond retention",
    rows: Number((await sql.query(`
      with deleted as (
        delete from source_audit
        where as_of < now() - ($1::int || ' days')::interval
        returning 1
      ) select count(*)::int as rows from deleted
    `, [auditRetentionDays]))[0]?.rows || 0),
  });
  cleanup.push({
    target: "old match/prediction cache segments",
    rows: Number((await sql.query(`
      with deleted as (
        delete from app_state_segments
        where segment_group in ('matches', 'predictions')
          and segment_key ~ '^\\d{4}-\\d{2}-\\d{2}$'
          and segment_key::date < current_date - 400
        returning 1
      ) select count(*)::int as rows from deleted
    `))[0]?.rows || 0),
  });
  cleanup.push({
    target: "old integrity metrics",
    rows: Number((await sql.query(`
      with deleted as (
        delete from integrity_metric_snapshots
        where captured_at < now() - ($1::int || ' days')::interval
        returning 1
      ) select count(*)::int as rows from deleted
    `, [auditRetentionDays]))[0]?.rows || 0),
  });
  cleanup.push({
    target: "old provider trust history",
    rows: Number((await sql.query(`
      with deleted as (
        delete from provider_trust_history
        where captured_at < now() - ($1::int || ' days')::interval
        returning 1
      ) select count(*)::int as rows from deleted
    `, [auditRetentionDays]))[0]?.rows || 0),
  });
  cleanup.push({
    target: `encrypted recovery backups beyond latest ${backupRetention} per type`,
    rows: Number((await sql.query(`
      with ranked as (
        select backup_id,
          row_number() over (partition by backup_type order by created_at desc, backup_id desc) as retention_rank
        from encrypted_database_backups
      ), deleted as (
        delete from encrypted_database_backups b
        using ranked r
        where b.backup_id = r.backup_id and r.retention_rank > $1
        returning 1
      ) select count(*)::int as rows from deleted
    `, [backupRetention]))[0]?.rows || 0),
  });
  for (const table of ["app_state_segments", "encrypted_database_backups", "source_audit", "integrity_metric_snapshots", "provider_trust_history"]) {
    try {
      await sql.query(`vacuum (analyze) ${table}`);
      cleanup.push({ target: `vacuum analyze ${table}`, rows: 0 });
    } catch (error) {
      cleanup.push({ target: `vacuum analyze ${table}`, error: error.message });
    }
  }
  if (pressureBeforeCleanup) {
    for (const table of [
      "encrypted_database_backups",
      "app_state_segments",
      "source_records",
      "historical_odds_snapshots",
      "h2h_edges",
      "prediction_snapshots",
    ]) {
      try {
        await sql.query(`vacuum (full, analyze) ${table}`);
        cleanup.push({ target: `vacuum full analyze ${table}`, rows: 0 });
      } catch (error) {
        cleanup.push({ target: `vacuum full analyze ${table}`, error: error.message });
      }
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let after = APPLY ? await measure() : before;
let recheck = null;
if (APPLY && after.database.status === "critical") {
  // VACUUM FULL can briefly inflate pg_database_size while relation rewrites settle.
  // Recheck once before failing the workflow so transient maintenance bloat does not
  // create a false critical alert.
  await sleep(Number(process.env.NEON_STORAGE_CRITICAL_RECHECK_MS || 5000));
  recheck = await measure();
  if (recheck.database.bytes <= after.database.bytes) {
    after = recheck;
  }
}
const report = {
  generatedAt: new Date().toISOString(),
  mode: APPLY ? "apply" : "audit",
  policy: {
    storageLimit: formatLimit(LIMIT_BYTES),
    warningAt: `${Math.round(WARNING_RATIO * 100)}%`,
    criticalAt: `${Math.round(CRITICAL_RATIO * 100)}%`,
    canonicalDataRetained: ["matches", "prediction_snapshots", "prediction_evaluations", "odds", "H2H", "source lineage"],
  },
  before,
  archiveGate,
  cleanup,
  after,
  recheck,
};

console.log(JSON.stringify(report, null, 2));
if (after.database.status === "critical" && FAIL_ON_CRITICAL) process.exit(1);
