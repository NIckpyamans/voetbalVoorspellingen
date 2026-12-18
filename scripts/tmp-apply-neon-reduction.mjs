#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function readText(file) {
  const full = path.join(ROOT, file);
  const raw = fs.readFileSync(full, "utf8");
  const crlf = raw.includes("\r\n");
  return { full, crlf, text: raw.replace(/\r\n/g, "\n") };
}

function writeText(state) {
  const output = state.crlf ? state.text.replace(/\n/g, "\r\n") : state.text;
  fs.writeFileSync(state.full, output);
}

function replaceOnce(file, oldValue, newValue) {
  const state = readText(file);
  const oldText = oldValue.replace(/\r\n/g, "\n");
  const index = state.text.indexOf(oldText);
  if (index < 0) throw new Error(`[patch] exact text not found in ${file}: ${oldText.slice(0, 120)}`);
  if (state.text.indexOf(oldText, index + oldText.length) >= 0) throw new Error(`[patch] text occurs multiple times in ${file}: ${oldText.slice(0, 120)}`);
  state.text = state.text.slice(0, index) + newValue.replace(/\r\n/g, "\n") + state.text.slice(index + oldText.length);
  writeText(state);
}

function replaceAll(file, oldValue, newValue) {
  const state = readText(file);
  const oldText = oldValue.replace(/\r\n/g, "\n");
  if (!state.text.includes(oldText)) throw new Error(`[patch] text not found in ${file}: ${oldText.slice(0, 120)}`);
  state.text = state.text.split(oldText).join(newValue.replace(/\r\n/g, "\n"));
  writeText(state);
}

function cutBetween(file, startMarker, endMarker, replacement = "") {
  const state = readText(file);
  const start = state.text.indexOf(startMarker);
  if (start < 0) throw new Error(`[patch] start marker not found in ${file}: ${startMarker.slice(0, 100)}`);
  const end = state.text.indexOf(endMarker, start + startMarker.length);
  if (end < 0) throw new Error(`[patch] end marker not found in ${file}: ${endMarker.slice(0, 100)}`);
  state.text = state.text.slice(0, start) + replacement + state.text.slice(end);
  writeText(state);
}

// ---------- api/Matches.ts ----------
replaceOnce("api/Matches.ts",
  'import { buildMatchSourceCoverage, databaseConfigured, readDatabaseCounts, readDatabaseDay } from "../shared/database.js";',
  'import { buildMatchSourceCoverage } from "../shared/database.js";');
cutBetween("api/Matches.ts", "async function buildDatabaseIntegration(dataContext: any) {", "function attachReview(match: any, reviewsOrStore: any) {", `async function buildDatabaseIntegration(dataContext: any) {
  const sourceLineageBackfill = readSourceLineageBackfill();
  const sections = dataContext?.defaultDashboardSections || [];
  return {
    sourceOfTruth: "json-cache",
    databaseConfigured: false,
    counts: null,
    schemaApplyCommand: "npm run db:schema:apply",
    sourceLineageBackfill,
    dashboardContracts: sections,
    databaseBackedSections: [],
    jsonFallbackSections: sections,
    nextAction: "Publieke leesroutes gebruiken R2/GitHub; SQL loopt alleen in achtergrondtaken en beveiligde POST-acties.",
  };
}

`);
replaceOnce("api/Matches.ts", `          // Splitdag eerst (R2/GitHub, gratis egress); Neon alleen voor dagen
          // die echt ontbreken, zodat een kalenderverzoek het egressbudget
          // niet opbrandt.
          try {
            const day = await readSplitDay(dateStr);
            return {
              date: dateStr,
              matches: day.matches.map((match: any) => attachReviewAndNormalize(match, day.reviews)),
              branch: day.branch || "split-data",
              error: null,
            };
          } catch (splitError: any) {
            const dbDay = databaseConfigured() ? await readDatabaseDay(dateStr).catch(() => null) : null;
            if (dbDay?.matches?.length) {
              return { date: dateStr, matches: dbDay.matches.map((match: any) => attachReviewAndNormalize(match, {})), branch: "postgres", error: null };
            }
            return { date: dateStr, matches: [], branch: null, error: splitError?.message || String(splitError) };
          }`, `          // Alleen R2/GitHub; bij ontbreken een lege dag of fout, nooit Neon.
          try {
            const day = await readSplitDay(dateStr);
            return {
              date: dateStr,
              matches: day.matches.map((match: any) => attachReviewAndNormalize(match, day.reviews)),
              branch: day.branch || "split-data",
              error: null,
            };
          } catch (splitError: any) {
            return { date: dateStr, matches: [], branch: null, error: splitError?.message || String(splitError) };
          }`);
