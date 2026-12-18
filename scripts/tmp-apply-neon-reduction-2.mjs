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
function writeText(state) { fs.writeFileSync(state.full, state.crlf ? state.text.replace(/\n/g, "\r\n") : state.text); }
function replaceOnce(file, oldValue, newValue) {
  const state = readText(file);
  const oldText = oldValue.replace(/\r\n/g, "\n");
  const index = state.text.indexOf(oldText);
  if (index < 0) throw new Error(`[patch2] exact text not found in ${file}: ${oldText.slice(0, 120)}`);
  state.text = state.text.slice(0, index) + newValue.replace(/\r\n/g, "\n") + state.text.slice(index + oldText.length);
  writeText(state);
}
function cutBetween(file, startMarker, endMarker, replacement = "") {
  const state = readText(file);
  const start = state.text.indexOf(startMarker);
  if (start < 0) throw new Error(`[patch2] start marker not found in ${file}: ${startMarker.slice(0, 100)}`);
  const end = state.text.indexOf(endMarker, start + startMarker.length);
  if (end < 0) throw new Error(`[patch2] end marker not found in ${file}: ${endMarker.slice(0, 100)}`);
  state.text = state.text.slice(0, start) + replacement + state.text.slice(end);
  writeText(state);
}

// ---------- App.tsx + StandingsView.tsx ----------
replaceOnce("App.tsx", 'fetch(`/api/standings?t=${Date.now()}`, { cache: "no-store" })', 'fetch("/api/standings")');
replaceOnce("components/StandingsView.tsx", 'fetch(`/api/standings?t=${Date.now()}`, { cache: "no-store" })', 'fetch("/api/standings")');

// ---------- tests ----------
replaceOnce("tests/unit/calendar-api.test.js", `  it("queries Neon once when the split day cannot be loaded", async () => {
    const { databaseConfigured, readDatabaseDay } = await import("../../shared/database.js");
    vi.mocked(databaseConfigured).mockReturnValue(true);
    vi.mocked(readDatabaseDay).mockResolvedValue({
      matches: [{
        id: "db-fixture",
        date: "2026-10-03",
        kickoff: "2026-10-03T15:00:00.000Z",
        league: "Netherlands - Eredivisie",
        homeTeamName: "Ajax",
        awayTeamName: "PSV Eindhoven",
      }],
    });
    fetchDayDataMock.mockImplementation(async () => {
      throw new Error("missing split day");
    });

    const req = { query: { date: "2026-10-03" }, method: "GET", headers: {} };
    const res = responseStub();
    await handler(req, res);

    expect(res.result.statusCode).toBe(200);
    expect(res.result.body.sourceBranch).toBe("postgres");
    expect(vi.mocked(readDatabaseDay).mock.calls).toHaveLength(1);
    vi.mocked(readDatabaseDay).mockResolvedValue(null);
    vi.mocked(databaseConfigured).mockReturnValue(false);
  });`, `  it("never falls back to Neon when the split day cannot be loaded", async () => {
    const { readDatabaseDay } = await import("../../shared/database.js");
    vi.mocked(readDatabaseDay).mockClear();
    fetchDayDataMock.mockImplementation(async () => {
      throw new Error("missing split day");
    });

    const req = { query: { date: "2026-10-03" }, method: "GET", headers: {} };
    const res = responseStub();
    await handler(req, res);

    expect(res.result.statusCode).toBe(200);
    expect(res.result.body.matches).toEqual([]);
    expect(vi.mocked(readDatabaseDay)).not.toHaveBeenCalled();
  });`);
cutBetween("tests/unit/predict-api-h2h.test.js", 'vi.mock("../../shared/database.js", () => ({', 'vi.mock("../../shared/dashboardR2Cache.js"');

