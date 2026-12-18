import { gunzipSync } from "node:zlib";
import { fetchWithRetry } from "../shared/http.js";
import { createLogger, getErrorDetails } from "../shared/logger.js";
import { buildR2ObjectKey, getR2Config, getR2Object } from "../shared/cloudflare-r2.js";

const REPO_RAW_BASE = "https://raw.githubusercontent.com/NIckpyamans/voetbalVoorspellingen";
const DATA_CACHE_TTL_MS = Number(process.env.DATA_CACHE_TTL_MS || 60_000);
const logger = createLogger("api.data-source");
const CACHE_BUST_RAW_DATA = process.env.DATA_CACHE_BUST === "true";

type CachedJson = {
  ts: number;
  data: any;
  branch: string;
  sourceUrl: string;
};

const jsonCache = new Map<string, CachedJson>();

function readCache(key: string) {
  const cached = jsonCache.get(key);
  if (!cached) return null;
  if (Date.now() - cached.ts > DATA_CACHE_TTL_MS) {
    jsonCache.delete(key);
    return null;
  }
  return cached;
}

function writeCache(key: string, value: Omit<CachedJson, "ts">) {
  const cached = { ...value, ts: Date.now() };
  jsonCache.set(key, cached);
  return cached;
}

function unique(values: Array<string | undefined | null>) {
  return [...new Set(values.filter(Boolean) as string[])];
}

function candidateBranches() {
  const explicitDataBranch = process.env.DATA_BRANCH;
  const deployBranch = process.env.VERCEL_GIT_COMMIT_REF;
  const productionBranch = process.env.VERCEL_PRODUCTION_BRANCH;
  return unique([explicitDataBranch, deployBranch, productionBranch, "main"]);
}

function urlsForBranchPath(branch: string, relativePath: string) {
  return branch.includes("/")
    ? [
        `${REPO_RAW_BASE}/refs/heads/${branch}/${relativePath}`,
        `${REPO_RAW_BASE}/${branch}/${relativePath}`,
      ]
    : [`${REPO_RAW_BASE}/${branch}/${relativePath}`];
}

function urlsForBranch(branch: string) {
  return branch.includes("/")
    ? [
        `${REPO_RAW_BASE}/refs/heads/${branch}/server_data.json`,
        `${REPO_RAW_BASE}/${branch}/server_data.json`,
      ]
    : [`${REPO_RAW_BASE}/${branch}/server_data.json`];
}

function withOptionalCacheBust(url: string, force = false) {
  return CACHE_BUST_RAW_DATA || force ? `${url}?t=${Date.now()}` : url;
}

export async function fetchServerStore() {
  const cached = readCache("server_data.json");
  if (cached) {
    return { store: cached.data, branch: cached.branch, sourceUrl: cached.sourceUrl, cached: true };
  }
  const branches = candidateBranches();
  let lastError: string | null = null;
  for (const branch of branches) {
    for (const baseUrl of urlsForBranch(branch)) {
      try {
        const response = await fetchWithRetry(
          withOptionalCacheBust(baseUrl),
          { headers: { "Cache-Control": CACHE_BUST_RAW_DATA ? "no-cache" : "max-age=60" } },
          { retries: 1, timeoutMs: 8_000, event: "repo.server_store" }
        );
        if (!response.ok) {
          lastError = `${branch}: GitHub ${response.status}`;
          continue;
        }
        const store = await response.json();
        const cachedStore = writeCache("server_data.json", { data: store, branch, sourceUrl: baseUrl });
        return { store: cachedStore.data, branch, sourceUrl: baseUrl, cached: false };
      } catch (err: any) {
        lastError = `${branch}: ${err?.message || "unknown fetch error"}`;
        logger.warning("server_store_fetch_failed", { branch, error: getErrorDetails(err) });
      }
    }
  }
  // Publieke leesroutes vallen nooit automatisch terug op Neon.
  throw new Error(lastError || "Kon server_data.json niet ophalen");
}

export async function fetchRepoJson(relativePath: string, options: { cacheBust?: boolean; bypassMemoryCache?: boolean } = {}) {
  const cached = readCache(relativePath);
  if (cached && !options.bypassMemoryCache && !options.cacheBust) {
    return { data: cached.data, branch: cached.branch, sourceUrl: cached.sourceUrl, cached: true };
  }
  const branches = candidateBranches();
  let lastError: string | null = null;
  for (const branch of branches) {
    for (const url of urlsForBranchPath(branch, relativePath)) {
      try {
        const response = await fetchWithRetry(
          withOptionalCacheBust(url, !!options.cacheBust),
          { headers: { "Cache-Control": CACHE_BUST_RAW_DATA || options.cacheBust ? "no-cache" : "max-age=60" } },
          { retries: 1, timeoutMs: 8_000, event: "repo.json" }
        );
        if (!response.ok) {
          lastError = `${branch}: GitHub ${response.status}`;
          continue;
        }
        const data = await response.json();
        const cachedJson = writeCache(relativePath, { data, branch, sourceUrl: url });
        return { data: cachedJson.data, branch, sourceUrl: url, cached: false };
      } catch (err: any) {
        lastError = `${branch}: ${err?.message || "unknown fetch error"}`;
        logger.warning("repo_json_fetch_failed", { branch, relativePath, error: getErrorDetails(err) });
      }
    }
  }
  throw new Error(lastError || `Kon ${relativePath} niet ophalen`);
}

export async function fetchDayData(dateKey: string, options: { cacheBust?: boolean; bypassMemoryCache?: boolean } = {}) {
  return fetchRepoJson(`data/days/${dateKey}.json`, options);
}

export async function fetchMetaData(options: { cacheBust?: boolean; bypassMemoryCache?: boolean } = {}) {
  return fetchRepoJson("data/meta.json", options);
}

export async function fetchStandingsData(options: { cacheBust?: boolean; bypassMemoryCache?: boolean } = {}) {
  return fetchRepoJson("data/standings.json", { ...options, cacheBust: true });
}

export async function fetchStandingsApiSnapshot() {
  const cached = readCache("standings-api-snapshot");
  if (cached) return { data: cached.data, branch: cached.branch, sourceUrl: cached.sourceUrl, cached: true };
  const config = getR2Config();
  if (config.configured) {
    try {
      const key = buildR2ObjectKey(config, "standings/standings-api.json.gz");
      const object = await getR2Object({ config, key });
      if (object?.ok && object.body) {
        const data = JSON.parse(gunzipSync(object.body).toString("utf8"));
        const cachedSnapshot = writeCache("standings-api-snapshot", { data, branch: "r2-standings-snapshot", sourceUrl: key });
        return { data: cachedSnapshot.data, branch: "r2-standings-snapshot", sourceUrl: key, cached: false };
      }
    } catch (err: any) {
      logger.warning("standings_r2_fetch_failed", { error: getErrorDetails(err) });
    }
  }
  const remote = await fetchRepoJson("data/standings-api.json", { cacheBust: true });
  const cachedSnapshot = writeCache("standings-api-snapshot", { data: remote.data, branch: "github-standings-snapshot", sourceUrl: remote.sourceUrl });
  return { data: cachedSnapshot.data, branch: "github-standings-snapshot", sourceUrl: remote.sourceUrl, cached: false };
}
