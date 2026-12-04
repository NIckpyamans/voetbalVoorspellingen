#!/usr/bin/env node
// Vergelijkt de live /api/standings met de gevalideerde standen in
// data/standings.json. Een stand mag alleen groeien (er komen wedstrijden bij);
// minder duels per club dan lokaal betekent dat de runtime de seizoenstand is
// kwijtgeraakt. Draai: node scripts/check-live-standings.mjs [url]
import fs from "fs";
import path from "path";

const apiUrl = process.argv[2] || "https://voetbalvoorspellingen-clean.vercel.app/api/standings";
const localPath = path.join(process.cwd(), "data", "standings.json");
const MINIMUM_DUELS_PER_CLUB = 6;

function playedTotal(rows) {
  if (!Array.isArray(rows)) return 0;
  return rows.reduce((sum, row) => sum + Number(row?.p || 0), 0);
}

function playedPerClub(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  return playedTotal(rows) / rows.length;
}

// Eén wedstrijd verschil is geen terugval: de worker publiceert 2x/dag en kan
// een uitslag net wel of net niet hebben verwerkt (2 duels in de telling).
const ALLOWED_DRIFT = 2;

const local = JSON.parse(fs.readFileSync(localPath, "utf8")).standings || {};
const response = await fetch(apiUrl, { cache: "no-store" });
if (!response.ok) {
  console.error(`[check-live-standings] HTTP ${response.status} van ${apiUrl}`);
  process.exit(1);
}
const payload = await response.json();
const live = payload?.standings || {};

let failures = 0;
const labels = new Set([...Object.keys(local), ...Object.keys(live)]);
for (const key of [...labels].sort()) {
  const label = local[key]?.label || live[key]?.label || key;
  const liveStanding = live[key];
  if (!liveStanding) {
    failures += 1;
    console.log(`MIST ${label}: staat niet in de API-respons`);
    continue;
  }
  const livePlayed = playedPerClub(liveStanding.rows);
  const localPlayed = playedPerClub(local[key]?.rows);
  // Europese league-phase-tabellen zijn voorlopig: daar is 0 duels een geldige
  // stand en telt alleen terugval mee, niet het minimum.
  const isProvisionalCup = label.startsWith("Europe -");
  const tooShort = !isProvisionalCup && livePlayed < MINIMUM_DUELS_PER_CLUB;
  const regressed = localPlayed > 0 && playedTotal(liveStanding.rows) < playedTotal(local[key]?.rows) - ALLOWED_DRIFT;
  if (tooShort || (regressed && !isProvisionalCup)) failures += 1;
  const marker = tooShort || regressed ? "FAIL" : isProvisionalCup ? "INFO" : "OK  ";
  const compare = localPlayed > 0 ? ` (lokaal ${localPlayed.toFixed(1)})` : "";
  console.log(
    `${marker} ${label}: ${livePlayed.toFixed(1)} duels/club${compare} · bron ${liveStanding.source || "?"}`
  );
}

console.log(
  `[check-live-standings] ${failures === 0
    ? "PASS: elke competitie heeft minstens het lokale aantal duels"
    : `FAIL: ${failures} competitie(s) te kort of teruggevallen`}`
);
if (failures > 0) process.exitCode = 1;
