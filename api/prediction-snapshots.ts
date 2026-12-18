import { createLogger, getErrorDetails } from "../shared/logger.js";
import { setCorsHeaders } from "../shared/cors.js";
import { readLocalSnapshotLedger, readR2SnapshotApiLedger } from "../shared/predictionSnapshotLedger.js";

const logger = createLogger("api.prediction-snapshots");

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 50;
const MAX_DETAIL_LIMIT = 10;

export function compactSnapshot(snapshot: any, includeDetails = false) {
  if (!snapshot) return null;
  const compact: any = {
    predictionId: snapshot.predictionId,
    matchId: snapshot.matchId,
    generatedAt: snapshot.generatedAt,
    cutoffAt: snapshot.cutoffAt,
    kickoff: snapshot.kickoff,
    status: snapshot.status,
    schemaVersion: snapshot.schemaVersion,
    featureSchemaVersion: snapshot.featureSchemaVersion,
    modelVersion: snapshot.modelVersion,
    algorithmVersion: snapshot.algorithmVersion,
    workerVersion: snapshot.workerVersion,
    date: snapshot.date,
    league: snapshot.league,
    season: snapshot.season,
    homeTeam: snapshot.homeTeam,
    awayTeam: snapshot.awayTeam,
    homeTeamId: snapshot.homeTeamId || null,
    awayTeamId: snapshot.awayTeamId || null,
    teamIdentity: snapshot.teamIdentity || snapshot.inputSnapshot?.teamIdentity || null,
    inputSnapshotHash: snapshot.inputSnapshotHash,
    features: snapshot.features || null,
    probabilities: snapshot.probabilities || null,
    confidence: snapshot.confidence ?? null,
    confidenceRaw: snapshot.confidenceRaw ?? null,
    expectedScore: snapshot.expectedScore || null,
    oddsAtPrediction: snapshot.oddsAtPrediction || null,
    oddsStatus: snapshot.oddsStatus || null,
    oddsMissingReason: snapshot.oddsMissingReason || null,
    oddsProviderStatus: snapshot.oddsProviderStatus || null,
    oddsProviderDiagnostics: snapshot.oddsProviderDiagnostics || null,
    roiStatus: snapshot.roiStatus || null,
    clvStatus: snapshot.clvStatus || null,
    sourceAsOf: snapshot.sourceAsOf || snapshot.inputSnapshot?.sourceAsOf || null,
    lineupStatus: snapshot.lineupStatus || snapshot.inputSnapshot?.lineupStatus || null,
    refereeStatus: snapshot.refereeStatus || snapshot.inputSnapshot?.refereeStatus || null,
    featureSourceMetadata: snapshot.featureSourceMetadata || snapshot.inputSnapshot?.featureSourceMetadata || null,
    leakageGuard: snapshot.leakageGuard || null,
    dataCompleteness: snapshot.dataCompleteness || null,
    missingData: snapshot.missingData || [],
  };
  if (includeDetails) {
    compact.inputSnapshot = snapshot.inputSnapshot || null;
    compact.calibration = snapshot.calibration || null;
    compact.explanation = snapshot.explanation || null;
  }
  return compact;
}

function snapshotTime(snapshot: any) {
  const value = Date.parse(String(snapshot?.generatedAt || snapshot?.cutoffAt || ""));
  return Number.isFinite(value) ? value : 0;
}

export function selectBoundedSnapshots(
  snapshots: Record<string, any>,
  options: { predictionId?: string | null; matchId?: string | null; before?: string | null; offset?: number; limit?: number } = {}
) {
  const limit = Math.min(Math.max(Number(options.limit || DEFAULT_LIMIT), 1), MAX_LIMIT);
  const offset = Math.min(Math.max(Number(options.offset || 0), 0), 5000);
  const beforeMs = options.before ? Date.parse(options.before) : Number.NaN;
  let candidates: any[];
  if (options.predictionId) {
    const snapshot = snapshots?.[options.predictionId];
    candidates = snapshot ? [snapshot] : [];
  } else {
    candidates = Object.values(snapshots || {}).filter((snapshot: any) =>
      (!options.matchId || String(snapshot?.matchId || "") === options.matchId)
      && (!Number.isFinite(beforeMs) || snapshotTime(snapshot) < beforeMs)
    );
  }
  candidates.sort((left, right) => snapshotTime(right) - snapshotTime(left));
  return candidates.slice(offset, offset + limit);
}

function memoryUsageMb() {
  const usage = process.memoryUsage();
  return {
    rss: Number((usage.rss / 1024 / 1024).toFixed(1)),
    heapUsed: Number((usage.heapUsed / 1024 / 1024).toFixed(1)),
  };
}

