import fs from "node:fs";

const file = "scripts/import-free-sources.js";
const source = fs.readFileSync(file, "utf8");
const start = source.indexOf("async function upsertClub(");
const end = source.indexOf("async function footballDataAlreadyImported(", start);
if (start < 0 || end < 0) throw new Error("upsertClub block not found");
const replacement = fs.readFileSync(".github/tmp-upsert-club-new.txt", "utf8").trimEnd();
fs.writeFileSync(file, `${source.slice(0, start)}${replacement}\n\n${source.slice(end)}`);
console.log("upsertClub patched");
