#!/usr/bin/env node

import fs from "fs";
import path from "path";
import { fetchTheSportsDbTeamForm } from "./providers/thesportsdb-team-form-provider.js";
import { fetchFotMobTeamForm } from "./providers/fotmob-team-form-provider.js";
import { canonicalDedupeTeam } from "../shared/matchNormalization.js";
import { getR2Config } from "../shared/cloudflare-r2.js";
import { streamLocalSnapshotLedger, streamR2SnapshotLedger } from "../shared/predictionSnapshotLedger.js";
import { buildLocalTeamFormIndex, createSnapshotLedgerDayCollector, dayPayloadsFromHistorySummary, mergeLocalTeamForm } from "./worker/local-team-form-history.js";
import { shouldRefreshTeamFormCache } from "./worker/team-form-cache-policy.js";
import { boundedFormFetch } from "./worker/bounded-form-fetch.js";
import { readDayPayloads } from "./worker/bounded-day-history.js";
import { logMemory, logPeakMemory } from "./worker/memory-guard.js";

const ROOT = process.cwd();
const DAYS_AHEAD = Math.max(1, Number(process.env.FORM_ENRICHMENT_DAYS_AHEAD || 7));
const MAX_TEAMS = Math.max(1, Number(process.env.FORM_ENRICHMENT_MAX_TEAMS || 20));
const REQUEST_TIMEOUT_MS = Math.max(1000, Number(process.env.FORM_ENRICHMENT_REQUEST_TIMEOUT_MS || 3000));
const TEAM_TIMEOUT_MS = Math.max(1000, Number(process.env.FORM_ENRICHMENT_TEAM_TIMEOUT_MS || 12000));
const RUN_BUDGET_MS = Math.max(10000, Number(process.env.FORM_ENRICHMENT_RUN_BUDGET_MS || 90000));
const SUCCESS_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const PARTIAL_CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const UNAVAILABLE_CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const TARGET_FORM_MATCHES = Math.max(5, Number(process.env.FORM_ENRICHMENT_TARGET_MATCHES || 10));
// Hoe ver terug het dagarchief gelezen mag worden. Vorm vraagt om enkele
// maanden, niet om de volledige historie; dit venster begrenst het geheugen.
const HISTORY_WINDOW_DAYS = Math.max(90, Number(process.env.FORM_ENRICHMENT_HISTORY_DAYS || 400));
const CACHE_FILE = path.join(ROOT, "data", "team-form-cache.json");
const REPORT_FILE = path.join(ROOT, "monitor", "upcoming-team-form-enrichment.json");

function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function variants(name) {
  const value = String(name || "").trim();
  const stripped = value.replace(/\b(fc|cf|afc|sc|fk|as|rcd|ac)\b\.?/gi, " ").replace(/\s+/g, " ").trim();
  return [...new Set([value, stripped].filter(Boolean))];
}

