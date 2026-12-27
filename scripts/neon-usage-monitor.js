#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = process.cwd();
const OUTPUT = path.join(ROOT, "monitor", "neon-usage.json");
const API_BASE = "https://console.neon.tech/api/v2";
const LIMIT_BYTES = 5 * 1000 * 1000 * 1000;
const STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024;
const WARNING_PCT = 60;
const CONSERVATION_PCT = 80;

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
    if (value === null || value === undefined) continue;
    const number = Number(value);
    if (Number.isFinite(number) && number >= 0) return number;
  }
  return null;
}

function pctOf(value, limit) {
  if (value == null) return null;
  return Number(((value / limit) * 100).toFixed(2));
}

export function normalizeHost(host) {
  return String(host || "").toLowerCase().replace(/-pooler(?=\.)/, "");
}

function databaseHost() {
  try {
    return normalizeHost(new URL(process.env.DATABASE_URL || "").hostname);
  } catch {
    return null;
  }
}

async function callApi(apiKey, endpoint) {
  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    return { status: response.status, ok: response.ok, payload };
  } catch (error) {
    return { status: 0, ok: false, payload: null, networkError: String(error?.message || error).slice(0, 300) };
  }
}

export async function projectMatchesDatabase(apiKey, projectId, dbHost) {
  if (!dbHost) return null;
  const endpoints = await callApi(apiKey, `/projects/${encodeURIComponent(projectId)}/endpoints`);
  if (!endpoints.ok || !Array.isArray(endpoints.payload?.endpoints)) return null;
  const hosts = endpoints.payload.endpoints.map((endpoint) => normalizeHost(endpoint.host)).filter(Boolean);
  return hosts.some((host) => host === dbHost || host === `${dbHost}-pooler`);
}

export async function resolveProject(apiKey, configuredProjectId, dbHost) {
  if (configuredProjectId) {
    const detail = await callApi(apiKey, `/projects/${encodeURIComponent(configuredProjectId)}`);
    if (detail.ok && detail.payload?.project) {
      const matches = await projectMatchesDatabase(apiKey, configuredProjectId, dbHost);
      if (matches === false) {
        return {
          error: "neon_project_mismatch",
          detail: `NEON_PROJECT_ID (${configuredProjectId}) hoort niet bij het endpoint van DATABASE_URL.`,
        };
      }
      return {
        payload: detail.payload,
        projectId: configuredProjectId,
        projectName: detail.payload.project.name || null,
        databaseHostMatched: matches,
      };
    }
    if (detail.status !== 404) {
      return { error: detail.networkError || `neon_api_http_${detail.status}` };
    }
  }

  const list = await callApi(apiKey, "/projects");
  if (list.ok && Array.isArray(list.payload?.projects)) {
    let sawMismatch = false;
    for (const project of list.payload.projects) {
      const matches = await projectMatchesDatabase(apiKey, project.id, dbHost);
      if (matches === false) sawMismatch = true;
      if (matches === true) {
        const detail = await callApi(apiKey, `/projects/${encodeURIComponent(project.id)}`);
        if (detail.ok && detail.payload?.project) {
          return {
            payload: detail.payload,
            projectId: project.id,
            projectName: project.name || null,
            databaseHostMatched: true,
          };
        }
      }
    }
    if (list.payload.projects.length === 1) {
      const project = list.payload.projects[0];
      const matches = await projectMatchesDatabase(apiKey, project.id, dbHost);
      if (matches === false) {
        return {
          error: "neon_project_mismatch",
          detail: `NEON_API_KEY is gekoppeld aan project ${project.id}, maar DATABASE_URL hoort bij een ander project.`,
        };
      }
      const detail = await callApi(apiKey, `/projects/${encodeURIComponent(project.id)}`);
      if (detail.ok && detail.payload?.project) {
        return {
          payload: detail.payload,
          projectId: project.id,
          projectName: project.name || null,
          databaseHostMatched: matches,
        };
      }
    }
    if (sawMismatch) {
      return {
        error: "neon_project_mismatch",
        detail: "Geen van de toegankelijke Neon-projecten hoort bij het endpoint van DATABASE_URL.",
      };
    }
    return { error: "neon_project_not_found", detail: "Geen Neon-project gevonden voor DATABASE_URL." };
  }

  const scopeMessage = String(list.payload?.message || list.payload?.error || "");
  const scopedProjectId = scopeMessage.match(/subject_project_id:\s*"?([a-z0-9-]+)"?/i)?.[1] || null;
  if (scopedProjectId) {
    const detail = await callApi(apiKey, `/projects/${encodeURIComponent(scopedProjectId)}`);
    if (detail.ok && detail.payload?.project) {
      const matches = await projectMatchesDatabase(apiKey, scopedProjectId, dbHost);
      if (matches === false) {
        return {
          error: "neon_project_mismatch",
          detail: `NEON_API_KEY is gekoppeld aan project ${scopedProjectId}, maar DATABASE_URL hoort bij een ander project.`,
        };
      }
      return {
        payload: detail.payload,
        projectId: scopedProjectId,
        projectName: detail.payload.project.name || null,
        databaseHostMatched: matches,
      };
    }
  }

  return { error: list.networkError || `neon_api_http_${list.status}` };
}

