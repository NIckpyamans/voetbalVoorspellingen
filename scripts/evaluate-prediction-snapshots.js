#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { getSql, loadLocalEnv } from "../shared/database.js";
import { getR2Config } from "../shared/cloudflare-r2.js";
import {
  normalizeSnapshotLedger,
  persistLocalSnapshotLedger,
  persistSnapshotLedger,
  streamLocalSnapshotLedger,
  streamR2SnapshotLedger,
} from "../shared/predictionSnapshotLedger.js";
import {
  buildSnapshotBackedReview,
  evaluateImmutableSnapshot,
  normalizeEvaluationResult,
} from "./worker/snapshot-evaluation.js";
import {
  addEvaluationResult,
  createEvaluationResultIndex,
  resolveEvaluationResult,
} from "./worker/evaluation-result-matching.js";
import { assessAuditFreshness } from "./worker/audit-freshness.js";
import { buildMatchDedupeKey } from "../shared/matchNormalization.js";

const ROOT = process.cwd();
const REPORT_FILE = path.join(ROOT, "monitor", "prediction-evaluation-report.json");
const MAX_EVALUATION_LIMIT = 500;
const EVALUATION_PAGE_SIZE = 100;
const requestedLimit = Number(process.env.PREDICTION_EVALUATION_LIMIT || 500);
const limit = Number.isFinite(requestedLimit) ? Math.min(MAX_EVALUATION_LIMIT, Math.max(1, Math.trunc(requestedLimit))) : MAX_EVALUATION_LIMIT;

// Streaming accumulator: houdt alleen de recentste `limit` compacte snapshots,
// review/evaluatie-sets en fixture-tellers bij. De volledige ledger blijft zo uit
// de heap; de oude evaluator bouwde eerst alle maandshards op (4 GB-piek).
function compactSnapshotForEvaluation(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return null;
  const prediction = snapshot.prediction && typeof snapshot.prediction === "object" ? snapshot.prediction : null;
  const inputSnapshot = snapshot.inputSnapshot && typeof snapshot.inputSnapshot === "object" ? snapshot.inputSnapshot : null;
  const compactPrediction = prediction ? {
    predHomeGoals: prediction.predHomeGoals,
    predAwayGoals: prediction.predAwayGoals,
    homeXG: prediction.homeXG,
    awayXG: prediction.awayXG,
    homeProb: prediction.homeProb,
    drawProb: prediction.drawProb,
    awayProb: prediction.awayProb,
    probabilities: prediction.probabilities,
    home: prediction.home,
    draw: prediction.draw,
    away: prediction.away,
    homeTeam: prediction.homeTeam,
    awayTeam: prediction.awayTeam,
    homeTeamName: prediction.homeTeamName,
    awayTeamName: prediction.awayTeamName,
    league: prediction.league,
    date: prediction.date,
    modelVersion: prediction.modelVersion,
    phaseBucket: prediction.phaseBucket,
    expectedScore: prediction.expectedScore,
    oddsAtPrediction: prediction.oddsAtPrediction,
    sourceTimestampCoverage: prediction.sourceTimestampCoverage,
  } : undefined;
  const compactInputSnapshot = inputSnapshot ? {
    homeTeam: inputSnapshot.homeTeam,
    awayTeam: inputSnapshot.awayTeam,
    homeTeamName: inputSnapshot.homeTeamName,
    awayTeamName: inputSnapshot.awayTeamName,
    date: inputSnapshot.date,
    kickoff: inputSnapshot.kickoff,
    league: inputSnapshot.league,
    sourceAsOf: inputSnapshot.sourceAsOf,
    lineupStatus: inputSnapshot.lineupStatus,
    refereeStatus: inputSnapshot.refereeStatus,
    teamIdentity: inputSnapshot.teamIdentity,
    phaseBucket: inputSnapshot.phaseBucket,
  } : undefined;
  const featureVector = snapshot.featureVector || snapshot.features || inputSnapshot?.featureVector || null;
  return {
    predictionId: snapshot.predictionId,
    matchId: snapshot.matchId,
    canonicalFixtureId: snapshot.canonicalFixtureId || snapshot.canonical_fixture_id,
    generatedAt: snapshot.generatedAt,
    cutoffAt: snapshot.cutoffAt,
    kickoff: snapshot.kickoff,
    snapshotWindow: snapshot.snapshotWindow,
    minutesBeforeKickoff: snapshot.minutesBeforeKickoff,
    trainingWindowEligible: snapshot.trainingWindowEligible,
    status: snapshot.status,
    schemaVersion: snapshot.schemaVersion,
    featureSchemaVersion: snapshot.featureSchemaVersion,
    modelVersion: snapshot.modelVersion,
    algorithmVersion: snapshot.algorithmVersion,
    workerVersion: snapshot.workerVersion,
    date: snapshot.date,
    league: snapshot.league,
    season: snapshot.season,
    homeTeam: snapshot.homeTeam,
    awayTeam: snapshot.awayTeam,
    homeTeamId: snapshot.homeTeamId,
    awayTeamId: snapshot.awayTeamId,
    inputSnapshotHash: snapshot.inputSnapshotHash,
    immutableHash: snapshot.immutableHash,
    features: featureVector ? {} : null,
    probabilities: snapshot.probabilities || null,
    confidence: snapshot.confidence,
    confidenceRaw: snapshot.confidenceRaw,
    expectedScore: snapshot.expectedScore,
    oddsAtPrediction: snapshot.oddsAtPrediction || null,
    oddsStatus: snapshot.oddsStatus,
    oddsMissingReason: snapshot.oddsMissingReason,
    roiStatus: snapshot.roiStatus,
    clvStatus: snapshot.clvStatus,
    phaseBucket: snapshot.phaseBucket || prediction?.phaseBucket || inputSnapshot?.phaseBucket,
    sourceTimestampCoverage: snapshot.sourceTimestampCoverage ?? prediction?.sourceTimestampCoverage ?? null,
    prediction: compactPrediction,
    inputSnapshot: compactInputSnapshot,
  };
}

