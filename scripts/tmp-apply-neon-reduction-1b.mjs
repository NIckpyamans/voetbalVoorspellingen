#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function readText(file) {
  const full = path.join(ROOT, file);
  const raw = fs.readFileSync(full, "utf8");
  const crlf = raw.includes("\r\n");
  return { full, crlf, text: raw.replace(/\r\n/g, "\n") };
}

function writeText(state) {
  fs.writeFileSync(state.full, state.crlf ? state.text.replace(/\n/g, "\r\n") : state.text);
}

function replaceOnce(file, oldValue, newValue) {
  const state = readText(file);
  const oldText = oldValue.replace(/\r\n/g, "\n");
  const index = state.text.indexOf(oldText);
  if (index < 0) throw new Error(`[patch1b] exact text not found in ${file}: ${oldText.slice(0, 120)}`);
  state.text = state.text.slice(0, index) + newValue.replace(/\r\n/g, "\n") + state.text.slice(index + oldText.length);
  writeText(state);
}

function cutBetween(file, startMarker, endMarker, replacement = "") {
  const state = readText(file);
  const start = state.text.indexOf(startMarker);
  if (start < 0) throw new Error(`[patch1b] start marker not found in ${file}: ${startMarker.slice(0, 100)}`);
  const end = state.text.indexOf(endMarker, start + startMarker.length);
  if (end < 0) throw new Error(`[patch1b] end marker not found in ${file}: ${endMarker.slice(0, 100)}`);
  state.text = state.text.slice(0, start) + replacement + state.text.slice(end);
  writeText(state);
}

// ---------- api/_systemHealth.ts ----------
replaceOnce("api/_systemHealth.ts",
  'import { fetchDayData, fetchMetaData, fetchStandingsData } from "./_dataSource.js";',
  'import { fetchDayData, fetchMetaData, fetchRepoJson, fetchStandingsData } from "./_dataSource.js";');
cutBetween("api/_systemHealth.ts", "async function fetchDatabaseHealthSnapshot(today: string, yesterday: string, tomorrow: string) {", "export async function buildSystemHealth(mode = \"health\") {");
replaceOnce("api/_systemHealth.ts", `  const databaseHealth = await fetchDatabaseHealthSnapshot(today, yesterday, tomorrow);

  const workerSource = selectFreshestWorkerSource({
    databaseLastRun: databaseHealth?.lastRun,
    repositoryLastRun: meta?.lastRun,
    repositorySource: remoteMeta.available ? "github-worker-data" : "json-cache",
  });
  const currentDatabaseHealth = workerSource.databaseCurrent ? databaseHealth : null;`, `  const workerSource = selectFreshestWorkerSource({
    databaseLastRun: null,
    repositoryLastRun: meta?.lastRun,
    repositorySource: remoteMeta.available ? "github-worker-data" : "json-cache",
  });
  const currentDatabaseHealth: any = null;`);
replaceOnce("api/_systemHealth.ts", `  const checks = {
    storage: !!databaseHealth || serverDataInfo.exists || metaInfo.exists || remoteMeta.available,
    splitData: !!databaseHealth || (remoteMeta.available && remoteStandings.available),`, `  const checks = {
    storage: serverDataInfo.exists || metaInfo.exists || remoteMeta.available,
    splitData: remoteMeta.available && remoteStandings.available,`);
replaceOnce("api/_systemHealth.ts", '      reviewCount: Number(databaseHealth?.reviewCount || meta?.reviewCount || 0),\n      h2hEdges: Number(databaseHealth?.h2hEdges || 0),\n      predictionSnapshots: Number(databaseHealth?.predictionSnapshots || 0),', '      reviewCount: Number(meta?.reviewCount || 0),\n      h2hEdges: Number(meta?.h2hEdges || 0),\n      predictionSnapshots: Number(meta?.predictionSnapshots || 0),');
replaceOnce("api/_systemHealth.ts", `      database: databaseHealth ? {
        available: true,
        rootSegments: databaseHealth.rootSegments,
        predictionSnapshots: databaseHealth.predictionSnapshots,
        h2hEdges: databaseHealth.h2hEdges,
      } : { available: false },`, `      database: { available: false, source: "precomputed-only" },`);
