#!/usr/bin/env node
// Diagnose: welke speeldagen hebben nog geen uitslag, tot hoe ver terug, en
// klopten de voorspellingen die er wel waren?
//
// Gebruik: node scripts/check-recent-results.mjs [--days 21]
//
// Leest alleen data/days/*.json (de bron van de wedstrijdkaarten) en schrijft
// niets. Exitcode 1 als er afgelopen speeldagen zonder uitslag staan, zodat een
// workflow dit als controle kan gebruiken.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const daysDir = path.join(root, "data", "days");

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = argv.indexOf(name);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};
const lookbackDays = Math.max(1, Number(arg("--days", 21)));

const dayKey = (date) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const today = dayKey(new Date());

const FINISHED = new Set(["FT", "AET", "PEN", "FINISHED", "AWARDED"]);
const isFinished = (status) => {
  const value = String(status || "").toUpperCase();
  return FINISHED.has(value) || value.includes("FINISH");
};

const parseScore = (value) => {
  const match = String(value ?? "").match(/^(\d+)\s*[-:]\s*(\d+)$/);
  return match ? `${Number(match[1])}-${Number(match[2])}` : null;
};

const scoreOf = (match) => {
  const home = match?.homeScore;
  const away = match?.awayScore;
  if (home != null && away != null && Number.isFinite(Number(home)) && Number.isFinite(Number(away))) {
    return `${Number(home)}-${Number(away)}`;
  }
  return parseScore(match?.score);
};

const outcomeOf = (score) => {
  const parsed = parseScore(score);
  if (!parsed) return null;
  const [home, away] = parsed.split("-").map(Number);
  if (home > away) return "H";
  if (away > home) return "A";
  return "D";
};

const normalizeOutcome = (value) => {
  const code = String(value || "").trim().toUpperCase();
  if (code === "H" || code === "D" || code === "A") return code;
  if (code === "THUIS" || code === "HOME") return "H";
  if (code === "GELIJK" || code === "DRAW") return "D";
  if (code === "UIT" || code === "AWAY") return "A";
  return null;
};

const predictionList = (day) => {
  const raw = day?.predictions;
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") return Object.values(raw);
  return [];
};

const normalizePrediction = (entry) => {
  const nested = entry?.prediction && typeof entry.prediction === "object" ? entry.prediction : {};
  const source = { ...entry, ...nested };
  // De dagbestanden bewaren de voorspelling als doelpunten (predHomeGoals /
  // predAwayGoals), niet als "2-1"-string. Zonder deze tak bleef elke
  // voorspelling onbeoordeeld.
  const goals = (() => {
    const home = Number(source.predHomeGoals ?? source.predictedHomeGoals);
    const away = Number(source.predAwayGoals ?? source.predictedAwayGoals);
    return Number.isFinite(home) && Number.isFinite(away) ? `${home}-${away}` : null;
  })();
  const score = parseScore(source.predictedScore ?? source.exactScore ?? source.score) || goals;
  const probabilityOutcome = (() => {
    const home = Number(source.homeProb);
    const draw = Number(source.drawProb);
    const away = Number(source.awayProb);
    if (![home, draw, away].every((value) => Number.isFinite(value))) return null;
    if (home >= draw && home >= away) return "H";
    return away >= draw ? "A" : "D";
  })();
  return {
    matchId: String(source.matchId || source.id || "").trim(),
    outcome:
      normalizeOutcome(source.predictedOutcome ?? source.po ?? source.outcome) ||
      outcomeOf(score) ||
      probabilityOutcome,
    score,
  };
};

