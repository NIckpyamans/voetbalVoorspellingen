// Begrensd lezen van het dagarchief (data/days/*.json).
//
// Waarom dit bestaat: collect-upcoming-team-form.js las ALLE dagbestanden met
// .map(readJson) in één keer in het geheugen voordat er iets gefilterd werd.
// Op een runner met de standaard 4 GB heap liep dat vast ("Ineffective
// mark-compacts near heap limit") terwijl er per team maar een handvol duels
// nodig is. Deze helper leest bestand voor bestand, houdt alleen de duels die de
// aanvrager nodig heeft en laat de rest van de dagpayload direct vrijkomen.

import fs from "node:fs";
import path from "node:path";

export const DAY_FILE_PATTERN = /^\d{4}-\d{2}-\d{2}\.json$/;

export function listDayFiles(dir, { since = null, until = null, maxDays = null } = {}) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return [];
  }
  let files = entries
    .filter((name) => DAY_FILE_PATTERN.test(name))
    .map((name) => ({ date: name.slice(0, 10), file: path.join(dir, name) }))
    .filter((entry) => (!since || entry.date >= since) && (!until || entry.date <= until))
    .sort((left, right) => left.date.localeCompare(right.date));
  if (Number.isFinite(maxDays) && maxDays > 0 && files.length > maxDays) {
    files = files.slice(-maxDays);
  }
  return files;
}

/**
 * Leest één dagbestand en geeft alleen de duels terug.
 * @param {string} file
 * @param {{ keep?: ((match: any) => boolean) | null }} [options]
 * @returns {any[] | null} null als het bestand onleesbaar is
 */
export function readDayMatches(file, { keep = null } = {}) {
  let payload;
  try {
    payload = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  const matches = Array.isArray(payload?.matches) ? payload.matches : [];
  return typeof keep === "function" ? matches.filter(keep) : matches;
}

/**
 * Leest dagbestanden binnen een venster, één voor één.
 * Retourneert per dag alleen `{ date, matches }`, nooit de volledige payload.
 */
export function readDayPayloads(dir, { since = null, until = null, keep = null, maxDays = null } = {}) {
  const days = [];
  for (const { date, file } of listDayFiles(dir, { since, until, maxDays })) {
    const matches = readDayMatches(file, { keep });
    if (!matches || !matches.length) continue;
    days.push({ date, matches });
  }
  return days;
}