function createEvaluationAccumulator(limitCount) {
  const recent = [];
  const seenPredictionIds = new Set();
  const fixtureByPrediction = new Map();
  const fixtureIds = new Set();
  const dedupeFixtureKeys = new Set();
  const reviewsByMatch = new Map();
  const evaluationKeys = new Set();
  const evaluatedPredictionIds = new Set();
  const sourceCounts = { r2: 0, local: 0 };
  let recentSeq = 0;
  let snapshotRecords = 0;

  function compare(left, right) {
    return left.time - right.time || left.seq - right.seq;
  }
  function considerRecent(snapshot, time, source) {
    const entry = { snapshot, time, seq: recentSeq, source };
    recentSeq += 1;
    if (recent.length < limitCount) {
      recent.push(entry);
      recent.sort(compare);
    } else if (compare(entry, recent[0]) > 0) {
      recent[0] = entry;
      recent.sort(compare);
    }
  }
  function onSnapshot(key, record, source) {
    if (!record || typeof record !== "object") return;
    const predictionId = String(record.predictionId || key || "");
    if (!predictionId || seenPredictionIds.has(predictionId)) return;
    seenPredictionIds.add(predictionId);
    snapshotRecords += 1;
    if (source === "r2") sourceCounts.r2 += 1;
    else if (source === "local") sourceCounts.local += 1;
    const fixtureId = String(record.matchId || record.canonicalFixtureId || record.canonical_fixture_id || "");
    if (fixtureId) {
      fixtureByPrediction.set(predictionId, fixtureId);
      fixtureIds.add(fixtureId);
    }
    const dedupeKey = buildMatchDedupeKey({
      kickoff: record.kickoff || record.date,
      league: record.league,
      homeTeam: record.homeTeam || record.homeTeamName || record.inputSnapshot?.homeTeam,
      awayTeam: record.awayTeam || record.awayTeamName || record.inputSnapshot?.awayTeam,
    });
    if (dedupeKey) dedupeFixtureKeys.add(dedupeKey);
    const time = Date.parse(record.generatedAt || record.cutoffAt || "") || 0;
    const compact = compactSnapshotForEvaluation(record);
    if (compact) considerRecent(compact, time, source);
  }
  function onReview(key, record) {
    if (!record || !key) return;
    const existing = reviewsByMatch.get(key);
    if (!existing) {
      reviewsByMatch.set(key, record);
      return;
    }
    const existingTime = Date.parse(existing.evaluatedAt || existing.createdAt || existing.generatedAt || "") || 0;
    const candidateTime = Date.parse(record.evaluatedAt || record.createdAt || record.generatedAt || "") || 0;
    if (candidateTime >= existingTime) reviewsByMatch.set(key, record);
  }
  function onEvaluation(key, record) {
    if (key || record?.predictionId) evaluationKeys.add(String(key || record.predictionId));
    if (record?.predictionId) evaluatedPredictionIds.add(String(record.predictionId));
  }
  function onRecord(field, key, record, month, source) {
    if (field === "predictionSnapshots") onSnapshot(key, record, source);
    else if (field === "postMatchReviews") onReview(key, record);
    else if (field === "evaluations" || field === "predictionEvaluations") onEvaluation(key, record);
  }
  return {
    onRecord,
    recent,
    fixtureByPrediction,
    fixtureIds,
    dedupeFixtureKeys,
    reviewsByMatch,
    evaluationKeys,
    evaluatedPredictionIds,
    sourceCounts,
    get snapshotRecords() { return snapshotRecords; },
  };
}

