import { fetchMetaData, fetchRepoJson } from "./_dataSource.js";
import { createLogger, getErrorDetails } from "../shared/logger.js";
import { setCorsHeaders } from "../shared/cors.js";
import { databaseConfigured, getSql, readDatabaseHistoryItems } from "../shared/database.js";
import { parseScoreline } from "../shared/scoreOutcome.js";
import { buildTeamResults } from "../shared/teamResults.js";

const logger = createLogger("api.history");

function mapServerReview(review: any) {
  const predictedOutcome =
    review.predictedOutcome === "H"
      ? "Thuis"
      : review.predictedOutcome === "A"
        ? "Uit"
        : review.predictedOutcome === "D"
          ? "Gelijk"
          : review.predictedOutcome || null;
  const actualOutcome =
    review.actualOutcome === "H"
      ? "Thuis"
      : review.actualOutcome === "A"
        ? "Uit"
        : review.actualOutcome === "D"
          ? "Gelijk"
          : review.actualOutcome || null;
  const predictedGoals = parseScoreline(review.predictedScore);
  const actualGoals = parseScoreline(review.actualScore);
  const hasValidScores = Boolean(predictedGoals && actualGoals);
  const winnerCorrect = hasValidScores && (
    typeof review.outcomeHit === "boolean"
      ? review.outcomeHit
      : predictedOutcome && actualOutcome
        ? predictedOutcome === actualOutcome
        : false
  );
  const totalGoalError =
    review.totalGoalError != null
      ? Number(review.totalGoalError || 0)
      : predictedGoals && actualGoals
        ? Math.abs(predictedGoals.home - actualGoals.home) + Math.abs(predictedGoals.away - actualGoals.away)
        : 0;
  return {
    matchId: review.matchId,
    predictionId: review.predictionId || null,
    // De reviewdatum is de wedstrijddatum; die is nodig voor dag- en
    // wedstrijd-deeplinks (#cijfers?datum=...&wedstrijd=...).
    date: review.date || null,
    prediction: review.predictedScore,
    actual: review.actualScore,
    wasCorrect: hasValidScores && !!review.exactHit,
    errorMargin: hasValidScores ? totalGoalError : null,
    timestamp: Number(review.createdAt || Date.now()),
    homeTeam: review.homeTeamName || null,
    awayTeam: review.awayTeamName || null,
    league: review.league || null,
    winnerCorrect,
    predictedOutcome,
    actualOutcome,
    topChanceCorrect: !!review.probabilityOutcomeHit,
    phaseBucket: review.phaseBucket || null,
    confidence: Number(review.confidence || 0),
    confidenceRaw: review.confidenceRaw ?? null,
    calibration: review.calibration || null,
    exactScoreConfidence: Number(review.exactScoreConfidence || 0),
    brierScore: review.brierScore ?? null,
    logLoss: review.logLoss ?? null,
    roi: review.roi ?? null,
    roiStatus: review.roiStatus || null,
    clv: review.clv ?? null,
    clvStatus: review.clvStatus || null,
    generatedAt: review.generatedAt || null,
    cutoffAt: review.cutoffAt || null,
    modelVersion: review.modelVersion || null,
    featureSchemaVersion: review.featureSchemaVersion || null,
    inputSnapshotHash: review.inputSnapshotHash || null,
    evaluationSource: review.evaluationSource || null,
    leakageRisk: review.leakageRisk || null,
    leakageGuard: review.leakageGuard || null,
    oddsAtPrediction: review.oddsAtPrediction || null,
    oddsStatus: review.oddsStatus || null,
    oddsProviderStatus: review.oddsProviderStatus || null,
    oddsMissingReason: review.oddsMissingReason || null,
    featureSourceMetadata: review.featureSourceMetadata || null,
    featureImportance: Array.isArray(review.featureImportance) ? review.featureImportance : [],
    sourceReliability: review.sourceReliability || null,
    qualityGate: review.qualityGate || null,
    leagueCalibration: review.leagueCalibration || null,
    sourceTimestampCoverage: review.sourceTimestampCoverage ?? review.leakageGuard?.sourceTimestampCoverage ?? null,
    bestBetRank: Number(review.bestBetRank || 0) || null,
    topConfidencePick: !!review.topConfidencePick,
    topExactScorePick: !!review.topExactScorePick,
    topExactReasons: Array.isArray(review.topExactReasons) ? review.topExactReasons : [],
    predictedBtts: review.predictedBtts ?? null,
    actualBtts: review.actualBtts ?? null,
    bttsHit: review.bttsHit ?? null,
    predictedOver25: review.predictedOver25 ?? null,
    actualOver25: review.actualOver25 ?? null,
    over25Hit: review.over25Hit ?? null,
    modelName: review.modelName || null,
    modelAgreement: Number(review.modelAgreement || 0),
    riskProfile: review.riskProfile || null,
  };
}

