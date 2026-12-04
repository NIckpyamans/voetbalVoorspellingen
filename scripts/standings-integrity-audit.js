#!/usr/bin/env node
import fs from "fs";
import path from "path";
import { ACTIVE_COMPETITIONS } from "../shared/competitionVisibility.js";
import { isCompleteBalancedTable, validateStandingIntegrity } from "../shared/standingsIntegrity.js";
import { mergeCatalogStandings, normalizedTeamName, sameTeam } from "../shared/standingsCatalog.js";
import { FOTMOB_STANDINGS_LEAGUES, normalizeFotmobStanding } from "./worker/fotmob-standings.js";

const root = process.cwd();
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const catalog = readJson("config/competition-catalog.json");
const standingsExport = readJson("data/standings.json");
const standings = { ...(standingsExport.standings || {}) };
const refreshEuropeanStandings = process.argv.includes("--refresh-european");
const rebuildDisabled = process.argv.includes("--no-rebuild");
const quarantineDisabled = process.argv.includes("--no-quarantine");

function auditCurrentStandings(value) {
  const errors = [];
  const warnings = [];
  const competitions = [];
  for (const label of ACTIVE_COMPETITIONS) {
    const definition = (catalog.competitions || []).find((item) => item.league === label);
    const standing = value[`label:${label}`];
    if (!definition) {
      errors.push(`${label}: ontbreekt in competitiecatalogus`);
      continue;
    }
    if (!standing) {
      errors.push(`${label}: stand ontbreekt`);
      continue;
    }

    const integrity = validateStandingIntegrity(label, definition, standing, catalog.season);
    const { rows, totalPlayed, totalGoalsFor } = integrity;
    errors.push(...integrity.errors);

    const unexpectedPoints = rows.filter((row) => Number(row.pts || 0) !== Number(row.w || 0) * 3 + Number(row.d || 0));
    if (unexpectedPoints.length) warnings.push(`${label}: ${unexpectedPoints.length} puntenafwijking(en), mogelijk aftrek/bonus`);
    const unmatchedNote = (Array.isArray(standing?.meta?.notes) ? standing.meta.notes : [])
      .find((note) => /niet gekoppeld aan een catalogusclub/.test(String(note || "")));
    if (unmatchedNote) warnings.push(`${label}: ${unmatchedNote}`);
    competitions.push({
      label,
      season: standing.season || null,
      teams: rows.length,
      matches: totalPlayed / 2,
      goals: totalGoalsFor,
      source: standing.source || "unknown",
      valid: !errors.some((message) => String(message).startsWith(`${label}:`)),
    });
  }

  return { errors, warnings, competitions };
}

function collectArchivedMatches() {
  const daysPath = path.join(root, "data", "days");
  if (!fs.existsSync(daysPath)) return [];
  const seasonStartYear = String(catalog.season || "").match(/^(\d{4})/)?.[1];
  const seasonStart = seasonStartYear ? `${seasonStartYear}-07-01` : null;
  const matches = [];
  for (const fileName of fs.readdirSync(daysPath)) {
    if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(fileName)) continue;
    if (seasonStart && fileName.slice(0, 10) < seasonStart) continue;
    try {
      const day = JSON.parse(fs.readFileSync(path.join(daysPath, fileName), "utf8"));
      if (Array.isArray(day?.matches)) matches.push(...day.matches);
    } catch {
      // Een kapot dagbestand mag de integriteitscontrole niet stil overslaan;
      // het wordt bij de volgende run opnieuw geprobeerd.
    }
  }
  return matches;
}

if (refreshEuropeanStandings) {
  for (const label of ["Europe - Champions League", "Europe - Europa League"]) {
    const provider = FOTMOB_STANDINGS_LEAGUES[label];
    if (!provider) throw new Error(`No provider configured for ${label}`);
    const url = new URL("https://www.fotmob.com/api/data/leagues");
    url.searchParams.set("id", String(provider.id));
    url.searchParams.set("ccode3", `${provider.countryCode}_MA`);
    url.searchParams.set("season", String(catalog.season || "").replace("-", "/"));
    const response = await fetch(url, { headers: { Referer: "https://www.fotmob.com/", "Accept-Language": "en-US,en;q=0.9" } });
    if (!response.ok) throw new Error(`${label}: FotMob returned HTTP ${response.status}`);
    const standing = normalizeFotmobStanding(await response.json(), label, provider.id, String(catalog.season || "").replace("-", "/"));
    const definition = catalog.competitions.find((item) => item.league === label);
    if (!standing || !definition || !isCompleteBalancedTable(standing.rows, definition.teams, sameTeam)) {
      throw new Error(`${label}: FotMob standings failed completeness/integrity checks`);
    }
    standings[`label:${label}`] = standing;
  }
  const merged = mergeCatalogStandings(standings, catalog);
  standings[`label:Europe - Champions League`] = merged[`label:Europe - Champions League`];
  standings[`label:Europe - Europa League`] = merged[`label:Europe - Europa League`];
  standingsExport.standings = standings;
  fs.writeFileSync(path.join(root, "data/standings.json"), JSON.stringify(standingsExport));
  console.log("[standings-integrity] Wrote validated Champions League and Europa League tables from FotMob.");
}

let audit = auditCurrentStandings(standings);
const rebuild = {
  attempted: false,
  applied: false,
  archivedMatches: 0,
  errorsBefore: audit.errors.length,
  errorsAfter: audit.errors.length,
  coverage: {},
  note: null,
};