// ---------- train-ml-ensemble.js ----------
replaceOnce("scripts/train-ml-ensemble.js", `import { getSql, loadLocalEnv } from "../shared/database.js";
import { ML_ENSEMBLE_VERSION, ML_FEATURES } from "./worker/ml-ensemble.js";`, `import { loadLocalEnv } from "../shared/database.js";
import { buildR2ObjectKey, getR2Config, putR2Object } from "../shared/cloudflare-r2.js";
import { streamLocalSnapshotLedger, streamR2SnapshotLedger } from "../shared/predictionSnapshotLedger.js";
import { ML_ENSEMBLE_VERSION, ML_FEATURES } from "./worker/ml-ensemble.js";`);
replaceOnce("scripts/train-ml-ensemble.js", "// boostin) op de featurevectoren uit Neon prediction_snapshots en schrijft het model\n// als root-segment `mlEnsembleModel` weg. De worker laadt dit automatisch en gebruikt", "// boostin) op de featurevectoren uit de immutable R2-snapshotledger en schrijft het\n// model naar R2 (model/ml-ensemble/active.json). De worker laadt dit automatisch en gebruikt");
cutBetween("scripts/train-ml-ensemble.js", "function loadRows(sql) {", "function toTrainingRows(dbRows) {", `async function loadRows() {
  const latestByMatch = new Map();
  const outcomeByMatch = new Map();
  const outcomeByPrediction = new Map();
  function outcomeOf(record) {
    const explicit = String(record?.actualOutcome || record?.actual_outcome || "").toUpperCase();
    if (["H", "D", "A"].includes(explicit)) return explicit;
    const home = Number(record?.finalHomeGoals ?? record?.final_home_goals);
    const away = Number(record?.finalAwayGoals ?? record?.final_away_goals);
    if (Number.isFinite(home) && Number.isFinite(away)) return home > away ? "H" : home < away ? "A" : "D";
    return null;
  }
  function onRecord(field, key, record) {
    if (!record || typeof record !== "object") return;
    if (field === "predictionSnapshots") {
      const predictionId = String(record.predictionId || key || "").trim();
      const matchId = String(record.matchId || record.match_id || "").trim();
      const features = record.features || record.featureVector || record.inputSnapshot?.featureVector || null;
      if (!predictionId || !matchId || !features || typeof features !== "object" || !Object.keys(features).length) return;
      const generatedAt = record.generatedAt || record.cutoffAt || null;
      const existing = latestByMatch.get(matchId);
      if (!existing || Date.parse(generatedAt || "") > Date.parse(existing.generatedAt || "")) {
        latestByMatch.set(matchId, {
          predictionId, matchId, features, generatedAt,
          kickoff: record.kickoff || record.kickoffAt || record.kickoff_at || null,
          league: record.league || null,
          modelVersion: record.modelVersion || null,
        });
      }
      return;
    }
    if (field === "postMatchReviews") {
      const matchId = String(record.matchId || key || "").trim();
      const outcome = outcomeOf(record);
      if (matchId && outcome) outcomeByMatch.set(matchId, outcome);
      return;
    }
    if (field === "evaluations" || field === "predictionEvaluations") {
      const predictionId = String(record.predictionId || key || "").trim();
      const outcome = outcomeOf(record);
      if (predictionId && outcome) outcomeByPrediction.set(predictionId, outcome);
      const matchId = String(record.matchId || "").trim();
      if (matchId && outcome) outcomeByMatch.set(matchId, outcome);
    }
  }
  let r2 = { available: false, records: 0, error: null };
  const config = getR2Config();
  if (config.configured) {
    try {
      const streamed = await streamR2SnapshotLedger({ config, onRecord });
      r2 = { available: Boolean(streamed.available), records: Number(streamed.records || 0), error: streamed.error || null };
    } catch (error) {
      r2 = { available: false, records: 0, error: error?.message || String(error) };
    }
  }
  let local = { available: false, records: 0, error: null };
  if (!r2.available) {
    try {
      const streamed = await streamLocalSnapshotLedger(ROOT, { onRecord });
      local = { available: Boolean(streamed.available), records: Number(streamed.records || 0), error: streamed.error || null };
    } catch (error) {
      local = { available: false, records: 0, error: error?.message || String(error) };
    }
  }
  const rows = [];
  for (const snap of latestByMatch.values()) {
    const outcome = outcomeByPrediction.get(snap.predictionId) || outcomeByMatch.get(snap.matchId);
    if (!outcome) continue;
    if (snap.kickoff && snap.generatedAt && !(Date.parse(snap.generatedAt) < Date.parse(snap.kickoff))) continue;
    rows.push({
      prediction_id: snap.predictionId,
      match_id: snap.matchId,
      features: snap.features,
      actual_outcome: outcome,
      generated_at: snap.generatedAt,
      kickoff_at: snap.kickoff,
      league: snap.league,
      model_version: snap.modelVersion,
    });
  }
  rows.sort((left, right) => String(left.generated_at || "").localeCompare(String(right.generated_at || "")) || String(left.match_id).localeCompare(String(right.match_id)));
  return { rows: rows.slice(0, 30000), sources: { r2, local } };
}

`);
replaceOnce("scripts/train-ml-ensemble.js", `  loadLocalEnv(ROOT);
  const sql = getSql();
  if (!sql) {
    console.error("[ml-ensemble] DATABASE_URL ontbreekt; niets te doen.");
    process.exit(1);
  }
  const generatedAt = new Date().toISOString();
  const dbRows = await loadRows(sql);
  const rows = toTrainingRows(dbRows);`, `  loadLocalEnv(ROOT);
  const generatedAt = new Date().toISOString();
  const loaded = await loadRows();
  const dbRows = loaded.rows;
  const rows = toTrainingRows(dbRows);`);
