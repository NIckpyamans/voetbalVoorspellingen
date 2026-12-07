import { isCompleteBalancedTable } from "./standingsIntegrity.js";
import { deriveStandingZones } from "./standingZones.js";

function normalizedTeamName(value) {
  const normalized = String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[ø]/g, "o")
    .replace(/[ł]/g, "l")
    .replace(/[æ]/g, "ae")
    .replace(/[œ]/g, "oe")
    .replace(/[đð]/g, "d")
    .replace(/[þ]/g, "th")
    .replace(/[ı]/g, "i")
    .replace(/ß/g, "ss")
    .replace(/\b(fc|afc|sc|cf|ac|sv|fk|kv|kvc|kaa|rc|rkc)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const aliases = {
    "bayern munchen": "bayern",
    "bayern munich": "bayern",
    "1 koln": "cologne",
    "koln": "cologne",
    "cologne": "cologne",
    "hamburger": "hamburg",
    "hamburg": "hamburg",
    "hertha berlin": "hertha",
    "hertha bsc": "hertha",
    "rennes": "rennes",
    "stade rennais": "rennes",
    "inter": "internazionale",
    "inter milan": "internazionale",
    "psg": "paris saint germain",
    "paris sg": "paris saint germain",
    "man city": "manchester city",
    "man utd": "manchester united",
    "man united": "manchester united",
    "spurs": "tottenham hotspur",
    "wolves": "wolverhampton wanderers",
    "hapoel be er": "hapoel beer sheva",
  };
  return aliases[normalized] || normalized;
}

// Alleen bij een dubbelzinnig los token is matchen te riskant.
const AMBIGUOUS_SINGLE_TEAM_TOKENS = new Set([
  "paris", "manchester", "milan", "madrid", "london", "rome", "turin",
  "munich", "munchen", "glasgow", "lisbon", "porto", "athens", "istanbul",
  "moscow", "kyiv", "barcelona", "seville", "valencia", "real", "atletico",
  "dynamo", "dinamo", "olympique",
  "united", "city", "town", "rovers", "wanderers", "reserves", "women",
  "ladies", "academy", "youth",
]);

function sameTeam(left, right) {
  const a = normalizedTeamName(left);
  const b = normalizedTeamName(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const aTokens = a.split(" ").filter(Boolean);
  const bTokens = b.split(" ").filter(Boolean);
  const [shorterTokens, longerTokens] = aTokens.length <= bTokens.length ? [aTokens, bTokens] : [bTokens, aTokens];
  const shorter = shorterTokens.join(" ");
  const longer = longerTokens.join(" ");
  if (shorter.length < 3) return false;
  // Eén token matcht een langer team (PSV -> PSV Eindhoven, Brighton ->
  // Brighton & Hove Albion, Heidenheim -> 1. FC Heidenheim 1846). Alleen
  // dubbelzinnige steden mogen niet op één token matchen: "Paris" uit Paris FC
  // zou anders Paris Saint-Germain worden.
  if (shorterTokens.length === 1) {
    if (AMBIGUOUS_SINGLE_TEAM_TOKENS.has(shorterTokens[0])) return false;
    return longerTokens.length > 1 && longerTokens.includes(shorterTokens[0]);
  }
  return (` ${longer} `).includes(` ${shorter} `);
}

function numericRow(row, fallback = {}) {
  return {
    ...fallback,
    ...row,
    p: Number(row?.p || 0),
    w: Number(row?.w || 0),
    d: Number(row?.d || 0),
    l: Number(row?.l || 0),
    gf: Number(row?.gf || 0),
    ga: Number(row?.ga || 0),
    pts: Number(row?.pts || 0),
  };
}

function standingStrength(standing) {
  return (standing?.rows || []).reduce((sum, row) => sum + Number(row?.p || 0), 0) * 100 + (standing?.rows || []).length;
}

function seasonStartDate(season) {
  const startYear = String(season || "").match(/^(\d{4})/)?.[1];
  return startYear ? `${startYear}-07-01` : null;
}

function standingBelongsToSeason(standing, season) {
  if (!standing?.rows?.length) return false;
  const expectedSeason = String(season || "").trim();
  const standingSeason = String(standing?.season || standing?.seasonLabel || "").trim();
  if (standingSeason) {
    const normalizedExpected = expectedSeason.replace("-", "/");
    if (standingSeason !== expectedSeason && standingSeason !== normalizedExpected) return false;
  }

  const startDate = seasonStartDate(expectedSeason);
  if (!startDate) return true;
  const resultDates = (Array.isArray(standing?.resultKeys) ? standing.resultKeys : [])
    .map((key) => String(key || "").split("|")[0])
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date));
  if (resultDates.some((date) => date < startDate)) return false;

  const hasPlayedMatches = (standing.rows || []).some((row) => Number(row?.p || 0) > 0);
  if (hasPlayedMatches && !standingSeason && resultDates.length === 0) return false;
  return true;
}

