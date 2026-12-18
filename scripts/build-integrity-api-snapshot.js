#!/usr/bin/env node

// Verplaatst de 15 integrity-queries uit /api/system-check?detail=integrity
// naar een achtergrondtaak. De publieke GET leest alleen data/integrity-api.json.
import fs from "node:fs";
import path from "node:path";
import { getSql, loadLocalEnv } from "../shared/database.js";

const ROOT = process.cwd();
const OUTPUT = path.join(ROOT, "data", "integrity-api.json");
const META_FILE = path.join(ROOT, "data", "meta.json");

function readJson(file, fallback = {}) {
  try {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback;
  } catch {
    return fallback;
  }
}

function basePayload(meta) {
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    summary: {},
    quarantine: [], providers: [], conflicts: [], auditCoverage: [], trends: [], partitions: [],
    modelQualityTrends: [], repairSummary: [], roiClvReadiness: [], fieldTrust: [], qualityAlerts: [],
    clubMergeAudits: [], calibrationProfiles: [], competitionFieldTrust: [], modelQualityMinimumSample: 20,
    competitionQuality: meta?.competitionQuality || [],
    targetedRepairSummary: meta?.targetedRepairSummary || null,
    enrichmentPublicationGate: meta?.enrichmentPublicationGate || null,
  };
}

