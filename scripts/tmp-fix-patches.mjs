#!/usr/bin/env node
import fs from "node:fs";

function fix(file, fn) {
  const raw = fs.readFileSync(file, "utf8");
  const crlf = raw.includes("\r\n");
  const next = fn(raw.replace(/\r\n/g, "\n"));
  fs.writeFileSync(file, crlf ? next.replace(/\n/g, "\r\n") : next);
}

fix("scripts/tmp-apply-neon-reduction-2.mjs", (text) => text
  .replace(/(scripts\/[A-Za-z0-9-]+)\.\r?\njs/g, "$1.js")
  .replace(/from\r?\n"\.\.\/shared\/database\.js"/g, 'from "../shared/database.js"')
  .replace(/replaceOnce\("scripts\/recalibrate-underperforming-models\.js",[^\n]*app_state_segments te zetten[\s\S]*?\);\n/, "")
  .replace('for (const file of ["scripts/analyze-roi-clv-coverage.js", "scripts/clv-tracker.js"]) {', 'for (const file of ["scripts/analyze-roi-clv-coverage.js"]) {')
);
fix("scripts/tmp-apply-neon-reduction-1b.mjs", (text) => text
  .replace(/replaceOnce\("scripts\/audit-prediction-sources\.js",[\s\S]*?\);\r?\n/, "")
  .replace("const predictionPayload = snapshot.prediction || {}\n", "const predictionPayload = snapshot.prediction || {};\n")
);
fix("scripts/recalibrate-underperforming-models.js", (text) => text.replace(
  '? "Run met --apply-live om accepted profielen in app_state_segments te zetten."',
  '? "Run met --apply-live om accepted profielen naar R2 (model/calibration/active.json) te publiceren."'
));
fix("scripts/clv-tracker.js", (text) => text
  .replace('import { getSql, loadLocalEnv } from "../shared/database.js";', 'import { getSql, loadLocalEnv } from "../shared/database.js";\nimport { shouldSkipHeavyNeonReads } from "../shared/neonUsageGuard.js";')
  .replace("  loadLocalEnv(ROOT);\n  const sql = getSql();", "  loadLocalEnv(ROOT);\n  if (shouldSkipHeavyNeonReads({ root: ROOT })) {\n    console.log(JSON.stringify({ ok: true, skipped: true, reason: \"neon_conservation_mode\" }, null, 2));\n    return;\n  }\n  const sql = getSql();")
);