const addDays = (dateKeyValue, offset) => {
  const date = new Date(`${dateKeyValue}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};

const since = addDays(today, -lookbackDays);
let files = [];
try {
  files = fs.readdirSync(daysDir)
    .filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))
    .map((name) => ({ date: name.slice(0, 10), file: path.join(daysDir, name) }))
    .filter((entry) => entry.date >= since && entry.date <= today)
    .sort((left, right) => left.date.localeCompare(right.date));
} catch (error) {
  console.error(`[results-check] kan ${path.relative(root, daysDir)} niet lezen: ${error?.message || error}`);
  process.exit(2);
}

if (!files.length) {
  console.log(`[results-check] geen dagbestanden tussen ${since} en ${today}`);
  process.exit(0);
}

const now = Date.now();
const rows = [];
const missingDetails = [];
let predictedTotal = 0;
let predictedHit = 0;
let predictedMiss = 0;
const misses = [];

for (const { date, file } of files) {
  let day = null;
  try {
    day = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    console.warn(`[results-check] ${date}: onleesbaar (${error?.message || error})`);
    continue;
  }
  const matches = Array.isArray(day?.matches) ? day.matches : [];
  const predictions = new Map(predictionList(day).map(normalizePrediction).filter((p) => p.matchId).map((p) => [p.matchId, p]));

  let withScore = 0;
  let withoutScorePast = 0;
  let upcoming = 0;

  for (const match of matches) {
    const kickoff = Date.parse(match?.kickoff || `${date}T23:59:59Z`);
    const score = scoreOf(match);
    // Alleen een echte uitslag telt als "binnen". Een FT-status zonder score of
    // een NS-duel van dagen geleden is een gat, geen gespeeld duel.
    const finished = isFinished(match?.status);
    if (score) {
      withScore += 1;
    } else if (finished || (Number.isFinite(kickoff) && kickoff < now)) {
      withoutScorePast += 1;
      missingDetails.push({
        date,
        league: match?.league || "",
        match: `${match?.homeTeamName || "?"} - ${match?.awayTeamName || "?"}`,
        kickoff: match?.kickoff || null,
        status: match?.status || null,
      });
      continue;
    } else {
      upcoming += 1;
    }

    if (!score) continue;
    const prediction = predictions.get(String(match?.id || ""));
    if (!prediction) continue;
    const actualOutcome = outcomeOf(score);
    if (!prediction.outcome || !actualOutcome) continue;
    predictedTotal += 1;
    if (prediction.outcome === actualOutcome) {
      predictedHit += 1;
    } else {
      predictedMiss += 1;
      misses.push({
        date,
        match: `${match?.homeTeamName || "?"} - ${match?.awayTeamName || "?"}`,
        predicted: `${prediction.score || "?"} (${prediction.outcome})`,
        actual: `${score} (${actualOutcome})`,
      });
    }
  }

  rows.push({ date, matches: matches.length, withScore, withoutScorePast, upcoming });
}

const pct = (hit, total) => (total ? `${Math.round((hit / total) * 100)}%` : "n/a");

console.log(`[results-check] venster ${since} t/m ${today} (${rows.length} dagbestanden)\n`);
console.log("datum       duels  uitslag  zonder uitslag  nog te spelen");
console.log("----------  -----  -------  --------------  -------------");
for (const row of rows) {
  console.log(
    `${row.date}  ${String(row.matches).padStart(5)}  ${String(row.withScore).padStart(7)}  ${String(row.withoutScorePast).padStart(14)}  ${String(row.upcoming).padStart(13)}`,
  );
}

const gapRows = rows.filter((row) => row.withoutScorePast > 0);
const firstGap = gapRows[0]?.date || null;
const totalMissing = gapRows.reduce((sum, row) => sum + row.withoutScorePast, 0);
const todayMissing = rows.find((row) => row.date === today)?.withoutScorePast || 0;

console.log("");
if (firstGap) {
  console.log(`[results-check] oudste speeldag met ontbrekende uitslagen: ${firstGap}`);
  console.log(`[results-check] ${totalMissing} afgeronde duels zonder uitslag in dit venster (${gapRows.length} speeldagen)`);
  if (firstGap === since || rows[0]?.withoutScorePast > 0) {
    console.log(`[results-check] LET OP: ook de oudste dag in het venster mist uitslagen; draai opnieuw met --days ${lookbackDays * 2} om verder terug te kijken.`);
  }
} else {
  console.log(`[results-check] geen ontbrekende uitslagen in dit venster`);
}
if (todayMissing) console.log(`[results-check] vandaag staan nog ${todayMissing} duels zonder uitslag (kan nog lopen).`);

console.log("");
if (predictedTotal) {
  console.log(`[results-check] voorspelling vs uitslag: ${predictedHit}/${predictedTotal} goed (${pct(predictedHit, predictedTotal)}), ${predictedMiss} fout`);
  for (const miss of misses.slice(0, 15)) {
    console.log(`  - ${miss.date} ${miss.match}: voorspeld ${miss.predicted}, geworden ${miss.actual}`);
  }
  if (misses.length > 15) console.log(`  … en ${misses.length - 15} meer`);
} else {
  console.log("[results-check] geen voorspellingen met uitslag gevonden in deze dagbestanden (voorspellingen staan mogelijk alleen in de ledger)");
}

if (missingDetails.length) {
  console.log("\nOpenstaande duels (max 25):");
  for (const detail of missingDetails.slice(0, 25)) {
    console.log(`  - ${detail.date} ${detail.league}: ${detail.match} — status ${detail.status || "?"} (aftrap ${detail.kickoff || "?"})`);
  }
  if (missingDetails.length > 25) console.log(`  … en ${missingDetails.length - 25} meer`);
}

process.exit(gapRows.some((row) => row.withoutScorePast > 0) ? 1 : 0);
