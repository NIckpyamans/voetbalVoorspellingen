#!/usr/bin/env node
// Bouwt de seizoenstanden opnieuw uit football-data.co.uk (E0, E1, N1, N2, D1,
// D2, SP1/SP2, I1/I2, F1/F2, P1/P2, B1/B2) en schrijft ze naar
// data/standings.json. Een tabel wordt alleen geschreven als hij sluitend is:
// alle catalogusclubs gekoppeld, gespeeld == W+G+V, totaal gespeeld even en
// doelpunten voor == doelpunten tegen. Draai: node scripts/build-standings-from-football-data.js [--dry-run] [--league=...]
import fs from "node:fs";
import path from "node:path";
import catalog from "../config/competition-catalog.json" with { type: "json" };
import { isCompleteBalancedTable, validateStandingIntegrity } from "../shared/standingsIntegrity.js";
import { sameTeam } from "../shared/standingsCatalog.js";

const ROOT = process.cwd();
const STANDINGS_PATH = path.join(ROOT, "data", "standings.json");
const DRY_RUN = process.argv.includes("--dry-run");
// Met --force vervangt de bron een bestaande stand ook als die meer duels
// heeft. Dat is nodig wanneer een eerdere run dagresultaten dubbel optelde.
const FORCE = process.argv.includes("--force");
const LEAGUE_FILTER = argValue("--league");

const LEAGUE_CODES = {
  "England - Premier League": "E0",
  "England - Championship": "E1",
  "Netherlands - Eredivisie": "N1",
  "Netherlands - Eerste Divisie": "N2",
  "Germany - Bundesliga": "D1",
  "Germany - 2. Bundesliga": "D2",
  "Spain - LaLiga": "SP1",
  "Spain - LaLiga2": "SP2",
  "Italy - Serie A": "I1",
  "Italy - Serie B": "I2",
  "France - Ligue 1": "F1",
  "France - Ligue 2": "F2",
  "Portugal - Liga Portugal": "P1",
  "Portugal - Liga Portugal 2": "P2",
  "Belgium - Pro League": "B1",
  "Belgium - Challenger Pro League": "B2",
};

// football-data gebruikt soms andere clubnamen dan de catalogus.
const TEAM_ALIASES = {
  // Nederland
  "for sittard": "fortuna sittard",
  "n e c": "nec nijmegen",
  "den haag": "ado den haag",
  "zwolle": "pec zwolle",
  "cambuur": "sc cambuur",
  "heerenveen": "sc heerenveen",
  "sparta": "sparta rotterdam",
  "groningen": "fc groningen",
  // Bundesliga
  "m gladbach": "borussia monchengladbach",
  "gladbach": "borussia monchengladbach",
  "koln": "fc cologne",
  "fc koln": "fc cologne",
  "ein frankfurt": "eintracht frankfurt",
  "leverkusen": "bayer leverkusen",
  "dortmund": "borussia dortmund",
  "leipzig": "rb leipzig",
  "stuttgart": "vfb stuttgart",
  "freiburg": "sc freiburg",
  "wolfsburg": "vfl wolfsburg",
  "hoffenheim": "tsg hoffenheim",
  "augsburg": "fc augsburg",
  "union berlin": "1 fc union berlin",
  "st pauli": "st pauli",
  "hamburg": "hamburg sv",
  "paderborn": "sc paderborn 07",
  "elversberg": "sv elversberg",
  "schalke": "schalke 04",
  // 2. Bundesliga
  "karlsruhe": "karlsruher sc",
  "hertha bsc": "hertha berlin",
  "hertha": "hertha berlin",
  "nurnberg": "1 fc nurnberg",
  "heidenheim": "1 fc heidenheim 1846",
  "darmstadt": "sv darmstadt 98",
  "greuther furth": "spvgg greuther furth",
  "braunschweig": "tsv eintracht braunschweig",
  "magdeburg": "1 fc magdeburg",
  "dresden": "dynamo dresden",
  "bielefeld": "arminia bielefeld",
  "cottbus": "energie cottbus",
  "kiel": "holstein kiel",
  "bochum": "vfl bochum",
  "osnabruck": "vfl osnabruck",
  "hannover": "hannover 96",
  // Championship
  "west brom": "west bromwich albion",
  "qpr": "queens park rangers",
  "sheff utd": "sheffield united",
  "sheffield utd": "sheffield united",
  "wolves": "wolverhampton wanderers",
  "preston": "preston north end",
  "cardiff": "cardiff city",
  "derby": "derby county",
  "west ham": "west ham united",
  "norwich": "norwich city",
  "stoke": "stoke city",
  "swansea": "swansea city",
  "bristol city": "bristol city",
  "coventry": "coventry city",
  "hull": "hull city",
  "ipswich": "ipswich town",
  "leeds": "leeds united",
  "portsmouth": "portsmouth",
  "millwall": "millwall",
  "middlesbrough": "middlesbrough",
  "lincoln": "lincoln city",
  "charlton": "charlton athletic",
  "burnley": "burnley",
  "blackburn": "blackburn rovers",
  "bolton": "bolton wanderers",
  "birmingham": "birmingham city",
  "wrexham": "wrexham",
  // Ligue 2
  "st etienne": "saint etienne",
  "saint etienne": "saint etienne",
  "clermont": "clermont foot",
  "reims": "stade de reims",
  "laval": "stade laval",
  "nancy": "as nancy lorraine",
  "red star": "red star fc 93",
  "rodez": "rodez aveyron",
  "dijon": "dijon fco",
};

