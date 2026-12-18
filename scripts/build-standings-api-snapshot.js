#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { buildStandingsApiSnapshot } from "../shared/standingsApiSnapshot.js";
import { buildR2ObjectKey, getR2Config, putR2Object } from "../shared/cloudflare-r2.js";

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, "data");
const OUTPUT_FILE = path.join(DATA_DIR, "standings-api.json");
const R2_RELATIVE_KEY = "standings/standings-api.json.gz";

function readJson(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function todayAmsterdam() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date());
}

function seasonStart(catalog) {
  const year = Number(String(catalog?.season || "").match(/^\d{4}/)?.[0] || new Date().getUTCFullYear());
  return `${year}-07-01`;
}

function readSeasonMatches(meta, catalog) {
  const start = seasonStart(catalog);
  const today = todayAmsterdam();
  const metaDates = (Array.isArray(meta?.dates) ? meta.dates : [])
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(String(date)) && date >= start && date <= today)
    .sort()
    .slice(-120);
  const dates = new Set(metaDates);
  const daysDir = path.join(DATA_DIR, "days");
  if (fs.existsSync(daysDir)) {
    for (const name of fs.readdirSync(daysDir)) {
      const date = name.match(/^(\d{4}-\d{2}-\d{2})\.json$/)?.[1];
      if (!date || date < start || date > today) continue;
      if (!dates.size) dates.add(date);
    }
  }
  const matches = [];
  for (const date of dates) {
    const day = readJson(path.join(daysDir, `${date}.json`));
    if (Array.isArray(day?.matches)) matches.push(...day.matches);
  }
  return matches;
}

async function main() {
  const catalog = readJson(path.join(ROOT, "config", "competition-catalog.json"), {}) || {};
  const standingsStore = readJson(path.join(DATA_DIR, "standings.json"), {}) || {};
  const meta = readJson(path.join(DATA_DIR, "meta.json"), {}) || {};
  const previous = readJson(OUTPUT_FILE, null);
  const matches = readSeasonMatches(meta, catalog);
  const snapshot = buildStandingsApiSnapshot({ catalog, standingsStore, meta, matches, previous });

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const json = `${JSON.stringify(snapshot)}\n`;
  fs.writeFileSync(OUTPUT_FILE, json);

  let r2 = { configured: false, ok: false, skipped: true, reason: "r2_not_configured" };
  const config = getR2Config();
  if (config.configured) {
    const compressed = gzipSync(Buffer.from(json, "utf8"), { level: 9 });
    const key = buildR2ObjectKey(config, R2_RELATIVE_KEY);
    r2 = await putR2Object({
      config,
      key,
      body: compressed,
      contentType: "application/json",
      metadata: {
        source: "standings-api-snapshot",
        generatedAt: snapshot.generatedAt,
        uncompressedBytes: String(Buffer.byteLength(json, "utf8")),
      },
    }).catch((error) => ({ ok: false, configured: true, key, error: error?.message || String(error) }));
  }

  console.log(JSON.stringify({
    ok: true,
    generatedAt: snapshot.generatedAt,
    competitions: Object.keys(snapshot.standings || {}).length,
    cupSheets: Object.keys(snapshot.cupSheets || {}).length,
    bytes: Buffer.byteLength(json, "utf8"),
    file: path.relative(ROOT, OUTPUT_FILE).replaceAll(path.sep, "/"),
    r2,
  }, null, 2));
}

main().catch((error) => {
  console.error(`[standings-api-snapshot] ${error?.stack || error?.message || error}`);
  process.exit(1);
});
