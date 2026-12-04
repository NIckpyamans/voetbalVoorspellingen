#!/usr/bin/env node
import fs from "fs";
import path from "path";

// Controleert of de bekercompetities nog in de actieve sports-lijst van The Odds
// API staan. Vallen ze weg (Coppa Italia, Copa del Rey), dan mogen die duels
// niet stilzwijgend zonder markt worden verwerkt: ze worden hier expliciet als
// model-only gemarkeerd met een waarschuwing.
const ROOT = process.cwd();
const KEY = process.env.THE_ODDS_API_KEY || process.env.ODDS_API_KEY || "";
const SPORTS_URL = process.env.ODDS_API_SPORTS_URL || "https://api.the-odds-api.com/v4/sports/";
const REQUEST_TIMEOUT_MS = Math.max(1000, Number(process.env.ODDS_SPORTS_TIMEOUT_MS || 12000));
const REPORT_PATH = path.join(ROOT, "monitor", "odds-sports-activation.json");

const CUP_SPORTS = (process.env.ODDS_CUP_SPORTS || [
  "soccer_italy_coppa_italia",
  "soccer_spain_copa_del_rey",
  "soccer_england_fa_cup",
  "soccer_germany_dfb_pokal",
  "soccer_france_coupe_de_france",
  "soccer_netherlands_knvb_beker",
  "soccer_portugal_taca_de_portugal",
  "soccer_belgium_cup",
].join(","))
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

function writeReport(report) {
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

async function fetchSports() {
  const url = new URL(SPORTS_URL);
  url.searchParams.set("apiKey", KEY);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "voetbalvoorspellingen-odds-sports-audit/1.0" },
    });
    const payload = await response.json().catch(() => null);
    return {
      ok: response.ok,
      status: response.status,
      payload,
      remaining: response.headers.get("x-requests-remaining") || null,
      used: response.headers.get("x-requests-used") || null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

const generatedAt = new Date().toISOString();

if (!KEY) {
  writeReport({
    generatedAt,
    status: "skipped",
    reason: "THE_ODDS_API_KEY/ODDS_API_KEY ontbreekt; bekerdekking niet gecontroleerd.",
    checkedSports: CUP_SPORTS.length,
    inactiveSports: [],
    modelOnlySports: CUP_SPORTS,
    warnings: CUP_SPORTS.map((sport) => `${sport}: dekking onbekend; bekerduels expliciet model-only tot de providercontrole draait.`),
  });
  process.exit(0);
}

const result = await fetchSports();
if (!result.ok || !Array.isArray(result.payload)) {
  writeReport({
    generatedAt,
    status: "provider_error",
    statusCode: result.status,
    reason: "The Odds API gaf geen bruikbare sports-lijst terug.",
    checkedSports: CUP_SPORTS.length,
    inactiveSports: [],
    modelOnlySports: CUP_SPORTS,
    warnings: CUP_SPORTS.map((sport) => `${sport}: provider onbereikbaar; bekerduels expliciet model-only, geen marktweging.`),
  });
  process.exitCode = 1;
} else {
  const activeKeys = new Set(
    result.payload.filter((sport) => sport && sport.active === true).map((sport) => String(sport.key || ""))
  );
  const rows = CUP_SPORTS.map((sport) => {
    const entry = result.payload.find((item) => String(item?.key || "") === sport) || null;
    const listed = Boolean(entry);
    const active = activeKeys.has(sport);
    return {
      sport,
      title: entry?.title || null,
      listed,
      active,
      marketWeight: active ? "market" : "model-only",
    };
  });
  const inactive = rows.filter((row) => !row.active);
  const warnings = inactive.map((row) =>
    `${row.sport}${row.title ? ` (${row.title})` : ""}: ${row.listed ? "inactief" : "niet in de actieve sports-lijst"} bij The Odds API; bekerduels expliciet model-only gemarkeerd, geen stilzwijgende oddsweging.`
  );
  for (const warning of warnings) console.warn(`[odds-sports] ${warning}`);
  writeReport({
    generatedAt,
    status: inactive.length ? "degraded" : "ok",
    quota: { remaining: result.remaining, used: result.used },
    checkedSports: rows.length,
    activeSports: rows.filter((row) => row.active).length,
    inactiveSports: inactive,
    modelOnlySports: inactive.map((row) => row.sport),
    sports: rows,
    warnings,
    nextAction:
      "Controleer rond de eerstvolgende bekerronde of de sportkey terugkomt in /v4/sports; tot die tijd blijven deze duels model-only.",
  });
}