function readStaticResults() {
  const results = createEvaluationResultIndex();
  const daysDir = path.join(ROOT, "data", "days");
  if (!fs.existsSync(daysDir)) return results;
  for (const fileName of fs.readdirSync(daysDir).filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))) {
    try {
      const day = JSON.parse(fs.readFileSync(path.join(daysDir, fileName), "utf8"));
      for (const match of day.matches || []) {
        if (!normalizeEvaluationResult(match)) continue;
        addEvaluationResult(results, match.id, {
          ...match,
          date: match.date || fileName.slice(0, 10),
          kickoff: match.kickoff || null,
        });
      }
      for (const [matchId, review] of Object.entries(day.reviews || {})) {
        if (normalizeEvaluationResult(review)) addEvaluationResult(results, matchId, review);
      }
    } catch (error) {
      console.warn(`[prediction-evaluation] kon ${fileName} niet lezen: ${error?.message || error}`);
    }
  }
  return results;
}

async function evaluateNeon(sql) {
  const status = {
    configured: !!sql,
    available: false,
    candidates: 0,
    evaluated: 0,
    pages: 0,
    queryBudget: { maxRows: limit, pageSize: EVALUATION_PAGE_SIZE, selectedColumns: 15, strategy: "narrow_projection_keyset_pages_unprocessed_only" },
    error: null,
  };
  if (!sql) return status;
  try {
    let cursorGeneratedAt = null;
    let cursorPredictionId = null;
    while (status.candidates < limit) {
      const pageLimit = Math.min(EVALUATION_PAGE_SIZE, limit - status.candidates);
      const rows = await sql.query(`
        select ps.prediction_id, ps.match_id, ps.generated_at, ps.cutoff_at, ps.probabilities, ps.expected_score,
          (ps.features <> '{}'::jsonb) as has_features, ps.input_snapshot_hash,
          ps.prediction_payload->'oddsAtPrediction' as odds_at_prediction,
          ps.prediction_payload->>'predHomeGoals' as payload_pred_home_goals,
          ps.prediction_payload->>'predAwayGoals' as payload_pred_away_goals,
          m.kickoff_at, mr.final_home_goals, mr.final_away_goals, mr.actual_outcome
        from prediction_snapshots ps
        join matches m on m.match_id=ps.match_id
        join match_results mr on mr.match_id=ps.match_id
        left join prediction_evaluations pe on pe.prediction_id=ps.prediction_id
        where m.kickoff_at is not null
          and mr.actual_outcome in ('H','D','A')
          and pe.prediction_id is null
          and ps.input_snapshot_hash is not null
          and ps.features <> '{}'::jsonb
          and ps.probabilities ?& array['home','draw','away']
          and ps.cutoff_at < m.kickoff_at
          and ps.generated_at <= m.kickoff_at
          and (
            floor(extract(epoch from (m.kickoff_at-ps.generated_at))/60) between 1080 and 1800
            or floor(extract(epoch from (m.kickoff_at-ps.generated_at))/60) between 61 and 90
            or floor(extract(epoch from (m.kickoff_at-ps.generated_at))/60) between 31 and 60
            or floor(extract(epoch from (m.kickoff_at-ps.generated_at))/60) between 5 and 30
          )
          and ($1::timestamptz is null or (ps.generated_at,ps.prediction_id)>($1::timestamptz,$2::text))
        order by ps.generated_at,ps.prediction_id
        limit $3
      `, [cursorGeneratedAt, cursorPredictionId, pageLimit]);
      status.available = true;
      status.pages += 1;
      status.candidates += rows.length;
      if (!rows.length) break;
      const last = rows[rows.length - 1];
      cursorGeneratedAt = last.generated_at;
      cursorPredictionId = last.prediction_id;
      for (const row of rows) {
        const evaluation = evaluateImmutableSnapshot({
          predictionId: row.prediction_id,
          matchId: row.match_id,
          generatedAt: row.generated_at,
          cutoffAt: row.cutoff_at,
          kickoff: row.kickoff_at,
          probabilities: row.probabilities,
          expectedScore: row.expected_score,
          features: row.has_features ? {} : null,
          inputSnapshotHash: row.input_snapshot_hash,
          prediction: {
            predHomeGoals: row.payload_pred_home_goals,
            predAwayGoals: row.payload_pred_away_goals,
          },
          oddsAtPrediction: row.odds_at_prediction || null,
        }, row, { evaluationSource: "scheduled-database-evaluator" });
        if (!evaluation) continue;
        await sql.query(`
          insert into prediction_evaluations
            (prediction_id,match_id,exact_hit,outcome_hit,probability_outcome_hit,brier_score,log_loss,roi,roi_status,clv,clv_status,evaluation_source,evaluated_at)
          values ($1,$2,$3,$4,$4,$5,$6,$7,$8,$9,$10,$11,now())
          on conflict (prediction_id) do update set
            match_id=excluded.match_id,exact_hit=excluded.exact_hit,outcome_hit=excluded.outcome_hit,
            probability_outcome_hit=excluded.probability_outcome_hit,brier_score=excluded.brier_score,log_loss=excluded.log_loss,
            roi=excluded.roi,roi_status=excluded.roi_status,clv=excluded.clv,clv_status=excluded.clv_status,
            evaluation_source=excluded.evaluation_source,evaluated_at=now()
        `, [evaluation.predictionId,evaluation.matchId,evaluation.exactHit,evaluation.outcomeHit,evaluation.brierScore,evaluation.logLoss,evaluation.roi,evaluation.roiStatus,evaluation.clv,evaluation.clvStatus,evaluation.evaluationSource]);
        status.evaluated += 1;
      }
      if (rows.length < pageLimit) break;
    }
  } catch (error) {
    status.error = error?.message || String(error);
  }
  return status;
}