replaceOnce("scripts/train-ml-ensemble.js", "    fs.writeFileSync(REPORT_PATH, JSON.stringify({ ok: true, skipped: true, rows: rows.length, minRows: MIN_ROWS }, null, 2));", "    fs.writeFileSync(REPORT_PATH, JSON.stringify({ ok: true, skipped: true, rows: rows.length, minRows: MIN_ROWS, sources: loaded.sources }, null, 2));");
cutBetween("scripts/train-ml-ensemble.js", '  let promotion = { applied: false, reason: APPLY ? "not_attempted" : "shadow_only" };', '  const report = {', `  let promotion = { applied: false, reason: APPLY ? "not_attempted" : "shadow_only" };
  if (APPLY && accepted) {
    try {
      const config = getR2Config();
      if (!config.configured) {
        promotion = { applied: false, reason: "r2_not_configured" };
      } else {
        const payload = JSON.stringify(model) + "\\n";
        const versionKey = "model/ml-ensemble/versions/" + String(ML_ENSEMBLE_VERSION || "v1") + "-" + generatedAt.replace(/[:.]/g, "-") + ".json";
        const versionUpload = await putR2Object({ config, key: buildR2ObjectKey(config, versionKey), body: payload, contentType: "application/json", metadata: { type: "ml-ensemble", active: "false" } });
        const activeUpload = await putR2Object({ config, key: buildR2ObjectKey(config, "model/ml-ensemble/active.json"), body: payload, contentType: "application/json", metadata: { type: "ml-ensemble", active: "true" } });
        promotion = activeUpload?.ok
          ? { applied: true, target: "r2", key: activeUpload.key, versionKey, versionOk: Boolean(versionUpload?.ok) }
          : { applied: false, reason: activeUpload?.reason || "r2_upload_failed" };
      }
    } catch (error) {
      promotion = { applied: false, reason: error?.message || String(error) };
    }
  }
`);
replaceOnce("scripts/train-ml-ensemble.js", "  const report = {\n    ok: true,\n    generatedAt,\n    rows: rows.length,", "  const report = {\n    ok: true,\n    generatedAt,\n    sources: loaded.sources,\n    rows: rows.length,");

// ---------- evaluate-prediction-snapshots.js ----------
replaceOnce("scripts/evaluate-prediction-snapshots.js", 'import { getSql, loadLocalEnv } from "../shared/database.js";', 'import { loadLocalEnv } from "../shared/database.js";');
cutBetween("scripts/evaluate-prediction-snapshots.js", "async function evaluateNeon(sql) {", "function monthWindowStart(dateKey) {");
replaceOnce("scripts/evaluate-prediction-snapshots.js", `  loadLocalEnv(ROOT);
  const sql = getSql();
  const neon = await evaluateNeon(sql);`, `  loadLocalEnv(ROOT);
  const neon = { configured: false, available: false, candidates: 0, evaluated: 0, pages: 0, queryBudget: null, error: null };`);
replaceOnce("scripts/evaluate-prediction-snapshots.js", '      `- Neon: ${neon.available ? `beschikbaar (${neon.evaluated} geëvalueerd)` : `fallback (${neon.error || "niet geconfigureerd"})`}`,', '      "- Neon: uit (R2-only evaluatie)",');

