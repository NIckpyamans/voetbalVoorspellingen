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
// Voor de Europese bekertoernooien leest dezelfde run ook het ESPN-scoreboard:
// league-phase-duels worden genegeerd, knock-outrondes worden als bracket
// opgeslagen (play-offs -> achtste finales -> kwartfinales -> halve finales ->
// finale). Zolang er nog geen play-off is gespeeld, blijft die lijst leeg en
// toont de site geen bracket.
//
// Draai: node scripts/standings-self-heal.js [--dry-run] [--league=...]
import fs from "node:fs";
import path from "node:path";
import { isCompleteBalancedTable, validateStandingIntegrity } from "../shared/standingsIntegrity.js";
import { sameTeam } from "../shared/standingsCatalog.js";
import { deriveStandingZones } from "../shared/standingZones.js";

const ROOT = process.cwd();
const STANDINGS_PATH = path.join(ROOT, "data", "standings.json");
const REPORT_PATH = path.join(ROOT, "monitor", "standings-self-heal.json");
const DRY_RUN = process.argv.includes("--dry-run");
const LEAGUE_FILTER = (process.argv.find((value) => value.startsWith("--league=")) || "").slice("--league=".length) || null;

// ESPN dekt alle competities uit de catalogus, inclusief de UEFA-toernooien.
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
  "Europe - Champions League": "uefa.champions",
  "Europe - Europa League": "uefa.europa",
  "Europe - Conference League": "uefa.europa.conf",
};

