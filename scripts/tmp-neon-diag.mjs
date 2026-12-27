#!/usr/bin/env node
const base = "https://console.neon.tech/api/v2";
const key = process.env.NEON_API_KEY || "";
const configuredProject = process.env.NEON_PROJECT_ID || "shiny-hill-46415359";

async function call(path) {
  const response = await fetch(`${base}${path}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  let body = null;
  try { body = await response.json(); } catch {}
  return { status: response.status, ok: response.ok, body };
}

const out = {
  keyPresent: Boolean(key),
  keyLooksLikeNeonKey: /^napi_/.test(key),
  configuredProject,
};

const list = await call("/projects");
out.listProjects = { status: list.status, ok: list.ok, error: list.body?.message || list.body?.error || null };
const projects = list.ok && Array.isArray(list.body?.projects) ? list.body.projects : [];
out.projects = [];
for (const project of projects.slice(0, 20)) {
  const detail = await call(`/projects/${encodeURIComponent(project.id)}`);
  const p = detail.body?.project || {};
  out.projects.push({
    id: project.id,
    name: project.name,
    region: project.region_id,
    createdAt: project.created_at,
    updatedAt: project.updated_at,
    detailStatus: detail.status,
    dataTransferBytes: p.data_transfer_bytes ?? null,
    dataStorageBytesHour: p.data_storage_bytes_hour ?? null,
    syntheticStorageSize: p.synthetic_storage_size ?? null,
    consumptionPeriodStart: p.consumption_period_start ?? null,
    consumptionPeriodEnd: p.consumption_period_end ?? null,
  });
}

const configured = await call(`/projects/${encodeURIComponent(configuredProject)}`);
out.configuredProjectResult = {
  status: configured.status,
  error: configured.body?.message || configured.body?.error || null,
};

if (!list.ok && list.status === 401) {
  out.conclusion = "api-key-invalid-or-expired";
} else if (!list.ok) {
  out.conclusion = `list-projects-failed-${list.status}`;
} else if (!projects.some((p) => p.id === configuredProject)) {
  out.conclusion = "configured-project-not-visible";
} else {
  out.conclusion = "ok";
}

console.log(JSON.stringify(out, null, 2));