replaceOnce("api/Matches.ts", `      // Splitdag eerst (R2/GitHub); Neon pas als de dag niet op te halen is.
      try {
        const day = await readSplitDay(targetDate);
        baseMatches = day.matches.map((match: any) => attachReviewAndNormalize(match, day.reviews));
        lastRun = day.lastRun || lastRun;
        workerVersion = day.workerVersion || workerVersion;
        sourceBranch = day.branch || sourceBranch;
      } catch (splitError) {
        const dbDay = !detailRequest && databaseConfigured() ? await readDatabaseDay(targetDate).catch(() => null) : null;
        if (dbDay?.matches?.length) {
          baseMatches = dbDay.matches.map((match: any) => attachReviewAndNormalize(match, {}));
          sourceBranch = "postgres";
        } else {
          throw splitError;
        }
      }`, `      // Splitdag uit R2/GitHub; nooit automatisch naar Neon vallen.
      try {
        const day = await readSplitDay(targetDate);
        baseMatches = day.matches.map((match: any) => attachReviewAndNormalize(match, day.reviews));
        lastRun = day.lastRun || lastRun;
        workerVersion = day.workerVersion || workerVersion;
        sourceBranch = day.branch || sourceBranch;
      } catch (splitError) {
        throw splitError;
      }`);

// ---------- api/predict.ts ----------
replaceOnce("api/predict.ts",
  'import { databaseConfigured, readDatabaseDay } from "../shared/database.js";\n',
  '');
replaceOnce("api/predict.ts", `      // Splitdag eerst: die komt uit R2/GitHub en kost geen Neon-egress. Neon
      // is de dure bron (5 GB/maand) en wordt pas gebruikt als de dag echt
      // niet op te halen is.
      try {
        const [dayResponse, metaResponse] = await Promise.all([
          fetchDayData(date),
          fetchMetaData().catch(() => ({ data: {}, branch: "split-data" })),
        ]);
        const day = dayResponse.data || {};
        const meta = metaResponse.data || {};
        predictions = Array.isArray(day.predictions) ? day.predictions : [];
        matches = Array.isArray(day.matches) ? day.matches : [];
        reviews = day.reviews || {};
        branch = dayResponse.branch || branch;
        lastRun = day.lastRun || meta.lastRun || null;
        reviewCount = Number(meta.reviewCount || Object.keys(reviews).length || 0);
      } catch (splitError) {
        const dbDay = databaseConfigured() ? await readDatabaseDay(date).catch(() => null) : null;
        if (dbDay?.matches?.length || dbDay?.predictions?.length) {
          predictions = dbDay.predictions || [];
          matches = dbDay.matches || [];
          branch = "postgres";
        } else {
          throw splitError;
        }
      }`, `      // Splitdag uit R2/GitHub; geen automatische Neon-fallback.
      try {
        const [dayResponse, metaResponse] = await Promise.all([
          fetchDayData(date),
          fetchMetaData().catch(() => ({ data: {}, branch: "split-data" })),
        ]);
        const day = dayResponse.data || {};
        const meta = metaResponse.data || {};
        predictions = Array.isArray(day.predictions) ? day.predictions : [];
        matches = Array.isArray(day.matches) ? day.matches : [];
        reviews = day.reviews || {};
        branch = dayResponse.branch || branch;
        lastRun = day.lastRun || meta.lastRun || null;
        reviewCount = Number(meta.reviewCount || Object.keys(reviews).length || 0);
      } catch (splitError) {
        throw splitError;
      }`);

