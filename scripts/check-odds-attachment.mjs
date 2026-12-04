#!/usr/bin/env node
// Diagnose: hangen de vastgelegde odds ook aan de gepubliceerde voorspelling?
// Draai: node scripts/check-odds-attachment.mjs
import { getSql, loadLocalEnv } from "../shared/database.js";

loadLocalEnv();
const sql = getSql();
if (!sql) {
  console.error("[odds-attachment] Geen DATABASE_URL/Neon-verbinding gevonden (zet DATABASE_URL in .env).");
  process.exit(1);
}

const snapshots = await sql.query(`
  select m.match_id,
         m.league,
         count(*)::int as rijen,
         min(hos.odds_role) as rol,
         max(hos.captured_at) as laatste
  from historical_odds_snapshots hos
  join matches m on m.match_id = hos.match_id
  where hos.captured_at > now() - interval '24 hours'
  group by 1, 2
  order by rijen desc
  limit 20
`);
console.log(`[odds-attachment] opslag laatste 24u: ${snapshots.length} wedstrijd(en) met odds`);
for (const row of snapshots) {
  console.log(`  ${row.league} · ${row.match_id} · ${row.rijen} rijen · rol ${row.rol} · ${row.laatste}`);
}

const predictions = await sql.query(`
  select ps.match_id,
         ps.generated_at,
         ps.prediction_payload->'oddsAtPrediction' as odds,
         ps.prediction_payload->>'oddsStatus' as status
  from prediction_snapshots ps
  where ps.generated_at > now() - interval '48 hours'
  order by ps.generated_at desc
  limit 25
`);
const withOdds = predictions.filter((row) => row.odds && String(row.odds) !== "null").length;
console.log(`[odds-attachment] voorspellingen laatste 48u: ${predictions.length}, met oddsAtPrediction: ${withOdds}`);
for (const row of predictions) {
  console.log(`  ${row.match_id} · ${row.generated_at} · ${row.status || "?"} · ${row.odds ? "odds aanwezig" : "GEEN odds"}`);
}

if (!snapshots.length) {
  console.log("[odds-attachment] CONCLUSIE: geen odds in de opslag -> de capture schrijft niet naar Neon.");
} else if (!withOdds) {
  console.log("[odds-attachment] CONCLUSIE: opslag gevuld, voorspellingen leeg -> de assembly leest de oddsrijen niet.");
} else {
  console.log("[odds-attachment] CONCLUSIE: opslag en voorspelling gevuld -> controleer de API-payload die de UI leest.");
}