cutBetween("api/_systemHealth.ts", '    if (String(_req?.query?.detail || "") === "integrity") {', '    const payload = await buildSystemHealth(mode);', `    if (String(_req?.query?.detail || "") === "integrity") {
      const remoteQualityMeta = await fetchHealthJson("integrity-meta", () => fetchMetaData({ cacheBust: true, bypassMemoryCache: true }), {});
      const qualityMeta = remoteQualityMeta.available ? remoteQualityMeta.data : readJsonSafe(path.join("data", "meta.json"), {});
      const fallbackIntegrity = {
        ok: true,
        fallback: true,
        generatedAt: new Date().toISOString(),
        summary: {}, quarantine: [], providers: [], conflicts: [], auditCoverage: [], trends: [], partitions: [],
        modelQualityTrends: [], repairSummary: [], roiClvReadiness: [], fieldTrust: [], qualityAlerts: [], clubMergeAudits: [],
        calibrationProfiles: [], competitionFieldTrust: [], modelQualityMinimumSample: 20,
        competitionQuality: qualityMeta?.competitionQuality || [],
        targetedRepairSummary: qualityMeta?.targetedRepairSummary || null,
        enrichmentPublicationGate: qualityMeta?.enrichmentPublicationGate || null,
      };
      let integrity: any = null;
      try {
        const remoteIntegrity = await fetchRepoJson("data/integrity-api.json", { cacheBust: true });
        integrity = remoteIntegrity?.data || null;
      } catch {
        integrity = readJsonSafe(path.join("data", "integrity-api.json"), null);
      }
      setCorsHeaders(_req, res);
      res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
      if (integrity && typeof integrity === "object") {
        return res.status(200).json({
          ...integrity,
          generatedAt: integrity.generatedAt || new Date().toISOString(),
          competitionQuality: integrity.competitionQuality || qualityMeta?.competitionQuality || [],
          targetedRepairSummary: integrity.targetedRepairSummary ?? qualityMeta?.targetedRepairSummary ?? null,
          enrichmentPublicationGate: integrity.enrichmentPublicationGate ?? qualityMeta?.enrichmentPublicationGate ?? null,
        });
      }
      return res.status(200).json(fallbackIntegrity);
    }
`);

// ---------- shared/database.js ----------
replaceOnce("shared/database.js",
  'import { neon } from "@neondatabase/serverless";',
  'import { neon } from "@neondatabase/serverless";\nimport { offloadSourceRecordsInsertArgs } from "./sourceRecordPayloadStore.js";');
replaceOnce("shared/database.js", `export function getSql() {
  const databaseUrl = getDatabaseUrl();
  if (!databaseUrl.trim()) return null;
  if (!cachedSql) cachedSql = neon(databaseUrl);
  return cachedSql;
}`, `export function getSql() {
  const databaseUrl = getDatabaseUrl();
  if (!databaseUrl.trim()) return null;
  if (!cachedSql) {
    const client = neon(databaseUrl);
    cachedSql = new Proxy(client, {
      apply(target, thisArg, args) {
        return Reflect.apply(target, thisArg, args);
      },
      get(target, property) {
        if (property === "query") {
          return async (sqlText, params, ...rest) => {
            const nextParams = await offloadSourceRecordsInsertArgs(sqlText, params);
            return target.query(sqlText, nextParams, ...rest);
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  }
  return cachedSql;
}`);
replaceOnce("shared/database.js", `export async function syncAppStateSegmentsToDatabase(store, options = {}) {
  const sql = getSql();`, `export async function syncAppStateSegmentsToDatabase(store, options = {}) {
  if (options.syncAppState !== true && process.env.SYNC_APP_STATE_TO_DATABASE !== "true") {
    return { skipped: true, reason: "app_state_cache_disabled" };
  }
  const sql = getSql();`);
replaceOnce("shared/database.js", `  // Fresh-database recovery can rebuild normalized rows from the immutable
  // store without duplicating the complete payload in app_state_segments.
  const appState = options.skipAppState
    ? { skipped: true, reason: "recovery_normalized_only" }
    : await syncAppStateSegmentsToDatabase(store, options);`, `  // app_state_segments is een afgeleide cache en wordt niet meer standaard
  // naar Neon geschreven. Alleen een expliciete opt-in/env schakelt dit aan.
  const syncAppStateEnabled = options.syncAppState === true || process.env.SYNC_APP_STATE_TO_DATABASE === "true";
  const appState = !syncAppStateEnabled
    ? { skipped: true, reason: options.skipAppState ? "recovery_normalized_only" : "app_state_cache_disabled" }
    : await syncAppStateSegmentsToDatabase(store, { ...options, syncAppState: true });`);