function sortRows(rows) {
  return rows.sort((left, right) =>
    Number(right.pts || 0) - Number(left.pts || 0) ||
    (Number(right.gf || 0) - Number(right.ga || 0)) - (Number(left.gf || 0) - Number(left.ga || 0)) ||
    Number(right.gf || 0) - Number(left.gf || 0) ||
    String(left.team || "").localeCompare(String(right.team || ""))
  ).map((row, index) => ({ ...row, pos: index + 1 }));
}

function completedScore(match) {
  if (String(match?.status || "").toUpperCase() !== "FT") return null;
  const explicitHome = Number(match?.homeScore);
  const explicitAway = Number(match?.awayScore);
  if (Number.isFinite(explicitHome) && Number.isFinite(explicitAway)) {
    return { homeGoals: explicitHome, awayGoals: explicitAway };
  }
  const parsed = String(match?.score || "").match(/^(\d+)\s*-\s*(\d+)$/);
  if (!parsed) return null;
  return { homeGoals: Number(parsed[1]), awayGoals: Number(parsed[2]) };
}

function resultWasApplied(resultKeys, date, home, away) {
  return [...resultKeys].some((key) => {
    const [keyDate, keyHome, keyAway] = String(key || "").split("|");
    return keyDate === date && sameTeam(keyHome, home) && sameTeam(keyAway, away);
  });
}

function resultKeyBelongsToRows(key, rows) {
  const [, home, away] = String(key || "").split("|");
  return Boolean(home && away && rows.some((row) => sameTeam(row.team, home)) && rows.some((row) => sameTeam(row.team, away)));
}

function composeSource(baseSource, hasBaseResults, appliedResults) {
  const rawParts = String(baseSource || "").split("+").map((part) => part.trim()).filter(Boolean);
  const parts = hasBaseResults
    ? rawParts
    : rawParts.filter((part) => ["fotmob", "sofascore", "espn"].some((provider) => part.toLowerCase().includes(provider)));
  const withoutCatalog = parts.filter((part) => part !== "competition-catalog" && part !== "competition-catalog-zero");
  return [...new Set([
    ...(withoutCatalog.length ? withoutCatalog : ["competition-catalog-zero"]),
    "competition-catalog",
    appliedResults > 0 ? "split-day-results" : null,
  ].filter(Boolean))].join(" + ");
}

