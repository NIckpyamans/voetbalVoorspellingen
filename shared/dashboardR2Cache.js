import { gunzipSync } from "zlib";
import { buildR2ObjectKey, getR2Config, getR2Object } from "./cloudflare-r2.js";

const memoryCache = new Map();
const TTL_MS = Number(process.env.DASHBOARD_R2_CACHE_TTL_MS || 60_000);
// Een dagcache die te oud is verbergt vers opgehaalde uitslagen: de kaarten
// blijven dan "Uitslag volgt" tonen terwijl het dagbestand al FT is. De cache
// wordt na elke live-refresh en elke nacht opnieuw opgebouwd, dus normaal is
// hij hooguit een uur oud. Is hij ouder, dan valt de API terug op het
// dagbestand (dat de live-refresh elk uur bijwerkt).
const MAX_AGE_MS = Number(process.env.DASHBOARD_R2_CACHE_MAX_AGE_MINUTES || 180) * 60_000;

function cacheIsFreshEnough(value) {
  if (!(MAX_AGE_MS > 0)) return true;
  const generatedAt = Date.parse(value?.generatedAt || "");
  if (!Number.isFinite(generatedAt)) return false;
  return Date.now() - generatedAt <= MAX_AGE_MS;
}

export async function readDashboardDayCache(dateKey) {
  if (process.env.DASHBOARD_R2_CACHE_ENABLED !== "true") return null;
  const cached = memoryCache.get(dateKey);
  if (cached && Date.now() - cached.ts < TTL_MS && cacheIsFreshEnough(cached.value)) {
    return { ...cached.value, memoryCached: true };
  }
  const config = getR2Config();
  if (!config.configured) return null;
  const key = buildR2ObjectKey(config, `dashboard-cache/days/${dateKey}.json.gz`);
  const object = await getR2Object({ config, key }).catch(() => null);
  if (!object?.ok || !object.body) return null;
  const value = JSON.parse(gunzipSync(object.body).toString("utf8"));
  if (!cacheIsFreshEnough(value)) {
    memoryCache.delete(dateKey);
    return null;
  }
  const result = {
    ...value,
    source: value.source || "r2-dashboard-cache",
    r2Cache: { key, etag: object.etag, bytes: object.bytes || object.body.length },
  };
  memoryCache.set(dateKey, { ts: Date.now(), value: result });
  return result;
}
