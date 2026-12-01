#!/usr/bin/env node
// Toont per kalibratiekandidaat hoeveel shadowbewijs er is en of het profiel
// de promotiepoort haalt. Eerder stonden hier twee hardgecodeerde competitie-ID's
// in, waardoor nieuwe kandidaten onzichtbaar bleven.
import fs from "fs";
import path from "path";
import { getSql, loadLocalEnv } from "../shared/database.js";

const ROOT = process.cwd();
loadLocalEnv(ROOT);

const MIN_RUNS = Math.max(1, Number(process.env.SHADOW_PROMOTION_MIN_RUNS || 2));
const MIN_SAMPLES = Math.max(1, Number(process.env.SHADOW_PROMOTION_MIN_SAMPLES || 30));
const MIN_BRIER_IMPROVEMENT = Number(process.env.SHADOW_PROMOTION_MIN_BRIER_IMPROVEMENT || 0.005);

const sql = getSql();
let rows = [];
let databaseError = null;
if (sql) {
  try {
    rows = await sql.query(
      `select cp.calibration_profile_id,
              cp.competition_id,
              cp.phase_bucket,
              cp.sample_size::int as sample_size,
              count(distinct se.prediction_id)::int as shadow_samples,
              avg(se.current_brier) as shadow_current_brier,
              avg(se.shadow_brier) as shadow_candidate_brier,
              avg(se.current_outcome_hit::int) as shadow_current_hit,
              avg(se.shadow_outcome_hit::int) as shadow_candidate_hit,
              max(se.evaluated_at) as last_evaluated_at
       from calibration_profiles cp
       left join shadow_prediction_evaluations se
         on se.calibration_profile_id = cp.calibration_profile_id
       where cp.phase_bucket in ('competition_recalibration_candidate','league_recalibration_candidate')
       group by cp.calibration_profile_id, cp.competition_id, cp.phase_bucket, cp.sample_size, cp.generated_at
       order by shadow_samples desc, cp.generated_at desc`
    );
  } catch (error) {
    databaseError = error?.message || String(error);
  }
}

const competitions = (rows || []).map((row) => {
  const currentBrier = row.shadow_current_brier == null ? null : Number(row.shadow_current_brier);
  const candidateBrier = row.shadow_candidate_brier == null ? null : Number(row.shadow_candidate_brier);
  const improvement = currentBrier != null && candidateBrier != null
    ? Number((currentBrier - candidateBrier).toFixed(5))
    : null;
  const samples = Number(row.shadow_samples || 0);
  const blockers = [];
  if (samples < MIN_SAMPLES) blockers.push(`samples ${samples}/${MIN_SAMPLES}`);
  if (improvement == null || improvement < MIN_BRIER_IMPROVEMENT) {
    blockers.push(`brier-winst ${improvement == null ? "onbekend" : improvement} < ${MIN_BRIER_IMPROVEMENT}`);
  }
  return {
    calibrationProfileId: row.calibration_profile_id,
    competitionId: row.competition_id,
    phaseBucket: row.phase_bucket,
    validationMatches: Number(row.sample_size || 0),
    shadowSamples: samples,
    currentBrier: currentBrier == null ? null : Number(currentBrier.toFixed(5)),
    candidateBrier: candidateBrier == null ? null : Number(candidateBrier.toFixed(5)),
    brierImprovement: improvement,
    currentHitRate: row.shadow_current_hit == null ? null : Number(Number(row.shadow_current_hit).toFixed(4)),
    candidateHitRate: row.shadow_candidate_hit == null ? null : Number(Number(row.shadow_candidate_hit).toFixed(4)),
    lastEvaluatedAt: row.last_evaluated_at || null,
    promotionReady: blockers.length === 0,
    blockers,
  };
});

const reportPath = path.join(ROOT, "monitor", "model-recalibration-report.json");
const calibration = fs.existsSync(reportPath)
  ? JSON.parse(fs.readFileSync(reportPath, "utf8"))
  : null;

console.log(JSON.stringify({
  thresholds: {
    minimumShadowSamples: MIN_SAMPLES,
    minimumShadowRuns: MIN_RUNS,
    minimumBrierImprovement: MIN_BRIER_IMPROVEMENT,
  },
  source: databaseError || !sql ? "calibration_report_fallback" : "neon",
  database: { configured: Boolean(sql), available: Boolean(sql) && !databaseError, error: databaseError },
  promotionGate: calibration?.promotionGate || null,
  candidates: competitions.length,
  promotionReady: competitions.filter((item) => item.promotionReady).length,
  competitions,
}, null, 2));