function applyCompletedResults(rows, resultKeys, matches, label) {
  let applied = 0;
  let skipped = 0;
  let lastResultDate = null;
  const seen = new Set();
  for (const match of matches || []) {
    if (String(match?.league || "") !== label) continue;
    const score = completedScore(match);
    if (!score) continue;
    const date = String(match?.date || match?.kickoff || "").slice(0, 10);
    if (!date) continue;
    // Hetzelfde fixture kan in meerdere dagbestanden staan; alleen de eerste
    // keer meetellen. Zowel de wedstrijdidentiteit (datum + clubs) als een
    // aanwezige provider-ID dedupliceert, zodat een andere provider-ID het
    //zelfde duel niet nog eens optelt.
    const identityKey = `${date}|${normalizedTeamName(match?.homeTeamName)}|${normalizedTeamName(match?.awayTeamName)}`;
    const providerKey = match?.id || match?.matchId ? `id:${match.id || match.matchId}` : null;
    if (seen.has(identityKey) || (providerKey && seen.has(providerKey))) continue;
    seen.add(identityKey);
    if (providerKey) seen.add(providerKey);
    if (resultWasApplied(resultKeys, date, match.homeTeamName, match.awayTeamName)) continue;
    const homeIndex = rows.findIndex((row) => sameTeam(row.team, match?.homeTeamName));
    const awayIndex = rows.findIndex((row) => sameTeam(row.team, match?.awayTeamName));
    if (homeIndex < 0 || awayIndex < 0 || homeIndex === awayIndex) {
      // Zichtbaar houden welke archiefduels niet aan een catalogusclub zijn te
      // koppelen; dat wijst op een ontbrekende clubalias of een verkeerde league.
      skipped += 1;
      continue;
    }

    const home = rows[homeIndex];
    const away = rows[awayIndex];
    home.p += 1;
    away.p += 1;
    home.gf += score.homeGoals;
    home.ga += score.awayGoals;
    away.gf += score.awayGoals;
    away.ga += score.homeGoals;
    if (score.homeGoals > score.awayGoals) {
      home.w += 1;
      away.l += 1;
      home.pts += 3;
    } else if (score.homeGoals < score.awayGoals) {
      away.w += 1;
      home.l += 1;
      away.pts += 3;
    } else {
      home.d += 1;
      away.d += 1;
      home.pts += 1;
      away.pts += 1;
    }
    resultKeys.add(`${date}|${normalizedTeamName(match.homeTeamName)}|${normalizedTeamName(match.awayTeamName)}`);
    applied += 1;
    if (!lastResultDate || date > lastResultDate) lastResultDate = date;
  }
  return { applied, skipped, lastResultDate };
}

