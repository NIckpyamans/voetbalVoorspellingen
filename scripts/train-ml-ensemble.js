#!/usr/bin/env node
// Traint een klein gradient-boosting-ensemble (decision stumps, multiclass softmax
// boostin) op de featurevectoren uit de immutable R2-snapshotledger en schrijft het
// model naar R2 (model/ml-ensemble/active.json). De worker laadt dit automatisch en gebruikt
// het als extra ensemble-lid (`gradient_boosting` slot bestaat al).
//
//   node scripts/train-ml-ensemble.js             # shadow: alleen model + rapport
//   node scripts/train-ml-ensemble.js --apply     # promoveer naar Neon
//
import fs from "fs";
import path from "path";
import { loadLocalEnv } from "../shared/database.js";
import { buildR2ObjectKey, getR2Config, putR2Object } from "../shared/cloudflare-r2.js";
import { streamLocalSnapshotLedger, streamR2SnapshotLedger } from "../shared/predictionSnapshotLedger.js";
import { ML_ENSEMBLE_VERSION, ML_FEATURES } from "./worker/ml-ensemble.js";
import { buildModelPromotionGate } from "./worker/model-promotion.js";

const ROOT = process.cwd();
const APPLY = process.argv.includes("--apply");
const REPORT_PATH = path.join(ROOT, "monitor", "ml-ensemble-report.json");
const MIN_ROWS = Math.max(50, Number(process.env.ML_ENSEMBLE_MIN_ROWS || 300));
const MIN_PROMOTION_MATCHES = Math.max(150, Number(process.env.MODEL_PROMOTION_MIN_UNIQUE_COMPLETED_SNAPSHOTS || 150));
const MIN_VALIDATION_ROWS = Math.max(30, Number(process.env.ML_ENSEMBLE_MIN_VALIDATION_ROWS || 30));
const MAX_STUMPS = Math.max(10, Number(process.env.ML_ENSEMBLE_MAX_STUMPS || 120));
const LEARNING_RATE = clampEnvNumber(process.env.ML_ENSEMBLE_LEARNING_RATE, 0.06);
const MIN_LEAF = Math.max(5, Number(process.env.ML_ENSEMBLE_MIN_LEAF || 25));

function clampEnvNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const OUTCOME_INDEX = { H: 0, D: 1, A: 2 };
const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value || 0)));
const softmax = (values) => {
  const max = Math.max(...values);
  const exponentials = values.map((value) => Math.exp(value - max));
  const total = exponentials.reduce((sum, value) => sum + value, 0) || 1;
  return exponentials.map((value) => value / total);
};