function mergeHistoryItems(primary: any[], secondary: any[]) {
  const merged = new Map<string, any>();
  for (const item of [...secondary, ...primary]) {
    const key = String(item?.predictionId || item?.matchId || "");
    if (!key) continue;
    const current = merged.get(key);
    if (!current || Number(item.timestamp || 0) >= Number(current.timestamp || 0)) {
      merged.set(key, item);
    }
  }
  return [...merged.values()].sort((a: any, b: any) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
}

async function readDatabaseHistoryFallback(limit = 1500) {
  const sql = getSql();
  if (!sql) return [];
  const rows = await sql.query(
    `
      select
        pe.prediction_id,
        pe.match_id,
        pe.exact_hit,
        pe.outcome_hit,
        pe.probability_outcome_hit,
        pe.brier_score,
        pe.log_loss,
        pe.roi,
        pe.roi_status,
        pe.clv,
        pe.clv_status,
        pe.evaluation_source,
        pe.evaluated_at,
        ps.generated_at,
        ps.cutoff_at,
        ps.model_version,
        ps.feature_schema_version,
        ps.input_snapshot_hash,
        ps.expected_score,
        ps.confidence,
        ps.confidence_raw,
        ps.data_completeness,
        ps.prediction_payload->>'homeTeam' as payload_home_team,
        ps.prediction_payload->>'awayTeam' as payload_away_team,
        ps.prediction_payload->>'league' as payload_league,
        ps.prediction_payload#>>'{inputSnapshot,homeTeam}' as input_home_team,
        ps.prediction_payload#>>'{inputSnapshot,awayTeam}' as input_away_team,
        ps.prediction_payload#>>'{inputSnapshot,league}' as input_league,
        ps.prediction_payload->>'predHomeGoals' as payload_pred_home_goals,
        ps.prediction_payload->>'predAwayGoals' as payload_pred_away_goals,
        ps.prediction_payload#>>'{review,actualScore}' as payload_actual_score,
        ps.prediction_payload#>>'{review,totalGoalError}' as payload_total_goal_error,
        ps.prediction_payload#>>'{review,predictedOutcome}' as payload_predicted_outcome,
        ps.prediction_payload#>>'{review,actualOutcome}' as payload_actual_outcome,
        ps.prediction_payload->>'exactScoreConfidence' as payload_exact_score_confidence,
        ps.prediction_payload->>'oddsStatus' as payload_odds_status,
        ps.prediction_payload->>'oddsProviderStatus' as payload_odds_provider_status,
        ps.prediction_payload->>'oddsMissingReason' as payload_odds_missing_reason,
        ps.prediction_payload->'oddsAtPrediction' as payload_odds_at_prediction,
        ps.prediction_payload->'odds' as payload_odds,
        ps.prediction_payload->'calibration' as payload_calibration,
        ps.prediction_payload->'qualityGate' as payload_quality_gate,
        ps.prediction_payload#>'{modelEdges,qualityGate}' as model_quality_gate,
        ps.prediction_payload#>'{modelEdges,sourceReliability}' as model_source_reliability,
        ps.prediction_payload#>'{modelEdges,leagueCalibration}' as model_league_calibration,
        ps.prediction_payload#>>'{modelEdges,modelName}' as model_edge_name,
        ps.prediction_payload#>>'{modelEdges,modelAgreement}' as model_edge_agreement,
        ps.prediction_payload#>>'{modelEdges,riskProfile}' as model_edge_risk_profile,
        ps.prediction_payload->>'modelName' as payload_model_name,
        ps.prediction_payload->>'bestBetRank' as payload_best_bet_rank,
        ps.prediction_payload->>'topConfidencePick' as payload_top_confidence_pick,
        ps.prediction_payload->>'topExactScorePick' as payload_top_exact_score_pick,
        ps.prediction_payload->'topExactReasons' as payload_top_exact_reasons,
        ps.prediction_payload->'exactScoreReasons' as payload_exact_score_reasons
      from prediction_evaluations pe
      join prediction_snapshots ps on ps.prediction_id = pe.prediction_id
      order by pe.evaluated_at desc
      limit $1
    `,
    [Math.min(Math.max(Number(limit || 1500), 1), 5000)]
  );
  return rows.map((row: any) => {
    const expected = row.expected_score || {};
    const predHome = row.payload_pred_home_goals ?? expected.home ?? null;
    const predAway = row.payload_pred_away_goals ?? expected.away ?? null;
    return {
      matchId: row.match_id,
      predictionId: row.prediction_id,
      predictedScore: predHome != null && predAway != null ? `${predHome}-${predAway}` : expected.label || null,
      actualScore: row.payload_actual_score || null,
      exactHit: row.exact_hit,
      outcomeHit: row.outcome_hit,
      probabilityOutcomeHit: row.probability_outcome_hit,
      totalGoalError: row.payload_total_goal_error ?? null,
      createdAt: row.evaluated_at ? Date.parse(row.evaluated_at) : Date.now(),
      evaluatedAt: row.evaluated_at,
      homeTeamName: row.payload_home_team || row.input_home_team || null,
      awayTeamName: row.payload_away_team || row.input_away_team || null,
      league: row.payload_league || row.input_league || null,
      predictedOutcome: row.payload_predicted_outcome || null,
      actualOutcome: row.payload_actual_outcome || null,
      confidence: row.confidence,
      confidenceRaw: row.confidence_raw,
      calibration: row.payload_calibration || null,
      exactScoreConfidence: row.payload_exact_score_confidence || null,
      brierScore: row.brier_score,
      logLoss: row.log_loss,
      roi: row.roi,
      roiStatus: row.roi_status,
      clv: row.clv,
      clvStatus: row.clv_status,
      generatedAt: row.generated_at,
      cutoffAt: row.cutoff_at,
      modelVersion: row.model_version,
      featureSchemaVersion: row.feature_schema_version,
      inputSnapshotHash: row.input_snapshot_hash,
      evaluationSource: row.evaluation_source,
      leakageGuard: null,
      oddsAtPrediction: row.payload_odds_at_prediction || row.payload_odds || null,
      oddsStatus: row.payload_odds_status || null,
      oddsProviderStatus: row.payload_odds_provider_status || null,
      oddsMissingReason: row.payload_odds_missing_reason || null,
      featureSourceMetadata: null,
      featureImportance: [],
      sourceReliability: row.model_source_reliability || null,
      qualityGate: row.payload_quality_gate || row.model_quality_gate || row.data_completeness || null,
      leagueCalibration: row.model_league_calibration || null,
      sourceTimestampCoverage: null,
      bestBetRank: Number(row.payload_best_bet_rank || 0) || null,
      topConfidencePick: row.payload_top_confidence_pick === true || row.payload_top_confidence_pick === "true",
      topExactScorePick: row.payload_top_exact_score_pick === true || row.payload_top_exact_score_pick === "true",
      topExactReasons: Array.isArray(row.payload_top_exact_reasons) ? row.payload_top_exact_reasons : Array.isArray(row.payload_exact_score_reasons) ? row.payload_exact_score_reasons : [],
      modelName: row.payload_model_name || row.model_edge_name || null,
      modelAgreement: Number(row.model_edge_agreement || 0),
      riskProfile: row.model_edge_risk_profile || null,
    };
  });
}

function pct(value: number, total: number) {
  return total ? Number(((value / total) * 100).toFixed(1)) : 0;
}

function parseGoals(score: any) {
  return parseScoreline(score);
}

function outcomeFromScore(score: any) {
  const goals = parseGoals(score);
  if (!goals) return null;
  if (goals.home > goals.away) return "Thuis";
  if (goals.away > goals.home) return "Uit";
  return "Gelijk";
}

function updateBucket(acc: Record<string, any>, key: string, item: any) {
  const bucketKey = String(key || "Onbekend");
  if (!acc[bucketKey]) {
    acc[bucketKey] = {
      key: bucketKey,
      total: 0,
      exact: 0,
      outcome: 0,
      goalError: 0,
      predictedHomeWins: 0,
      actualHomeWins: 0,
      predictedDraws: 0,
      actualDraws: 0,
      predictedAwayWins: 0,
      actualAwayWins: 0,
    };
  }
  const row = acc[bucketKey];
  row.total += 1;
  const predictedOutcome = item.predictedOutcome || outcomeFromScore(item.prediction);
  const actualOutcome = item.actualOutcome || outcomeFromScore(item.actual);
  if (item.wasCorrect) row.exact += 1;
  if (item.winnerCorrect) row.outcome += 1;
  row.goalError += Number(item.errorMargin || 0);
  if (predictedOutcome === "Thuis" || predictedOutcome === "H") row.predictedHomeWins += 1;
  if (actualOutcome === "Thuis" || actualOutcome === "H") row.actualHomeWins += 1;
  if (predictedOutcome === "Gelijk" || predictedOutcome === "D") row.predictedDraws += 1;
  if (actualOutcome === "Gelijk" || actualOutcome === "D") row.actualDraws += 1;
  if (predictedOutcome === "Uit" || predictedOutcome === "A") row.predictedAwayWins += 1;
  if (actualOutcome === "Uit" || actualOutcome === "A") row.actualAwayWins += 1;
}

function finalizeBucket(row: any) {
  const homeBias = row.predictedHomeWins - row.actualHomeWins;
  const drawBias = row.predictedDraws - row.actualDraws;
  const awayBias = row.predictedAwayWins - row.actualAwayWins;
  const largestBias = [
    { label: "thuis", value: homeBias },
    { label: "gelijk", value: drawBias },
    { label: "uit", value: awayBias },
  ].sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0];
  return {
    ...row,
    exactPct: pct(row.exact, row.total),
    outcomePct: pct(row.outcome, row.total),
    avgGoalError: Number((Number(row.goalError || 0) / Math.max(row.total, 1)).toFixed(2)),
    biasSummary: largestBias?.value
      ? `${largestBias.value > 0 ? "overschat" : "onderschat"} ${largestBias.label} (${largestBias.value > 0 ? "+" : ""}${largestBias.value})`
      : "geen duidelijke bias",
  };
}