// ---------- recalibrate-underperforming-models.js ----------
replaceOnce("scripts/recalibrate-underperforming-models.js", 'import { getSql, loadLocalEnv } from "../shared/database.js";', 'import { loadLocalEnv } from "../shared/database.js";');
cutBetween("scripts/recalibrate-underperforming-models.js", "async function writeRootSegment(sql, key, payload) {", "function localCalibrationRows() {");
cutBetween("scripts/recalibrate-underperforming-models.js", "  const sql = getSql();\n  const database = { configured: !!sql, available: false, error: null, rows: 0 };", "  const groups = new Map();", `  const database = { configured: false, available: false, error: null, rows: 0 };
  const rows = localRows.filter(isRegularCompetitionRow);
  const calibrationSource = immutableSource;

`);
cutBetween("scripts/recalibrate-underperforming-models.js", "    if (database.available) await sql.query(\n      `insert into calibration_profiles(", "    const candidate = { calibrationProfileId, accepted, ...profile };");
replaceOnce("scripts/recalibrate-underperforming-models.js", "  const neonPromotionApplied = APPLY_LIVE && promotionGate.canPromote && database.available && acceptedCount > 0 && !publicationBlocked;\n  if (neonPromotionApplied) {\n    await writeRootSegment(sql, \"leagueCalibrationProfiles\", liveProfiles);\n    await writeRootSegment(sql, \"modelRecalibrationSummary\", {\n      generatedAt: new Date().toISOString(),\n      candidates: candidates.length,\n      accepted: Object.keys(liveProfiles).length,\n      minRows: MIN_ROWS,\n      minValidationRows: MIN_VALIDATION_ROWS,\n      minBrierImprovement: MIN_BRIER_IMPROVEMENT,\n      minLogLossImprovement: MIN_LOG_LOSS_IMPROVEMENT,\n    });\n  }\n  const livePromotionApplied = neonPromotionApplied || r2Promotion.ok;", "  const neonPromotionApplied = false;\n  const livePromotionApplied = Boolean(r2Promotion.ok);");
replaceOnce("scripts/recalibrate-underperforming-models.js", '"? \\"Run met --apply-live om accepted profielen in app_state_segments te zetten.\\""', '"? \\"Run met --apply-live om accepted profielen naar R2 (model/calibration/active.json) te publiceren.\\""');

// ---------- analyze-snapshot-db-context.js (R2/training only) ----------
fs.writeFileSync(path.join(ROOT, "scripts", "analyze-snapshot-db-context.js"), `#!/usr/bin/env node

import fs from "fs";
import path from "path";

const ROOT = process.cwd();
const OUTPUT = path.join(ROOT, "monitor", "snapshot-db-context.json");
const trainingPath = path.join(ROOT, "training", "training-snapshot.json");
const training = fs.existsSync(trainingPath) ? JSON.parse(fs.readFileSync(trainingPath, "utf8")) : { rows: [] };
const rows = (Array.isArray(training?.rows) ? training.rows : []).filter((row) => row?.snapshotBacked);
const withContext = rows.filter((row) => row?.dbFeatureContext && Object.keys(row.dbFeatureContext).length > 0);
const summary = {
  snapshots: rows.length,
  snapshots_with_db_context: withContext.length,
  snapshots_with_db_sources: withContext.filter((row) => Array.isArray(row.dbFeatureContext?.featureSources) && row.dbFeatureContext.featureSources.length > 0).length,
  latest_snapshot_at: rows.map((row) => row.generatedAt).filter(Boolean).sort().at(-1) || null,
};
const total = Math.max(Number(summary.snapshots || 0), 1);
const report = {
  generatedAt: new Date().toISOString(),
  source: "immutable_training_r2_only",
  database: { configured: false, available: false, error: null },
  snapshots: Number(summary.snapshots || 0),
  snapshotsWithDbContext: Number(summary.snapshots_with_db_context || 0),
  snapshotsWithDbSources: Number(summary.snapshots_with_db_sources || 0),
  dbContextCoverage: Number((Number(summary.snapshots_with_db_context || 0) / total).toFixed(3)),
  dbSourceCoverage: Number((Number(summary.snapshots_with_db_sources || 0) / total).toFixed(3)),
  latestSnapshotAt: summary.latest_snapshot_at || null,
  recommendation: "Databasecontext is al in de immutable R2-ledger opgenomen; analyse leest geen Neon meer.",
};
fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
fs.writeFileSync(OUTPUT, JSON.stringify(report, null, 2) + "\\n");
console.log(JSON.stringify(report, null, 2));
`);

// ---------- persist-learning-data.js ----------
replaceOnce("scripts/persist-learning-data.js", 'import { getSql, loadLocalEnv } from "../shared/database.js";', 'import { loadLocalEnv } from "../shared/database.js";');
replaceOnce("scripts/persist-learning-data.js", "  const sql = getSql();\n", "");
cutBetween("scripts/persist-learning-data.js", "  let neon = { configured: Boolean(sql), written: false, error: null };", "  let manifestUpload = null;", "  const neon = { configured: false, written: false, error: null, disabled: true };\n\n");
replaceOnce("scripts/persist-learning-data.js", `  const persisted = FILES.length > 0 && (uploads.some((upload) => upload.ok) || neon.written);
  const configuredFailures =
    uploads.filter((upload) => upload.configured && !upload.ok).length +
    (neon.configured && !neon.written ? 1 : 0) +
    (r2Config.configured && !manifestUpload?.ok ? 1 : 0);`, `  const persisted = FILES.length > 0 && uploads.some((upload) => upload.ok);
  const configuredFailures =
    uploads.filter((upload) => upload.configured && !upload.ok).length +
    (r2Config.configured && !manifestUpload?.ok ? 1 : 0);`);

