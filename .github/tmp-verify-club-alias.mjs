import { getSql, loadLocalEnv } from "../shared/database.js";

loadLocalEnv(process.cwd());
const sql = getSql();
if (!sql) {
  console.error("DATABASE_URL ontbreekt");
  process.exit(2);
}

function slug(value) {
  return String(value || "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-");
}
const NAME_EQUIVALENTS = new Map(Object.entries({
  "afc-bournemouth": "bournemouth", "brighton-hove-albion": "brighton", "man-city": "manchester-city", "man-united": "manchester-united",
  "newcastle": "newcastle-united", "nottm-forest": "nottingham-forest", "spurs": "tottenham-hotspur", "tottenham": "tottenham-hotspur",
  "west-ham": "west-ham-united", "wolves": "wolverhampton-wanderers", "ajax": "afc-ajax", "az": "az-alkmaar",
  "feyenoord": "feyenoord-rotterdam", "groningen": "fc-groningen", "twente": "fc-twente", "utrecht": "fc-utrecht",
  "alaves": "deportivo-alaves", "leeds": "leeds-united", "paris-sg": "paris-saint-germain",
}));
function canonicalNameKey(name) {
  const compact = slug(name).replace(/(^|-)(football-club|futbol-club|club-de-futbol|fc|afc|cf|sc|ssc|ac|as|calcio)(-|$)/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return NAME_EQUIVALENTS.get(slug(name)) || NAME_EQUIVALENTS.get(compact) || compact;
}

const allClubs = await sql.query("select club_id, name, country_id, country_name from clubs order by country_id, name");
const groups = new Map();
for (const club of allClubs) {
  const countryKey = club.country_id || slug(club.country_name || "international");
  const nameKey = canonicalNameKey(club.name);
  const key = `${countryKey}|${nameKey}`;
  const group = groups.get(key) || [];
  group.push(club);
  groups.set(key, group);
}
const pendingGroups = [];
for (const [key, group] of groups.entries()) {
  const [countryKey, nameKey] = key.split("|");
  const canonicalClubId = `club-${countryKey}-${nameKey}`;
  if (group.length === 1 && group[0].club_id === canonicalClubId) continue;
  pendingGroups.push({ key, canonicalClubId, clubs: group.map((club) => ({ club_id: club.club_id, name: club.name })) });
}
const swanseaClubs = await sql.query("select club_id, name, country_id from clubs where club_id ilike '%swansea%' or name ilike '%swansea%' order by club_id");
const swanseaAliases = await sql.query("select club_id, alias, normalized_alias, source from club_aliases where club_id ilike '%swansea%' or normalized_alias ilike '%swansea%' order by club_id, normalized_alias");
console.log(JSON.stringify({ pendingCount: pendingGroups.length, pendingKeys: pendingGroups.map((group) => group.key), swanseaGroups: pendingGroups.filter((group) => group.key.includes("swansea")), swanseaClubs, swanseaAliases }, null, 2));
throw new Error("inspect only");