replaceOnce("shared/database.js", `  const generatedAt = asIso(snapshot.generatedAt) || new Date().toISOString();
  const cutoffAt = asIso(snapshot.cutoffAt) || generatedAt;
  const predictionPayload = snapshot.prediction || {}

  await sql.query(`, `  const generatedAt = asIso(snapshot.generatedAt) || new Date().toISOString();
  const cutoffAt = asIso(snapshot.cutoffAt) || generatedAt;
  const predictionPayload = snapshot.prediction || {};
  const compactProbabilities = snapshot.probabilities || probabilitiesFromPrediction(predictionPayload);
  const compactExpectedScore = snapshot.expectedScore || expectedScoreFromPrediction(predictionPayload);
  const compactOdds = snapshot.oddsAtPrediction || predictionPayload.oddsAtPrediction || predictionPayload.odds || null;
  const compactOddsSummary = compactOdds && typeof compactOdds === "object"
    ? {
        home: compactOdds.home ?? null,
        draw: compactOdds.draw ?? null,
        away: compactOdds.away ?? null,
        provider: compactOdds.provider || snapshot.oddsProviderStatus || predictionPayload.oddsProviderStatus || null,
        bookmaker: compactOdds.bookmaker || null,
        capturedAt: compactOdds.capturedAt || null,
        closingHome: compactOdds.closingHome ?? null,
        closingDraw: compactOdds.closingDraw ?? null,
        closingAway: compactOdds.closingAway ?? null,
        closingCapturedAt: compactOdds.closingCapturedAt || null,
      }
    : null;
  const compactPayload = {
    predictionId, matchId, generatedAt, cutoffAt,
    date: snapshot.date || predictionPayload.date || null,
    league: snapshot.league || predictionPayload.league || null,
    homeTeam: snapshot.homeTeam || predictionPayload.homeTeam || null,
    awayTeam: snapshot.awayTeam || predictionPayload.awayTeam || null,
    homeTeamName: predictionPayload.homeTeamName || snapshot.homeTeam || null,
    awayTeamName: predictionPayload.awayTeamName || snapshot.awayTeam || null,
    modelVersion: snapshot.modelVersion || predictionPayload.modelVersion || null,
    featureSchemaVersion: snapshot.featureSchemaVersion || predictionPayload.featureSchemaVersion || null,
    algorithmVersion: snapshot.algorithmVersion || predictionPayload.algorithmVersion || null,
    phaseBucket: snapshot.phaseBucket || predictionPayload.phaseBucket || null,
    predHomeGoals: compactExpectedScore.home ?? null,
    predAwayGoals: compactExpectedScore.away ?? null,
    homeProb: compactProbabilities.home ?? null,
    drawProb: compactProbabilities.draw ?? null,
    awayProb: compactProbabilities.away ?? null,
    probabilities: compactProbabilities,
    expectedScore: compactExpectedScore,
    confidence: Number(snapshot.confidence ?? predictionPayload.confidence ?? 0),
    confidenceRaw: Number(snapshot.confidenceRaw ?? predictionPayload.confidenceRaw ?? snapshot.confidence ?? 0),
    exactScoreConfidence: predictionPayload.exactScoreConfidence ?? null,
    oddsAtPrediction: compactOddsSummary,
    oddsStatus: snapshot.oddsStatus || predictionPayload.oddsStatus || null,
    oddsMissingReason: snapshot.oddsMissingReason || predictionPayload.oddsMissingReason || null,
    oddsProviderStatus: snapshot.oddsProviderStatus || predictionPayload.oddsProviderStatus || null,
    roiStatus: snapshot.roiStatus || predictionPayload.roiStatus || null,
    clvStatus: snapshot.clvStatus || predictionPayload.clvStatus || null,
    topExactScorePick: Boolean(predictionPayload.topExactScorePick),
    topConfidencePick: Boolean(predictionPayload.topConfidencePick),
    bestBetRank: Number(predictionPayload.bestBetRank || 0) || null,
    predictedBtts: predictionPayload.predictedBtts ?? null,
    predictedOver25: predictionPayload.predictedOver25 ?? null,
    sourceAsOf: snapshot.sourceAsOf || predictionPayload.sourceAsOf || null,
    lineupStatus: snapshot.lineupStatus || predictionPayload.lineupStatus || null,
    refereeStatus: snapshot.refereeStatus || predictionPayload.refereeStatus || null,
    snapshotRef: {
      ledger: "prediction-snapshots",
      inputSnapshotHash: snapshot.inputSnapshotHash || null,
      immutableHash: snapshot.immutableHash || null,
    },
  };

  await sql.query(`);