export function mergeCatalogStandings(existingStandings = {}, catalog = {}, completedMatches = []) {
  const existingEntries = Object.entries(existingStandings || {});
  const usedLabels = new Set();
  const merged = {};
  const updated = Date.parse(String(catalog?.generatedAt || "")) || Date.now();

  for (const competition of catalog?.competitions || []) {
    if (!Array.isArray(competition?.teams) || competition.teams.length === 0) continue;
    const label = String(competition.league || "").trim();
    if (!label) continue;
    const canonicalBase = existingStandings?.[`label:${label}`];
    const candidates = existingEntries
      .filter(([, standing]) => String(standing?.label || "").trim() === label)
      .map(([, standing]) => standing)
      .filter((standing) => standingBelongsToSeason(standing, catalog?.season))
      .sort((left, right) => standingStrength(right) - standingStrength(left));
    // Een genulde stand (seizoensreset of lege catalogus) mag een stand met
    // gespeelde duels nooit vervangen; anders begint elk seizoen weer op nul.
    const playedRows = (standing) =>
      (standing?.rows || []).reduce((sum, row) => sum + Number(row?.p || 0), 0);
    const canonicalPlayed = playedRows(canonicalBase);
    const filledCandidate = candidates.find((standing) => playedRows(standing) > 0) || null;
    const hasVerifiedProviderCupTable = (standing) =>
      competition.type === "cup" &&
      label.startsWith("Europe -") &&
      ["fotmob", "sofascore", "espn"].some((source) => String(standing?.source || "").toLowerCase().includes(source)) &&
      isCompleteBalancedTable(standing?.rows, competition.teams, sameTeam);
    const acceptsStanding = competition.type !== "cup" || competition.membershipStatus === "provider_confirmed" ||
      hasVerifiedProviderCupTable(canonicalBase) || candidates.some(hasVerifiedProviderCupTable);
    const base = !acceptsStanding
      ? null
      : standingBelongsToSeason(canonicalBase, catalog?.season) && (competition.type !== "cup" || competition.membershipStatus === "provider_confirmed" || hasVerifiedProviderCupTable(canonicalBase))
        ? canonicalPlayed > 0 || !filledCandidate
          ? canonicalBase
          : filledCandidate
        : candidates.find((standing) => competition.type !== "cup" || competition.membershipStatus === "provider_confirmed" || hasVerifiedProviderCupTable(standing)) || null;
    const acceptedProviderCupTable = hasVerifiedProviderCupTable(base);
    const baseRows = Array.isArray(base?.rows) ? base.rows : [];
    const consumed = new Set();
    const rows = competition.teams.map((team, index) => {
      const matchedIndex = baseRows.findIndex((row, rowIndex) => !consumed.has(rowIndex) && sameTeam(row?.team, team));
      if (matchedIndex >= 0) consumed.add(matchedIndex);
      const existing = matchedIndex >= 0 ? baseRows[matchedIndex] : null;
      return numericRow(existing, {
        pos: index + 1,
        team,
        teamId: `catalog:${competition.slug}:${normalizedTeamName(team).replace(/\s+/g, "-")}`,
      });
    });
    if (competition.type !== "cup" && competition.membershipStatus !== "provider_confirmed") {
      for (let index = 0; index < baseRows.length; index += 1) {
        if (consumed.has(index)) continue;
        const row = numericRow(baseRows[index]);
        if (row.p > 0 && !rows.some((item) => sameTeam(item.team, row.team))) rows.push(row);
      }
    }
    const hasBaseResults = rows.some((row) => Number(row.p || 0) > 0);
    const resultKeys = new Set(
      (Array.isArray(base?.resultKeys) ? base.resultKeys : []).filter((key) => resultKeyBelongsToRows(key, rows))
    );
    const baseSource = String(base?.source || "").toLowerCase();
    // Een providerstand is alleen gezaghebbend zolang hij intern klopt. Een
    // "fotmob + live-match-overlay"-tabel die oneven is of waarvan DV != DT is
    // geen betrouwbare providerstand meer en moet uit het archief worden
    // herbouwd.
    const basePlayed = rows.reduce((sum, row) => sum + Number(row.p || 0), 0);
    const baseGoalsFor = rows.reduce((sum, row) => sum + Number(row.gf || 0), 0);
    const baseGoalsAgainst = rows.reduce((sum, row) => sum + Number(row.ga || 0), 0);
    // Alleen een tabel met alle catalogusclubs is als geheel te beoordelen;
    // een gedeeltelijke providerstand mist nu eenmaal tegendoelpunten en mag
    // daarom niet als "kapot" worden herbouwd.
    const baseCoversCatalog = competition.teams.every((team) => baseRows.some((row) => sameTeam(row.team, team)));
    const totalsBalanced = basePlayed % 2 === 0 && baseGoalsFor === baseGoalsAgainst;
    const providerSourced = ["fotmob", "sofascore", "espn"].some((source) => baseSource.includes(source));
    // Een providerstand die zelf al met dagresultaten is aangevuld, is niet meer
    // onaantastbaar: juist daarop ontstonden de dubbele uitslagen.
    const modifiedByOverlay = /split-day-results|live-match-overlay/.test(baseSource);
    const baseIsBalanced = providerSourced && !modifiedByOverlay && !baseCoversCatalog ? true : totalsBalanced;
    const hasAuthoritativeProviderStanding = providerSourced && baseIsBalanced;
    const mayApplyLeagueResults =
      (competition.type !== "cup" || competition.membershipStatus === "provider_confirmed") &&
      !hasAuthoritativeProviderStanding;
    // Een niet-providerstand met gespeelde duels maar afwijkende resultKeys is
    // niet betrouwbaar. Herbouw alleen vanaf nul als het dagarchief dezelfde
    // unieke duels dekt; anders blijft de stand staan en faalt de audit zichtbaar
    // in plaats van stil een kortere seizoenstand te publiceren.
    const expectedArchiveMatches = Math.floor(rows.reduce((sum, row) => sum + Number(row.p || 0), 0) / 2);
    const archivedForLabel = (completedMatches || []).filter((match) =>
      String(match?.league || "") === label && completedScore(match)
    );
    const archiveIdentityCount = new Set(archivedForLabel.map((match) =>
      `${String(match?.date || match?.kickoff || "").slice(0, 10)}|${normalizedTeamName(match?.homeTeamName)}|${normalizedTeamName(match?.awayTeamName)}`
    )).size;
    const hasArchivedResultsForLabel = archiveIdentityCount > 0;
    // Het dagarchief is een retentievenster. Alleen vanaf nul herbouwen als het
    // minstens dezelfde unieke duels kent als de stand al als toegepast kent;
    // anders zou een korter archief de seizoenstand stil verkleinen.
    // Het dagarchief is een retentievenster. Alleen vanaf nul herbouwen als het
    // de hele gepubliceerde seizoenstand dekt, niet slechts de overgebleven keys;
    // anders verkleint een kort archief een gevulde stand stil naar enkele duels.
    const hasArchiveCoverage = archiveIdentityCount >= Math.max(resultKeys.size, expectedArchiveMatches);
    // Te weinig keys = dubbel geteld of onvolledige herkomst; te veel keys =
    // de stand mist uitslagen die de provider al als afgerond kent. Beide
    // gevallen worden uit het archief herbouwd. Zonder enige key bewaren we
    // een verder gezonde stand: het archief kan een korter venster hebben.
    const resultKeyMismatch = resultKeys.size > 0 && resultKeys.size !== expectedArchiveMatches;
    const rebuildFromArchive = mayApplyLeagueResults && hasArchivedResultsForLabel && hasArchiveCoverage &&
      expectedArchiveMatches > 0 && (resultKeyMismatch || !baseIsBalanced);
    if (rebuildFromArchive) {
      for (const row of rows) {
        row.p = 0;
        row.w = 0;
        row.d = 0;
        row.l = 0;
        row.gf = 0;
        row.ga = 0;
        row.pts = 0;
      }
      resultKeys.clear();
    }
    const baseHadTrustedResults = hasBaseResults && !rebuildFromArchive;
    const appliedResults = mayApplyLeagueResults
      ? applyCompletedResults(rows, resultKeys, completedMatches, label)
      : { applied: 0, skipped: 0, lastResultDate: null };
    const catalogSource = { source: "competition-catalog", rows: competition.teams.length };
    const resultSource = appliedResults.applied > 0
      ? [{ source: "split-day-results", rows: rows.length, results: appliedResults.applied }]
      : [];
    merged[`label:${label}`] = {
      ...(base || {}),
      label,
      season: catalog?.season || base?.season || null,
      preliminary: Boolean(base?.preliminary),
      rows: acceptedProviderCupTable
        ? rows.map((row) => ({ ...row, pos: Number(baseRows.find((candidate) => sameTeam(candidate?.team, row.team))?.pos || row.pos) }))
          .sort((left, right) => Number(left.pos || 0) - Number(right.pos || 0))
        : sortRows(rows),
      updated: Math.max(Number(base?.updated || 0), updated),
      source: acceptedProviderCupTable || competition.type !== "cup"
        ? composeSource(base?.source, baseHadTrustedResults, appliedResults.applied)
        : "competition-catalog-zero + competition-catalog",
      sources: [...new Map(
        [...(Array.isArray(base?.sources) ? base.sources : []), catalogSource, ...resultSource]
          .map((source) => [`${source?.source || "unknown"}:${source?.rows || 0}:${source?.results || 0}`, source])
      ).values()],
      resultKeys: [...resultKeys],
      lastResultDate: appliedResults.lastResultDate || base?.lastResultDate || null,
      meta: {
        ...(base?.meta || {}),
        format: competition.format,
        zones: deriveStandingZones(label, rows.length, competition.format).zones,
        notes: [...new Set([
          ...(Array.isArray(base?.meta?.notes) ? base.meta.notes : [])
            .filter((note) => !/niet gekoppeld aan een catalogusclub/.test(String(note || ""))),
          `${rows.length}/${competition.expectedTeams || rows.length} teams uit de competitiecatalogus; uitslagen worden erbovenop verwerkt.`,
          ...(appliedResults.skipped > 0
            ? [`${appliedResults.skipped} archiefduel(s) niet gekoppeld aan een catalogusclub; controleer clubaliassen.`]
            : []),
          competition.membershipStatus === "provider_confirmed"
            ? "Niet-herkende clubs worden geweigerd om vervuiling tussen competities te voorkomen."
            : competition.type === "cup" && base?.preliminary
              ? "Voorlopige provider-volgorde, geen actuele gespeelde stand; kwalificatieduels tellen niet mee."
              : competition.type === "cup" && hasVerifiedProviderCupTable(base)
                ? "Actuele Europese league-phase-stand uit een wedstrijdprovider."
                : competition.type === "cup"
                  ? "Voorlopige UEFA-deelnemers: kwalificatieduels tellen niet mee in de league-phase-stand."
                : "Voorlopige deelnemers kunnen worden aangevuld vanuit betrouwbare uitslagen.",
        ])],
      },
    };
    usedLabels.add(label);
  }

  return merged;
}

export { normalizedTeamName, sameTeam, standingBelongsToSeason };