// Ranglijst per club over de laatste N beoordeelde duels uit de volledige
// historie. De dashboardkaart rekende eerst client-side over de geladen pagina,
// waardoor een club met 2 geladen reviews op 50% stond terwijl het clubdossier
// over alle reviews 60% liet zien.
function buildClubRecentBuckets(evaluatedItems: any[], windowSize = 10, minMatches = 5) {
  const byClub = new Map<string, any[]>();
  for (const item of evaluatedItems) {
    for (const team of [item.homeTeam, item.awayTeam]) {
      const name = String(team || "").trim();
      if (!name) continue;
      const matches = byClub.get(name) || [];
      // evaluatedItems loopt van nieuw naar oud, dus de eerste N zijn de laatste N.
      if (matches.length >= windowSize) continue;
      matches.push(item);
      byClub.set(name, matches);
    }
  }
  return [...byClub.entries()]
    .map(([team, matches]) => {
      const matchesTotal = matches.length;
      const exact = matches.filter((item) => item.wasCorrect).length;
      const outcome = matches.filter((item) => item.winnerCorrect).length;
      const goalError = matches.reduce((sum, item) => sum + Number(item.errorMargin || 0), 0);
      return {
        key: team,
        total: matchesTotal,
        exact,
        outcome,
        exactPct: pct(exact, matchesTotal),
        outcomePct: pct(outcome, matchesTotal),
        avgGoalError: Number((goalError / Math.max(matchesTotal, 1)).toFixed(2)),
      };
    })
    .filter((row) => row.total >= minMatches)
    .sort((a, b) => b.outcomePct - a.outcomePct || b.exactPct - a.exactPct || b.total - a.total)
    .slice(0, 10);
}