replaceOnce("shared/database.js", `      snapshot.inputSnapshotHash || null,
      JSON.stringify(snapshot.inputSnapshot || {}),
      JSON.stringify(snapshot.features || predictionPayload.featureVector || {}),
      JSON.stringify(snapshot.probabilities || probabilitiesFromPrediction(predictionPayload)),
      Number(snapshot.confidence ?? predictionPayload.confidence ?? 0),
      Number(snapshot.confidenceRaw ?? predictionPayload.confidenceRaw ?? snapshot.confidence ?? 0),
      JSON.stringify(snapshot.calibration || {}),
      JSON.stringify(snapshot.expectedScore || expectedScoreFromPrediction(predictionPayload)),
      JSON.stringify(snapshot.explanation || {}),
      JSON.stringify(snapshot.dataCompleteness || predictionPayload.dataCompleteness || {}),
      JSON.stringify(snapshot.featureSourceMetadata || predictionPayload.featureSourceMetadata || {}),
      JSON.stringify(snapshot.leakageGuard || predictionPayload.leakageGuard || {}),
      JSON.stringify({ ...predictionPayload, predictionId, matchId, generatedAt, cutoffAt }),`, `      snapshot.inputSnapshotHash || null,
      "{}",
      "{}",
      JSON.stringify(compactProbabilities),
      Number(compactPayload.confidence),
      Number(compactPayload.confidenceRaw),
      "{}",
      JSON.stringify(compactExpectedScore),
      "{}",
      JSON.stringify(snapshot.dataCompleteness || predictionPayload.dataCompleteness || {}),
      "{}",
      "{}",
      JSON.stringify(compactPayload),`);
replaceOnce("shared/database.js", "        pe.*,\n        ps.generated_at,", "        pe.prediction_id, pe.match_id, pe.exact_hit, pe.outcome_hit, pe.probability_outcome_hit,\n        pe.brier_score, pe.log_loss, pe.roi, pe.roi_status, pe.clv, pe.clv_status,\n        pe.evaluation_source, pe.evaluated_at,\n        ps.generated_at,");

// ---------- schema + audit ----------
replaceOnce("database/schema.sql",
  "    (new.prediction_id,'features',new.features <> '{}'::jsonb,'prediction-engine',new.generated_at,true,'automatic-trigger-v1'),",
  "    (new.prediction_id,'features',coalesce(new.prediction_payload->'snapshotRef','{}'::jsonb) <> '{}'::jsonb,'prediction-engine',new.generated_at,true,'automatic-trigger-v1'),");
replaceOnce("scripts/audit-prediction-sources.js",
  '  ["features", "prediction-engine", "ps.features <> \'{}'::jsonb"],',
  '  ["features", "prediction-engine", "ps.prediction_payload ? 'snapshotRef'"],');

// ---------- compact-prediction-snapshots.js ----------
replaceOnce("scripts/compact-prediction-snapshots.js",
  'const COMPACT_EVALUATED_DAYS = Math.max(1, Number(process.env.SNAPSHOT_PAYLOAD_RETENTION_DAYS || 14));',
  'const COMPACT_EVALUATED_DAYS = Math.max(0, Number(process.env.SNAPSHOT_PAYLOAD_RETENTION_DAYS || 0));');
replaceOnce("scripts/compact-prediction-snapshots.js", `      where ps.generated_at < now() - ($1::text || ' days')::interval
        and exists (
          select 1 from prediction_evaluations pe where pe.prediction_id = ps.prediction_id
        )
        and (`, `      where ps.generated_at < now() - ($1::text || ' days')::interval
        and (`);

