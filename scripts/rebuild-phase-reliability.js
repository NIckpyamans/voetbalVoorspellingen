#!/usr/bin/env node

import fs from "fs";
import path from "path";
import { getSql, loadLocalEnv } from "../shared/database.js";
import { shouldSkipHeavyNeonReads } from "../shared/neonUsageGuard.js";
import { isHiddenInternationalOrWorldCupEntity } from "../shared/competitionVisibility.js";
import { buildR2ObjectKey, getR2Config, putR2Object } from "../shared/cloudflare-r2.js";

const ROOT = process.cwd();
const OUTPUT_JSON = path.join(ROOT, "data", "phase-reliability.json");
const MONITOR_JSON = path.join(ROOT, "monitor", "phase-reliability-rebuild.json");
const MIN_PHASE_ROWS = Math.max(1, Number(process.env.PHASE_RELIABILITY_MIN_ROWS || 5));

function phaseFromRow(row) {
  const league = String(row.league || "").toLowerCase();
  // Legacy snapshots labelled some club friendlies as "league". Competition
  // identity is authoritative here so friendlies keep their own calibration.
  if (/friendl|oefen/.test(league)) return "friendly";
  const explicit = String(row.phase_bucket || "").trim();
  if (explicit) return explicit;
  if (league.includes("champions league") || league.includes("europa league") || league.includes("conference league")) {
    return "qualification";
  }
  if (league.includes("cup") || league.includes("beker")) return "cup";
  return "league";
}

function expectedGoals(expectedScore) {
  const home = Number(expectedScore?.home);
  const away = Number(expectedScore?.away);
  return {
    home: Number.isFinite(home) ? home : null,
    away: Number.isFinite(away) ? away : null,
  };
}

function reliabilityScore(row) {
  const outcome = Number(row.outcomeHitRate || 0);
  const exact = Number(row.exactHitRate || 0);
  const goalError = Number(row.avgGoalError || 2);
  const sample = Math.min(1, Number(row.matches || 0) / 50);
  return Number(Math.max(0.1, Math.min(0.95, outcome * 0.48 + exact * 0.18 + (1 / (1 + goalError)) * 0.22 + sample * 0.12)).toFixed(3));
}

function summarizePhase(row) {
  if (row.matches < MIN_PHASE_ROWS) return `${row.phase}: ${row.matches} sample(s), nog dunne fase-reviewdata`;
  return `${row.phase}: ${Math.round(row.outcomeHitRate * 100)}% 1X2, ${Math.round(row.exactHitRate * 100)}% exact uit ${row.matches} review(s)`;
}

function parseScore(value) {
  const match = String(value || "").match(/(\d+)\s*[-:]\s*(\d+)/);
  return match ? { home: Number(match[1]), away: Number(match[2]) } : { home: null, away: null };
}

function localEvaluationRows() {
  const filePath = path.join(ROOT, "training", "training-snapshot.json");
  if (!fs.existsSync(filePath)) return [];
  const payload = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const unique = new Map();
  for (const row of Array.isArray(payload?.rows) ? payload.rows : []) {
    if (!row?.snapshotBacked || !/^(FT|AET|PEN)$/i.test(String(row?.status || ""))) continue;
    const review = row.review || {};
    const matchId = String(row.matchId || review.matchId || "").trim();
    if (!matchId) continue;
    const actual = parseScore(row.score || review.actualScore);
    const predicted = parseScore(review.predictedScore);
    if (actual.home === null || actual.away === null) continue;
    unique.set(matchId, {
      match_id: matchId,
      prediction_id: row.predictionId || review.predictionId || null,
      expected_score: predicted,
      phase_bucket: review.phaseBucket || row.phaseBucket || null,
      league: row.league || review.league || null,
      final_home_goals: actual.home,
      final_away_goals: actual.away,
      outcome_hit: Boolean(review.outcomeHit),
      exact_hit: Boolean(review.exactHit),
    });
  }
  return [...unique.values()];
}