async function main() {
  loadLocalEnv(ROOT);
  const meta = readJson(META_FILE, {});
  let payload = basePayload(meta);
  const sql = getSql();
  if (!sql) {
    payload = { ...payload, fallback: true, databaseUnavailable: true };
  } else {
    try {
      const [summaryRows, quarantine, providers, conflicts, auditCoverage, trends, partitions, modelQualityTrends, repairSummary, roiClvReadiness, fieldTrust, qualityAlerts, clubMergeAudits, calibrationProfiles, competitionFieldTrust] = await Promise.all([
        sql.query(`select count(1)::int matches,count(1) filter(where identity_status='resolved')::int resolved_matches,
          count(1) filter(where identity_status='quarantined')::int quarantined_matches,
          (select count(1)::int from source_conflicts) conflicts,(select count(1)::int from source_audit) audit_rows,
          (select count(distinct prediction_id)::int from source_audit) audited_predictions,
          (select count(1)::int from prediction_snapshots) prediction_snapshots,
          ((select count(1)::int from historical_odds_snapshots where available_before_kickoff=true) + (select count(1)::int from odds_snapshots where available_before_kickoff=true)) prematch_odds,
          ((select count(1)::int from historical_odds_snapshots where closing_captured_at is not null) + (select count(1)::int from odds_snapshots where closing_captured_at is not null)) closing_pairs,
          (select count(1)::int from h2h_edges) h2h_edges from matches`),
        sql.query(`select m.match_id,m.date_key,m.league,m.home_team_name,m.away_team_name,m.identity_missing_fields,q.attempts,q.last_attempt_at
          from matches m left join match_identity_quarantine q on q.match_id=m.match_id where m.identity_status='quarantined'
          order by m.date_key desc nulls last limit 24`),
        sql.query(`select provider,effective_trust_score,records_count,timestamp_coverage,conflict_rate,metrics,updated_at
          from provider_trust_profiles order by records_count desc,effective_trust_score desc limit 24`),
        sql.query(`select entity_key,field_name,selected_value,resolution_method,status,detected_at
          from source_conflicts order by detected_at desc limit 20`),
        sql.query(`select field_name,count(1)::int rows,count(1) filter(where available)::int available,
          round(count(1) filter(where available)::numeric/greatest(count(1),1),3) coverage
          from source_audit group by field_name order by field_name`),
        sql.query(`select metric_key,metric_value,captured_at from (
          select metric_key,metric_value,captured_at,row_number() over(partition by metric_key order by captured_at desc) rank
          from integrity_metric_snapshots where dimension_key='global'
        ) metrics where rank<=30 order by metric_key,captured_at`),
        sql.query(`select table_name,partition_column,recommended_interval,current_rows,activate_after_rows,migration_status,readiness,assessed_at
          from partition_migration_registry order by current_rows desc`),
        sql.query(`select dimension_key,metric_key,metric_value,captured_at,metadata from (
          select dimension_key,metric_key,metric_value,captured_at,metadata,
            row_number() over(partition by dimension_key,metric_key order by captured_at desc) rank
          from integrity_metric_snapshots where dimension_key<>'global' and metric_key like 'model_%'
        ) quality where rank=1 and coalesce((metadata->>'sampleSize')::int,0)>=20 order by dimension_key,metric_key`),
        sql.query(`select repair_status,rollback_status,count(1)::int rows from source_conflict_repairs group by repair_status,rollback_status order by repair_status,rollback_status`),
        sql.query(`select metric_key,metric_value,metadata,captured_at from integrity_metric_snapshots
          where metric_key in ('roi_clv_minimum_sample','roi_clv_roi_ready','roi_clv_clv_ready','roi_clv_safe_prematch_odds','roi_clv_closing_pairs')
          order by captured_at desc limit 10`),
        sql.query(`select pft.provider,pft.field_name,pft.effective_trust_score,pft.raw_accuracy,pft.bayesian_accuracy,pft.wilson_lower_bound,pft.samples,pft.updated_at,
          coalesce(pfc.status,'active') control_status,pfc.reason,pfc.consecutive_low_scores,pfc.trial_runs,pfc.trial_started_at,
          case when pfc.status='trial' then greatest(0,2-pfc.trial_runs) else null end remaining_trial_runs
          from provider_field_trust_profiles pft left join provider_field_controls pfc on pfc.provider=pft.provider and pfc.field_name=pft.field_name
          order by (coalesce(pfc.status,'active')='disabled') desc,pft.field_name,pft.samples desc limit 200`),
        sql.query(`select alert_id,alert_type,dimension_key,severity,status,current_value,previous_value,delta,threshold,message,detected_at
          from quality_alerts where status='open' order by detected_at desc limit 20`),
        sql.query(`select club_merge_audit_id,canonical_club_id,merged_club_ids,reference_counts,merge_reason,merge_status,merged_at,rollback_status,rolled_back_at
          from club_merge_audit order by merged_at desc limit 20`),
        sql.query(`select cp.calibration_profile_id,cp.competition_id,cp.sample_size,cp.brier_score,cp.probability_shrinkage,cp.profile,cp.generated_at,
          count(se.shadow_evaluation_id)::int shadow_samples,avg(se.current_brier) shadow_current_brier,avg(se.shadow_brier) shadow_candidate_brier,
          avg(se.current_outcome_hit::int) shadow_current_hit_rate,avg(se.shadow_outcome_hit::int) shadow_candidate_hit_rate
          from calibration_profiles cp left join shadow_prediction_evaluations se on se.calibration_profile_id=cp.calibration_profile_id
          where cp.phase_bucket='competition_recalibration_candidate' group by cp.calibration_profile_id order by cp.generated_at desc`),
        sql.query(`select provider,competition_id,field_name,effective_trust_score,samples from provider_competition_field_trust order by samples desc limit 100`),
      ]);
      payload = {
        ...basePayload(meta),
        generatedAt: new Date().toISOString(),
        summary: summaryRows[0] || {},
        quarantine, providers, conflicts, auditCoverage, trends, partitions, modelQualityTrends, repairSummary,
        roiClvReadiness, fieldTrust, qualityAlerts, clubMergeAudits, calibrationProfiles, competitionFieldTrust,
      };
    } catch (error) {
      payload = { ...basePayload(meta), fallback: true, databaseUnavailable: true, error: String(error?.message || error).slice(0, 300) };
    }
  }
  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
  fs.writeFileSync(OUTPUT, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(JSON.stringify({ ok: true, file: path.relative(ROOT, OUTPUT).replaceAll(path.sep, "/"), generatedAt: payload.generatedAt, fallback: Boolean(payload.fallback) }, null, 2));
}

main().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
