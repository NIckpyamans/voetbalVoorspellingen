import crypto from "crypto";
import { gzipSync } from "zlib";
import { buildR2ObjectKey, getR2Config, putR2Object } from "./cloudflare-r2.js";

function isArchivedReference(value) {
  if (!value || typeof value !== "object") return false;
  return value.archived === true && (value.r2Key || value.sha256 || value.reference);
}

export async function storeSourceRecordPayloadInR2({ payload, sourceRecordId, provider, fetchedAt, config = getR2Config() }) {
  if (isArchivedReference(payload)) return { stored: false, payload, reason: "already_archived" };
  if (!config?.configured) return { stored: false, payload, reason: "r2_not_configured" };
  const raw = typeof payload === "string" ? payload : JSON.stringify(payload ?? {});
  const bytes = Buffer.byteLength(raw, "utf8");
  if (bytes <= 512) return { stored: false, payload: typeof payload === "string" ? JSON.parse(payload) : payload, reason: "small_payload" };
  const sha256 = crypto.createHash("sha256").update(raw).digest("hex");
  const stamp = (() => {
    const date = new Date(fetchedAt || Date.now());
    return Number.isFinite(date.getTime()) ? date : new Date();
  })();
  const year = stamp.getUTCFullYear();
  const month = String(stamp.getUTCMonth() + 1).padStart(2, "0");
  const day = String(stamp.getUTCDate()).padStart(2, "0");
  const safeId = String(sourceRecordId || `payload-${sha256.slice(0, 24)}`).replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120);
  const relativeKey = `source-records/payloads/year=${year}/month=${month}/day=${day}/${safeId}-${sha256.slice(0, 12)}.json.gz`;
  const key = buildR2ObjectKey(config, relativeKey);
  const compressed = gzipSync(Buffer.from(raw, "utf8"), { level: 6 });
  const upload = await putR2Object({
    config,
    key,
    body: compressed,
    contentType: "application/json",
    metadata: { source: "source-record-payload", provider: provider || "unknown", sha256, uncompressedBytes: String(bytes) },
  });
  if (!upload?.ok) throw new Error(`source-record payload R2 upload failed: ${upload?.reason || "unknown"}`);
  return {
    stored: true,
    key,
    sha256,
    bytes,
    payload: { archived: true, r2Key: key, sha256, bytes, contentType: "application/json" },
  };
}

// Vervangt de payload-parameter van een INSERT INTO source_records door een
// compacte R2-verwijzing. Wordt centraal aangeroepen door de SQL-wrapper.
export async function offloadSourceRecordsInsertArgs(sqlText, params) {
  if (!Array.isArray(params) || !/insert\s+into\s+source_records\b/i.test(String(sqlText || ""))) return params;
  const match = String(sqlText).match(/insert\s+into\s+source_records\s*\(([^)]+)\)\s*values\s*\(([\s\S]*?)\)/i);
  if (!match) return params;
  const columns = match[1].split(",").map((value) => value.trim().replace(/["`]/g, "").toLowerCase());
  const payloadIndex = columns.indexOf("payload");
  if (payloadIndex < 0) return params;
  const values = [];
  let depth = 0;
  let current = "";
  for (const char of match[2]) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) { values.push(current.trim()); current = ""; continue; }
    current += char;
  }
  if (current.trim()) values.push(current.trim());
  const placeholder = values[payloadIndex]?.match(/\$(\d+)/);
  if (!placeholder) return params;
  const paramIndex = Number(placeholder[1]) - 1;
  const rawParam = params[paramIndex];
  if (rawParam === null || rawParam === undefined) return params;
  let parsed;
  try { parsed = typeof rawParam === "string" ? JSON.parse(rawParam) : rawParam; } catch { return params; }
  const columnIndex = (name) => columns.indexOf(name);
  const paramFor = (name) => {
    const index = columnIndex(name);
    if (index < 0) return null;
    const found = values[index]?.match(/\$(\d+)/);
    return found ? params[Number(found[1]) - 1] : null;
  };
  try {
    const result = await storeSourceRecordPayloadInR2({
      payload: parsed,
      sourceRecordId: paramFor("source_record_id"),
      provider: paramFor("provider"),
      fetchedAt: paramFor("fetched_at"),
    });
    if (!result.stored) return params;
    const next = [...params];
    next[paramIndex] = JSON.stringify(result.payload);
    return next;
  } catch (error) {
    console.warn(`[source-record-payload] R2-offload mislukt; payload inline bewaard: ${error?.message || error}`);
    return params;
  }
}