// ---------- api/history.ts ----------
replaceOnce("api/history.ts",
  'import { databaseConfigured, getSql, readDatabaseHistoryItems } from "../shared/database.js";\n',
  '');
cutBetween("api/history.ts", "async function readDatabaseHistoryFallback(limit = 1500) {", "function pct(value: number, total: number) {");
cutBetween("api/history.ts", "async function buildOddsDiagnostics(store: any, allowDatabase = false) {", "export default async function handler(req: any, res: any) {", `function buildOddsDiagnostics(store: any) {
  const snapshots = Object.values(store?.predictionSnapshots || {}) as any[];
  const withOdds = snapshots.filter((snapshot) => snapshot?.oddsAtPrediction || snapshot?.oddsStatus === "available" || snapshot?.oddsStatus === "partial").length;
  return {
    predictionSnapshots: snapshots.length,
    predictionOdds: withOdds,
    missingPredictionOdds: Math.max(0, snapshots.length - withOdds),
    predictionOddsCoveragePct: snapshots.length ? Number(((withOdds / snapshots.length) * 100).toFixed(1)) : 0,
    prematchOdds: null,
    closingOdds: null,
    nextAction: "Gebruik de R2-snapshotledger voor oddsdiagnostiek; de publieke history-route leest geen Neon.",
  };
}

`);
replaceOnce("api/history.ts", `    const requestedLimit = Math.min(Math.max(Number(req.query?.limit || 100), 1), 250);
    const offset = Math.min(Math.max(Number(req.query?.offset || 0), 0), 5000);
    const databaseFetchLimit = Math.min(requestedLimit + offset, 1500);
    const useDatabase = req.query?.source === "postgres" || req.query?.fresh === "1" || req.query?.fresh === "true";
    const databaseDiagnostics: any = {
      configured: databaseConfigured(),
      queried: useDatabase,
      primaryCount: 0,
      fallbackCount: 0,
      primaryError: null,
      fallbackError: null,
    };
    let databaseRawItems: any[] = [];
    if (useDatabase && databaseDiagnostics.configured) {
      try {
        databaseRawItems = (await readDatabaseHistoryItems({ limit: databaseFetchLimit })) || [];
        databaseDiagnostics.primaryCount = databaseRawItems.length;
      } catch (err: any) {
        databaseDiagnostics.primaryError = err?.message || String(err);
      }
      if (databaseRawItems.length === 0) {
        try {
          databaseRawItems = await readDatabaseHistoryFallback(databaseFetchLimit);
          databaseDiagnostics.fallbackCount = databaseRawItems.length;
        } catch (err: any) {
          databaseDiagnostics.fallbackError = err?.message || String(err);
        }
      }
    }
    const databaseItems = databaseRawItems.map((review: any) => mapServerReview(review));
    const mergedItems = mergeHistoryItems(databaseItems, serverItems);`, `    const requestedLimit = Math.min(Math.max(Number(req.query?.limit || 100), 1), 250);
    const offset = Math.min(Math.max(Number(req.query?.offset || 0), 0), 5000);
    const databaseDiagnostics: any = {
      configured: false,
      queried: false,
      primaryCount: 0,
      fallbackCount: 0,
      primaryError: null,
      fallbackError: null,
    };
    const databaseItems: any[] = [];
    const mergedItems = mergeHistoryItems([], serverItems);`);
replaceOnce("api/history.ts", 'const oddsDiagnostics = await buildOddsDiagnostics(store, useDatabase);', 'const oddsDiagnostics = buildOddsDiagnostics(store);');
replaceAll("api/history.ts", 'sourceBranch: databaseItems.length ? `postgres+${branch}` : branch,', 'sourceBranch: branch,');

