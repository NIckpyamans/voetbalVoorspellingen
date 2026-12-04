import { getSportmonksApiKey } from "./provider-env.js";
import { normalizeSportmonksTeam } from "./sportmonks-fixture-resolver.js";

// De between-feed van Sportmonks is wereldwijd en wordt gepagineerd (100 per
// pagina). De oude resolver las alleen pagina 1, waardoor op drukke speeldagen
// hele competities (Eerste Divisie: Helmond Sport-Jong Utrecht, MVV-Dordrecht,
// RKC-Jong AZ, TOP Oss-Almere City, Vitesse-VVV) buiten beeld bleven en nooit
// een Sportmonks-fixture-ID kregen. Deze module leest alle pagina's en koppelt
// op datum plus clubalias.
const DEFAULT_TIMEOUT_MS = Math.max(1000, Number(process.env.SPORTMONKS_FETCH_TIMEOUT_MS || 12000));
const PER_PAGE = 100;
const MAX_PAGES = Math.max(1, Number(process.env.SPORTMONKS_FIXTURE_MAX_PAGES || 12));
const MIN_CONFIDENCE = 0.82;

const fetchCache = new Map();

// Aliaslijst voor clubs waar ESPN/FotMob en Sportmonks anders schrijven.
// Sleutels zijn de uitvoer van normalizeSportmonksTeam().
const TEAM_ALIASES = Object.freeze({
  "jong utrecht": "jong utrecht",
  "jong fc utrecht": "jong utrecht",
  "fc utrecht jong": "jong utrecht",
  "utrecht ii": "jong utrecht",
  "jong az": "jong az",
  "jong az alkmaar": "jong az",
  "az alkmaar jong": "jong az",
  "az ii": "jong az",
  "mvv": "mvv maastricht",
  "mvv maastricht": "mvv maastricht",
  "rkc": "rkc waalwijk",
  "rkc waalwijk": "rkc waalwijk",
  "vvv": "vvv venlo",
  "vvv venlo": "vvv venlo",
  "top oss": "top oss",
  "fc oss": "top oss",
  "oss": "top oss",
  "dordrecht": "dordrecht",
  "fc dordrecht": "dordrecht",
  "almere city": "almere city",
  "almere city fc": "almere city",
  "vitesse": "vitesse",
  "vitesse arnhem": "vitesse",
  "helmond sport": "helmond sport",
});

export function canonicalTeamName(value) {
  const normalized = normalizeSportmonksTeam(value);
  return TEAM_ALIASES[normalized] || normalized;
}

export function fixtureTeamSimilarity(left, right) {
  const a = canonicalTeamName(left);
  const b = canonicalTeamName(right);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length >= 5 && b.includes(a)) return 0.94;
  if (b.length >= 5 && a.includes(b)) return 0.94;
  const aTokens = new Set(a.split(" ").filter(Boolean));
  const bTokens = new Set(b.split(" ").filter(Boolean));
  const intersection = [...aTokens].filter((token) => bTokens.has(token)).length;
  const union = new Set([...aTokens, ...bTokens]).size || 1;
  const containment = intersection / Math.min(aTokens.size || 1, bTokens.size || 1);
  return Math.max(intersection / union, containment >= 0.8 ? 0.9 : containment * 0.88);
}