function buildHistorySummary(items: any[]) {
  const leagueBuckets: Record<string, any> = {};
  const modelBuckets: Record<string, any> = {};
  const teamBuckets: Record<string, any> = {};
  const dataQualityBuckets: Record<string, any> = {};
  let exact = 0;
  let outcome = 0;
  let withOdds = 0;
  let withSnapshot = 0;
  let brierSum = 0;
  let brierCount = 0;
  let logLossSum = 0;
  let logLossCount = 0;
  let evaluatedTotal = 0;
  const evaluatedItems: any[] = [];

  for (const item of items) {
    if (!parseScoreline(item.prediction) || !parseScoreline(item.actual)) continue;
    evaluatedTotal += 1;
    evaluatedItems.push(item);
    if (item.wasCorrect) exact += 1;
    if (item.winnerCorrect) outcome += 1;
    if (item.oddsStatus === "available" || item.oddsStatus === "partial" || (item.roi != null && Number.isFinite(Number(item.roi)))) withOdds += 1;
    if (item.predictionId && item.evaluationSource === "prediction_snapshot") withSnapshot += 1;
    if (item.brierScore != null && Number.isFinite(Number(item.brierScore))) {
      brierSum += Number(item.brierScore);
      brierCount += 1;
    }
    if (item.logLoss != null && Number.isFinite(Number(item.logLoss))) {
      logLossSum += Number(item.logLoss);
      logLossCount += 1;
    }

    updateBucket(leagueBuckets, item.league || "Onbekend", item);
    updateBucket(modelBuckets, item.modelVersion || item.modelName || "onbekend model", item);
    const sourceScore = Number(item.sourceReliability?.score ?? item.qualityGate?.dataCompleteness?.score ?? item.qualityGate?.score ?? -1);
    const qualityKey = sourceScore < 0 ? "onbekend" : sourceScore >= 0.62 ? "hoog" : sourceScore >= 0.45 ? "middel" : "laag";
    updateBucket(dataQualityBuckets, qualityKey, item);
    for (const team of [item.homeTeam, item.awayTeam]) {
      if (team) updateBucket(teamBuckets, team, item);
    }
  }

  const top = (map: Record<string, any>, minTotal = 1, limit = 10) =>
    Object.values(map)
      .map(finalizeBucket)
      .filter((row: any) => row.total >= minTotal)
      .sort((a: any, b: any) => b.outcomePct - a.outcomePct || b.exactPct - a.exactPct || b.total - a.total)
      .slice(0, limit);

  const total = evaluatedTotal;
  const byClubRecent = buildClubRecentBuckets(evaluatedItems);
  const byLeague = top(leagueBuckets, 1, 12);
  const byModel = top(modelBuckets, 1, 8);
  const byTeam = top(teamBuckets, 2, 12);
  const byDataQuality = top(dataQualityBuckets, 1, 6);
  const oddsCoveragePct = pct(withOdds, total);
  const recommendations = [
    oddsCoveragePct < 25
      ? `Oddsdekking is ${oddsCoveragePct}%; draai prematch odds-collector vaker en prioriteer wedstrijden zonder odds_snapshot.`
      : null,
    byLeague[0]?.total >= 30 && byLeague[0]?.outcomePct < 52
      ? `${byLeague[0].key}: 1X2 ${byLeague[0].outcomePct}%; verlaag confidence of verschuif league calibration.`
      : null,
    byDataQuality.find((row: any) => row.key === "laag" && row.total >= 30 && row.outcomePct < 50)
      ? "Lage datakwaliteit presteert zwak; cap confidence agressiever bij missende bronnen."
      : null,
    byModel[0]?.total >= 50 && byModel[0]?.exactPct < 8
      ? `${byModel[0].key}: exact-score hitrate ${byModel[0].exactPct}%; scorematrix/calibratie hertrainen met recentere reviews.`
      : null,
  ].filter(Boolean);
  return {
    total,
    exact,
    outcome,
    exactPct: pct(exact, total),
    outcomePct: pct(outcome, total),
    oddsCoveragePct,
    snapshotCoveragePct: pct(withSnapshot, total),
    avgBrier: brierCount ? Number((brierSum / brierCount).toFixed(3)) : null,
    avgLogLoss: logLossCount ? Number((logLossSum / logLossCount).toFixed(3)) : null,
    byLeague,
    byModel,
    byTeam,
    byClubRecent,
    byDataQuality,
    recommendations,
    generatedAt: new Date().toISOString(),
  };
}

