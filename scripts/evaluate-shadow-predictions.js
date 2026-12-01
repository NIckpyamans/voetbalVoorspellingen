#!/usr/bin/env node
// Shadow-bewijs voor kalibratiekandidaten. Een profiel dat op de validatieset
// wint, is nog geen bewijs: pas als twee opeenvolgende shadowruns op echte
// uitslagen een lagere Brier-score laten zien, wordt het profiel gepromoveerd
// naar probabilityCalibrationProfiles (het live kanaal dat de worker leest).
//
//   node scripts/evaluate-shadow-predictions.js                  # evalueren
//   node scripts/evaluate-shadow-predictions.js --apply-live     # promoveren
//
import fs from "fs";
import path from "path";
import { getSql, loadLocalEnv } from "../shared/database.js";
import { applyPlattProfile } from "./worker/probability-calibration.js";

const ROOT = process.cwd();
const APPLY_LIVE = process.argv.includes("--apply-live") || process.env.SHADOW_PROMOTION_APPLY === "1";
const MIN_RUNS = Math.max(1, Number(process.env.SHADOW_PROMOTION_MIN_RUNS || 2));
const MIN_SAMPLES = Math.max(1, Number(process.env.SHADOW_PROMOTION_MIN_SAMPLES || 30));
const MIN_BRIER_IMPROVEMENT = Number(process.env.SHADOW_PROMOTION_MIN_BRIER_IMPROVEMENT || 0.005);
const REPORT_PATH = path.join(ROOT, "monitor", "shadow-prediction-evaluation.json");
const CANDIDATE_BUCKETS = ["competition_recalibration_candidate", "league_recalibration_candidate"];

loadLocalEnv(ROOT);

const clamp = (value) => Math.max(1e-9, Math.min(1 - 1e-9, Number(value || 0)));
const normalize = (values) => {
  const total = values.reduce((sum, value) => sum + Math.max(0, Number(value || 0)), 0);
  return total ? values.map((value) => Math.max(0, Number(value || 0)) / total) : [1 / 3, 1 / 3, 1 / 3];
};

function applyProfile(current, profile) {
  const payload = profile?.profile || {};
  const platt = payload.kind === "platt" ? payload : null;
  if (platt) {
    const calibrated = applyPlattProfile(
      { homeProb: current[0], drawProb: current[1], awayProb: current[2] },
      platt
    );
    if (calibrated) return normalize([calibrated.homeProb, calibrated.drawProb, calibrated.awayProb]);
    return current;
  }
  if (payload.adjustmentType === "league_bias_v1") {
    const adjusted = [
      clamp(current[0] + Number(payload.homeBias || 0)),
      clamp(current[1] + Number(payload.drawBias || 0)),
      clamp(current[2] - Number(payload.homeBias || 0)),
    ];
    return normalize(adjusted);
  }
  const prior = payload.prior || {};
  const shrink = Number(profile?.probability_shrinkage || 0);
  const shadow = current.map(
    (value, index) => clamp(value * (1 - shrink) + Number(prior[["home", "draw", "away"][index]] || 0) * shrink)
  );
  return normalize(shadow);
}

function brierOf(probabilities, actual) {
  return probabilities.reduce((sum, value, index) => sum + (value - (index === actual ? 1 : 0)) ** 2, 0);
}

function hitOf(probabilities, actual) {
  return probabilities.indexOf(Math.max(...probabilities)) === actual;
}

