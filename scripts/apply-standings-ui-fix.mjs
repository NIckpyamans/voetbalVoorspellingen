import fs from "node:fs";

const patches = [
  {
    path: "api/standings.ts",
    replacements: [
      {
        from: `    const cupSheets =
      Object.keys(store.cupSheets || {}).length > 0
        ? store.cupSheets
        : buildCupSheetsFromMatches(store);`,
        to: `    // Bouw het bekerschema elke keer opnieuw uit de dagdata. De opgeslagen
    // store.cupSheets kan nog league-phasewedstrijden als "Knock-out" bevatten
    // (Europese competitie of "play-off druk" in een gewone competitie).
    const cupSheets = buildCupSheetsFromMatches({ matches: archivedSeasonMatches });`,
      },
      {
        from: `      knockoutOverview: store.knockoutOverview || {},
      cupSheets,`,
        to: `      knockoutOverview: store.knockoutOverview || {},
      knockoutBrackets: store.knockoutBrackets || {},
      cupSheets,`,
      },
      {
        from: `      knockoutOverview: {},
      cupSheets: {},`,
        to: `      knockoutOverview: {},
      knockoutBrackets: {},
      cupSheets: {},`,
      },
    ],
  },
  {
    path: "scripts/worker/archive.js",
    replacements: [
      {
        from: `function readExistingStandings(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"))?.standings || {};
  } catch {
    return {};
  }
}`,
        to: `function readExistingStandingsPayload(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) || {};
  } catch {
    return {};
  }
}

function readExistingStandings(filePath) {
  return readExistingStandingsPayload(filePath).standings || {};
}`,
      },
      {
        from: `  const standingsPath = path.join(splitDataDir, "standings.json");
  writeJsonFile(standingsPath, {
    standings: mergeStandingsWithoutShrinking(readExistingStandings(standingsPath), store.standings),
    knockoutOverview: store.knockoutOverview || {},
    cupSheets: store.cupSheets || {},`,
        to: `  const standingsPath = path.join(splitDataDir, "standings.json");
  const existingStandingsPayload = readExistingStandingsPayload(standingsPath);
  writeJsonFile(standingsPath, {
    standings: mergeStandingsWithoutShrinking(readExistingStandings(standingsPath), store.standings),
    knockoutOverview: store.knockoutOverview || {},
    // De uurlijkse standenbot schrijft de Europese brackets; de worker mag ze
    // niet wissen wanneer hij zijn eigen standenbestand opnieuw opbouwt.
    knockoutBrackets: store.knockoutBrackets || existingStandingsPayload.knockoutBrackets || {},
    cupSheets: store.cupSheets || {},`,
      },
    ],
  },
  {
    path: "components/StandingsView.tsx",
    replacements: [
      {
        from: `import React, { useEffect, useMemo, useState } from "react";`,
        to: `import React, { useEffect, useMemo, useState } from "react";
import KnockoutBracket, { type KnockoutBracketData } from "./KnockoutBracket";`,
      },
      {
        from: `  const [standings, setStandings] = useState<Record<string, LeagueStanding>>({});
  const [cupSheets, setCupSheets] = useState<Record<string, CupSheet>>({});`,
        to: `  const [standings, setStandings] = useState<Record<string, LeagueStanding>>({});
  const [cupSheets, setCupSheets] = useState<Record<string, CupSheet>>({});
  const [knockoutBrackets, setKnockoutBrackets] = useState<Record<string, KnockoutBracketData>>({});`,
      },
      {
        from: `        const nextStandings = data.standings || {};
        const nextCupSheets = data.cupSheets || {};
        setStandings(nextStandings);
        setCupSheets(nextCupSheets);`,
        to: `        const nextStandings = data.standings || {};
        const nextCupSheets = data.cupSheets || {};
        const nextKnockoutBrackets = data.knockoutBrackets || {};
        setStandings(nextStandings);
        setCupSheets(nextCupSheets);
        setKnockoutBrackets(nextKnockoutBrackets);`,
      },
      {
        from: `        const cupKeys = Object.keys(nextCupSheets);`,
        to: `        const cupKeys = [...new Set([...Object.keys(nextCupSheets), ...Object.keys(nextKnockoutBrackets)])]
          .sort((a, b) => a.localeCompare(b));`,
      },
      {
        from: `        if (cupKeys.length > 0) setSelectedCup(cupKeys[0]);`,
        to: `        if (cupKeys.length > 0) {
          const withBracket = cupKeys.find((key) => (nextKnockoutBrackets[key]?.stages || []).some((stage: any) => (stage?.ties || []).length > 0));
          setSelectedCup(withBracket || cupKeys[0]);
        }`,
      },
      {
        from: `  const sortedCupKeys = useMemo(() => {
    return Object.keys(cupSheets).sort((a, b) => a.localeCompare(b));
  }, [cupSheets]);`,
        to: `  const sortedCupKeys = useMemo(() => {
    const keys = new Set([...Object.keys(cupSheets), ...Object.keys(knockoutBrackets)]);
    return [...keys].sort((a, b) => {
      const aHasBracket = (knockoutBrackets[a]?.stages || []).some((stage) => (stage.ties || []).length > 0);
      const bHasBracket = (knockoutBrackets[b]?.stages || []).some((stage) => (stage.ties || []).length > 0);
      if (aHasBracket !== bHasBracket) return aHasBracket ? -1 : 1;
      return a.localeCompare(b);
    });
  }, [cupSheets, knockoutBrackets]);`,
      },
      {
        from: `  const currentStanding = selectedLeague ? standings[selectedLeague] : null;
  const currentCup = selectedCup ? cupSheets[selectedCup] : null;`,
        to: `  const currentStanding = selectedLeague ? standings[selectedLeague] : null;
  const currentCup = selectedCup ? cupSheets[selectedCup] : null;
  const currentBracket = selectedCup ? knockoutBrackets[selectedCup] : null;
  const hasKnockoutBracket = Boolean(
    currentBracket?.stages?.some((stage) => (stage.ties || []).length > 0)
  );`,
      },
      {
        from: `          </div>

          {currentCup && (`,
        to: `          </div>

          {hasKnockoutBracket && currentBracket && (
            <KnockoutBracket bracket={currentBracket} />
          )}

          {!hasKnockoutBracket && !currentCup && (
            <div className="rounded-2xl border border-dashed border-white/10 bg-slate-950/40 px-4 py-8 text-center text-[11px] font-bold text-slate-500">
              Nog geen knock-out- of play-offwedstrijden voor dit toernooi.
            </div>
          )}

          {currentCup && (`,
      },
    ],
  },
];

for (const patch of patches) {
  const raw = fs.readFileSync(patch.path, "utf8");
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  let text = raw.split("\r\n").join("\n");
  for (const replacement of patch.replacements) {
    if (text.includes(replacement.to)) continue;
    if (!text.includes(replacement.from)) {
      throw new Error(`Patch niet gevonden in ${patch.path}: ${replacement.from.slice(0, 120)}`);
    }
    text = text.replace(replacement.from, replacement.to);
  }
  fs.writeFileSync(patch.path, text.split("\n").join(eol));
  console.log(`[apply-standings-ui-fix] gepatcht: ${patch.path}`);
}

fs.rmSync("scripts/apply-standings-ui-fix.mjs", { force: true });
fs.rmSync(".github/workflows/apply-standings-ui-fix.yml", { force: true });
console.log("[apply-standings-ui-fix] klaar");
