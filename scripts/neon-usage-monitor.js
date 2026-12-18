#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { loadLocalEnv } from "../shared/database.js";

const ROOT = process.cwd();
const OUTPUT = path.join(ROOT, "monitor", "neon-usage.json");
const LIMIT_BYTES = 5 * 1000 * 1000 * 1000;
const WARNING_PCT = 60;
const CONSERVATION_PCT = 80;
const PROJECT_ID = process.env.NEON_PROJECT_ID || "shiny-hill-46415359";

function readJson(file, fallback = null) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function finiteNumber(...values) {
  for (const value of values) {
    const number = Number(value);
    if (value !== null && value !== undefined && Number.isFinite(number) && number >= 0) return number;
  }
  return null;
}

function extractUsage(payload) {
  const project = payload?.project || payload?.data?.project || payload || {};
  const usage = project.usage || project.consumption || payload?.usage || {};
  return {
    networkTransferBytes: finiteNumber(
      project.data_transfer_bytes,
      project.dataTransferBytes,
      project.network_transfer_bytes,
      usage.data_transfer_bytes,
      usage.network_transfer_bytes,
      payload?.data_transfer_bytes
    ),
    storageBytes: finiteNumber(
      project.synthetic_storage_size,
      project.storage_bytes,
      project.data_storage_bytes_hour,
      usage.logical_size_bytes,
      usage.storage_bytes
    ),
  };
}

function healthQuotaExceeded(health) {
  if (!health) return false;
  return Boolean(health.quotaExceeded) || health.state === "quota_exceeded" || Number(health.status) === 402 || Number(health.httpStatus) === 402;
}

async function fetchNeonUsage() {
  const apiKey = process.env.NEON_API_KEY;
  if (!apiKey) return { error: "neon_api_key_missing" };
  try {
    const response = await fetch(`https://console.neon.tech/api/v2/projects/${encodeURIComponent(PROJECT_ID)}`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return { error: `neon_api_http_${response.status}` };
    return { payload: await response.json(), error: null };
  } catch (error) {
    return { error: String(error?.message || error).slice(0, 300) };
  }
}

async function main() {
  loadLocalEnv(ROOT);
  const previous = readJson(OUTPUT, null);
  const health = readJson(path.join(ROOT, "monitor", "neon-health.json"), null);
  const quotaExceeded = healthQuotaExceeded(health);
  const api = await fetchNeonUsage();
  const extracted = api.payload ? extractUsage(api.payload) : {};
  const envBytes = finiteNumber(process.env.NEON_NETWORK_TRANSFER_BYTES);
  const previousBytes = finiteNumber(previous?.usage?.networkTransferBytes);
  let networkTransferBytes = finiteNumber(extracted.networkTransferBytes, envBytes, previousBytes);
  const source = extracted.networkTransferBytes != null ? "neon-api" : envBytes != null ? "env" : previousBytes != null ? "preserved-previous" : "unavailable";
  if (networkTransferBytes == null) networkTransferBytes = 0;

  const storageBytes = extracted.storageBytes ?? finiteNumber(previous?.usage?.storageBytes) ?? null;
  const networkPct = Number(((networkTransferBytes / LIMIT_BYTES) * 100).toFixed(2));
  const effectivePct = quotaExceeded ? 100 : networkPct;
  const conservation = quotaExceeded || effectivePct >= CONSERVATION_PCT;
  const level = conservation ? "conservation" : effectivePct >= WARNING_PCT ? "warning" : "ok";
  const report = {
    generatedAt: new Date().toISOString(),
    source,
    apiError: api.error || null,
    quotaExceeded,
    limitBytes: LIMIT_BYTES,
    thresholds: { warningPct: WARNING_PCT, conservationPct: CONSERVATION_PCT },
    usage: {
      networkTransferBytes,
      networkTransferPretty: `${(networkTransferBytes / 1024 / 1024 / 1024).toFixed(2)} GiB`,
      networkPct: effectivePct,
      storageBytes,
      storagePct: storageBytes == null ? null : Number(((storageBytes / (1024 * 1024 * 1024)) * 100).toFixed(2)),
    },
    level,
    conservation,
    recommendation: conservation
      ? "Spaarstand actief: zware Neon-lezers (training, analyses, archieven) staan uit; alleen kernwrites lopen."
      : level === "warning"
        ? "Waarschuwing: netwerkverbruik boven 60%. Houd zware lezers beperkt."
        : "Netwerkverbruik binnen budget.",
    rawUsageKeys: api.payload?.project ? Object.keys(api.payload.project).slice(0, 40) : [],
  };
  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
  fs.writeFileSync(OUTPUT, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  if (level === "warning") process.stdout.write("::warning::Neon netwerkverbruik boven 60% van 5 GB.\n");
  if (conservation) process.stdout.write("::warning::Neon spaarstand actief (>=80% of quota overschreden).\n");
}

main().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