async function loadRows() {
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

function toTrainingRows(dbRows) {
  const rows = [];
  const seen = new Set();
  for (const row of dbRows || []) {
    const outcome = String(row.actual_outcome || "").toUpperCase();
    if (!(outcome in OUTCOME_INDEX)) continue;
    if (!String(row.match_id || "").trim()) continue;
    const features = row.features || {};
    const vector = ML_FEATURES.map((feature) => Number(features[feature])).filter(Number.isFinite);
    if (vector.length < Math.ceil(ML_FEATURES.length * 0.6)) continue;
    const key = `${row.prediction_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      matchId: String(row.match_id || "").trim(),
      values: ML_FEATURES.map((feature) => (Number.isFinite(Number(features[feature])) ? Number(features[feature]) : 0)),
      outcomeIndex: OUTCOME_INDEX[outcome],
    });
  }
  return rows;
}

function meanProbabilities(rows) {
  const sums = [0, 0, 0];
  for (const row of rows) sums[row.outcomeIndex] += 1;
  const total = rows.length || 3;
  return sums.map((value) => value / total);
}

function brier(probabilities, outcomeIndex) {
  let sum = 0;
  for (let index = 0; index < 3; index += 1) {
    const target = index === outcomeIndex ? 1 : 0;
    sum += (probabilities[index] - target) ** 2;
  }
  return sum / 2;
}

// Enkele beste stump per ronde: maximaliseert gewogen afname van cross-entropy.
function bestStump(rows, gradients) {
  let best = null;
  for (let featureIndex = 0; featureIndex < ML_FEATURES.length; featureIndex += 1) {
    const values = [...new Set(rows.map((row) => row.values[featureIndex]))].sort((left, right) => left - right);
    if (values.length < 2) continue;
    const thresholds = [];
    for (let index = 1; index < values.length; index += 1) thresholds.push((values[index - 1] + values[index]) / 2);
    // Bepaalde sparsity: max 24 thresholds per feature per ronde.
    const step = Math.max(1, Math.floor(thresholds.length / 24));
    for (let index = 0; index < thresholds.length; index += step) {
      const threshold = thresholds[index];
      const left = [];
      const right = [];
      for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
        (rows[rowIndex].values[featureIndex] <= threshold ? left : right).push(gradients[rowIndex]);
      }
      if (left.length < MIN_LEAF || right.length < MIN_LEAF) continue;
      const residual = (bucket) => {
        const sums = [0, 0, 0];
        for (const gradient of bucket) for (let index = 0; index < 3; index += 1) sums[index] += gradient[index];
        return sums.map((value) => value / bucket.length);
      };
      const leftResidual = residual(left);
      const rightResidual = residual(right);
      let gain = 0;
      for (let classIndex = 0; classIndex < 3; classIndex += 1) {
        for (const bucket of [left, right]) {
          for (const gradient of bucket) {
            gain -= gradient[classIndex] * (bucket === left ? leftResidual[classIndex] : rightResidual[classIndex]);
          }
        }
      }
      if (!best || gain > best.gain) {
        best = { feature: ML_FEATURES[featureIndex], featureIndex, threshold: Number(threshold.toFixed(4)), left: leftResidual.map((value) => Number(value.toFixed(4))), right: rightResidual.map((value) => Number(value.toFixed(4))), gain };
      }
    }
  }
  return best;
}

function evaluate(rows, base, stumps) {
  let brierSum = 0;
  let logLossSum = 0;
  let correct = 0;
  for (const row of rows) {
    const scores = [...base];
    for (const stump of stumps) {
      const residual = row.values[stump.featureIndex ?? ML_FEATURES.indexOf(stump.feature)] <= stump.threshold ? stump.left : stump.right;
      for (let index = 0; index < 3; index += 1) scores[index] += residual[index] || 0;
    }
    const probabilities = softmax(scores);
    brierSum += brier(probabilities, row.outcomeIndex);
    logLossSum -= Math.log(clamp(probabilities[row.outcomeIndex], 1e-6, 1));
    if (probabilities.indexOf(Math.max(...probabilities)) === row.outcomeIndex) correct += 1;
  }
  const total = rows.length || 1;
  return {
    brier: Number((brierSum / total).toFixed(5)),
    logLoss: Number((logLossSum / total).toFixed(5)),
    outcomeHitRate: Number((correct / total).toFixed(4)),
    rows: rows.length,
  };
}

async function main() {
  loadLocalEnv(ROOT);
  const generatedAt = new Date().toISOString();
  const loaded = await loadRows();
  const dbRows = loaded.rows;
  const rows = toTrainingRows(dbRows);
  if (rows.length < MIN_ROWS) {
    console.log(`[ml-ensemble] onvoldoende trainingsrijen: ${rows.length} < ${MIN_ROWS}; niets getraind.`);
    fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
    fs.writeFileSync(REPORT_PATH, JSON.stringify({ ok: true, skipped: true, rows: rows.length, minRows: MIN_ROWS, sources: loaded.sources }, null, 2));
    return;
  }
  // Chronologische split: 80% train, 20% validatie (lekvrij).
  const uniqueMatchIds = new Set(rows.map((row) => row.matchId).filter(Boolean));
  const uniqueCompletedMatches = uniqueMatchIds.size;
  const splitIndex = Math.floor(rows.length * 0.8);
  const trainRows = rows.slice(0, splitIndex);
  const validationRows = rows.slice(splitIndex);
  const base = meanProbabilities(trainRows).map((probability) => Math.log(clamp(probability, 0.02, 0.96)));
  const stumps = [];
  let validationBrier = null;
  for (let round = 0; round < MAX_STUMPS; round += 1) {
    const scoresList = trainRows.map((row) => {
      const scores = [...base];
      for (const stump of stumps) {
        const residual = row.values[stump.featureIndex] <= stump.threshold ? stump.left : stump.right;
        for (let index = 0; index < 3; index += 1) scores[index] += residual[index] || 0;
      }
      return scores;
    });
    const gradients = trainRows.map((row, rowIndex) => {
      const probabilities = softmax(scoresList[rowIndex]);
      return probabilities.map((probability, index) => ((index === row.outcomeIndex ? 1 : 0) - probability) * LEARNING_RATE);
    });
    const stump = bestStump(trainRows, gradients);
    if (!stump || stump.gain <= 1e-6) break;
    stumps.push(stump);
    validationBrier = evaluate(validationRows, base, stumps).brier;
  }
  const baseline = evaluate(validationRows, base, []);
  const trained = evaluate(validationRows, base, stumps);
  const promotionGate = buildModelPromotionGate(uniqueCompletedMatches, {
    promotionMin: MIN_PROMOTION_MATCHES,
    requireQualityEvidence: true,
    validationRows: new Set(validationRows.map((row) => row.matchId).filter(Boolean)).size,
    validationMin: MIN_VALIDATION_ROWS,
    leakageCoverage: 1,
    brierImprovement: Number((baseline.brier - trained.brier).toFixed(5)),
    minBrierImprovement: 0.003,
    logLossImprovement: Number((baseline.logLoss - trained.logLoss).toFixed(5)),
    minLogLossImprovement: 0.001,
  });
  const accepted = promotionGate.canPromote;
  const model = {
    version: ML_ENSEMBLE_VERSION,
    featureSchema: ML_FEATURES,
    classes: ["H", "D", "A"],
    base: base.map((value) => Number(value.toFixed(4))),
    stumps: stumps.map(({ feature, threshold, left, right, gain }) => ({ feature, threshold, left, right, gain: Number(gain.toFixed(5)) })),
    trainingMeta: {
      rows: rows.length,
      uniqueCompletedMatches,
      trainRows: trainRows.length,
      validationRows: validationRows.length,
      trainedAt: generatedAt,
      validationBrier: trained.brier,
      baselineBrier: baseline.brier,
      brierImprovement: Number((baseline.brier - trained.brier).toFixed(5)),
      baselineLogLoss: baseline.logLoss,
      validationLogLoss: trained.logLoss,
      logLossImprovement: Number((baseline.logLoss - trained.logLoss).toFixed(5)),
      outcomeHitRate: trained.outcomeHitRate,
      accepted,
      promotionGate,
    },
  };
  let promotion = { applied: false, reason: APPLY ? "not_attempted" : "shadow_only" };
  if (APPLY && accepted) {
    try {
      const config = getR2Config();
      if (!config.configured) {
        promotion = { applied: false, reason: "r2_not_configured" };
      } else {
        const payload = JSON.stringify(model) + "\n";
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
  const report = {
    ok: true,
    generatedAt,
    sources: loaded.sources,
    rows: rows.length,
    uniqueCompletedMatches,
    minRows: MIN_ROWS,
    minPromotionMatches: MIN_PROMOTION_MATCHES,
    minValidationRows: MIN_VALIDATION_ROWS,
    promotionGate,
    stumps: stumps.length,
    baseline,
    trained,
    accepted,
    promotion,
    featureImportance: ML_FEATURES.map((feature) => ({
      feature,
      totalGain: Number(stumps.filter((stump) => stump.feature === feature).reduce((sum, stump) => sum + stump.gain, 0).toFixed(5)),
    })).sort((left, right) => right.totalGain - left.totalGain),
  };
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
  console.log(
    `[ml-ensemble] rows=${rows.length} stumps=${stumps.length} validationBrier=${trained.brier} ` +
      `baseline=${baseline.brier} accepted=${accepted} promotion=${promotion.applied ? "applied" : promotion.reason}`
  );
}

main().catch((error) => {
  console.error(`[ml-ensemble] ${error?.stack || error?.message || error}`);
  process.exit(1);
});
