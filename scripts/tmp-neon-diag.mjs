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

const out = { keyPresent: Boolean(key), projectId };
const detail = await call(`/projects/${encodeURIComponent(projectId)}`);
const p = detail.body?.project || {};
out.status = detail.status;
out.error = detail.body?.message || detail.body?.error || null;
out.project = {
  id: p.id ?? null,
  name: p.name ?? null,
  region: p.region_id ?? null,
  dataTransferBytes: p.data_transfer_bytes ?? null,
  dataStorageBytesHour: p.data_storage_bytes_hour ?? null,
  syntheticStorageSize: p.synthetic_storage_size ?? null,
  consumptionPeriodStart: p.consumption_period_start ?? null,
  consumptionPeriodEnd: p.consumption_period_end ?? null,
  keys: Object.keys(p),
};
const branches = await call(`/projects/${encodeURIComponent(projectId)}/branches`);
out.branchesStatus = branches.status;
out.branches = Array.isArray(branches.body?.branches)
  ? branches.body.branches.slice(0, 10).map((b) => ({
      id: b.id,
      name: b.name,
      current_state: b.current_state,
      logical_size: b.logical_size,
      data_transfer_bytes: b.data_transfer_bytes,
      synthetic_storage_size: b.synthetic_storage_size,
      keys: Object.keys(b),
    }))
  : [];
console.log(JSON.stringify(out, null, 2));