function monthWindowStart(dateKey) {
  const parsed = Date.parse(`${dateKey}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return null;
  const shifted = new Date(parsed);
  shifted.setUTCDate(shifted.getUTCDate() - 2);
  return shifted.toISOString().slice(0, 7);
}

async function main() {
  loadLocalEnv(ROOT);
  const sql = getSql();
  const neon = await evaluateNeon(sql);
  const results = readStaticResults();
  const r2Config = getR2Config();
  const r2Configured = Boolean(r2Config.configured);
  let active = createEvaluationAccumulator(limit);
  let activeSource = "none";
  let r2Status = { configured: r2Configured, available: false, snapshotsRead: 0, error: null };
  let localStatus = { available: false, snapshotsRead: 0, error: null };

  if (r2Configured) {
    console.log("[prediction-evaluation] R2-ledger streamen...");
    const r2Accumulator = createEvaluationAccumulator(limit);
    const streamed = await streamR2SnapshotLedger({
      config: r2Config,
      onRecord: (field, key, record, month) => r2Accumulator.onRecord(field, key, record, month, "r2"),
    });
    r2Status = {
      configured: true,
      available: Boolean(streamed.available),
      snapshotsRead: r2Accumulator.sourceCounts.r2,
      error: streamed.error || null,
    };
    if (streamed.available) {
      active = r2Accumulator;
      activeSource = "r2";
      console.log(`[prediction-evaluation] R2 gestreamd: ${streamed.months}/${streamed.totalMonths} maanden, ${active.snapshotRecords} snapshots, ${active.reviewsByMatch.size} reviews`);
    }
  }
  if (activeSource !== "r2") {
    const localAccumulator = createEvaluationAccumulator(limit);
    const streamed = await streamLocalSnapshotLedger(ROOT, {
      onRecord: (field, key, record) => localAccumulator.onRecord(field, key, record, null, "local"),
    });
    localStatus = {
      available: Boolean(streamed.available),
      snapshotsRead: localAccumulator.sourceCounts.local,
      error: streamed.error || null,
    };
    if (streamed.available) {
      active = localAccumulator;
      activeSource = "local";
    }
  }

  for (const [matchId, review] of active.reviewsByMatch) {
    if (normalizeEvaluationResult(review)) addEvaluationResult(results, matchId, review);
  }

  let directResultMatches = 0;
  let canonicalResultMatches = 0;
  let ambiguousResultMatches = 0;
  let eligible = 0;
  let r2Evaluated = 0;
  let fallbackEvaluated = 0;
  const linkedReviewMatches = new Set();
  const changedEvaluations = {};
  const changedReviews = {};

  const recentEntries = [...active.recent].sort((left, right) => left.time - right.time || left.seq - right.seq);
  const snapshots = recentEntries.map((entry) => entry.snapshot);
  for (const entry of recentEntries) {
    const snapshot = entry.snapshot;
    const resolved = resolveEvaluationResult(results, snapshot);
    const result = resolved.result;
    if (resolved.matchType === "ambiguous") ambiguousResultMatches += 1;
    if (!result) continue;
    if (resolved.matchType === "canonical") canonicalResultMatches += 1;
    else directResultMatches += 1;
    eligible += 1;
    const evaluation = evaluateImmutableSnapshot(snapshot, result, {
      evaluationSource: resolved.matchType === "canonical"
        ? "r2-immutable-ledger-canonical-fixture-evaluator"
        : "r2-immutable-ledger-evaluator",
    });
    if (!evaluation) continue;
    const evaluationKey = String(evaluation.predictionId || snapshot.predictionId || "");
    if (evaluationKey) active.evaluationKeys.add(evaluationKey);
    if (evaluation.predictionId) active.evaluatedPredictionIds.add(String(evaluation.predictionId));
    changedEvaluations[evaluation.predictionId] = evaluation;
    const linkedReview = buildSnapshotBackedReview(
      snapshot,
      result,
      evaluation,
      active.reviewsByMatch.get(snapshot.matchId) || null,
    );
    if (linkedReview) {
      active.reviewsByMatch.set(snapshot.matchId, linkedReview);
      changedReviews[snapshot.matchId] = linkedReview;
      linkedReviewMatches.add(snapshot.matchId);
    }
    if (entry.source === "r2") r2Evaluated += 1;
    else if (entry.source === "local") fallbackEvaluated += 1;
  }

  // Alleen de delta van deze run terugschrijven. De volledige ledger opnieuw
  // lezen (mergeRemote) en samenvoegen verdubbelde het geheugengebruik; de
  // worker schrijft om precies dezelfde reden met touchedOnly.
  const hasDelta = Object.keys(changedEvaluations).length > 0 || Object.keys(changedReviews).length > 0;
  const deltaLedger = normalizeSnapshotLedger({ evaluations: changedEvaluations, postMatchReviews: changedReviews });
  let r2Write = { ok: false, skipped: true, reason: "no_changes" };
  if (hasDelta && activeSource === "r2") {
    console.log(`[prediction-evaluation] delta opslaan: ${Object.keys(changedEvaluations).length} evaluaties, ${Object.keys(changedReviews).length} reviews`);
    r2Write = await persistSnapshotLedger(deltaLedger, { touchedOnly: true }).catch((error) => ({
      ok: false,
      skipped: false,
      error: error?.message || String(error),
    }));
    if (!r2Write.ok) persistLocalSnapshotLedger(deltaLedger, ROOT);
  } else if (hasDelta) {
    persistLocalSnapshotLedger(deltaLedger, ROOT);
    r2Write = {
      ok: false,
      skipped: true,
      reason: activeSource === "local" ? "r2_unavailable" : "r2_not_configured",
    };
  }

  let evaluatedSnapshots = 0;
  const evaluatedFixtureIds = new Set();
  for (const [predictionId, fixtureId] of active.fixtureByPrediction) {
    if (!active.evaluatedPredictionIds.has(predictionId)) continue;
    evaluatedSnapshots += 1;
    evaluatedFixtureIds.add(fixtureId);
  }
  const eligibleFixtures = active.fixtureIds.size;
  const evaluatedFixtures = evaluatedFixtureIds.size;
  const uniqueEvaluationAccounting = {
    eligibleSnapshots: active.fixtureByPrediction.size,
    eligibleFixtures,
    evaluatedSnapshots,
    evaluatedFixtures,
    coverage: eligibleFixtures ? Number((evaluatedFixtures / eligibleFixtures).toFixed(4)) : 0,
    repeatedSnapshotRows: Math.max(0, active.fixtureByPrediction.size - eligibleFixtures),
    evaluatedFixturesMissing: Math.max(0, eligibleFixtures - evaluatedFixtures),
  };
  const uniqueSnapshotFixtures = active.dedupeFixtureKeys.size;
  const uniqueSnapshotFixturesRead = new Set(snapshots.map((snapshot) => buildMatchDedupeKey({
    kickoff: snapshot.kickoff || snapshot.date,
    league: snapshot.league,
    homeTeam: snapshot.homeTeam || snapshot.homeTeamName || snapshot.inputSnapshot?.homeTeam,
    awayTeam: snapshot.awayTeam || snapshot.awayTeamName || snapshot.inputSnapshot?.awayTeam,
  })).filter(Boolean)).size;
  const generatedAt = new Date().toISOString();
  const report = {
    generatedAt,
    freshness: assessAuditFreshness({ generatedAt }),
    status: neon.available || snapshots.length ? "completed" : "failed_no_snapshot_source",
    sources: {
      neon: { ...neon, queryBudget: { ...neon.queryBudget, limitApplied: limit } },
      r2: {
        configured: r2Status.configured,
        available: r2Status.available,
        snapshotsRead: r2Status.snapshotsRead,
        evaluated: r2Evaluated,
        persisted: !!r2Write.ok,
        error: r2Status.error || r2Write.error || null,
      },
      fallback: {
        available: localStatus.available,
        snapshotsRead: localStatus.snapshotsRead,
        staticResultsRead: results.byId.size,
        evaluated: fallbackEvaluated,
      },
    },
    totals: {
      snapshotsRead: snapshots.length,
      evaluationLimit: limit,
      uniqueSnapshotFixturesRead,
      uniqueSnapshotFixturesInLedger: uniqueSnapshotFixtures,
      repeatedSnapshotRowsInLedger: Math.max(0, active.snapshotRecords - uniqueSnapshotFixtures),
      uniqueFixtureEvaluationAccounting: uniqueEvaluationAccounting,
      eligibleResults: eligible,
      directResultMatches,
      canonicalResultMatches,
      ambiguousResultMatches,
      evaluatedThisRun: neon.evaluated + r2Evaluated + fallbackEvaluated,
      evaluationsStoredInLedger: active.evaluationKeys.size,
      snapshotBackedReviewsStoredInLedger: [...active.reviewsByMatch.values()]
        .filter((review) => review?.evaluationSource === "prediction_snapshot").length,
      reviewsLinkedThisRun: linkedReviewMatches.size,
    },
    outcome:
      neon.evaluated + r2Evaluated + fallbackEvaluated > 0
        ? "evaluated"
        : snapshots.length && eligible === 0
          ? "no_eligible_finished_results"
          : "all_sources_skipped",
  };
  fs.mkdirSync(path.dirname(REPORT_FILE), { recursive: true });
  fs.writeFileSync(REPORT_FILE, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
      "## Prediction evaluation",
      `- Status: ${report.status}`,
      `- Neon: ${neon.available ? `beschikbaar (${neon.evaluated} geëvalueerd)` : `fallback (${neon.error || "niet geconfigureerd"})`}`,
      `- R2: ${report.sources.r2.snapshotsRead} snapshots gelezen, ${r2Evaluated} geëvalueerd`,
      `- Lokale fallback: ${report.sources.fallback.snapshotsRead} snapshots, ${fallbackEvaluated} geëvalueerd`,
      `- Totaal werkelijk geëvalueerd: ${report.totals.evaluatedThisRun}`,
      `- Resultaatkoppeling: ${directResultMatches} direct, ${canonicalResultMatches} canoniek, ${ambiguousResultMatches} ambigu overgeslagen`,
      `- Snapshot-backed reviews gekoppeld: ${linkedReviewMatches.size} deze run`,
      "",
    ].join("\n"));
  }
  const r2PersistenceFailed = hasDelta && activeSource === "r2" && !r2Write.ok;
  if (report.status !== "completed" || r2PersistenceFailed) process.exit(1);
}

main().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
