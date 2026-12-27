#!/usr/bin/env node
const base = "https://console.neon.tech/api/v2";
const key = process.env.NEON_API_KEY || "";
const projectId = process.env.NEON_PROJECT_ID || "";

async function call(path) {
  const response = await fetch(`${base}${path}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  let body = null;
  try { body = await response.json(); } catch {}
  return { status: response.status, ok: response.ok, body };
}

let dbHost = null;
try { dbHost = new URL(process.env.DATABASE_URL || "").hostname; } catch {}
const out = { keyPresent: Boolean(key), projectId, dbHostPresent: Boolean(dbHost) };
const detail = await call(`/projects/${encodeURIComponent(projectId)}`);
out.projectStatus = detail.status;
out.dataTransferBytes = detail.body?.project?.data_transfer_bytes ?? null;
const endpoints = await call(`/projects/${encodeURIComponent(projectId)}/endpoints`);
out.endpointsStatus = endpoints.status;
const endpointHosts = (endpoints.body?.endpoints || []).map((e) => e.host);
out.endpointCount = endpointHosts.length;
const baseDbHost = dbHost ? dbHost.replace(/-pooler(?=\.)/, "") : "";
out.databaseHostMatchesEndpoint = Boolean(dbHost) && endpointHosts.some((host) => host === dbHost || host === baseDbHost || baseDbHost === `${host}-pooler`);
out.endpointSuffixes = endpointHosts.map((host) => host.slice(0, 12));

const { getSql } = await import("../shared/database.js");
const sql = getSql();
try {
  await sql.query("select 1 as ok");
  let writable = false;
  try {
    await sql.query("create temporary table footyai_diag_probe (checked_at timestamptz)");
    writable = true;
  } catch {}
  out.databaseProbe = { available: true, writable };
} catch (error) {
  out.databaseProbe = { available: false, reason: String(error?.message || error).slice(0, 160) };
}
console.log(JSON.stringify(out, null, 2));