// ---------- api/prediction-snapshots.ts ----------
replaceOnce("api/prediction-snapshots.ts",
  'import { databaseConfigured, getSql } from "../shared/database.js";\n',
  '');
cutBetween("api/prediction-snapshots.ts", "function mapDatabaseSnapshot(row: any) {", "function buildSnapshotSummary(");
cutBetween("api/prediction-snapshots.ts", '    const preferDatabase = req.query?.source === "postgres" || !durableLedger?.available;', '    if (!durableLedger?.available) throw new Error("Geen begrensde snapshotbron beschikbaar");', '    if (!durableLedger?.available) throw new Error("Geen begrensde snapshotbron beschikbaar");\n');
replaceOnce("api/prediction-snapshots.ts", `      const summary = databaseSummary || buildSnapshotSummary(
        snapshots,
        durableLedger.ledger.evaluations || {},
        durableLedger.ledger.postMatchReviews || {}
      );`, `      const summary = buildSnapshotSummary(
        snapshots,
        durableLedger.ledger.evaluations || {},
        durableLedger.ledger.postMatchReviews || {}
      );`);
replaceOnce("api/prediction-snapshots.ts", 'sourceBranch: databaseSummary ? "postgres" : snapshotBranch,', 'sourceBranch: snapshotBranch,');

// ---------- api/coverage-repair.ts ----------
replaceOnce("api/coverage-repair.ts", `  setCorsHeaders(req, res, { methods: "GET, POST, OPTIONS" });
  if (req.method === "OPTIONS") return res.status(204).end();
  if (!databaseConfigured()) return res.status(503).json({ ok: false, error: "database_not_configured" });

  const body = req.method === "POST" ? await readBody(req).catch(() => null) : req.query;
  const category = String(body?.category || "");
  const competitionId = String(body?.competitionId || "").slice(0, 160);
  const competitionLabel = String(body?.competitionLabel || "").slice(0, 240);
  if (!ALLOWED_CATEGORIES.has(category) || (!competitionId && !competitionLabel)) {
    return res.status(400).json({ ok: false, error: "invalid_repair_request" });
  }

  const sql = getSql();
  if (req.method === "GET") {
    const [row] = await sql.query(
      \`
        select request_id, status, requested_at, started_at, completed_at, attempts, last_error, result_payload
        from coverage_repair_requests
        where category = $1
          and (($2 <> '' and competition_id = $2) or ($3 <> '' and competition_label = $3))
        order by requested_at desc
        limit 1
      \`,
      [category, competitionId, competitionLabel]
    );
    return res.status(200).json({ ok: true, request: row || null });
  }
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "method_not_allowed" });
  if (!enforceWriteSecurity(req, res, { scope: "coverage-repair", limit: 4, requireToken: true, requiredRole: "operator" })) return;`, `  setCorsHeaders(req, res, { methods: "GET, POST, OPTIONS" });
  if (req.method === "OPTIONS") return res.status(204).end();

  const body = req.method === "POST" ? await readBody(req).catch(() => null) : req.query;
  const category = String(body?.category || "");
  const competitionId = String(body?.competitionId || "").slice(0, 160);
  const competitionLabel = String(body?.competitionLabel || "").slice(0, 240);
  if (!ALLOWED_CATEGORIES.has(category) || (!competitionId && !competitionLabel)) {
    return res.status(400).json({ ok: false, error: "invalid_repair_request" });
  }

  if (req.method === "GET") {
    return res.status(200).json({ ok: true, request: null, source: "static-read" });
  }
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "method_not_allowed" });
  if (!databaseConfigured()) return res.status(503).json({ ok: false, error: "database_not_configured" });
  if (!enforceWriteSecurity(req, res, { scope: "coverage-repair", limit: 4, requireToken: true, requiredRole: "operator" })) return;

  const sql = getSql();
  if (!sql) return res.status(503).json({ ok: false, error: "database_not_configured" });`);

console.log("[patch] stage 1a applied");
