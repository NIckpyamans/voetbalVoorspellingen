// Alleen echte knock-out- of play-offduels horen in het bekerschema. Een
// Europese league-phasewedstrijd is geen bekerduel, en "play-off druk" in de
// context van een gewone competitiewedstrijd is dat ook niet.
const KNOCKOUT_ROUND_PATTERN = /(knock[\s-]?out|play[\s-]?offs?|tweeluik|two[\s-]?leg|round of 16|laatste 16|achtste|kwart|quarter|halve|semi|finale?)/i;
const DOMESTIC_CUP_PATTERN = /(^|[\s-])(beker|cup|pokal|copa|coupe)([\s-]|$)/i;
const LEAGUE_PHASE_PATTERN = /(league phase|groepsfase|championship|world cup)/i;

function isCupLike(match) {
  const league = String(match?.league || "").toLowerCase();
  const summary = String(match?.context?.summary || "").toLowerCase();
  const round = String(match?.roundLabel || match?.aggregate?.roundLabel || "").toLowerCase();
  if (!league) return false;
  // Europese toernooien krijgen hun knock-outbracket uit ESPN. League-phase-
  // duels hebben vaak als context "knock-out" en horen hier niet in.
  if (/^europe\s*-/.test(league)) return false;
  // "topstrijd - play-off druk" is een competitiewedstrijd met play-offbelang,
  // geen play-offduel.
  if (/play-?off druk/.test(summary)) return false;
  if (match?.aggregate?.active) return true;
  if (KNOCKOUT_ROUND_PATTERN.test(round)) return true;
  if (/(knock-?out|tweeluik|two-leg|aggregate)/i.test(summary)) return true;
  if (/\bplay-?offs?\b/i.test(summary)) return true;
  return DOMESTIC_CUP_PATTERN.test(league) && !LEAGUE_PHASE_PATTERN.test(league);
}

function toCupItem(match) {
  return {
    league: match.league || "Bekertoernooi",
    roundLabel: match.roundLabel || match.aggregate?.roundLabel || "Knock-out",
    stakes: match.context?.stakes || match.context?.summary || null,
    matchId: match.id,
    kickoff: match.kickoff || null,
    homeTeamName: match.homeTeamName,
    awayTeamName: match.awayTeamName,
    aggregate: match.aggregate || null,
    score: match.score || null,
    status: match.status || "NS",
  };
}

export function buildCupSheetsFromMatches(store) {
  const sheets = {};
  const allMatches = Array.isArray(store?.matches)
    ? store.matches
    : Object.values(store?.matches || {}).flat();
  const seenMatchIds = new Set();
  for (const match of allMatches) {
    if (!match || !isCupLike(match)) continue;
    const item = toCupItem(match);
    if (item.matchId && seenMatchIds.has(item.matchId)) continue;
    if (item.matchId) seenMatchIds.add(item.matchId);
    const round = String(item.roundLabel || "Knock-out");
    if (!sheets[item.league]) sheets[item.league] = { league: item.league, rounds: {} };
    if (!sheets[item.league].rounds[round]) sheets[item.league].rounds[round] = [];
    sheets[item.league].rounds[round].push(item);
  }
  return sheets;
}

export function mergeCupSheets(previous = {}, current = {}) {
  const merged = structuredClone(previous || {});
  for (const [league, sheet] of Object.entries(current || {})) {
    if (!merged[league]) merged[league] = { league, rounds: {} };
    for (const [round, items] of Object.entries(sheet?.rounds || {})) {
      const byId = new Map((merged[league].rounds?.[round] || []).map((item) => [item.matchId, item]));
      for (const item of items || []) byId.set(item.matchId, item);
      merged[league].rounds[round] = [...byId.values()].sort((a, b) =>
        String(a.kickoff || "").localeCompare(String(b.kickoff || ""))
      );
    }
  }
  return merged;
}
