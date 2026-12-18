#!/usr/bin/env node

import crypto from "crypto";
import { gzipSync } from "zlib";
import { getSql, loadLocalEnv } from "../shared/database.js";
import { shouldSkipHeavyNeonReads } from "../shared/neonUsageGuard.js";
import { buildR2ObjectKey, getR2Config, putR2Object } from "../shared/cloudflare-r2.js";

const APPLY = process.argv.includes("--apply");
const RETENTION_DAYS = Number(process.env.SOURCE_PAYLOAD_RETENTION_DAYS || 0);
const LIMIT = Math.min(Math.max(Number(process.env.SOURCE_PAYLOAD_ARCHIVE_LIMIT || 20000), 1), 50000);
// Kleine batches: één respons met volledige source-payloads mag de Neon
// HTTP-limiet nooit raken. Elke batch gaat apart naar R2 en wordt pas daarna
// gecompact, zodat een mislukte upload de payloads laat staan.
const BATCH = Math.min(Math.max(Number(process.env.SOURCE_PAYLOAD_ARCHIVE_BATCH || 250), 1), 1000);

const SELECT_COLUMNS = `
  source_record_id, provider, source_url, entity_type, entity_key,
  fetched_at, source_timestamp, content_hash, trust_score, payload,
  pg_column_size(payload)::int as payload_bytes`;

function digest(value) {
  return crypto.createHash("sha256").update(value).digest("hex").slice(0, 16);
}

function archiveKey(now, hash, batch) {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = String(now.getUTCDate()).padStart(2, "0");
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  return `source-records/year=${year}/month=${month}/day=${day}/source-records-${stamp}-b${batch}-${hash}.json.gz`;
}

loadLocalEnv(process.cwd());
if (shouldSkipHeavyNeonReads({ root: process.cwd() })) {
  console.log(JSON.stringify({ ok: true, skipped: true, reason: "neon_conservation_mode" }, null, 2));
  process.exit(0);
}
const sql = getSql();
if (!sql) {
  process.stderr.write("DATABASE_URL of POSTGRES_URL ontbreekt.\n");
  process.exit(2);
}

async function fetchBatch(cursor, size) {
  return sql.query(
    `
      select ${SELECT_COLUMNS}
      from source_records
      where fetched_at < now() - ($1::text || ' days')::interval
        and payload <> '{}'::jsonb
        and not coalesce((payload->>'archived')::boolean, false)
        and provider not in ('client-browser-favorites')
        and (fetched_at, source_record_id::text) > ($3::timestamptz, $4::text)
      order by fetched_at asc, source_record_id asc
      limit $2
    `,
    [RETENTION_DAYS, size, cursor.fetchedAt, cursor.sourceRecordId]
  );
}

function nextCursor(rows) {
  const last = rows[rows.length - 1];
  if (!last) return null;
  return { fetchedAt: last.fetched_at, sourceRecordId: String(last.source_record_id) };
}

async function compactBatch(ids) {
  const [result] = await sql.query(
    `
      with updated as (
        update source_records
        set payload = '{}'::jsonb
        where source_record_id::text = any($1::text[])
          and payload <> '{}'::jsonb
        returning 1
      )
      select count(*)::int as rows from updated
    `,
    [ids]
  );
  return Number(result?.rows || 0);
}

const r2Config = getR2Config();
const batches = [];
let candidates = 0;
let totalPayloadBytes = 0;
let compacted = 0;
let skippedReason = null;
let lastUpload = null;
let cursor = { fetchedAt: new Date(0).toISOString(), sourceRecordId: "" };

for (let batchNumber = 1; candidates < LIMIT; batchNumber += 1) {
  const size = Math.min(BATCH, LIMIT - candidates);
  const rows = await fetchBatch(cursor, size);
  if (!Array.isArray(rows) || rows.length === 0) break;
  candidates += rows.length;
  const batchBytes = rows.reduce((sum, row) => sum + Number(row.payload_bytes || 0), 0);
  totalPayloadBytes += batchBytes;

  if (APPLY) {
    if (!r2Config.configured) {
      skippedReason = "r2_not_configured";
      break;
    }
    const now = new Date();
    const archive = {
      generatedAt: now.toISOString(),
      retentionDays: RETENTION_DAYS,
      source: "neon.source_records",
      batch: batchNumber,
      recordCount: rows.length,
      totalPayloadBytes: batchBytes,
      records: rows.map((row) => ({
        sourceRecordId: row.source_record_id,
        provider: row.provider,
        sourceUrl: row.source_url,
        entityType: row.entity_type,
        entityKey: row.entity_key,
        fetchedAt: row.fetched_at,
        sourceTimestamp: row.source_timestamp,
        contentHash: row.content_hash,
        trustScore: row.trust_score,
        payload: row.payload,
      })),
    };
    const json = JSON.stringify(archive);
    const compressed = gzipSync(Buffer.from(json, "utf8"), { level: 9 });
    const key = buildR2ObjectKey(r2Config, archiveKey(now, digest(`${json}:${batchNumber}`), batchNumber));
    const upload = await putR2Object({
      config: r2Config,
      key,
      body: compressed,
      contentType: "application/json",
      metadata: {
        source: "neon-source-records",
        batch: String(batchNumber),
        records: String(rows.length),
        uncompressedBytes: String(Buffer.byteLength(json, "utf8")),
        retentionDays: String(RETENTION_DAYS),
      },
    });
    if (!upload?.ok) {
      throw new Error(`R2 source-record archive failed; Neon payloads retained (${upload?.reason || "unknown error"})`);
    }
    const removed = await compactBatch(rows.map((row) => String(row.source_record_id)));
    compacted += removed;
    lastUpload = upload;
    batches.push({
      batch: batchNumber,
      records: rows.length,
      objectKey: key,
      uncompressedBytes: Buffer.byteLength(json, "utf8"),
      compacted: removed,
    });
  } else {
    batches.push({ batch: batchNumber, records: rows.length, totalPayloadBytes: batchBytes });
  }

  const next = nextCursor(rows);
  if (!next) break;
  cursor = next;
  if (rows.length < size) break;
}

if (APPLY && compacted > 0) {
  await sql.query("vacuum (full, analyze) source_records");
}

const db = await sql.query(`
  select pg_database_size(current_database())::bigint as bytes,
    pg_size_pretty(pg_database_size(current_database())) as pretty
`);

console.log(
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      mode: APPLY ? "apply" : "audit",
      r2Configured: r2Config.configured,
      skipped: skippedReason || undefined,
      policy: {
        retentionDays: RETENTION_DAYS,
        limit: LIMIT,
        batchSize: BATCH,
        archiveFormat: "json.gz",
        compactAfterSuccessfulUpload: true,
      },
      candidates,
      totalPayloadBytes,
      batches,
      objectKey: batches[0]?.objectKey || null,
      upload: lastUpload,
      compacted,
      database: db[0],
    },
    null,
    2
  )
);
