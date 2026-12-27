import fs from "node:fs";
import path from "node:path";

// Leest de laatst vastgelegde Neon-verbruiksstand. Bij 80% van het gratis
// netwerkbudget gaan zware lezers uit; kernwrites blijven beschikbaar.
export function readNeonUsageSnapshot(root = process.cwd()) {
  try {
    const file = path.join(root, "monitor", "neon-usage.json");
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function isNeonQuotaExceeded(root = process.cwd()) {
  try {
    const file = path.join(root, "monitor", "neon-health.json");
    if (!fs.existsSync(file)) return false;
    const state = JSON.parse(fs.readFileSync(file, "utf8"));
    return Boolean(state?.quotaExceeded) || state?.state === "quota_exceeded" || Number(state?.status) === 402 || Number(state?.httpStatus) === 402;
  } catch {
    return false;
  }
}

export function isNeonConservationMode({ root = process.cwd(), env = process.env } = {}) {
  if (env.NEON_CONSERVATION_MODE === "false") return false;
  if (env.NEON_CONSERVATION_MODE === "true") return true;
  const state = readNeonUsageSnapshot(root);
  const generatedAt = Date.parse(state?.generatedAt || "");
  const freshUsage = Number.isFinite(generatedAt) && Date.now() - generatedAt <= 36 * 3600 * 1000;
  if (state?.apiVerified === true && freshUsage) {
    if (state.conservation === true) return true;
    if (Number(state.usage?.networkPct || 0) >= 80) return true;
    if (Number(state.usage?.storagePct || 0) >= 80) return true;
    return false;
  }
  if (state?.conservation === true) return true;
  if (Number(state?.usage?.networkPct || 0) >= 80) return true;
  if (Number(state?.usage?.storagePct || 0) >= 80) return true;
  return isNeonQuotaExceeded(root);
}

export function shouldSkipHeavyNeonReads(options = {}) {
  if (options.env?.NEON_ALLOW_HEAVY_READS === "true") return false;
  return isNeonConservationMode(options);
}
