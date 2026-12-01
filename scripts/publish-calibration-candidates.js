#!/usr/bin/env node
// Zet de per-competitie kalibratiekandidaten uit het kalibratierapport als
// `competition_recalibration_candidate` in calibration_profiles. Zonder deze
// rijen heeft de shadow-evaluator niets te meten en kan een profiel dus nooit
// op echte uitslagen bewijzen dat het na publicatie beter is.
//
//   node scripts/publish-calibration-candidates.js
//
import fs from "fs";
import path from "path";
import { getSql, loadLocalEnv } from "../shared/database.js";

const ROOT = process.cwd();
const REPORT_PATH = path.join(ROOT, "monitor", "probability-calibration-report.json");
const MIN_ROWS = Math.max(20, Number(process.env.PROBABILITY_CALIBRATION_MIN_ROWS || 40));

function slug(value) {
  return (
    String(value || "unknown")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 80) || "unknown"
  );
}

function readReport() {
  try {
    if (!fs.existsSync(REPORT_PATH)) return null;
    return JSON.parse(fs.readFileSync(REPORT_PATH, "utf8"));
  } catch {
    return null;
  }
}

async function main() {
  loadLocalEnv(ROOT);
  const report = readReport();
  if (!report) {
    console.log(JSON.stringify({ ok: true, skipped: true, reason: "calibration_report_missing" }, null, 2));
    return;
  }

  const sql = getSql();
  if (!sql) {
    console.log(JSON.stringify({ ok: true, skipped: true, reason: "database_url_missing" }, null, 2));
    return;
  }

  // calibration_profiles.competition_id heeft een foreign key naar competitions,
  // dus de league-labels uit het rapport moeten eerst aan een echte
  // competitie-ID worden gekoppeld. De matchtabel is daarvoor de betrouwbaarste
  // bron: die labels zijn exact dezelfde als in de reviews.
  const competitionIdByLeague = new Map();
  const leagueRows = await sql.query(
    `select distinct competition_id, league from matches
     where competition_id is not null and league is not null`
  );
  for (const row of leagueRows || []) {
    const league = String(row.league || "").trim();
    const competitionId = String(row.competition_id || "").trim();
    if (!league || !competitionId || competitionIdByLeague.has(league)) continue;
    competitionIdByLeague.set(league, competitionId);
  }

  const written = [];
  const skipped = [];
  const failed = [];

  for (const result of report.results || []) {
    const league = String(result?.league || "").trim();
    const rows = Number(result?.rows || 0);
    if (!league || result?.profile?.kind !== "platt" || rows < MIN_ROWS) {
      skipped.push({ league, reason: "no_platt_profile_or_too_few_rows", rows });
      continue;
    }
    const competitionId = competitionIdByLeague.get(league) || null;
    if (!competitionId) {
      skipped.push({ league, reason: "competition_id_unknown", rows });
      continue;
    }

    const candidateId = `competition_platt_${slug(league)}`;
    try {
      await sql.query(
        `insert into calibration_profiles(
           calibration_profile_id, competition_id, phase_bucket, sample_size,
           brier_score, log_loss, probability_shrinkage, profile, generated_at)
         values($1,$2,'competition_recalibration_candidate',$3,$4,$5,0,$6::jsonb,now())
         on conflict(calibration_profile_id) do update set
           competition_id = excluded.competition_id,
           phase_bucket = case
             when calibration_profiles.phase_bucket = 'shadow_promoted_accepted' then calibration_profiles.phase_bucket
             else excluded.phase_bucket
           end,
           sample_size = excluded.sample_size,
           brier_score = excluded.brier_score,
           log_loss = excluded.log_loss,
           probability_shrinkage = excluded.probability_shrinkage,
           profile = calibration_profiles.profile || excluded.profile,
           generated_at = now()`,
        [
          candidateId,
          competitionId,
          rows,
          result?.calibrated?.brier ?? null,
          result?.calibrated?.logLoss ?? null,
          JSON.stringify({
            ...result.profile,
            kind: "platt",
            adjustmentType: "platt_scaling_v1",
            league,
            candidateId,
          }),
        ]
      );
      written.push({ candidateId, league, competitionId, rows });
    } catch (error) {
      failed.push({ league, error: error?.message || String(error) });
    }
  }

  console.log(JSON.stringify({
    ok: failed.length === 0,
    generatedAt: new Date().toISOString(),
    reportGeneratedAt: report.generatedAt || null,
    minRows: MIN_ROWS,
    candidates: written.length,
    skipped: skipped.length,
    failed,
    written,
  }, null, 2));
}

main().catch((error) => {
  console.error(`[calibration-candidates] ${error?.stack || error?.message || error}`);
  process.exit(1);
});