function todayKey() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function addDays(dateKey, offset) {
  const date = new Date(`${dateKey}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function monthWindowStart(dateKey) {
  const parsed = Date.parse(`${dateKey}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return null;
  const shifted = new Date(parsed);
  shifted.setUTCDate(shifted.getUTCDate() - 2);
  return shifted.toISOString().slice(0, 7);
}

function readJson(file, fallback) {
  try {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback;
  } catch {
    return fallback;
  }
}

const cachePayload = readJson(CACHE_FILE, { teams: {} });
const cache = cachePayload?.teams && typeof cachePayload.teams === "object" ? cachePayload.teams : {};
const rejectedSportsPattern = /volleyball|basketball|baseball|ice hockey|handball|rugby|cricket/i;
let rejectedWrongSport = 0;
for (const [key, value] of Object.entries(cache)) {
  if (value?.data?.recentMatches?.some((match) => rejectedSportsPattern.test(String(match?.league || "")))) {
    delete cache[key];
    rejectedWrongSport += 1;
  }
}
const teamTargets = new Map();
function fotmobTeamId(value) {
  const match = String(value || "").match(/(?:^|:)fotmob-(\d+)$/i) || String(value || "").match(/^fotmob-(\d+)$/i);
  return match?.[1] || null;
}
function addTeamTarget(name, id, kickoff) {
  if (!name) return;
  const current = teamTargets.get(String(name)) || { name: String(name), fotmobTeamId: null, kickoff: null };
  current.fotmobTeamId ||= fotmobTeamId(id);
  if (kickoff && (!current.kickoff || Date.parse(kickoff) < Date.parse(current.kickoff))) current.kickoff = kickoff;
  teamTargets.set(String(name), current);
}
for (let offset = 0; offset <= DAYS_AHEAD; offset += 1) {
  const dateKey = addDays(todayKey(), offset);
  const day = readJson(path.join(ROOT, "data", "days", `${dateKey}.json`), null);
  for (const match of day?.matches || []) {
    addTeamTarget(match?.homeTeamName, match?.homeTeamId, match?.kickoff);
    addTeamTarget(match?.awayTeamName, match?.awayTeamId, match?.kickoff);
  }
}
const teamNames = new Set([...teamTargets.keys()]);

const now = Date.now();
const requestState = { count: 0, max: MAX_TEAMS, lastAt: 0, blockedUntil: 0 };
const report = {
  generatedAt: new Date().toISOString(),
  daysAhead: DAYS_AHEAD,
  targetMatchesPerTeam: TARGET_FORM_MATCHES,
  candidates: teamNames.size,
  checked: 0,
  enriched: 0,
  unavailable: 0,
  timedOut: 0,
  skippedFresh: 0,
  runBudgetMs: RUN_BUDGET_MS,
  teamTimeoutMs: TEAM_TIMEOUT_MS,
  budgetExceeded: false,
  rejectedWrongSport,
  localHistoryTeams: 0,
  localHistoryMatches: 0,
  localFriendlyHistoryMatches: 0,
  samples: [],
  failures: [],
};

async function fetchTeamProfile(args) {
  return boundedFormFetch(async (fetchImpl, savePartial) => {
        const fotmob = await fetchFotMobTeamForm({
          teamId: args.fotmobTeamId,
          teamName: args.teamName,
          fetchImpl,
          now: args.now,
        });
        savePartial(fotmob);
        if (Number(fotmob?.recentMatches?.length || 0) >= TARGET_FORM_MATCHES) return fotmob;
        const sportsDb = await fetchTheSportsDbTeamForm({ ...args, fetchImpl, cache: {} });
        if (!fotmob) return sportsDb;
        if (!sportsDb) return fotmob;
        const merged = mergeLocalTeamForm(fotmob, sportsDb.recentMatches, args.teamName, { now: args.now });
        return { ...merged, source: "fotmob-team-fixtures+thesportsdb-recent-results" };
  }, { timeoutMs: Math.min(TEAM_TIMEOUT_MS, Math.max(1, RUN_BUDGET_MS - (Date.now() - now) - 1000)), requestTimeoutMs: REQUEST_TIMEOUT_MS });
}
// Alleen duels van de teams die de komende dagen spelen, uit een begrensd
// venster. Bestand voor bestand lezen voorkomt dat het hele dagarchief
// tegelijk in het geheugen staat.
const targetTeamKeys = new Set([...teamNames].map((name) => canonicalDedupeTeam(name)));
const keepLocalHistoryMatch = (match) =>
  targetTeamKeys.has(canonicalDedupeTeam(match?.homeTeamName)) ||
  targetTeamKeys.has(canonicalDedupeTeam(match?.awayTeamName));
const sinceDate = addDays(todayKey(), -HISTORY_WINDOW_DAYS);
const historicalDays = readDayPayloads(path.join(ROOT, "data", "days"), {
  since: sinceDate,
  keep: keepLocalHistoryMatch,
});
logMemory("dagarchief gelezen");
const newLedgerCollector = () => createSnapshotLedgerDayCollector({ since: sinceDate, keepMatch: keepLocalHistoryMatch });
let activeCollector = newLedgerCollector();
let activeLedgerSource = "none";
const r2Config = getR2Config();
let r2Ledger = {
  configured: Boolean(r2Config.configured),
  available: false,
  months: 0,
  totalMonths: 0,
  totalSnapshots: 0,
  error: null,
};
let localLedger = { available: false, error: null };
if (r2Config.configured) {
  // R2 eerst: alleen de recente maandshards streamen, met record-voor-record
  // filtering op venster en doelteams. De volledige ledger blijft buiten de heap.
  const r2Collector = newLedgerCollector();
  r2Ledger = await streamR2SnapshotLedger({
    config: r2Config,
    sinceMonth: monthWindowStart(sinceDate),
    onRecord: r2Collector.onRecord,
  });
  if (r2Ledger.available) {
    activeCollector = r2Collector;
    activeLedgerSource = "r2";
  }
}
if (activeLedgerSource !== "r2") {
  const localCollector = newLedgerCollector();
  localLedger = await streamLocalSnapshotLedger(ROOT, { onRecord: localCollector.onRecord });
  if (localLedger.available) {
    activeCollector = localCollector;
    activeLedgerSource = "local";
  }
}
const ledgerDays = activeCollector.days();
const historyDays = dayPayloadsFromHistorySummary(readJson(path.join(ROOT, "data", "history-summary.json"), {}), {
  since: sinceDate,
  keepMatch: keepLocalHistoryMatch,
});
const localFormIndex = buildLocalTeamFormIndex([...historicalDays, ...ledgerDays, ...historyDays], { now: Date.now() });
logMemory("lokale vormindex gebouwd");
report.immutableLedgerMatches = ledgerDays.reduce((sum, day) => sum + day.matches.length, 0);
report.immutableHistorySummaryMatches = historyDays.reduce((sum, day) => sum + day.matches.length, 0);
report.r2LedgerAvailable = Boolean(r2Ledger.available);
report.r2LedgerError = r2Ledger.error || null;
report.ledgerSource = activeLedgerSource;

const pendingTeams = [...teamNames]
  .sort((left, right) => {
    const leftCount = Number(cache[normalize(left)]?.data?.recentMatches?.length || 0);
    const rightCount = Number(cache[normalize(right)]?.data?.recentMatches?.length || 0);
    const leftKickoff = Date.parse(teamTargets.get(left)?.kickoff || "") || Number.MAX_SAFE_INTEGER;
    const rightKickoff = Date.parse(teamTargets.get(right)?.kickoff || "") || Number.MAX_SAFE_INTEGER;
    return leftKickoff - rightKickoff || leftCount - rightCount || left.localeCompare(right);
  })
  .filter((teamName) => {
    const existing = cache[normalize(teamName)];
    if (shouldRefreshTeamFormCache({
      entry: existing,
      now,
      targetMatches: TARGET_FORM_MATCHES,
      successTtlMs: SUCCESS_CACHE_TTL_MS,
      partialTtlMs: PARTIAL_CACHE_TTL_MS,
      unavailableTtlMs: UNAVAILABLE_CACHE_TTL_MS,
      hasFotmobTarget: Boolean(teamTargets.get(teamName)?.fotmobTeamId),
    })) return true;
    report.skippedFresh += 1;
    return false;
  })
  .slice(0, MAX_TEAMS);

for (const teamName of pendingTeams) {
  if (Date.now() - now >= RUN_BUDGET_MS - 1000) {
    report.budgetExceeded = true;
    break;
  }
  const key = normalize(teamName);
  const existing = cache[key];
  report.checked += 1;
  const profile = await fetchTeamProfile({
    teamName,
    fotmobTeamId: teamTargets.get(teamName)?.fotmobTeamId,
    cache,
    nameVariants: variants,
    now,
    requestState,
    maxSearchVariants: 1,
    minRecentMatches: TARGET_FORM_MATCHES,
    partialTtlMs: PARTIAL_CACHE_TTL_MS,
  });
  const failedRequests = profile.requests.filter((request) => request.status !== "ok");
  if (profile.timedOut || failedRequests.length || !profile.recentMatches?.length) {
    report.failures.push({ team: teamName, reason: profile.timedOut ? "team_timeout" : failedRequests[0]?.status || "not_found", requests: profile.requests, retainedMatches: existing?.data?.recentMatches?.length || 0 });
  }
  if (profile.timedOut || failedRequests.some((request) => request.status === "timeout")) report.timedOut += 1;
  if (profile?.recentMatches?.length) {
    report.enriched += 1;
    report.samples.push({ team: teamName, matches: profile.recentMatches.length, providerTeam: profile.providerTeamName });
    cache[key] = {
      updatedAt: new Date().toISOString(),
      providerCheckedAt: new Date().toISOString(),
      data: mergeLocalTeamForm(profile, existing?.data?.recentMatches || [], teamName, { now }),
    };
  } else {
    report.unavailable += 1;
    cache[key] = {
      ...existing,
      updatedAt: new Date().toISOString(),
      providerCheckedAt: new Date().toISOString(),
      unavailable: true,
      reason: profile?.timedOut ? "team_timeout" : "not_found",
    };
  }
}

for (const teamName of teamNames) {
  const key = normalize(teamName);
  const localMatches = localFormIndex.get(canonicalDedupeTeam(teamName)) || [];
  if (!localMatches.length) continue;
  const current = cache[key] || {};
  const data = mergeLocalTeamForm(current.data || null, localMatches, teamName, { now });
  cache[key] = { ...current, updatedAt: new Date(now).toISOString(), data };
  report.localHistoryTeams += 1;
  report.localHistoryMatches += localMatches.length;
  report.localFriendlyHistoryMatches += localMatches.filter((match) => match.friendly).length;
}

report.durationMs = Date.now() - now;
report.deferredTeams = pendingTeams.length - report.checked;
fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
fs.writeFileSync(CACHE_FILE, `${JSON.stringify({ schemaVersion: "team-form-cache-v1", generatedAt: report.generatedAt, teams: cache })}\n`);
fs.mkdirSync(path.dirname(REPORT_FILE), { recursive: true });
fs.writeFileSync(REPORT_FILE, `${JSON.stringify(report, null, 2)}\n`);
logPeakMemory("teamvormverrijking");
console.log(JSON.stringify(report, null, 2));