async function buildOddsDiagnostics(store: any, allowDatabase = false) {
  if (allowDatabase && databaseConfigured()) {
    const sql = getSql();
    if (sql) {
      try {
        const [summary] = await sql.query(`
          select
            (select count(*)::int from prediction_snapshots) as prediction_snapshots,
            (select count(*)::int from odds_snapshots where status not in ('missing','historical_market_profile_only')) as prediction_odds,
            (select count(*)::int from historical_odds_snapshots where available_before_kickoff = true) as prematch_odds,
            (select count(*)::int from historical_odds_snapshots where closing_captured_at is not null) as closing_odds
        `);
        const total = Number(summary?.prediction_snapshots || 0);
        const withOdds = Number(summary?.prediction_odds || 0);
        return {
          predictionSnapshots: total,
          predictionOdds: withOdds,
          missingPredictionOdds: Math.max(0, total - withOdds),
          predictionOddsCoveragePct: total ? Number(((withOdds / total) * 100).toFixed(1)) : 0,
          prematchOdds: Number(summary?.prematch_odds || 0),
          closingOdds: Number(summary?.closing_odds || 0),
          nextAction: "Run `npm run db:odds:prematch:collect` met provider keys; prioriteer snapshots zonder odds.",
        };
      } catch {
        // Fall through to JSON snapshot estimate.
      }
    }
  }

  const snapshots = Object.values(store?.predictionSnapshots || {}) as any[];
  const withOdds = snapshots.filter((snapshot) => snapshot?.oddsAtPrediction || snapshot?.oddsStatus === "available" || snapshot?.oddsStatus === "partial").length;
  return {
    predictionSnapshots: snapshots.length,
    predictionOdds: withOdds,
    missingPredictionOdds: Math.max(0, snapshots.length - withOdds),
    predictionOddsCoveragePct: snapshots.length ? Number(((withOdds / snapshots.length) * 100).toFixed(1)) : 0,
    prematchOdds: null,
    closingOdds: null,
    nextAction: "Run `npm run db:odds:prematch:collect`; JSON fallback heeft geen odds table.",
  };
}