function buildSnapshotSummary(
  snapshots: Record<string, any>,
  evaluations: Record<string, any> = {},
  reviews: Record<string, any> = {}
) {
  const items = Object.values(snapshots || {});
  const evaluatedPredictionIds = new Set(Object.keys(evaluations || {}));
  const evaluatedMatchIds = new Set([
    ...Object.keys(reviews || {}),
    ...Object.values(evaluations || {}).map((evaluation: any) => String(evaluation?.matchId || "")).filter(Boolean),
  ]);
  const byModel = new Map<string, number>();
  const byLeague = new Map<string, number>();
  let featureBytes = 0;
  let withOdds = 0;
  let withSnapshotHash = 0;
  let evaluated = 0;
  for (const snapshot of items) {
    const model = String(snapshot?.modelVersion || snapshot?.workerVersion || "onbekend");
    const league = String(snapshot?.league || "Onbekend");
    byModel.set(model, (byModel.get(model) || 0) + 1);
    byLeague.set(league, (byLeague.get(league) || 0) + 1);
    if (snapshot?.inputSnapshotHash) withSnapshotHash += 1;
    if (
      evaluatedPredictionIds.has(String(snapshot?.predictionId || "")) ||
      evaluatedMatchIds.has(String(snapshot?.matchId || ""))
    ) evaluated += 1;
    if (snapshot?.oddsAtPrediction || snapshot?.oddsStatus === "available" || snapshot?.oddsStatus === "partial") withOdds += 1;
    featureBytes += Buffer.byteLength(JSON.stringify(snapshot?.features || {}), "utf8");
  }
  return {
    total: items.length,
    evaluated,
    pending: Math.max(0, items.length - evaluated),
    withSnapshotHash,
    withOdds,
    estimatedFeatureBytes: featureBytes,
    latestGeneratedAt: items
      .map((snapshot: any) => snapshot?.generatedAt)
      .filter(Boolean)
      .sort()
      .at(-1) || null,
    byModel: [...byModel.entries()].map(([model, count]) => ({ model, count })).sort((a, b) => b.count - a.count).slice(0, 8),
    byLeague: [...byLeague.entries()].map(([league, count]) => ({ league, count })).sort((a, b) => b.count - a.count).slice(0, 12),
  };
}

export default async function handler(req: any, res: any) {
  const started = Date.now();
  setCorsHeaders(req, res);
  res.setHeader("Cache-Control", "s-maxage=120, stale-while-revalidate=60");

  try {
    const predictionId = typeof req.query?.predictionId === "string" ? req.query.predictionId : null;
    const matchId = typeof req.query?.matchId === "string" ? req.query.matchId : null;
    const summaryOnly = req.query?.summary === "1" || req.query?.summary === "true";
    const includeDetails = req.query?.details === "1" || req.query?.details === "true";
    const maximum = includeDetails ? MAX_DETAIL_LIMIT : MAX_LIMIT;
    const limit = Math.min(Math.max(Number(req.query?.limit || DEFAULT_LIMIT), 1), maximum);
    const offset = Math.min(Math.max(Number(req.query?.offset || 0), 0), 5000);
    const before = typeof req.query?.before === "string" && Number.isFinite(Date.parse(req.query.before))
      ? new Date(req.query.before).toISOString()
      : null;
    // The full immutable ledger is reserved for offline training/evaluation. A
    // request only reads the compact API index to avoid deserializing years of
    // feature payloads inside a Vercel function.
    const r2Ledger = await readR2SnapshotApiLedger();
    const recoveryLedger = r2Ledger.available ? null : readLocalSnapshotLedger();
    const durableLedger = r2Ledger.available ? r2Ledger : recoveryLedger;
    if (!durableLedger?.available) throw new Error("Geen begrensde snapshotbron beschikbaar");
    if (!durableLedger?.available) throw new Error("Geen begrensde snapshotbron beschikbaar");
    const snapshots = durableLedger.ledger.predictionSnapshots || {};
    const snapshotBranch = r2Ledger.available ? "r2-bounded-api-ledger" : "bundled-recovery-ledger";

    if (summaryOnly) {
      const summary = buildSnapshotSummary(
        snapshots,
        durableLedger.ledger.evaluations || {},
        durableLedger.ledger.postMatchReviews || {}
      );
      const memoryMb = memoryUsageMb();
      return res.status(200).json({
        ok: true,
        summary,
        sourceBranch: snapshotBranch,
        workerVersion: "snapshot-ledger",
        memoryMb,
        durationMs: Date.now() - started,
      });
    }

    const selected = selectBoundedSnapshots(snapshots, { predictionId, matchId, before, offset, limit });
    const items = selected.map((snapshot: any) => compactSnapshot(snapshot, includeDetails)).filter(Boolean);
    const memoryMb = memoryUsageMb();
    logger.info("prediction_snapshots_served", { source: snapshotBranch, count: items.length, limit, memoryMb });

    return res.status(200).json({
      ok: true,
      items,
      total: items.length,
      limit,
      offset,
      nextBefore: items.length === limit ? items.at(-1)?.generatedAt || null : null,
      sourceBranch: snapshotBranch,
      workerVersion: items[0]?.modelVersion || "snapshot-ledger",
      memoryMb,
      durationMs: Date.now() - started,
    });
  } catch (err: any) {
    logger.error("prediction_snapshots_failed", { durationMs: Date.now() - started, error: getErrorDetails(err) });
    return res.status(503).json({
      ok: false,
      items: [],
      total: 0,
      error: err?.message || "Unknown error",
      durationMs: Date.now() - started,
    });
  }
}