async function main() {
  loadLocalEnv(ROOT);
  if (shouldSkipHeavyNeonReads({ root: ROOT })) {
    console.log(JSON.stringify({ ok: true, skipped: true, reason: "neon_conservation_mode" }, null, 2));
    return;
  }
  const sql = getSql();
  let databaseAvailable = false;
  let databaseError = sql ? null : "database_not_configured";
  let rows = [];
  if (sql) try {
    rows = await sql.query(`
    select pe.match_id, ps.prediction_id, ps.expected_score, ps.prediction_payload->>'phaseBucket' as phase_bucket,
      m.league, mr.final_home_goals, mr.final_away_goals, pe.outcome_hit, pe.exact_hit
    from prediction_evaluations pe
    join prediction_snapshots ps on ps.prediction_id = pe.prediction_id
    join matches m on m.match_id = pe.match_id
    join match_results mr on mr.match_id = pe.match_id
    where pe.evaluation_source = 'scheduled-database-evaluator'
      and mr.actual_outcome in ('H','D','A')
    `);
    databaseAvailable = true;
  } catch (error) {
    databaseError = error?.message || String(error);
  }
  // Neon en de immutable/R2-training zijn aanvullend. Een kleinere Neon-set na
  // herstel mag de faseverdeling niet tot league/qualification terugbrengen.
  const immutableRows = localEvaluationRows();
  const phaseRank = (row) => {
    const phase = String(row?.phase_bucket || "").trim().toLowerCase();
    if (!phase) return 0;
    if (["league", "interland"].includes(phase)) return 1;
    if (phase === "qualification") return 2;
    return 3;
  };
  const mergedRows = new Map();
  for (const row of [...(databaseAvailable ? rows : []), ...immutableRows]) {
    const key = String(row.match_id || row.prediction_id || "").trim();
    if (!key) continue;
    const existing = mergedRows.get(key);
    // Bij hetzelfde duel wint de meest specifieke fase (cup/friendly/two-leg)
    // boven een Neon-rij die alleen "league" kent; anders verdwijnen fasen.
    if (!existing || phaseRank(row) > phaseRank(existing)) mergedRows.set(key, row);
  }
  rows = [...mergedRows.values()];
  const source = databaseAvailable && rows.length
    ? immutableRows.length ? "neon+immutable_training" : "prediction_evaluations"
    : "immutable_training_fallback";

  const groups = new Map();
  for (const row of rows) {
    if (isHiddenInternationalOrWorldCupEntity({ league: row.league, phaseBucket: row.phase_bucket })) continue;
    const phase = phaseFromRow(row);
    const group = groups.get(phase) || {
      phase,
      matches: 0,
      outcomeHits: 0,
      exactHits: 0,
      totalGoalError: 0,
      goalErrorRows: 0,
    };
    group.matches += 1;
    if (row.outcome_hit) group.outcomeHits += 1;
    if (row.exact_hit) group.exactHits += 1;
    const expected = expectedGoals(row.expected_score);
    if (expected.home !== null && expected.away !== null) {
      group.totalGoalError += Math.abs(expected.home - Number(row.final_home_goals)) + Math.abs(expected.away - Number(row.final_away_goals));
      group.goalErrorRows += 1;
    }
    groups.set(phase, group);
  }

  const phaseReliability = {};
  for (const group of groups.values()) {
    const row = {
      phase: group.phase,
      matches: group.matches,
      outcomeHitRate: Number((group.outcomeHits / Math.max(group.matches, 1)).toFixed(3)),
      exactHitRate: Number((group.exactHits / Math.max(group.matches, 1)).toFixed(3)),
      avgGoalError: group.goalErrorRows ? Number((group.totalGoalError / group.goalErrorRows).toFixed(3)) : null,
    };
    phaseReliability[group.phase] = {
      ...row,
      reliabilityScore: reliabilityScore(row),
      summary: summarizePhase(row),
      source,
      generatedAt: new Date().toISOString(),
      minRows: MIN_PHASE_ROWS,
      mature: row.matches >= MIN_PHASE_ROWS,
    };

  }

  const previousReport = (() => {
    try { return JSON.parse(fs.readFileSync(MONITOR_JSON, "utf8")); } catch { return null; }
  })();
  // Ook de gepubliceerde faseprofielen vergelijken: een eerdere mislukte run kan
  // het monitorrapport al met twee fasen hebben overschreven terwijl de
  // gepubliceerde data/phase-reliability.json nog vijf fasen bevat.
  const previousPublished = (() => {
    try { return JSON.parse(fs.readFileSync(OUTPUT_JSON, "utf8")); } catch { return null; }
  })();
  const previousPhases = new Set([
    ...Object.keys(previousPublished?.phaseReliability || {}),
    ...(Array.isArray(previousReport?.rows) ? previousReport.rows.map((row) => row?.phase) : []),
  ].filter(Boolean));
  const lostPhases = [...previousPhases].filter((phase) => !phaseReliability[phase]);
  // Noodklep voor een bewuste, verklaarde faseverandering; standaard blokkeert
  // een onverwachte daling de publicatie.
  const allowPhaseDrop = process.env.PHASE_RELIABILITY_ALLOW_PHASE_DROP === "true";
  const publicationBlocked = lostPhases.length > 0 && !allowPhaseDrop;
  const regression = {
    publicationBlocked,
    allowPhaseDrop,
    previousPhases: [...previousPhases],
    currentPhases: Object.keys(phaseReliability),
    lostPhases,
  };

  if (databaseAvailable && !publicationBlocked) {
    for (const [phase, profile] of Object.entries(phaseReliability)) {
      await sql.query(
        `
          insert into calibration_profiles(
            calibration_profile_id, competition_id, phase_bucket, sample_size,
            brier_score, log_loss, average_absolute_error, profile, generated_at
          )
          values($1,null,$2,$3,null,null,$4,$5::jsonb,now())
          on conflict(calibration_profile_id) do update set
            phase_bucket = excluded.phase_bucket,
            sample_size = excluded.sample_size,
            average_absolute_error = excluded.average_absolute_error,
            profile = excluded.profile,
            generated_at = now()
        `,
        [
          `phase_reliability_${phase}`,
          phase,
          profile.matches,
          profile.avgGoalError,
          JSON.stringify(profile),
        ]
      );
    }
  }

  const activeProfileIds = Object.keys(phaseReliability).map((phase) => `phase_reliability_${phase}`);
  if (databaseAvailable && !publicationBlocked) await sql.query(
    `
      delete from calibration_profiles
      where calibration_profile_id like 'phase_reliability_%'
        and not (calibration_profile_id = any($1::text[]))
    `,
    [activeProfileIds]
  );

  const payload = {
    phaseReliability,
    lastRun: new Date().toISOString(),
    workerVersion: "phase-reliability-db-rebuild",
  };
  fs.mkdirSync(path.dirname(OUTPUT_JSON), { recursive: true });
  fs.mkdirSync(path.dirname(MONITOR_JSON), { recursive: true });
  let r2 = { ok: false, skipped: true, reason: publicationBlocked ? "publication_blocked" : "r2_not_configured" };
  if (!publicationBlocked) {
    fs.writeFileSync(OUTPUT_JSON, `${JSON.stringify(payload, null, 2)}\n`);
    const r2Config = getR2Config();
    if (r2Config.configured) {
      r2 = await putR2Object({
        config: r2Config,
        key: buildR2ObjectKey(r2Config, "model/phase-reliability.json"),
        body: `${JSON.stringify(payload)}\n`,
        contentType: "application/json",
        metadata: { source, phases: String(Object.keys(phaseReliability).length) },
      }).catch((error) => ({ ok: false, skipped: false, error: error?.message || String(error) }));
    }
  }
  fs.writeFileSync(
    MONITOR_JSON,
    `${JSON.stringify(
      {
        generatedAt: payload.lastRun,
        source,
        evaluatedRows: rows.length,
        database: { configured: Boolean(sql), available: databaseAvailable, error: databaseError },
        r2,
        publicationBlocked,
        regression,
        phaseCount: Object.keys(phaseReliability).length,
        rows: Object.values(phaseReliability),
        recommendation:
          publicationBlocked
            ? `Publicatie geblokkeerd: fase(s) ${lostPhases.join(", ")} verdwenen uit de bron. Neon en immutable/R2 zijn samengevoegd; controleer de bronwissel voordat je opnieuw publiceert.`
            : Object.keys(phaseReliability).length > 0
            ? `Phase reliability is gevuld uit ${source}. Gebruik dit pas zwaar bij voldoende unieke samples per phase.`
            : "Nog geen phase reliability beschikbaar; er zijn meer geëvalueerde snapshotvoorspellingen nodig.",
      },
      null,
      2
    )}\n`
  );

  console.log(JSON.stringify({ phaseCount: Object.keys(phaseReliability).length, phases: Object.keys(phaseReliability) }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