fix("shared/databaseFeatureContextBatch.js", (text) => text
  .replace('import { aliasVariants, dbAliasKey, getSql } from "./database.js";', 'import { gzipSync, gunzipSync } from "node:zlib";\nimport { aliasVariants, dbAliasKey, getSql } from "./database.js";\nimport { buildR2ObjectKey, getR2Config, getR2Object, putR2Object } from "./cloudflare-r2.js";\nimport { shouldSkipHeavyNeonReads } from "./neonUsageGuard.js";')
  .replace("function uniqueValues(values) {\n  return [...new Set(values.filter(Boolean).map((value) => String(value)))];\n}", `function uniqueValues(values) {
  return [...new Set(values.filter(Boolean).map((value) => String(value)))];
}

const FEATURE_CONTEXT_CACHE_PREFIX = "match-context/feature-context";

function featureContextCacheKey(config, matchId) {
  const safeId = String(matchId || "").replace(/[^a-zA-Z0-9._-]+/g, "_");
  return buildR2ObjectKey(config, FEATURE_CONTEXT_CACHE_PREFIX + "/" + safeId + ".json.gz");
}

function featureContextCacheTtlMs() {
  return Math.max(1, Number(process.env.FEATURE_CONTEXT_CACHE_TTL_HOURS || 24)) * 60 * 60 * 1000;
}

async function readCachedFeatureContext(config, matchId) {
  try {
    const object = await getR2Object({ config, key: featureContextCacheKey(config, matchId) });
    if (!object?.ok || !object.body) return null;
    const parsed = JSON.parse(gunzipSync(object.body).toString("utf8"));
    if (!parsed?.context) return null;
    const cachedAt = Date.parse(parsed.cachedAt || "");
    if (!Number.isFinite(cachedAt) || Date.now() - cachedAt > featureContextCacheTtlMs()) return null;
    return parsed.context;
  } catch {
    return null;
  }
}

async function writeCachedFeatureContext(config, matchId, context) {
  try {
    const payload = JSON.stringify({ cachedAt: new Date().toISOString(), context });
    await putR2Object({
      config,
      key: featureContextCacheKey(config, matchId),
      body: gzipSync(Buffer.from(payload, "utf8"), { level: 6 }),
      contentType: "application/json",
      metadata: { type: "feature-context", matchId: String(matchId) },
    });
  } catch {
    // Cache is best-effort; fouten blokkeren de worker niet.
  }
}`)
  .replace(`export async function readDatabaseFeatureContextBatch(requests = [], options = {}) {
  const sql = options.sql || getSql();
  const list = (Array.isArray(requests) ? requests : []).filter((request) => request && request.matchId);
  if (!sql || !list.length) return new Map();

  const requestedClubIds = uniqueValues(list.flatMap((request) => [request.homeClubId, request.awayClubId]));
  const variantList = uniqueValues(
    list.flatMap((request) => [`, `export async function readDatabaseFeatureContextBatch(requests = [], options = {}) {
  const sql = options.sql || getSql();
  const list = (Array.isArray(requests) ? requests : []).filter((request) => request && request.matchId);
  if (!list.length) return new Map();

  const cacheConfig = !options.sql ? getR2Config() : null;
  const cacheEnabled = Boolean(cacheConfig?.configured);
  const cachedContexts = new Map();
  if (cacheEnabled) {
    const queue = [...list];
    const worker = async () => {
      while (queue.length) {
        const request = queue.shift();
        const context = await readCachedFeatureContext(cacheConfig, request.matchId);
        if (context) cachedContexts.set(String(request.matchId), context);
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, queue.length) }, () => worker()));
    if (cachedContexts.size === list.length) return cachedContexts;
  }
  if (!sql || (cacheEnabled && shouldSkipHeavyNeonReads())) return cachedContexts;

  const queryList = cacheEnabled
    ? list.filter((request) => !cachedContexts.has(String(request.matchId)))
    : list;

  const requestedClubIds = uniqueValues(queryList.flatMap((request) => [request.homeClubId, request.awayClubId]));
  const variantList = uniqueValues(
    queryList.flatMap((request) => [`)
  .replace("  const prepared = list.map((request) => {", "  const prepared = queryList.map((request) => {")
  .replace(`  return contexts;
}`, `  if (cacheEnabled) {
    await Promise.allSettled(
      [...contexts.entries()].slice(0, 250).map(([matchId, context]) =>
        writeCachedFeatureContext(cacheConfig, matchId, context)
      )
    );
  }
  for (const [matchId, context] of cachedContexts) {
    if (!contexts.has(matchId)) contexts.set(matchId, context);
  }
  return contexts;
}`)
);

fix("scripts/server-worker.js", (text) => text
  .replace('import { loadLocalEnv, readDatabaseFeatureContext, syncStoreToDatabase } from "../shared/database.js";\nimport { readDatabaseFeatureContextBatch } from "../shared/databaseFeatureContextBatch.js";', 'import { loadLocalEnv, readDatabaseFeatureContext, syncStoreToDatabase } from "../shared/database.js";\nimport { readDatabaseFeatureContextBatch } from "../shared/databaseFeatureContextBatch.js";\nimport { shouldSkipHeavyNeonReads } from "../shared/neonUsageGuard.js";')
  .replace(`      const dbFeatureContext = dbFeatureContextBatch.has(matchId)
        ? dbFeatureContextBatch.get(matchId)
        : await readDatabaseFeatureContext({
        matchId,
        homeClubId: homeId ? String(homeId) : null,
        awayClubId: awayId ? String(awayId) : null,
        competitionId: null,
        dateKey: date,
        homeTeamName: homeName,
        awayTeamName: awayName,
      }).catch(() => null);`, `      const dbFeatureContext = dbFeatureContextBatch.has(matchId)
        ? dbFeatureContextBatch.get(matchId)
        : LIGHTWEIGHT_REFRESH || shouldSkipHeavyNeonReads()
          ? null
          : await readDatabaseFeatureContext({
              matchId,
              homeClubId: homeId ? String(homeId) : null,
              awayClubId: awayId ? String(awayId) : null,
              competitionId: null,
              dateKey: date,
              homeTeamName: homeName,
              awayTeamName: awayName,
            }).catch(() => null);`)
);

console.log("[patch] syntax preflight applied");