function extractUsage(payload, branchesPayload) {
  const project = payload?.project || payload?.data?.project || payload || {};
  const networkTransferBytes = finiteNumber(project.data_transfer_bytes, project.dataTransferBytes);
  let storageBytes = null;

  const storageByteHours = finiteNumber(project.data_storage_bytes_hour);
  const periodStart = Date.parse(project.consumption_period_start || "");
  const periodEnd = Date.parse(project.consumption_period_end || "");
  if (storageByteHours && storageByteHours > 0 && Number.isFinite(periodStart)) {
    const endMs = Number.isFinite(periodEnd) ? Math.min(Date.now(), periodEnd) : Date.now();
    const elapsedHours = Math.max(1, (endMs - periodStart) / 3600000);
    storageBytes = Math.round(storageByteHours / elapsedHours);
  }
  if ((storageBytes == null || storageBytes <= 0) && Array.isArray(branchesPayload?.branches)) {
    const logicalSize = branchesPayload.branches.reduce((total, branch) => {
      const size = finiteNumber(branch.logical_size);
      return total + (size || 0);
    }, 0);
    if (logicalSize > 0) storageBytes = logicalSize;
  }

  return { networkTransferBytes, storageBytes };
}

function healthQuotaExceeded(health) {
  if (!health) return false;
  return Boolean(health.quotaExceeded)
    || health.state === "quota_exceeded"
    || Number(health.status) === 402
    || Number(health.httpStatus) === 402;
}

function conservationActive({ quotaExceeded, level }) {
  return quotaExceeded || level === "conservation";
}

function conservationRecommendation({ verified, quotaExceeded, level, apiError, apiErrorDetail }) {
  if (verified) {
    if (conservationActive({ quotaExceeded, level })) {
      return "Spaarstand actief: Neon-verbruik boven de 80%-drempel of quota overschreden. Zware lezers staan uit; alleen kernwrites lopen.";
    }
    if (level === "warning") return "Waarschuwing: Neon-netwerkverbruik boven 60%. Houd zware lezers beperkt.";
    return "Neon-verbruik binnen budget.";
  }
  if (apiError === "neon_project_mismatch") {
    return `${apiErrorDetail || "Neon-project van API-sleutel hoort niet bij DATABASE_URL."} Vervang NEON_API_KEY door een sleutel voor het project van DATABASE_URL.`;
  }
  return "Verbruikscijfers niet beschikbaar; de spaarstand blijft actief tot de Neon-API weer bruikbaar is.";
}