// ---------- prepare-ensemble-data.js ----------
replaceOnce("scripts/prepare-ensemble-data.js", 'import { getSql, loadLocalEnv, readDatabaseFeatureContext } from "../shared/database.js";', 'import { getSql, loadLocalEnv, readDatabaseFeatureContextBatch } from "../shared/database.js";\nimport { shouldSkipHeavyNeonReads } from "../shared/neonUsageGuard.js";');
replaceOnce("scripts/prepare-ensemble-data.js", 'const TRAINING_DB_CONTEXT_LIMIT = Math.max(0, Number(process.env.TRAINING_DB_CONTEXT_LIMIT || 60));', 'const TRAINING_DB_CONTEXT_LIMIT = Math.max(0, Number(process.env.TRAINING_DB_CONTEXT_LIMIT || 0));');
cutBetween("scripts/prepare-ensemble-data.js", "async function enrichRowsWithDatabaseContext(rows) {", "// De leerlijn telt alleen odds-records", `async function enrichRowsWithDatabaseContext(rows) {
  loadLocalEnv(ROOT);
  if (!TRAINING_DB_CONTEXT_LIMIT) return rows;
  if (shouldSkipHeavyNeonReads({ root: ROOT })) {
    console.log("[train-prepare] Neon spaarstand actief; database-contextverrijking overgeslagen.");
    return rows;
  }
  const needsContext = rows.filter((row) => !row?.dbFeatureContext).slice(0, TRAINING_DB_CONTEXT_LIMIT);
  if (!needsContext.length) return rows;
  let contexts = new Map();
  try {
    contexts = await readDatabaseFeatureContextBatch(needsContext.map((row) => ({
      matchId: row.matchId,
      dateKey: row.date,
      homeTeamName: row.homeTeam,
      awayTeamName: row.awayTeam,
    })));
  } catch (error) {
    console.warn("[train-prepare] batch-context niet beschikbaar: " + (error?.message || error));
    return rows;
  }
  let enriched = 0;
  const output = rows.map((row) => {
    if (row?.dbFeatureContext) return row;
    const context = contexts.get(row.matchId) || null;
    if (!context) return row;
    enriched += 1;
    return { ...row, dbFeatureContext: context };
  });
  console.log("[train-prepare] database-context batch: " + enriched + "/" + needsContext.length + " rijen verrijkt.");
  return output;
}

`);

// ---------- shared/databaseFeatureContextBatch.js ----------
replaceOnce("shared/databaseFeatureContextBatch.js", `    (
      select sr.payload
      from source_records sr
      where sr.entity_type = 'lineup'
        and sr.entity_key = m.match_id
        and coalesce(sr.source_timestamp, sr.fetched_at) <= m.kickoff_at
      order by (sr.payload->'lineupSummary'->>'confirmed')::boolean desc,
        coalesce(sr.source_timestamp, sr.fetched_at) desc
      limit 1
    ) as lineup_payload`, `    (
      select jsonb_build_object(
        'lineupSummary', sr.payload->'lineupSummary',
        'provider', coalesce(sr.payload->>'provider', sr.provider),
        'capturedAt', coalesce(sr.payload->>'capturedAt', sr.source_timestamp, sr.fetched_at)
      )
      from source_records sr
      where sr.entity_type = 'lineup'
        and sr.entity_key = m.match_id
        and coalesce(sr.source_timestamp, sr.fetched_at) <= m.kickoff_at
      order by (sr.payload->'lineupSummary'->>'confirmed')::boolean desc,
        coalesce(sr.source_timestamp, sr.fetched_at) desc
      limit 1
    ) as lineup_payload`);