const KNOCKOUT_STAGES = {
  "knockout-round-playoffs": { order: 1, label: "Play-offs" },
  "knockout-round-playoff": { order: 1, label: "Play-offs" },
  "playoffs": { order: 1, label: "Play-offs" },
  "play-offs": { order: 1, label: "Play-offs" },
  "round-of-16": { order: 2, label: "Achtste finales" },
  "last-16": { order: 2, label: "Achtste finales" },
  "quarterfinals": { order: 3, label: "Kwartfinales" },
  "quarter-finals": { order: 3, label: "Kwartfinales" },
  "semifinals": { order: 4, label: "Halve finales" },
  "semi-finals": { order: 4, label: "Halve finales" },
  "final": { order: 5, label: "Finale" },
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

async function fetchEspnJson(url) {
  let lastError = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; FootyAI-standings-self-heal/1.0)" },
      });
      if (response.ok) return await response.json();
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error?.message || String(error);
    }
  }
  throw new Error(lastError || `geen respons (${url})`);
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
    resultKeys: [],
    lastResultDate: null,
    meta: {
      format: competition.format,
      zones: deriveStandingZones(label, sorted.length, competition.format).zones,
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

function eventTeams(event) {
  const competition = event?.competitions?.[0] || {};
  const competitors = Array.isArray(competition.competitors) ? competition.competitors : [];
  const home = competitors.find((item) => String(item?.homeAway || "").toLowerCase() === "home") || competitors[0];
  const away = competitors.find((item) => String(item?.homeAway || "").toLowerCase() === "away") || competitors[1];
  return {
    home,
    away,
    homeName: String(home?.team?.displayName || home?.team?.name || "").trim(),
    awayName: String(away?.team?.displayName || away?.team?.name || "").trim(),
  };
}

function eventStatus(event) {
  if (event?.status?.type?.completed) return "FT";
  const state = String(event?.status?.type?.state || "").toLowerCase();
  return state === "in" ? "LIVE" : "NS";
}

function finalizeTie(tie) {
  const legs = [...(tie.legs || [])].sort((left, right) => String(left.date || "").localeCompare(String(right.date || "")));
  const firstHome = legs[0]?.homeTeam || tie.homeTeam;
  const firstAway = legs[0]?.awayTeam || tie.awayTeam;
  let homeTotal = 0;
  let awayTotal = 0;
  let hasScore = false;
  let live = false;
  for (const leg of legs) {
    if (leg.status === "LIVE") live = true;
    if (!leg.completed) continue;
    const score = String(leg.score || "");
    const parsed = score.match(/^(\d+)-(\d+)$/);
    if (!parsed) continue;
    hasScore = true;
    const legHomeGoals = Number(parsed[1]);
    const legAwayGoals = Number(parsed[2]);
    if (normalizeKey(leg.homeTeam) === normalizeKey(firstHome)) {
      homeTotal += legHomeGoals;
      awayTotal += legAwayGoals;
    } else {
      homeTotal += legAwayGoals;
      awayTotal += legHomeGoals;
    }
  }
  let winner = null;
  if (hasScore && homeTotal !== awayTotal) winner = homeTotal > awayTotal ? firstHome : firstAway;
  const last = [...legs].reverse().find((leg) => leg.completed) || null;
  if (!winner && last?.winner) winner = last.winner;
  const allCompleted = legs.length > 0 && legs.every((leg) => leg.completed);
  return {
    id: tie.id,
    homeTeam: firstHome,
    awayTeam: firstAway,
    kickoff: tie.kickoff || legs[0]?.date || null,
    aggregateScore: hasScore ? `${homeTotal}-${awayTotal}` : null,
    winner,
    status: live ? "LIVE" : allCompleted ? "FT" : "NS",
    legs: legs.map((leg) => ({
      leg: leg.leg,
      date: leg.date,
      homeTeam: leg.homeTeam,
      awayTeam: leg.awayTeam,
      score: leg.score,
      status: leg.status,
    })),
  };
}

function buildBracket(competition, season, events) {
  const stages = new Map();
  for (const event of events) {
    const stageKey = String(event?.season?.slug || "").toLowerCase();
    const stageDefinition = KNOCKOUT_STAGES[stageKey];
    if (!stageDefinition) continue;
    const { home, away, homeName, awayName } = eventTeams(event);
    if (!homeName || !awayName) continue;
    const pairKey = [normalizeKey(homeName), normalizeKey(awayName)].sort().join("|");
    const bucket = stages.get(stageKey) || {
      key: stageKey,
      label: stageDefinition.label,
      order: stageDefinition.order,
      ties: new Map(),
    };
    const tie = bucket.ties.get(pairKey) || {
      id: `espn:${competition.slug}:${stageKey}:${pairKey}`,
      homeTeam: homeName,
      awayTeam: awayName,
      kickoff: event.date || null,
      legs: [],
    };
    const legNumber = Number(event?.competitions?.[0]?.leg?.value || tie.legs.length + 1);
    const completed = Boolean(event?.status?.type?.completed);
    const homeGoals = Number(home?.score);
    const awayGoals = Number(away?.score);
    tie.legs.push({
      leg: legNumber === 2 ? "2e duel" : legNumber === 1 ? "1e duel" : `Duel ${legNumber}`,
      date: event.date || null,
      homeTeam: homeName,
      awayTeam: awayName,
      score: completed && Number.isFinite(homeGoals) && Number.isFinite(awayGoals)
        ? `${homeGoals}-${awayGoals}`
        : null,
      status: eventStatus(event),
      completed,
      winner: home?.winner === true ? homeName : away?.winner === true ? awayName : null,
    });
    if (event.date && (!tie.kickoff || event.date < tie.kickoff)) tie.kickoff = event.date;
    bucket.ties.set(pairKey, tie);
    stages.set(stageKey, bucket);
  }

  const stageList = [...stages.values()]
    .sort((left, right) => left.order - right.order)
    .map((stage) => ({
      key: stage.key,
      label: stage.label,
      order: stage.order,
      ties: [...stage.ties.values()]
        .map(finalizeTie)
        .sort((left, right) => String(left.kickoff || "").localeCompare(String(right.kickoff || ""))),
    }))
    .filter((stage) => stage.ties.length > 0);

  return {
    league: competition.league,
    season,
    updated: Date.now(),
    stages: stageList,
  };
}

async function fetchEspnBracket(competition, season) {
  const league = ESPN_LEAGUES[competition.league];
  const startYear = Number(String(season || "").match(/^(\d{4})/)?.[1]);
  if (!league || !Number.isFinite(startYear)) return { status: "geen ESPN-code of seizoen" };
  const events = [];
  for (const year of [startYear, startYear + 1]) {
    const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/scoreboard?dates=${year}&limit=1000`;
    try {
      const payload = await fetchEspnJson(url);
      for (const event of payload?.events || []) {
        if (Number(event?.season?.year) !== startYear) continue;
        if (!KNOCKOUT_STAGES[String(event?.season?.slug || "").toLowerCase()]) continue;
        events.push(event);
      }
    } catch (error) {
      return { status: `scoreboard mislukt (${error?.message || error})` };
    }
  }
  return { status: "ok", bracket: buildBracket(competition, season, events), events: events.length };
}

const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "competition-catalog.json"), "utf8"));
const payload = JSON.parse(fs.readFileSync(STANDINGS_PATH, "utf8"));
payload.standings = payload.standings || {};
payload.knockoutBrackets = payload.knockoutBrackets || {};
const season = payload.season || catalog.season;

const report = {
  generatedAt: new Date().toISOString(),
  season,
  dryRun: DRY_RUN,
  written: [],
  kept: [],
  skipped: [],
  brackets: [],
};

for (const competition of catalog.competitions || []) {
  if (!Array.isArray(competition.teams) || competition.teams.length === 0) continue;
  if (LEAGUE_FILTER && competition.league !== LEAGUE_FILTER) continue;

  const result = await fetchEspnStanding(competition, season);
  const key = `label:${competition.league}`;
  if (!result.standing) {
    report.skipped.push({ label: competition.league, reason: result.status });
    console.log(`[standings-self-heal] OVERGESLAGEN ${competition.league}: ${result.status}`);
  } else {
    const existingPlayed = playedTotal(payload.standings[key]);
    if (existingPlayed > result.played) {
      report.kept.push({ label: competition.league, existingMatches: existingPlayed / 2, providerMatches: result.played / 2 });
      console.log(
        `[standings-self-heal] BEHOUDEN ${competition.league}: bestaande stand heeft meer duels ` +
        `(${existingPlayed / 2} > ${result.played / 2})`
      );
    } else {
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
  }

  if (competition.type === "cup" && competition.league.startsWith("Europe -")) {
    const bracketResult = await fetchEspnBracket(competition, season);
    if (bracketResult.bracket) {
      if (!DRY_RUN) payload.knockoutBrackets[competition.league] = bracketResult.bracket;
      const ties = bracketResult.bracket.stages.reduce((sum, stage) => sum + stage.ties.length, 0);
      report.brackets.push({
        label: competition.league,
        events: bracketResult.events,
        stages: bracketResult.bracket.stages.length,
        ties,
      });
      console.log(
        `[standings-self-heal] BRACKET ${competition.league}: ${bracketResult.bracket.stages.length} ronde(s), ${ties} tie(s)`
      );
    } else {
      report.skipped.push({ label: `${competition.league} bracket`, reason: bracketResult.status });
      console.log(`[standings-self-heal] BRACKET OVERGESLAGEN ${competition.league}: ${bracketResult.status}`);
    }
  }
}

if (!DRY_RUN) {
  fs.writeFileSync(STANDINGS_PATH, JSON.stringify(payload));
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
}

console.log(
  `[standings-self-heal] ${DRY_RUN ? "DRY-RUN: niets geschreven" : `bijgewerkt: ${report.written.length} stand(en)`}, ` +
  `${report.kept.length} behouden, ${report.skipped.length} overgeslagen, ` +
  `${report.brackets.length} bracket(s)`
);
