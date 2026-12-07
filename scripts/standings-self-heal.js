#!/usr/bin/env node
// Zelfherstellende standenimport. De runtime bouwt een ranglijst alleen uit het
// dagarchief (~45 dagen retentie) en uit data/standings.json. Staat daar een
// halve tabel in, dan blijft de site die halve tabel tonen: Eredivisie op drie
// duels terwijl er al vijftien rondes zijn gespeeld.
//
// Dit script haalt per competitie de volledige stand bij ESPN op (dezelfde
// provider waar de competitiesamenstelling vandaan komt, dus de clubnamen
// kloppen) en schrijft die alleen als alle checks slagen:
//   - alle catalogusclubs komen precies één keer voor;
//   - gespeeld == winst + gelijk + verlies per rij;
//   - totaal gespeeld is even en doelpunten voor == doelpunten tegen;
//   - seizoen en aantal teams kloppen met de catalogus.
// Een bestaande tabel met méér gespeelde duels wordt nooit vervangen, zodat een
// providerstoring de ranglijst niet kan terugzetten.
//
// Draai: node scripts/standings-self-heal.js [--dry-run] [--league=...]
import fs from "node:fs";
import path from "node:path";
import { isCompleteBalancedTable, validateStandingIntegrity } from "../shared/standingsIntegrity.js";
import { sameTeam } from "../shared/standingsCatalog.js";

const ROOT = process.cwd();
const STANDINGS_PATH = path.join(ROOT, "data", "standings.json");
const REPORT_PATH = path.join(ROOT, "monitor", "standings-self-heal.json");
const DRY_RUN = process.argv.includes("--dry-run");
const LEAGUE_FILTER = (process.argv.find((value) => value.startsWith("--league=")) || "").slice("--league=".length) || null;

// ESPN dekt alle binnenlandse competities uit de catalogus. De Europese
// bekertoernooien blijven bij hun eigen (FotMob-)bron.
const ESPN_LEAGUES = {
  "Netherlands - Eredivisie": "ned.1",
  "Netherlands - Eerste Divisie": "ned.2",
  "Germany - Bundesliga": "ger.1",
  "Germany - 2. Bundesliga": "ger.2",
  "England - Premier League": "eng.1",
  "England - Championship": "eng.2",
  "France - Ligue 1": "fra.1",
  "France - Ligue 2": "fra.2",
  "Spain - LaLiga": "esp.1",
  "Spain - LaLiga2": "esp.2",
  "Italy - Serie A": "ita.1",
  "Italy - Serie B": "ita.2",
  "Portugal - Liga Portugal": "por.1",
  "Belgium - Pro League": "bel.1",
};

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
  const direct = teams.find((team) => sameTeam(team, raw));
  if (direct) return direct;
  const tokens = normalizeKey(raw).split(" ").filter(Boolean);
  const byToken = teams.filter((team) => {
    const teamTokens = normalizeKey(team).split(" ").filter(Boolean);
    return tokens.some((token) => token.length > 2 && teamTokens.includes(token));
  });
  return byToken.length === 1 ? byToken[0] : null;
}

function playedTotal(standing) {
  return (standing?.rows || []).reduce((sum, row) => sum + Number(row?.p || 0), 0);
}