export default async function handler(req: any, res: any) {
  const started = Date.now();
  setCorsHeaders(req, res);
  res.setHeader("Cache-Control", "s-maxage=120, stale-while-revalidate=60");

  // Clubdossier voor de standen-popup en het zoekveld van Geschiedenis. Zit
  // bewust in deze functie: Vercel Hobby staat maximaal 12 serverless
  // functions toe, dus een los /api/team-results-bestand laat de deploy falen.
  const teamQuery = String(req.query?.team || "").trim();
  if (teamQuery) {
    const leagueQuery = String(req.query?.league || "").trim();
    const rawLimit = String(req.query?.limit ?? "5").trim().toLowerCase();
    const teamLimit: number | "all" =
      rawLimit === "all" || rawLimit === "alles"
        ? "all"
        : Math.min(Math.max(Math.trunc(Number(rawLimit)) || 5, 1), 500);
    try {
      const teamSource = await fetchRepoJson("data/history-summary.json");
      const reviews = (teamSource.data as any)?.postMatchReviews || {};
      const result = buildTeamResults(reviews, { teamName: teamQuery, league: leagueQuery, limit: teamLimit });
      return res.status(200).json({
        ok: true,
        ...result,
        sourceBranch: teamSource.branch,
        durationMs: Date.now() - started,
      });
    } catch (err: any) {
      logger.error("team_results_failed", {
        durationMs: Date.now() - started,
        error: getErrorDetails(err),
      });
      return res.status(503).json({
        ok: false,
        error: err?.message || "Onbekende fout",
        team: teamQuery,
        league: leagueQuery || null,
        matches: [],
        summary: null,
        durationMs: Date.now() - started,
      });
    }
  }

  try {
    const [historySource, metaSource] = await Promise.all([
      fetchRepoJson("data/history-summary.json"),
      fetchMetaData().catch(() => ({ data: {}, branch: "split-data" })),
    ]);
    const store = historySource.data || {};
    const branch = historySource.branch || "split-history";
    const meta = metaSource.data || {};
    const serverItems = Object.values(store.postMatchReviews || {})
      .map((review: any) => mapServerReview(review))
      .sort((a: any, b: any) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
    const requestedLimit = Math.min(Math.max(Number(req.query?.limit || 100), 1), 250);
    const offset = Math.min(Math.max(Number(req.query?.offset || 0), 0), 5000);
    const databaseFetchLimit = Math.min(requestedLimit + offset, 1500);
    const useDatabase = req.query?.source === "postgres" || req.query?.fresh === "1" || req.query?.fresh === "true";
    const databaseDiagnostics: any = {
      configured: databaseConfigured(),
      queried: useDatabase,
      primaryCount: 0,
      fallbackCount: 0,
      primaryError: null,
      fallbackError: null,
    };
    let databaseRawItems: any[] = [];
    if (useDatabase && databaseDiagnostics.configured) {
      try {
        databaseRawItems = (await readDatabaseHistoryItems({ limit: databaseFetchLimit })) || [];
        databaseDiagnostics.primaryCount = databaseRawItems.length;
      } catch (err: any) {
        databaseDiagnostics.primaryError = err?.message || String(err);
      }
      if (databaseRawItems.length === 0) {
        try {
          databaseRawItems = await readDatabaseHistoryFallback(databaseFetchLimit);
          databaseDiagnostics.fallbackCount = databaseRawItems.length;
        } catch (err: any) {
          databaseDiagnostics.fallbackError = err?.message || String(err);
        }
      }
    }
    const databaseItems = databaseRawItems.map((review: any) => mapServerReview(review));
    const mergedItems = mergeHistoryItems(databaseItems, serverItems);
    // Filter voor het pagineren: anders valt een deeplink naar een oudere dag
    // buiten de eerste pagina en lijkt de dag leeg.
    const dateFilter = String(req.query?.date || "").trim();
    const matchFilter = String(req.query?.match || "").trim();
    const filteredItems = mergedItems.filter((item: any) => {
      if (dateFilter && String(item.date || "") !== dateFilter) return false;
      if (matchFilter && String(item.matchId || "") !== matchFilter) return false;
      return true;
    });
    const items = filteredItems;
    const featureImportanceSummary = buildFeatureImportanceSummary(items);
    const summary = buildHistorySummary(items);
    const oddsDiagnostics = await buildOddsDiagnostics(store, useDatabase);
    (summary as any).oddsDiagnostics = oddsDiagnostics;
    if (typeof oddsDiagnostics.predictionOddsCoveragePct === "number") {
      (summary as any).oddsCoveragePct = oddsDiagnostics.predictionOddsCoveragePct;
      if (oddsDiagnostics.predictionOddsCoveragePct < 60) {
        (summary as any).recommendations = [
          ...((summary as any).recommendations || []),
          `Oddsdekking is ${oddsDiagnostics.predictionOddsCoveragePct}%; draai prematch odds-collector vaker en prioriteer wedstrijden zonder odds_snapshot.`,
        ];
      }
    }
    const summaryOnly = req.query?.summary === "1" || req.query?.summary === "true";
    const includeItems = req.query?.includeItems === "1" || req.query?.includeItems === "true";
    const limit = summaryOnly && !includeItems ? 0 : requestedLimit;
    const pageItems = includeItems || !summaryOnly ? items.slice(offset, offset + requestedLimit) : [];

    if (summaryOnly && !includeItems) {
      return res.status(200).json({
        ok: true,
        summary,
        featureImportanceSummary,
        total: items.length,
        sourceBranch: databaseItems.length ? `postgres+${branch}` : branch,
        workerVersion: meta.workerVersion || store.workerVersion || "unknown",
        serverReviewCount: serverItems.length,
        databaseReviewCount: databaseItems.length,
        databaseDiagnostics,
        durationMs: Date.now() - started,
      });
    }

    return res.status(200).json({
      ok: true,
      items: pageItems,
      summary,
      featureImportanceSummary,
      total: items.length,
      limit,
      offset,
      filters: { date: dateFilter || null, match: matchFilter || null },
      sourceBranch: databaseItems.length ? `postgres+${branch}` : branch,
      workerVersion: meta.workerVersion || store.workerVersion || "unknown",
      serverReviewCount: serverItems.length,
      databaseReviewCount: databaseItems.length,
      databaseDiagnostics,
      durationMs: Date.now() - started,
    });
  } catch (err: any) {
    logger.error("history_failed", { durationMs: Date.now() - started, error: getErrorDetails(err) });
    return res.status(503).json({
      ok: false,
      items: [],
      total: 0,
      error: err?.message || "Unknown error",
      durationMs: Date.now() - started,
    });
  }
}

function buildFeatureImportanceSummary(items: any[]) {
  const featureImportanceTrend = items.reduce((acc: Record<string, any>, item: any) => {
    for (const driver of item.featureImportance || []) {
      const key = driver.key || driver.label || "unknown";
      if (!acc[key]) acc[key] = { key, label: driver.label || key, count: 0, totalScore: 0 };
      acc[key].count += 1;
      acc[key].totalScore += Number(driver.score || 0);
    }
    return acc;
  }, {});
  return Object.values(featureImportanceTrend)
    .map((row: any) => ({
      key: row.key,
      label: row.label,
      count: row.count,
      avgScore: Number((Number(row.totalScore || 0) / Math.max(Number(row.count || 0), 1)).toFixed(3)),
    }))
    .sort((a: any, b: any) => b.avgScore - a.avgScore)
    .slice(0, 12);
}
