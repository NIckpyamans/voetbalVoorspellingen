import { buildCupSheetsFromMatches } from "./cupSheets.js";
import { mergeCatalogStandings } from "./standingsCatalog.js";
import { ACTIVE_COMPETITIONS } from "./competitionVisibility.js";

const activeCompetitionSet = new Set(ACTIVE_COMPETITIONS);

// Eén compact, voorberekend standenbestand voor de publieke GET-route.
// De API leest alleen dit bestand uit R2 of GitHub en doet nooit SQL.
export function buildStandingsApiSnapshot({ catalog, standingsStore = {}, meta = {}, matches = [], previous = null, generatedAt = new Date().toISOString() }) {
  const existingStandings = { ...(standingsStore?.standings || {}) };
  const standings = mergeCatalogStandings(existingStandings, catalog || {}, Array.isArray(matches) ? matches : []);
  const cupSheets = buildCupSheetsFromMatches({ matches: Array.isArray(matches) ? matches : [] });
  const previousCoverage = Array.isArray(previous?.databaseCoverageByCompetition)
    ? previous.databaseCoverageByCompetition.filter((item) => !item?.label || activeCompetitionSet.has(item.label))
    : [];
  const previousOverview = previous?.databaseSeasonOverview && typeof previous.databaseSeasonOverview === "object"
    ? previous.databaseSeasonOverview
    : { databaseConfigured: false, zeroStandings: [], transitions: [] };
  return {
    ok: true,
    generatedAt,
    standings,
    competitionCatalog: {
      season: catalog?.season || null,
      generatedAt: catalog?.generatedAt || null,
      competitions: Array.isArray(catalog?.competitions) ? catalog.competitions.length : 0,
    },
    knockoutOverview: standingsStore?.knockoutOverview || {},
    knockoutBrackets: standingsStore?.knockoutBrackets || {},
    cupSheets,
    databaseSeasonOverview: previousOverview,
    databaseCoverageByCompetition: previousCoverage,
    lastRun: standingsStore?.lastRun || meta?.lastRun || null,
    workerVersion: standingsStore?.workerVersion || meta?.workerVersion || "unknown",
    reviewCount: Object.keys(standingsStore?.postMatchReviews || {}).length,
    teamLearningCount: Object.keys(standingsStore?.teamLearning || {}).length,
    sourceBranch: "standings-api-snapshot",
  };
}