async function main() {
  const { loadLocalEnv } = await import("../shared/database.js");
  loadLocalEnv(ROOT);
  const previous = readJson(OUTPUT, null);
  const health = readJson(path.join(ROOT, "monitor", "neon-health.json"), null);
  const apiKey = process.env.NEON_API_KEY || "";
  const configuredProjectId = process.env.NEON_PROJECT_ID || "";
  const dbHost = databaseHost();

  let api = { error: "neon_api_key_missing" };
  if (apiKey) api = await resolveProject(apiKey, configuredProjectId, dbHost);

  let extracted = { networkTransferBytes: null, storageBytes: null };
  let branchesPayload = null;
  let verified = false;
  if (api.payload?.project) {
    extracted = extractUsage(api.payload, null);
    if (extracted.networkTransferBytes != null) {
      const branches = await callApi(apiKey, `/projects/${encodeURIComponent(api.projectId)}/branches`);
      if (branches.ok) branchesPayload = branches.payload;
      extracted = extractUsage(api.payload, branchesPayload);
      verified = true;
    } else {
      api = { ...api, error: "neon_usage_fields_missing" };
    }
  }

  const envBytes = finiteNumber(process.env.NEON_NETWORK_TRANSFER_BYTES);
  const previousVerifiedBytes = previous?.source === "neon-api"
    ? finiteNumber(previous?.usage?.networkTransferBytes)
    : null;

  let networkTransferBytes = null;
  let source = "unavailable";
  if (verified) {
    networkTransferBytes = extracted.networkTransferBytes;
    source = "neon-api";
  } else if (envBytes != null) {
    networkTransferBytes = envBytes;
    source = "env";
  } else if (previousVerifiedBytes != null) {
    networkTransferBytes = previousVerifiedBytes;
    source = "preserved-previous";
  }

  const storageBytes = verified
    ? extracted.storageBytes
    : finiteNumber(previous?.usage?.storageBytes);
  const networkPct = pctOf(networkTransferBytes, LIMIT_BYTES);
  const storagePct = pctOf(storageBytes, STORAGE_LIMIT_BYTES);

  const quotaExceeded = verified
    ? (networkTransferBytes >= LIMIT_BYTES || (storageBytes != null && storageBytes >= STORAGE_LIMIT_BYTES))
    : (api.error === "neon_api_http_402" || healthQuotaExceeded(health));

  let level;
  if (verified) {
    if (quotaExceeded || (networkPct ?? 0) >= CONSERVATION_PCT || (storagePct ?? 0) >= CONSERVATION_PCT) {
      level = "conservation";
    } else if ((networkPct ?? 0) >= WARNING_PCT || (storagePct ?? 0) >= WARNING_PCT) {
      level = "warning";
    } else {
      level = "ok";
    }
  } else if (source === "env" && !quotaExceeded) {
    level = (networkPct ?? 0) >= CONSERVATION_PCT ? "conservation"
      : (networkPct ?? 0) >= WARNING_PCT ? "warning" : "ok";
  } else {
    level = "conservation";
  }

  const conservation = level === "conservation" || quotaExceeded;
  const report = {
    generatedAt: new Date().toISOString(),
    source,
    apiVerified: verified,
    projectId: api.projectId || null,
    projectName: api.projectName || null,
    apiError: verified ? null : api.error || null,
    apiErrorDetail: verified ? null : api.detail || null,
    quotaExceeded,
    limitBytes: LIMIT_BYTES,
    storageLimitBytes: STORAGE_LIMIT_BYTES,
    thresholds: { warningPct: WARNING_PCT, conservationPct: CONSERVATION_PCT },
    usage: {
      networkTransferBytes,
      networkTransferPretty: networkTransferBytes == null
        ? null
        : `${(networkTransferBytes / 1000 / 1000 / 1000).toFixed(3)} GB`,
      networkPct,
      storageBytes,
      storagePct,
    },
    level,
    conservation,
    recommendation: conservationRecommendation({
      verified,
      quotaExceeded,
      level,
      apiError: api.error || null,
      apiErrorDetail: api.detail || null,
    }),
    rawUsageKeys: Object.keys(api.payload?.project || {}).slice(0, 40),
  };

  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
  fs.writeFileSync(OUTPUT, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  if (level === "warning") process.stdout.write("::warning::Neon netwerkverbruik boven 60% van 5 GB.\n");
  if (conservation) process.stdout.write("::warning::Neon spaarstand actief.\n");
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((error) => {
    console.error(error?.stack || error);
    process.exit(1);
  });
}