async function fetchEspnStanding(competition, season) {
  const label = competition.league;
  const league = ESPN_LEAGUES[label];
  if (!league) return { label, status: "geen ESPN-code" };
  const startYear = Number(String(season || "").match(/^(\d{4})/)?.[1]);
  if (!Number.isFinite(startYear)) return { label, status: `onbekend seizoen (${season || "leeg"})` };
  const url = `https://site.api.espn.com/apis/v2/sports/soccer/${league}/standings?season=${startYear}`;

  let payload = null;
  let lastError = null;
  for (let attempt = 1; attempt <= 2 && !payload; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; FootyAI-standings-self-heal/1.0)" },
      });
      if (response.ok) payload = await response.json();
      else lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error?.message || String(error);
    }
  }
  if (!payload) return { label, status: `geen ESPN-respons (${lastError || url})` };

  const groups = Array.isArray(payload.children) ? payload.children : [];
  const total = groups.find((group) => /total/i.test(String(group?.name || ""))) || groups[0];
  const entries = Array.isArray(total?.standings?.entries) ? total.standings.entries : [];
  if (!entries.length) return { label, status: "ESPN zonder stand" };

  const rows = [];
  const unmatched = new Set();
  for (const entry of entries) {
    const rawName = String(entry?.team?.displayName || entry?.team?.name || "").trim();
    const team = findCatalogTeam(rawName, competition.teams);
    if (!team) {
      if (rawName) unmatched.add(rawName);
      continue;
    }
    const stats = Array.isArray(entry?.stats) ? entry.stats : [];
    const stat = (name) => Number((stats.find((item) => String(item?.name || "") === name) || {}).value || 0);
    rows.push({
      team,
      teamId: `espn:${league}:${entry?.team?.id || team}`,
      p: stat("gamesPlayed"),
      w: stat("wins"),
      d: stat("ties"),
      l: stat("losses"),
      gf: stat("pointsFor"),
      ga: stat("pointsAgainst"),
      pts: stat("points"),
    });
  }
  if (unmatched.size) {
    return { label, status: `onbekende clubnaam: ${[...unmatched].join(", ")}`, teams: rows.length };
  }

  const sorted = rows
    .sort((left, right) =>
      right.pts - left.pts ||
      (right.gf - right.ga) - (left.gf - left.ga) ||
      right.gf - left.gf ||
      left.team.localeCompare(right.team))
    .map((row, index) => ({ ...row, pos: index + 1 }));

  if (!isCompleteBalancedTable(sorted, competition.teams, sameTeam)) {
    return { label, status: "ESPN-tabel niet sluitend (teams, gespeeld of doelsaldo)", teams: sorted.length, played: playedTotal({ rows: sorted }) };
  }

  const played = sorted.reduce((sum, row) => sum + row.p, 0);
  const standing = {
    label,
    season,
    preliminary: false,
    rows: sorted,
    updated: Date.now(),
    source: "espn",
    sources: [{ source: "espn", rows: sorted.length, totalPlayed: played }],
    // De volledige providerstand bevat alle afgeronde duels al. Met een lege
    // resultKeys-lijst telt de runtime geen dagarchief meer bovenop deze tabel
    // (mergeCatalogStandings ziet een sluitende ESPN-tabel als gezaghebbend).
    resultKeys: [],
    lastResultDate: null,
    meta: {
      format: competition.format,
      notes: [
        `${sorted.length} clubs uit de volledige ESPN-stand van ${season} (${played / 2} duels).`,
        "Dagresultaten worden niet bovenop deze providerstand opgeteld.",
      ],
    },
  };

  const integrity = validateStandingIntegrity(label, competition, standing, season);
  if (integrity.errors.length) return { label, status: integrity.errors.join("; "), teams: sorted.length, played };
  return { label, standing, status: "ok", teams: sorted.length, played };
}

const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "competition-catalog.json"), "utf8"));
const payload = JSON.parse(fs.readFileSync(STANDINGS_PATH, "utf8"));
payload.standings = payload.standings || {};
const season = payload.season || catalog.season;

const report = {
  generatedAt: new Date().toISOString(),
  season,
  dryRun: DRY_RUN,
  written: [],
  kept: [],
  skipped: [],
};

for (const competition of catalog.competitions || []) {
  if (competition.type === "cup") continue;
  if (!Array.isArray(competition.teams) || competition.teams.length === 0) continue;
  if (LEAGUE_FILTER && competition.league !== LEAGUE_FILTER) continue;

  const result = await fetchEspnStanding(competition, season);
  const key = `label:${competition.league}`;
  if (!result.standing) {
    report.skipped.push({ label: competition.league, reason: result.status });
    console.log(`[standings-self-heal] OVERGESLAGEN ${competition.league}: ${result.status}`);
    continue;
  }

  const existingPlayed = playedTotal(payload.standings[key]);
  if (existingPlayed > result.played) {
    report.kept.push({ label: competition.league, existingMatches: existingPlayed / 2, providerMatches: result.played / 2 });
    console.log(
      `[standings-self-heal] BEHOUDEN ${competition.league}: bestaande stand heeft meer duels ` +
      `(${existingPlayed / 2} > ${result.played / 2})`
    );
    continue;
  }

  if (!DRY_RUN) payload.standings[key] = result.standing;
  report.written.push({
    label: competition.league,
    matches: result.played / 2,
    teams: result.teams,
    previousMatches: existingPlayed / 2,
  });
  console.log(
    `[standings-self-heal] GEBIJGTIJD ${competition.league}: ${result.played / 2} duels, ` +
    `${result.teams} clubs (was ${existingPlayed / 2} duels)`
  );
}

if (!DRY_RUN) {
  fs.writeFileSync(STANDINGS_PATH, JSON.stringify(payload));
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
}

console.log(
  `[standings-self-heal] ${DRY_RUN ? "DRY-RUN: niets geschreven" : `bijgewerkt: ${report.written.length} stand(en)`}, ` +
  `${report.kept.length} behouden, ${report.skipped.length} overgeslagen`
);
