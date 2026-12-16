import { execFileSync } from "node:child_process";
import { getSql, loadLocalEnv } from "../shared/database.js";

loadLocalEnv(process.cwd());
const sql = getSql();
if (!sql) {
  console.error("DATABASE_URL ontbreekt");
  process.exit(2);
}

const before = await sql.query("select club_id, name from clubs where country_id = 'italy' order by club_id");
const beforeIds = new Set(before.map((row) => row.club_id));
console.log(JSON.stringify({ step: "before", italyClubs: before.length, udinese: before.filter((row) => /udinese/i.test(row.name) || /udinese/i.test(row.club_id)) }, null, 2));

const importOutput = execFileSync(process.execPath, ["scripts/import-free-sources.js", "--source=openfootball", "--league=it.1"], {
  env: { ...process.env, FREE_SOURCE_IMPORT_LIMIT: "1" },
  encoding: "utf8",
  maxBuffer: 10 * 1024 * 1024,
});
const importResult = JSON.parse(importOutput.slice(importOutput.indexOf("{")));
console.log(JSON.stringify({ step: "import", openFootball: importResult.openFootball }, null, 2));
if (!importResult.openFootball || importResult.openFootball.matches < 1) throw new Error("OpenFootball-import verwerkte geen wedstrijd");

const after = await sql.query("select club_id, name from clubs where country_id = 'italy' order by club_id");
const newClubs = after.filter((row) => !beforeIds.has(row.club_id));
const aliases = await sql.query("select ca.club_id, ca.alias, ca.normalized_alias from club_aliases ca join clubs c on c.club_id = ca.club_id where c.country_id = 'italy' and ca.normalized_alias in ('udinese-calcio', 'udinese') order by ca.normalized_alias, ca.club_id");
const matches = await sql.query("select match_id, home_club_id, away_club_id from matches where match_id = 'of-it.1-2026-08-22-11a28458661fdca45b4f'");
console.log(JSON.stringify({ step: "after", newClubs, aliases, matches }, null, 2));
if (newClubs.length) throw new Error(`upsertClub maakte nieuwe clubrijen aan: ${newClubs.map((row) => row.club_id).join(", ")}`);
if (matches.length !== 1) throw new Error(`Verwachtte exact 1 OpenFootball-wedstrijd, kreeg ${matches.length}`);
const udineseClubId = aliases.find((row) => row.normalized_alias === "udinese")?.club_id || aliases[0]?.club_id;
if (!udineseClubId) throw new Error("Geen bestaande Udinese-club/alias gevonden");
if (matches[0].home_club_id !== udineseClubId) throw new Error(`Wedstrijd gebruikt niet de bestaande Udinese-club: ${JSON.stringify(matches)}`);

const mergeOutput = execFileSync(process.execPath, ["scripts/merge-source-clubs.js"], {
  env: process.env,
  encoding: "utf8",
  maxBuffer: 10 * 1024 * 1024,
});
const mergeResult = JSON.parse(mergeOutput.slice(mergeOutput.indexOf("{")));
console.log(JSON.stringify({ step: "merge-source-clubs", result: mergeResult }, null, 2));
if (mergeResult.mergedGroups !== 0) throw new Error(`merge-source-clubs moest 0 groepen mergen, kreeg ${mergeResult.mergedGroups}`);
console.log("OK: upsertClub hergebruikte bestaande clubs via aliases en merge-source-clubs had 0 groepen.");
