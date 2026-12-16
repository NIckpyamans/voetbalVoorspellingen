#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { streamLocalSnapshotLedger, streamR2SnapshotLedger } from "../shared/predictionSnapshotLedger.js";
import { materializeSnapshotBackedReviews, rebindFallbackReviewsToSnapshots } from "./worker/snapshot-review-materialization.js";

const ROOT = process.cwd();
const DAYS_DIR = path.join(ROOT, "data", "days");
const HISTORY_FILE = path.join(ROOT, "data", "history-summary.json");
const REPORT_FILE = path.join(ROOT, "monitor", "snapshot-review-linking.json");

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value)}\n`);
}

function newerReview(left, right) {
  if (!left) return right;
  if (!right) return left;
  const leftTime = Date.parse(left.evaluatedAt || left.createdAt || left.generatedAt || "") || 0;
  const rightTime = Date.parse(right.evaluatedAt || right.createdAt || right.generatedAt || "") || 0;
  return rightTime >= leftTime ? right : left;
}

// Alleen velden die rebindReviewToSnapshot echt gebruikt. De volledige
// ledger-snapshot (met inputSnapshot/features) hoeft nooit in het geheugen te
// staan; daardoor bleef deze stap anders rond 4 GB heap steken.
function compactSnapshotForReviewMaterialization(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return null;
  const prediction = snapshot.prediction && typeof snapshot.prediction === "object" ? snapshot.prediction : {};
  const ensembleMeta = snapshot.ensembleMeta || prediction.ensembleMeta || null;
  const components = Array.isArray(ensembleMeta?.components)
    ? ensembleMeta.components.map((component) => ({
        key: component?.key,
        active: !!component?.active,
        weight: component?.weight,
        reason: component?.reason || null,
        probabilities: component?.probabilities
          ? {
              homeProb: component.probabilities.homeProb,
              drawProb: component.probabilities.drawProb,
              awayProb: component.probabilities.awayProb,
            }
          : null,
      }))
    : null;
  const probabilities = snapshot.probabilities || prediction.probabilities || null;
  const expectedScore = snapshot.expectedScore || prediction.expectedScore || null;
  const dataCompleteness = snapshot.dataCompleteness || prediction.dataCompleteness || null;
  const modelEdges = prediction.modelEdges || snapshot.explanation?.modelEdges || null;
  const featureSourceMetadata = snapshot.featureSourceMetadata || prediction.featureSourceMetadata || null;
  return {
    predictionId: snapshot.predictionId || null,
    matchId: snapshot.matchId || null,
    generatedAt: snapshot.generatedAt || null,
    cutoffAt: snapshot.cutoffAt || snapshot.generatedAt || null,
    kickoff: snapshot.kickoff || null,
    modelVersion: snapshot.modelVersion || null,
    featureSchemaVersion: snapshot.featureSchemaVersion || null,
    inputSnapshotHash: snapshot.inputSnapshotHash || null,
    probabilities,
    expectedScore,
    oddsAtPrediction: snapshot.oddsAtPrediction || prediction.oddsAtPrediction || null,
    oddsStatus: snapshot.oddsStatus || null,
    oddsMissingReason: snapshot.oddsMissingReason ?? null,
    confidence: snapshot.confidence ?? null,
    dataCompleteness,
    missingData: snapshot.missingData || prediction.dataCompleteness?.missing || [],
    dataSufficiency: snapshot.dataSufficiency || prediction.dataSufficiency || null,
    featureSourceMetadata,
    competitionKey: snapshot.competitionKey || null,
    leakageGuard: snapshot.leakageGuard || null,
    ensembleMeta: components ? { components } : null,
    explanation: modelEdges ? { modelEdges } : null,
    prediction: {
      probabilities,
      expectedScore,
      btts: prediction.btts,
      over25: prediction.over25,
      roi: prediction.roi,
      clv: prediction.clv,
      modelEdges: modelEdges || null,
      dataSufficiency: prediction.dataSufficiency || snapshot.dataSufficiency || null,
      dataCompleteness: prediction.dataCompleteness || snapshot.dataCompleteness || null,
      featureSourceMetadata: prediction.featureSourceMetadata || snapshot.featureSourceMetadata || null,
      oddsAtPrediction: prediction.oddsAtPrediction || snapshot.oddsAtPrediction || null,
    },
  };
}

async function main() {
  const ledgerReviews = {};
  const snapshotsByMatch = new Map();
  const snapshotIds = new Set();
  let ledgerSnapshotCount = 0;

  const ingest = (field, key, record) => {
    if (!record || typeof record !== "object") return;
    if (field === "postMatchReviews") {
      const reviewKey = key || record.matchId;
      if (!reviewKey) return;
      ledgerReviews[reviewKey] = newerReview(ledgerReviews[reviewKey], record);
      return;
    }
    if (field === "predictionSnapshots") {
      const matchId = String(record.matchId || "");
      if (!matchId) return;
      const predictionKey = String(key || record.predictionId || "");
      if (predictionKey) {
        if (snapshotIds.has(predictionKey)) return;
        snapshotIds.add(predictionKey);
      }
      const compact = compactSnapshotForReviewMaterialization(record);
      if (!compact) return;
      const list = snapshotsByMatch.get(matchId) || [];
      list.push(compact);
      snapshotsByMatch.set(matchId, list);
      ledgerSnapshotCount += 1;
    }
  };

  // Zelfde bronvolgorde als loadSnapshotLedger: lokaal eerst, daarna R2.
  // Beide worden record voor record gestreamd, nooit als volledige ledger.
  const local = await streamLocalSnapshotLedger(ROOT, { onRecord: ingest });
  const r2 = await streamR2SnapshotLedger({ onRecord: ingest });

  let linked = 0;
  let unchanged = 0;
  let rebound = 0;
  let kept = 0;
  let reviewed = 0;
  let snapshotBacked = 0;
  const changedDays = [];

  if (fs.existsSync(DAYS_DIR)) {
    for (const fileName of fs.readdirSync(DAYS_DIR).filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))) {
      const filePath = path.join(DAYS_DIR, fileName);
      const current = JSON.parse(fs.readFileSync(filePath, "utf8"));
      const result = materializeSnapshotBackedReviews(current, ledgerReviews);
      linked += result.linked;
      unchanged += result.unchanged;
      // Fallback-reviews alsnog aan immutable pre-kickoff snapshots binden;
      // de reviewmetrics worden daarbij vanuit de snapshot-kansen herberekend.
      const rebind = rebindFallbackReviewsToSnapshots(result.day, snapshotsByMatch);
      rebound += rebind.rebound;
      kept += rebind.kept;
      const reviews = Object.values(rebind.day.reviews || {});
      reviewed += reviews.length;
      snapshotBacked += reviews.filter((review) => review?.evaluationSource === "prediction_snapshot").length;
      if (result.linked > 0 || rebind.rebound > 0) {
        writeJson(filePath, rebind.day);
        changedDays.push(fileName.slice(0, 10));
      }
    }
  }

  if (fs.existsSync(HISTORY_FILE)) {
    const history = JSON.parse(fs.readFileSync(HISTORY_FILE, "utf8"));
    history.postMatchReviews = { ...(history.postMatchReviews || {}), ...ledgerReviews };
    writeJson(HISTORY_FILE, history);
  }

  const report = {
    generatedAt: new Date().toISOString(),
    status: Object.keys(ledgerReviews).length ? "completed" : "failed_no_ledger_reviews",
    sources: {
      r2Available: !!r2.available,
      localAvailable: !!local.available,
      r2Months: r2.months || 0,
      r2Records: r2.records || 0,
      localRecords: local.records || 0,
      ledgerReviews: Object.keys(ledgerReviews).length,
    },
    linkedThisRun: linked,
    alreadyLinked: unchanged,
    reboundFromFallback: rebound,
    fallbackWithoutSnapshot: kept,
    ledgerSnapshots: ledgerSnapshotCount,
    changedDays,
    dayReviews: reviewed,
    snapshotBackedDayReviews: snapshotBacked,
    snapshotBackedDayReviewCoverage: reviewed ? snapshotBacked / reviewed : 0,
  };
  writeJson(REPORT_FILE, report);
  console.log(JSON.stringify(report, null, 2));
  if (report.status !== "completed") process.exit(1);
}

main().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