function dateKey(value) {
  if (!value) return "";
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString().slice(0, 10);
  const raw = String(value || "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : "";
}

function addDays(key, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key || ""))) return "";
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function asArray(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function publicSourceUrl(value) {
  try {
    const url = new URL(value);
    url.search = "";
    return url.toString();
  } catch {
    return null;
  }
}

function participants(fixture) {
  const rows = asArray(fixture?.participants || fixture?.participant || fixture?.teams);
  const home =
    rows.find((item) => item?.meta?.location === "home") ||
    rows.find((item) => item?.location === "home") ||
    fixture?.localteam ||
    fixture?.home_team;
  const away =
    rows.find((item) => item?.meta?.location === "away") ||
    rows.find((item) => item?.location === "away") ||
    fixture?.visitorteam ||
    fixture?.away_team;
  const names = String(fixture?.name || "").split(/\s+vs\s+/i);
  return {
    home: home?.name || home?.team_name || names[0] || null,
    away: away?.name || away?.team_name || names[1] || null,
  };
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "voetbalvoorspellingen-sportmonks-fixture-feed/1.0" },
    });
    const payload = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, payload };
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchSportmonksFixturesBetween(startDate, endDate) {
  const key = getSportmonksApiKey();
  if (!key) return { ok: false, status: "missing_key", fixtures: [], pages: 0, url: null };
  const cacheKey = `${startDate}|${endDate}`;
  if (fetchCache.has(cacheKey)) return fetchCache.get(cacheKey);
  const fixtures = [];
  let pages = 0;
  let ok = true;
  let status = 200;
  let sourceUrl = null;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const url = `https://api.sportmonks.com/v3/football/fixtures/between/${encodeURIComponent(startDate)}/${encodeURIComponent(endDate)}?api_token=${encodeURIComponent(key)}&include=participants;league;season&per_page=${PER_PAGE}&page=${page}`;
    const result = await fetchJson(url);
    sourceUrl ||= publicSourceUrl(url);
    pages = page;
    if (!result.ok) {
      ok = false;
      status = result.status;
      break;
    }
    const pageFixtures = Array.isArray(result.payload?.data) ? result.payload.data : [];
    fixtures.push(...pageFixtures);
    const pagination = result.payload?.pagination || {};
    const hasMore = typeof pagination.has_more === "boolean" ? pagination.has_more : pageFixtures.length >= PER_PAGE;
    if (!hasMore || !pageFixtures.length) break;
  }
  const value = { ok, status, fixtures, pages, url: sourceUrl };
  fetchCache.set(cacheKey, value);
  return value;
}

export async function findSportmonksFixtureComplete(match) {
  const kickoffDate = dateKey(match?.kickoff || match?.kickoff_at || match?.date_key);
  if (!kickoffDate || !match?.homeTeam || !match?.awayTeam) return null;
  const feed = await fetchSportmonksFixturesBetween(addDays(kickoffDate, -1), addDays(kickoffDate, 1));
  if (!feed.ok) return { status: "provider_error", statusCode: feed.status, sourceUrl: feed.url };
  let best = null;
  for (const fixture of feed.fixtures) {
    const fixtureDate = dateKey(fixture?.starting_at);
    if (fixtureDate && Math.abs(Date.parse(`${fixtureDate}T00:00:00Z`) - Date.parse(`${kickoffDate}T00:00:00Z`)) > 86400000) continue;
    const teams = participants(fixture);
    const direct = Math.min(
      fixtureTeamSimilarity(match.homeTeam, teams.home),
      fixtureTeamSimilarity(match.awayTeam, teams.away)
    );
    const reversed = Math.min(
      fixtureTeamSimilarity(match.homeTeam, teams.away),
      fixtureTeamSimilarity(match.awayTeam, teams.home)
    );
    const score = Math.max(direct, reversed);
    if (score < MIN_CONFIDENCE) continue;
    const sameDay = fixtureDate === kickoffDate ? 1 : 0;
    const rank = score * 10 + sameDay;
    if (!best || rank > best.rank) {
      best = {
        rank,
        status: "matched",
        fixtureId: String(fixture.id),
        confidence: score,
        reversed: reversed > direct,
        homeName: teams.home,
        awayName: teams.away,
        startingAt: fixture.starting_at || null,
        hasOdds: Boolean(fixture.has_odds || fixture.has_premium_odds),
        sportmonksLeagueId: fixture?.league_id || fixture?.league?.id || null,
        sportmonksLeagueName: fixture?.league?.name || null,
        sportmonksSeasonId: fixture?.season_id || fixture?.season?.id || null,
        sportmonksSeasonName: fixture?.season?.name || fixture?.season?.display_name || null,
        raw: fixture,
        sourceUrl: feed.url,
      };
    }
  }
  if (!best) {
    return { status: "not_found", checkedFixtures: feed.fixtures.length, pages: feed.pages, sourceUrl: feed.url };
  }
  const { rank, ...resolved } = best;
  return resolved;
}
