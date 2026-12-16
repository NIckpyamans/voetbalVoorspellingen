import { execFileSync } from "node:child_process";
import { getSql, loadLocalEnv } from "../shared/database.js";

loadLocalEnv(process.cwd());
const sql = getSql();
if (!sql) {
  console.error("DATABASE_URL ontbreekt");
  process.exit(2);
}

function runNode(args, env = process.env) {
  return execFileSync(process.execPath, args, {
    env,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
}
function parseJsonOutput(output) {
  return JSON.parse(output.slice(output.indexOf("{")));
}

const cleanupOutput = runNode(["scripts/merge-source-clubs.js"]);
const cleanupResult = parseJsonOutput(cleanupOutput);
console.log(JSON.stringify({ step: "cleanup-merge-source-clubs", result: cleanupResult }, null, 2));

const before = await sql.query("select club_id, name from clubs where country_id = 'italy' order by club_id");
const beforeIds = new Set(before.map((row) => row.club_id));
console.log(JSON.stringify({ step: "before", italyClubs: before.length, udinese: before.filter((row) => /udinese/i.test(row.name) || /udinese/i.test(row.club_id)) }, null, 2));

const importOutput = runNode(["scripts/import-free-sources.js", "--source=openfootball", "--league=it.1"], { ...process.env, FREE_SOURCE_IMPORT_LIMIT: "1" });
const importResult = parseJsonOutput(importOutput);
console.log(JSON.stringify({ step: "import", openFootball: importResult.openFootball }, null, 2));
if (!importResult.openFootball || importResult.openFootball.matches < 1) throw new Error("OpenFootball-import verwerkte geen wedstrijd");

const after = await sql.query("select club_id, name from clubs where country_id = 'italy' order by club_id");
const newClubs = after.filter((row) => !beforeIds.has(row.club_id));
const aliases = await sql.query("select ca.club_id, ca.alias, ca.normalized_alias from club_aliases ca join clubs c on c.club_id = ca.club_id where c.country_id = 'italy' and ca.normalized_alias in ('udinese-calcio', 'udinese') order by ca.normalized_alias, ca.club_id");
const matches = await sql.query("select match_id, home_club_id, away_club_id from matches where match_id = 'of-it.1-2026-08-22-11a28458661fdca45b4f'");
console.log(JSON.stringify({ step: "after", newClubs, aliases, matches }, null, 2));
if (newClubs.length) throw new Error(`upsertClub maakte nieuwe clubrijen aan: ${newClubs.map((row) => row.club_id).join(", ")}`);
if (matches.length !== 1) throw new Error(`Verwachtte exact 1 OpenFootball-wedstrijd, kreeg ${matches.length}`);
if (matches[0].home_club_id !== "club-italy-udinese") throw new Error(`Wedstrijd gebruikt niet de canonieke Udinese-club: ${JSON.stringify(matches)}`);
if (matches[0].away_club_id !== "club-italy-como-1907") throw new Error(`Wedstrijd gebruikt niet de canonieke Como-club: ${JSON.stringify(matches)}`);

const mergeOutput = runNode(["scripts/merge-source-clubs.js"]);
const mergeResult = parseJsonOutput(mergeOutput);
console.log(JSON.stringify({ step: "merge-source-clubs", result: mergeResult }, null, 2));
if (mergeResult.mergedGroups !== 0) throw new Error(`merge-source-clubs moest 0 groepen mergen, kreeg ${mergeResult.mergedGroups}`);
console.log("OK: upsertClub hergebruikte bestaande canonieke clubs via aliases en merge-source-clubs had 0 groepen.");