function archivedCoverage(matches, label) {
  const standing = standings[`label:${label}`];
  const appliedKeys = new Set(Array.isArray(standing?.resultKeys) ? standing.resultKeys : []).size;
  const archived = new Set((matches || [])
    .filter((match) => String(match?.league || "") === label && String(match?.status || "").toUpperCase() === "FT")
    .filter((match) => (Number.isFinite(Number(match?.homeScore)) && Number.isFinite(Number(match?.awayScore))) || /^\d+\s*-\s*\d+$/.test(String(match?.score || "")))
    .map((match) => `${String(match?.date || match?.kickoff || "").slice(0, 10)}|${normalizedTeamName(match?.homeTeamName)}|${normalizedTeamName(match?.awayTeamName)}`)).size;
  return { archived, appliedKeys, sufficient: archived >= appliedKeys };
}

// De vier competities met oneven gespeeld/DV-DT ontstonden door archiefresultaten
// die bovenop een niet-providerstand werden geteld. Herbouw die tafels uit de
// unieke, afgeronde dagwedstrijden en valideer daarna opnieuw. Alleen schrijven
// als de herbouw aantoonbaar minder fouten oplevert.
if (audit.errors.length && !rebuildDisabled) {
  rebuild.attempted = true;
  const completedMatches = collectArchivedMatches();
  rebuild.archivedMatches = completedMatches.length;
  for (const error of audit.errors) {
    const label = String(error).split(":")[0];
    if (label && !rebuild.coverage[label]) rebuild.coverage[label] = archivedCoverage(completedMatches, label);
  }
  if (Object.values(rebuild.coverage).some((coverage) => !coverage.sufficient)) {
    rebuild.note = "Dagarchief dekt niet alle reeds toegepaste duels; veilige herbouw vanaf nul overgeslagen. Gebruik een vollediger archief of Neon.";
  }
  if (completedMatches.length) {
    let merged = null;
    try {
      merged = mergeCatalogStandings(standings, catalog, completedMatches);
    } catch (error) {
      console.warn(`[standings-integrity] rebuild mislukt: ${error?.message || error}`);
    }
    const candidate = merged ? { ...standings, ...merged } : null;
    const candidateAudit = candidate ? auditCurrentStandings(candidate) : null;
    if (candidateAudit && candidateAudit.errors.length < audit.errors.length) {
      for (const key of Object.keys(standings)) delete standings[key];
      Object.assign(standings, candidate);
      standingsExport.standings = standings;
      fs.writeFileSync(path.join(root, "data/standings.json"), JSON.stringify(standingsExport));
      audit = candidateAudit;
      rebuild.applied = true;
      console.log(`[standings-integrity] rebuilt standings from ${completedMatches.length} archived matches; errors ${rebuild.errorsBefore} -> ${audit.errors.length}`);
    }
  }
  rebuild.errorsAfter = audit.errors.length;
}

// Quarantaine per competitie: blijft een tabel structureel inconsistent
// (oneven totaal gespeeld, DV != DT of gespeeld != W+G+V) terwijl herbouw niet
// kan, dan wordt alleen die tabel uit publicatie gehaald. Een verkeerde stand is
// erger dan geen stand: ranglijst, doelsaldo en vormvoorspellingen mogen niet op
// halverwege bijgewerkte teams leunen.
const quarantined = [];
if (audit.errors.length && !quarantineDisabled) {
  const structuralErrors = audit.errors.filter((message) =>
    /oneven totaal gespeeld|verschilt van DT|gespeeld != W\+G\+V/.test(String(message))
  );
  for (const error of structuralErrors) {
    const label = String(error).split(":")[0];
    const key = `label:${label}`;
    if (!label || !standings[key]) continue;
    const previous = audit.competitions.find((item) => item.label === label) || null;
    delete standings[key];
    quarantined.push({ label, reason: String(error), previous });
  }
  if (quarantined.length) {
    standingsExport.standings = standings;
    fs.writeFileSync(path.join(root, "data/standings.json"), JSON.stringify(standingsExport));
    audit = auditCurrentStandings(standings);
    const quarantinedLabels = new Set(quarantined.map((item) => item.label));
    audit.errors = audit.errors.filter((message) => !quarantinedLabels.has(String(message).split(":")[0]));
    for (const item of quarantined) {
      if (item.previous) audit.competitions.push({ ...item.previous, valid: false, quarantined: true });
    }
    audit.warnings.push(
      ...quarantined.map((item) => `${item.label}: stand in quarantaine (${item.reason}); niet gepubliceerd tot de standenimport weer sluitend is`)
    );
    console.warn(`[standings-integrity] ${quarantined.length} stand(en) in quarantaine gezet; de rest van de keten blijft doorlopen.`);
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  season: catalog.season || null,
  activeCompetitions: ACTIVE_COMPETITIONS.length,
  checkedCompetitions: audit.competitions.length,
  passed: audit.errors.length === 0,
  errors: audit.errors,
  warnings: audit.warnings,
  competitions: audit.competitions,
  quarantined: quarantined.map((item) => ({ label: item.label, reason: item.reason })),
  rebuild,
};

fs.mkdirSync(path.join(root, "monitor"), { recursive: true });
fs.writeFileSync(path.join(root, "monitor", "standings-integrity.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(`[standings-integrity] ${report.passed ? "PASS" : "FAIL"}: ${audit.competitions.length}/${ACTIVE_COMPETITIONS.length} competities, ${audit.errors.length} fouten, ${audit.warnings.length} waarschuwingen, ${report.quarantined.length} in quarantaine`);
for (const error of audit.errors) console.error(`[standings-integrity] ${error}`);
for (const warning of audit.warnings) console.warn(`[standings-integrity] ${warning}`);
if (!report.passed) process.exitCode = 1;