async function main() {
  const report = {
    ok: true,
    generatedAt: new Date().toISOString(),
    applyLive: APPLY_LIVE,
    thresholds: {
      minimumRuns: MIN_RUNS,
      minimumSamples: MIN_SAMPLES,
      minimumBrierImprovement: MIN_BRIER_IMPROVEMENT,
    },
    profiles: 0,
    evaluated: 0,
    promotions: [],
    held: [],
    database: { configured: Boolean(getSql()), available: false, error: null },
  };

  const sql = getSql();
  if (!sql) {
    report.skipped = true;
    report.reason = "relational_database_unavailable";
    writeReport(report);
    return;
  }

  let profiles = [];
  try {
    profiles = await sql.query(
      `select * from calibration_profiles where phase_bucket = any($1::text[])`,
      [CANDIDATE_BUCKETS]
    );
    report.database.available = true;
  } catch (error) {
    report.skipped = true;
    report.reason = "relational_database_unavailable";
    report.database.error = error?.message || String(error);
    writeReport(report);
    return;
  }

  report.profiles = profiles.length;

  for (const profile of profiles) {
    const previousProfile = profile.profile || {};
    const previousPromotion = previousProfile.shadowPromotion || {};
    const league = String(previousProfile.league || profile.competition_id || "").trim();
    const rows = await sql.query(
      `select ps.prediction_id, ps.match_id, ps.probabilities, mr.actual_outcome
       from prediction_snapshots ps
       join matches m on m.match_id = ps.match_id
       join match_results mr on mr.match_id = m.match_id
       where m.competition_id = $1
         and ps.generated_at <= m.kickoff_at
         and mr.actual_outcome in ('H','D','A')`,
      [profile.competition_id]
    );

    for (const row of rows) {
      const current = normalize(["home", "draw", "away"].map((key) => row.probabilities?.[key]));
      const shadow = applyProfile(current, profile);
      const actual = { H: 0, D: 1, A: 2 }[row.actual_outcome];
      if (!Number.isInteger(actual)) continue;
      await sql.query(
        `insert into shadow_prediction_evaluations(
           shadow_evaluation_id, calibration_profile_id, prediction_id, match_id, competition_id,
           current_brier, shadow_brier, current_outcome_hit, shadow_outcome_hit, shadow_probabilities, evaluated_at)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,now())
         on conflict(calibration_profile_id, prediction_id) do update set
           current_brier=excluded.current_brier,
           shadow_brier=excluded.shadow_brier,
           current_outcome_hit=excluded.current_outcome_hit,
           shadow_outcome_hit=excluded.shadow_outcome_hit,
           shadow_probabilities=excluded.shadow_probabilities,
           evaluated_at=now()`,
        [
          `shadow_${profile.calibration_profile_id}_${row.prediction_id}`,
          profile.calibration_profile_id,
          row.prediction_id,
          row.match_id,
          profile.competition_id,
          brierOf(current, actual),
          brierOf(shadow, actual),
          hitOf(current, actual),
          hitOf(shadow, actual),
          JSON.stringify({ home: shadow[0], draw: shadow[1], away: shadow[2] }),
        ]
      );
      report.evaluated += 1;
    }

    const [aggregate] = await sql.query(
      `select count(distinct prediction_id)::int as samples,
              avg(current_brier) as current_brier,
              avg(shadow_brier) as shadow_brier,
              avg(current_outcome_hit::int) as current_hit,
              avg(shadow_outcome_hit::int) as shadow_hit
       from shadow_prediction_evaluations
       where calibration_profile_id = $1`,
      [profile.calibration_profile_id]
    );

    const samples = Number(aggregate?.samples || 0);
    const currentBrier = Number(aggregate?.current_brier);
    const shadowBrier = Number(aggregate?.shadow_brier);
    const currentHit = Number(aggregate?.current_hit || 0);
    const shadowHit = Number(aggregate?.shadow_hit || 0);
    const improvement = Number.isFinite(currentBrier) && Number.isFinite(shadowBrier)
      ? Number((currentBrier - shadowBrier).toFixed(6))
      : 0;
    const runs = Number(previousPromotion.runs || 0) + (samples > 0 ? 1 : 0);

    const blockers = [];
    if (samples < MIN_SAMPLES) blockers.push(`samples ${samples}/${MIN_SAMPLES}`);
    if (runs < MIN_RUNS) blockers.push(`runs ${runs}/${MIN_RUNS}`);
    if (improvement < MIN_BRIER_IMPROVEMENT) blockers.push(`brier-winst ${improvement.toFixed(4)} < ${MIN_BRIER_IMPROVEMENT}`);
    if (shadowHit + 1e-9 < currentHit) blockers.push("hitrate daalt");

    const promotion = {
      runs,
      samples,
      currentBrier: Number.isFinite(currentBrier) ? Number(currentBrier.toFixed(5)) : null,
      shadowBrier: Number.isFinite(shadowBrier) ? Number(shadowBrier.toFixed(5)) : null,
      brierImprovement: improvement,
      currentHitRate: Number(currentHit.toFixed(4)),
      shadowHitRate: Number(shadowHit.toFixed(4)),
      meetsGate: blockers.length === 0,
      blockers,
      lastEvaluatedAt: new Date().toISOString(),
    };

    const promoted = promotion.meetsGate && APPLY_LIVE && league && previousProfile.kind === "platt";
    const nextProfile = { ...previousProfile, shadowPromotion: promotion };

    await sql.query(
      `update calibration_profiles
       set phase_bucket = $2, profile = $3::jsonb, brier_score = $4, generated_at = now()
       where calibration_profile_id = $1`,
      [
        profile.calibration_profile_id,
        promoted ? "shadow_promoted_accepted" : profile.phase_bucket,
        JSON.stringify(nextProfile),
        promotion.shadowBrier ?? promotion.currentBrier,
      ]
    );

    if (promoted) {
      await promoteProfile(sql, league, nextProfile, promotion);
      report.promotions.push({ league, calibrationProfileId: profile.calibration_profile_id, ...promotion });
    } else {
      report.held.push({ league: league || null, calibrationProfileId: profile.calibration_profile_id, ...promotion });
    }
  }

  writeReport(report);
}

async function promoteProfile(sql, league, profilePayload, promotion) {
  const payload = {
    [league]: {
      ...profilePayload,
      league,
      updatedAt: new Date().toISOString(),
      source: "shadow_promoted_calibration",
      shadowSamples: promotion.samples,
      shadowRuns: promotion.runs,
      currentBrier: promotion.currentBrier,
      calibratedBrier: promotion.shadowBrier,
      brierImprovement: promotion.brierImprovement,
      shadowCurrentHitRate: promotion.currentHitRate,
      shadowPromotedHitRate: promotion.shadowHitRate,
    },
  };
  const serialized = JSON.stringify(payload);
  await sql.query(
    `insert into app_state_segments(segment_group, segment_key, payload, payload_bytes, updated_at)
     values('root','probabilityCalibrationProfiles',$1::jsonb,$2,now())
     on conflict(segment_group, segment_key) do update set
       payload = coalesce(app_state_segments.payload, '{}'::jsonb) || excluded.payload,
       payload_bytes = excluded.payload_bytes,
       updated_at = now()`,
    [serialized, Buffer.byteLength(serialized, "utf8")]
  );
}

function writeReport(report) {
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({
    profiles: report.profiles,
    evaluated: report.evaluated,
    promotions: report.promotions.length,
    held: report.held.length,
    skipped: report.skipped || false,
  }, null, 2));
}

main().catch((error) => {
  console.error(`[shadow-promotion] ${error?.stack || error?.message || error}`);
  process.exit(1);
});