// ---------- manage-neon-storage.js ----------
replaceOnce("scripts/manage-neon-storage.js", `  cleanup.push({
    target: "stale prediction snapshot cache chunks",
    rows: Number((await sql.query(\`
      with deleted as (
        delete from app_state_segments
        where segment_group = 'predictionSnapshots'
          and updated_at < now() - ($1::text || ' days')::interval
        returning 1
      ) select count(*)::int as rows from deleted
    \`, [appStateRetentionDays]))[0]?.rows || 0),
  });`, `  cleanup.push({
    target: "derived app_state_segments cache (disabled in Neon)",
    rows: Number((await sql.query(\`
      with deleted as (
        delete from app_state_segments
        returning 1
      ) select count(*)::int as rows from deleted
    \`))[0]?.rows || 0),
  });`);

// ---------- backup script ----------
fs.writeFileSync(path.join(ROOT, "scripts", "backup-club-merge-recovery-encrypted.js"), `#!/usr/bin/env node
import crypto from "crypto";
import { getSql, loadLocalEnv } from "../shared/database.js";
import { buildR2ObjectKey, getR2Config, putR2Object } from "../shared/cloudflare-r2.js";

loadLocalEnv(process.cwd());
const sql = getSql();
if (!sql) process.exit(2);
const secret = process.env.CLUB_MERGE_BACKUP_KEY;
if (!secret || secret.length < 32) throw new Error("CLUB_MERGE_BACKUP_KEY must contain at least 32 characters");
const audits = await sql.query("select club_merge_audit_id, canonical_club_id, merged_club_ids, canonical_snapshot, merged_club_snapshots, reference_counts, reference_snapshot, merge_reason, merge_status, merged_at, rollback_status, rollback_reason, rolled_back_at from club_merge_audit order by club_merge_audit_id limit 500");
const clubs = await sql.query("select club_id, name, country_id, country_name, stadium, venue_id, founded_year, provider_ids, history, created_at, updated_at from clubs order by club_id limit 5000");
const aliases = await sql.query("select alias_id, club_id, alias, normalized_alias, source, created_at from club_aliases order by club_id, normalized_alias limit 20000");
const payload = Buffer.from(JSON.stringify({ generatedAt: new Date().toISOString(), audits, clubs, aliases }));
const key = crypto.createHash("sha256").update(secret).digest();
const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
const authTag = cipher.getAuthTag();
const backupId = "club_merge_" + new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
const config = getR2Config();
if (!config.configured) throw new Error("Cloudflare R2 is niet geconfigureerd; versleutelde backup wordt niet in Neon opgeslagen.");
const r2Key = buildR2ObjectKey(config, "backups/encrypted/" + backupId + ".bin");
const ciphertextSha256 = crypto.createHash("sha256").update(ciphertext).digest("hex");
const upload = await putR2Object({ config, key: r2Key, body: ciphertext, contentType: "application/octet-stream", metadata: { backupId, algorithm: "aes-256-gcm", ciphertextSha256 } });
if (!upload?.ok) throw new Error("R2 upload van versleutelde backup mislukt: " + (upload?.reason || "unknown"));
const reference = "r2://" + r2Key;
await sql.query(
  "insert into encrypted_database_backups(backup_id,backup_type,algorithm,key_reference,iv,auth_tag,ciphertext,record_count,metadata) values($1,'club_merge_recovery','aes-256-gcm','CLUB_MERGE_BACKUP_KEY',$2,$3,$4,$5,$6::jsonb) on conflict(backup_id) do nothing",
  [backupId, iv.toString("base64"), authTag.toString("base64"), reference, audits.length + clubs.length + aliases.length, JSON.stringify({ formatVersion: 3, plaintextStored: false, r2Key, ciphertextSha256, ciphertextBytes: ciphertext.length, auditRows: audits.length, clubRows: clubs.length, aliasRows: aliases.length })]
);
console.log(JSON.stringify({ backupId, records: audits.length + clubs.length + aliases.length, audits: audits.length, clubs: clubs.length, aliases: aliases.length, algorithm: "aes-256-gcm", plaintextStored: false, r2Key, ciphertextSha256 }, null, 2));
`);

console.log("[patch] stage 1b applied");
