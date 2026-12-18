import { fetchStandingsApiSnapshot } from "./_dataSource.js";
import { createLogger, getErrorDetails } from "../shared/logger.js";
import { setCorsHeaders } from "../shared/cors.js";
import { ACTIVE_COMPETITIONS } from "../shared/competitionVisibility.js";

const logger = createLogger("api.standings");
const activeCompetitionSet = new Set(ACTIVE_COMPETITIONS);

export default async function handler(req: any, res: any) {
  const started = Date.now();
  setCorsHeaders(req, res);
  // Een compact, voorberekend standenbestand uit R2/GitHub. Geen SQL, geen
  // dagbestanden en geen wisselende cache-buster: de CDN-cache blijft werken.
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");

  try {
    const response = await fetchStandingsApiSnapshot();
    const snapshot = response.data || {};
    const coverage = Array.isArray(snapshot.databaseCoverageByCompetition)
      ? snapshot.databaseCoverageByCompetition.filter((item: any) => !item?.label || activeCompetitionSet.has(item.label))
      : [];
    return res.status(200).json({
      ok: true,
      standings: snapshot.standings || {},
      competitionCatalog: snapshot.competitionCatalog || {},
      knockoutOverview: snapshot.knockoutOverview || {},
      knockoutBrackets: snapshot.knockoutBrackets || {},
      cupSheets: snapshot.cupSheets || {},
      databaseSeasonOverview: snapshot.databaseSeasonOverview || { databaseConfigured: false, zeroStandings: [], transitions: [] },
      databaseCoverageByCompetition: coverage,
      lastRun: snapshot.lastRun || null,
      workerVersion: snapshot.workerVersion || "unknown",
      reviewCount: Number(snapshot.reviewCount || 0),
      teamLearningCount: Number(snapshot.teamLearningCount || 0),
      generatedAt: snapshot.generatedAt || null,
      sourceBranch: response.branch || snapshot.sourceBranch || "standings-api-snapshot",
      durationMs: Date.now() - started,
    });
  } catch (err: any) {
    logger.error("standings_failed", { durationMs: Date.now() - started, error: getErrorDetails(err) });
    return res.status(503).json({
      ok: false,
      standings: {},
      competitionCatalog: {},
      knockoutOverview: {},
      knockoutBrackets: {},
      cupSheets: {},
      databaseSeasonOverview: { databaseConfigured: false, zeroStandings: [], transitions: [] },
      databaseCoverageByCompetition: [],
      lastRun: null,
      workerVersion: "unknown",
      reviewCount: 0,
      teamLearningCount: 0,
      error: err?.message || "Unknown error",
      durationMs: Date.now() - started,
    });
  }
}
