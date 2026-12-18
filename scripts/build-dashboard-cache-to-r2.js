#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "zlib";
import { addDaysToDateKey, todayAmsterdamKey } from "../shared/date.js";
import { loadLocalEnv } from "../shared/database.js";
import { buildR2ObjectKey, getR2Config, putR2Object } from "../shared/cloudflare-r2.js";
import {
  compactDashboardMatch,
  compactDashboardPrediction,
  latestPredictionPerMatch,
} from "../shared/dashboardCompact.js";

const APPLY = process.argv.includes("--apply");
const ROOT = process.cwd();
const REPO_RAW_BASE = "https://raw.githubusercontent.com/NIckpyamans/voetbalVoorspellingen";
const DATA_BRANCHES = [...new Set([process.env.DATA_BRANCH, "codex/step3b-layout"].filter(Boolean))];
const DAYS = String(process.env.DASHBOARD_CACHE_DAYS || "-1,0,1,2")
  .split(",")
  .map((value) => Number(value.trim()))
  .filter((value) => Number.isFinite(value));

loadLocalEnv(ROOT);
const r2Config = getR2Config();
const today = todayAmsterdamKey();
const uploads = [];

// De dagbestanden zijn de statische bron voor de app en staan in de repo.
// Gebruik die (of de GitHub raw-versie) in plaats van readDatabaseDay: een
// volledige dag uit Neon halen kost anders bij elke uurlijkse run tientallen
// MB's aan netwerkverkeer en daarmee het gratis Neon-quotum.
function readLocalDay(date) {
  const filePath = path.join(ROOT, "data", "days", `${date}.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    console.warn(`[dashboard-cache] kon lokaal dagbestand ${date} niet lezen: ${error?.message || error}`);
    return null;
  }
}

async function fetchRemoteDay(date) {
  for (const branch of DATA_BRANCHES) {
    const url = `${REPO_RAW_BASE}/${branch}/data/days/${date}.json`;
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(10_000),
        headers: { "Cache-Control": "no-cache" },
      });
      if (!response.ok) continue;
      return await response.json();
    } catch {
      // Probeer de volgende branch; een ontbrekende dag wordt overgeslagen.
    }
  }
  return null;
}

async function loadDay(date) {
  const local = readLocalDay(date);
  if (local) return { day: local, source: "repo-day-file" };
  const remote = await fetchRemoteDay(date);
  if (remote) return { day: remote, source: "github-day-file" };
  return { day: null, source: "missing" };
}

for (const offset of DAYS) {
  const date = addDaysToDateKey(today, offset);
  const loaded = await loadDay(date);
  if (!loaded.day) {
    uploads.push({ date, skipped: "day_file_missing" });
    continue;
  }
  const day = loaded.day;
  const matches = (day?.matches || []).map(compactDashboardMatch);
  const matchesById = new Map((day?.matches || []).map((match) => [String(match?.id || ""), match]));
  const predictions = latestPredictionPerMatch(day?.predictions || []).map((prediction) =>
    compactDashboardPrediction(prediction, matchesById.get(String(prediction?.matchId || "")) || null),
  );
  const payload = {
    ok: true,
    source: "repo-r2-dashboard-cache",
    view: "compact",
    generatedAt: new Date().toISOString(),
    date,
    matches,
    predictions,
    totalMatches: Number(day?.matches?.length || 0),
    totalPredictions: Number(predictions.length || 0),
    rawTotalPredictions: Number(day?.predictions?.length || 0),
  };
  const raw = Buffer.from(JSON.stringify(payload), "utf8");
  const compressed = gzipSync(raw, { level: 9 });
  const key = buildR2ObjectKey(r2Config, `dashboard-cache/days/${date}.json.gz`);
  let upload = null;
  if (APPLY && r2Config.configured) {
    upload = await putR2Object({
      config: r2Config,
      key,
      body: compressed,
      contentType: "application/json",
      metadata: {
        source: "dashboard-cache",
        date,
        matches: String(payload.totalMatches),
        predictions: String(payload.totalPredictions),
        rawPredictions: String(payload.rawTotalPredictions),
        daySource: loaded.source,
      },
    });
  }
  uploads.push({
    date,
    daySource: loaded.source,
    objectKey: key,
    matches: payload.totalMatches,
    predictions: payload.totalPredictions,
    rawPredictions: payload.rawTotalPredictions,
    bytes: raw.length,
    compressedBytes: compressed.length,
    upload,
  });
}

console.log(JSON.stringify({
  generatedAt: new Date().toISOString(),
  mode: APPLY ? "apply" : "audit",
  r2Configured: r2Config.configured,
  source: "repo-day-files",
  uploads,
}, null, 2));