function argValue(name) {
  const prefix = `${name}=`;
  const match = process.argv.find((value) => value.startsWith(prefix));
  return match ? match.slice(prefix.length) : null;
}

function seasonFolder(seasonLabel) {
  const startYear = Number(String(seasonLabel || "").match(/^(\d{4})/)?.[1]);
  if (!Number.isFinite(startYear)) return null;
  return `${String(startYear).slice(2)}${String(startYear + 1).slice(2)}`;
}

function parseCsvLine(line) {
  const fields = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        value += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      fields.push(value);
      value = "";
    } else {
      value += char;
    }
  }
  fields.push(value);
  return fields;
}

function parseCsv(text) {
  return String(text || "")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map(parseCsvLine);
}

async function fetchText(url) {
  try {
    const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; FootyAI-standings/1.0)" } });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
}

function parseDateKey(value) {
  const match = String(value || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

// Diakrieten moeten weg: "Borussia Mönchengladbach" en "Saint-Étienne" werden
// anders "m nchengladbach"/"saint tienne" en matchten geen enkele alias.
function normalizeKey(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function findCatalogTeam(name, teams) {
  const raw = String(name || "").trim();
  if (!raw) return null;
  const alias = TEAM_ALIASES[normalizeKey(raw)];
  const candidate = alias ? teams.find((team) => normalizeKey(team) === alias) : null;
  if (candidate) return candidate;
  const direct = teams.find((team) => sameTeam(team, raw));
  if (direct) return direct;
  const tokens = normalizeKey(raw).split(" ").filter(Boolean);
  const byToken = teams.filter((team) => {
    const teamTokens = normalizeKey(team).split(" ").filter(Boolean);
    return tokens.some((token) => token.length > 2 && teamTokens.includes(token));
  });
  return byToken.length === 1 ? byToken[0] : null;
}

async function buildStanding(competition, season) {
  const label = competition.league;
  const code = LEAGUE_CODES[label];
  if (!code) return { label, status: "geen football-data-code" };
  const folder = seasonFolder(season);
  if (!folder) return { label, status: "onbekend seizoen" };
  const url = `https://www.football-data.co.uk/mmz4281/${folder}/${code}.csv`;
  const csv = await fetchText(url);
  if (!csv) return { label, status: `geen CSV (${url})` };

  const table = new Map();
  const unmatched = new Set();
  // Elke meegetelde uitslag krijgt een resultKey. Zonder die keys telt de
  // standenopbouw dezelfde dagresultaten er nog eens bovenop (dubbele duels).
  const resultKeys = [];
  let lastResultDate = null;
  let matches = 0;
  for (const row of parseCsv(csv)) {
    const [div, date, , home, away, homeGoalsText, awayGoalsText] = row;
    if (String(div || "").toUpperCase() !== code.toUpperCase()) continue;
    const dateKey = parseDateKey(date);
    const homeGoals = Number(homeGoalsText);
    const awayGoals = Number(awayGoalsText);
    if (!dateKey || !home || !away || !Number.isFinite(homeGoals) || !Number.isFinite(awayGoals)) continue;
    const homeTeam = findCatalogTeam(home, competition.teams);
    const awayTeam = findCatalogTeam(away, competition.teams);
    if (!homeTeam || !awayTeam || homeTeam === awayTeam) {
      if (!homeTeam) unmatched.add(home);
      if (!awayTeam) unmatched.add(away);
      continue;
    }
    const homeRow = table.get(homeTeam) || { team: homeTeam, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 };
    const awayRow = table.get(awayTeam) || { team: awayTeam, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 };
    homeRow.p += 1;
    awayRow.p += 1;
    homeRow.gf += homeGoals;
    homeRow.ga += awayGoals;
    awayRow.gf += awayGoals;
    awayRow.ga += homeGoals;
    if (homeGoals > awayGoals) {
      homeRow.w += 1;
      awayRow.l += 1;
      homeRow.pts += 3;
    } else if (homeGoals < awayGoals) {
      awayRow.w += 1;
      homeRow.l += 1;
      awayRow.pts += 3;
    } else {
      homeRow.d += 1;
      awayRow.d += 1;
      homeRow.pts += 1;
      awayRow.pts += 1;
    }
    table.set(homeTeam, homeRow);
    table.set(awayTeam, awayRow);
    resultKeys.push(`${dateKey}|${homeTeam}|${awayTeam}`);
    if (!lastResultDate || dateKey > lastResultDate) lastResultDate = dateKey;
    matches += 1;
  }

  if (unmatched.size) return { label, status: `onbekende clubnaam: ${[...unmatched].join(", ")}`, matches };
  const rows = [...table.values()]
    .sort((left, right) =>
      right.pts - left.pts ||
      (right.gf - right.ga) - (left.gf - left.ga) ||
      right.gf - left.gf ||
      left.team.localeCompare(right.team))
    .map((row, index) => ({ ...row, pos: index + 1, teamId: `football-data:${code}:${row.team}` }));
  if (!isCompleteBalancedTable(rows, competition.teams, sameTeam)) {
    return { label, status: "tabel niet sluitend", matches };
  }

  const standing = {
    label,
    season,
    preliminary: false,
    rows,
    updated: Date.now(),
    source: "football-data.co.uk",
    sources: [{ source: "football-data.co.uk", rows: rows.length, totalPlayed: rows.reduce((sum, row) => sum + row.p, 0) }],
    resultKeys,
    lastResultDate,
    meta: {
      format: competition.format,
      notes: [
        `${rows.length} clubs uit ${matches} afgeronde duels in de seizoens-CSV.`,
        "Dagresultaten die hier al in zitten, worden niet nog eens opgeteld.",
      ],
    },
  };
  const integrity = validateStandingIntegrity(label, competition, standing, season);
  if (integrity.errors.length) return { label, status: integrity.errors.join("; "), matches };
  return { label, standing, status: "ok", matches };
}

// Competities zonder football-data-CSV (Eerste Divisie dit seizoen) komen uit
// de ESPN-stand, dezelfde provider als de catalogusleden.
const ESPN_LEAGUES = {
  "Netherlands - Eerste Divisie": "ned.2",
};

function espnStat(stats, name) {
  const item = (stats || []).find((stat) => String(stat?.name || "") === name);
  return Number(item?.value);
}

async function buildStandingFromEspn(competition, season) {
  const label = competition.league;
  const league = ESPN_LEAGUES[label];
  if (!league) return { label, status: "geen ESPN-code" };
  const startYear = Number(String(season || "").match(/^(\d{4})/)?.[1]);
  const url = `https://site.api.espn.com/apis/v2/sports/soccer/${league}/standings?season=${startYear}`;
  let json = null;
  try {
    const response = await fetch(url);
    if (response.ok) json = await response.json();
  } catch {
    json = null;
  }
  if (!json) return { label, status: `geen ESPN-respons (${url})` };
  const groups = Array.isArray(json?.children) ? json.children : [];
  const total = groups.find((group) => /total/i.test(String(group?.name || ""))) || groups[0];
  const entries = Array.isArray(total?.standings?.entries) ? total.standings.entries : [];
  if (!entries.length) return { label, status: "ESPN zonder stand" };

  const rows = [];
  const unmatched = new Set();
  let matches = 0;
  for (const entry of entries) {
    const rawName = String(entry?.team?.displayName || entry?.team?.name || "").trim();
    const team = findCatalogTeam(rawName, competition.teams);
    if (!team) {
      if (rawName) unmatched.add(rawName);
      continue;
    }
    const stats = Array.isArray(entry?.stats) ? entry.stats : [];
    rows.push({
      team,
      teamId: `espn:${league}:${entry?.team?.id || team}`,
      p: espnStat(stats, "gamesPlayed"),
      w: espnStat(stats, "wins"),
      d: espnStat(stats, "ties"),
      l: espnStat(stats, "losses"),
      gf: espnStat(stats, "pointsFor"),
      ga: espnStat(stats, "pointsAgainst"),
      pts: espnStat(stats, "points"),
    });
    matches += Number(espnStat(stats, "gamesPlayed") || 0);
  }
  if (unmatched.size) return { label, status: `onbekende clubnaam: ${[...unmatched].join(", ")}` };
  const sorted = rows
    .sort((left, right) =>
      right.pts - left.pts ||
      (right.gf - right.ga) - (left.gf - left.ga) ||
      right.gf - left.gf ||
      left.team.localeCompare(right.team))
    .map((row, index) => ({ ...row, pos: index + 1 }));
  if (!isCompleteBalancedTable(sorted, competition.teams, sameTeam)) {
    return { label, status: "ESPN-tabel niet sluitend" };
  }
  const standing = {
    label,
    season,
    preliminary: false,
    rows: sorted,
    updated: Date.now(),
    source: "espn",
    sources: [{ source: "espn", rows: sorted.length, totalPlayed: matches }],
    resultKeys: [],
    lastResultDate: null,
    meta: {
      format: competition.format,
      notes: [`${sorted.length} clubs uit de ESPN-stand; football-data levert dit seizoen geen CSV voor deze competitie.`],
    },
  };
  const integrity = validateStandingIntegrity(label, competition, standing, season);
  if (integrity.errors.length) return { label, status: integrity.errors.join("; ") };
  return { label, standing, status: "ok", matches: matches / 2 };
}

const payload = JSON.parse(fs.readFileSync(STANDINGS_PATH, "utf8"));
payload.standings = payload.standings || {};
const season = payload.season || catalog.season;
let written = 0;
let skipped = 0;

for (const competition of catalog.competitions || []) {
  if (competition.type === "cup") continue;
  if (LEAGUE_FILTER && competition.league !== LEAGUE_FILTER) continue;
  let result = await buildStanding(competition, season);
  if (!result.standing && ESPN_LEAGUES[competition.league]) {
    const espnResult = await buildStandingFromEspn(competition, season);
    if (espnResult.standing) result = espnResult;
    else console.log(`[build-standings] ESPN gaf geen stand voor ${competition.league}: ${espnResult.status}`);
  }
  if (!result.standing) {
    skipped += 1;
    console.log(`[build-standings] OVERGESLAGEN ${result.label}: ${result.status}`);
    continue;
  }
  const existing = payload.standings[`label:${result.label}`];
  const existingPlayed = (existing?.rows || []).reduce((sum, row) => sum + Number(row?.p || 0), 0);
  const newPlayed = result.standing.rows.reduce((sum, row) => sum + row.p, 0);
  if (!FORCE && existingPlayed > newPlayed) {
    skipped += 1;
    console.log(`[build-standings] BEHOUDEN ${result.label}: bestaande stand heeft meer duels (${existingPlayed} > ${newPlayed})`);
    continue;
  }
  payload.standings[`label:${result.label}`] = result.standing;
  written += 1;
  console.log(`[build-standings] GEVULD ${result.label}: ${result.matches} duels, ${result.standing.rows.length} clubs`);
}

if (!DRY_RUN) fs.writeFileSync(STANDINGS_PATH, JSON.stringify(payload));
console.log(
  `[build-standings] ${DRY_RUN ? "DRY-RUN: niets geschreven" : `geschreven: ${written} stand(en)`}, ${skipped} overgeslagen`
);