replaceOnce("shared/databaseFeatureContextBatch.js", `  select *
  from h2h_edges
  where (least(home_club_id, away_club_id), greatest(home_club_id, away_club_id))
    in (select * from unnest($1::text[], $2::text[]))
  order by updated_at desc`, `  select h2h_edge_id, home_club_id::text as home_club_id, away_club_id::text as away_club_id,
    competition_id, played, home_wins, draws, away_wins, weighted_recent_balance, updated_at
  from h2h_edges
  where (least(home_club_id, away_club_id), greatest(home_club_id, away_club_id))
    in (select * from unnest($1::text[], $2::text[]))
  order by updated_at desc
  limit 2500`);

// ---------- archive/compact source payloads + conservation guards ----------
replaceOnce("scripts/archive-source-record-payloads-to-r2.js", 'import { getSql, loadLocalEnv } from "../shared/database.js";', 'import { getSql, loadLocalEnv } from "../shared/database.js";\nimport { shouldSkipHeavyNeonReads } from "../shared/neonUsageGuard.js";');
replaceOnce("scripts/archive-source-record-payloads-to-r2.js", 'const RETENTION_DAYS = Number(process.env.SOURCE_PAYLOAD_RETENTION_DAYS || 3);', 'const RETENTION_DAYS = Number(process.env.SOURCE_PAYLOAD_RETENTION_DAYS || 0);');
replaceOnce("scripts/archive-source-record-payloads-to-r2.js", "loadLocalEnv(process.cwd());\nconst sql = getSql();", "loadLocalEnv(process.cwd());\nif (shouldSkipHeavyNeonReads({ root: process.cwd() })) {\n  console.log(JSON.stringify({ ok: true, skipped: true, reason: \"neon_conservation_mode\" }, null, 2));\n  process.exit(0);\n}\nconst sql = getSql();");
replaceOnce("scripts/archive-source-record-payloads-to-r2.js", "        and payload <> '{}'::jsonb\n        and provider not in ('client-browser-favorites')", "        and payload <> '{}'::jsonb\n        and not coalesce((payload->>'archived')::boolean, false)\n        and provider not in ('client-browser-favorites')");
replaceOnce("scripts/compact-source-record-payloads.js", 'import { getSql, loadLocalEnv } from "../shared/database.js";', 'import { getSql, loadLocalEnv } from "../shared/database.js";\nimport { shouldSkipHeavyNeonReads } from "../shared/neonUsageGuard.js";');
replaceOnce("scripts/compact-source-record-payloads.js", 'const RETENTION_DAYS = Number(process.env.SOURCE_PAYLOAD_RETENTION_DAYS || 3);', 'const RETENTION_DAYS = Number(process.env.SOURCE_PAYLOAD_RETENTION_DAYS || 0);');
replaceOnce("scripts/compact-source-record-payloads.js", "loadLocalEnv(process.cwd());\nconst sql = getSql();", "loadLocalEnv(process.cwd());\nif (shouldSkipHeavyNeonReads({ root: process.cwd() })) {\n  console.log(JSON.stringify({ ok: true, skipped: true, reason: \"neon_conservation_mode\" }, null, 2));\n  process.exit(0);\n}\nconst sql = getSql();");
for (const file of ["scripts/analyze-roi-clv-coverage.js", "scripts/clv-tracker.js"]) {
  replaceOnce(file, 'import { getSql, loadLocalEnv } from "../shared/database.js";', 'import { getSql, loadLocalEnv } from "../shared/database.js";\nimport { shouldSkipHeavyNeonReads } from "../shared/neonUsageGuard.js";');
  replaceOnce(file, "loadLocalEnv(process.cwd());\nconst sql = getSql();", "loadLocalEnv(process.cwd());\nif (shouldSkipHeavyNeonReads({ root: process.cwd() })) {\n  console.log(JSON.stringify({ ok: true, skipped: true, reason: \"neon_conservation_mode\" }, null, 2));\n  process.exit(0);\n}\nconst sql = getSql();");
}
replaceOnce("scripts/rebuild-phase-reliability.js", 'import { getSql, loadLocalEnv } from "../shared/database.js";', 'import { getSql, loadLocalEnv } from "../shared/database.js";\nimport { shouldSkipHeavyNeonReads } from "../shared/neonUsageGuard.js";');
replaceOnce("scripts/rebuild-phase-reliability.js", "async function main() {\n  loadLocalEnv(ROOT);\n  const sql = getSql();", "async function main() {\n  loadLocalEnv(ROOT);\n  if (shouldSkipHeavyNeonReads({ root: ROOT })) {\n    console.log(JSON.stringify({ ok: true, skipped: true, reason: \"neon_conservation_mode\" }, null, 2));\n    return;\n  }\n  const sql = getSql();");

console.log("[patch] stage 2 applied");
