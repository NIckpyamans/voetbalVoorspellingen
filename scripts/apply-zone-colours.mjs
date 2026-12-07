#!/usr/bin/env node
// Eenmalig hulpscript: past de zonekleuren toe op de bestaande bestanden.
// De lokale checkout is niet bruikbaar (terminal start niet), daarom draait dit
// script in een GitHub Actions-run op een schone checkout van de branch.
import fs from "node:fs";

function patchFile(file, edits) {
  let content = fs.readFileSync(file, "utf8");
  const crlf = content.includes("\r\n");
  if (crlf) content = content.replace(/\r\n/g, "\n");
  for (const [label, find, replace] of edits) {
    const count = content.split(find).length - 1;
    if (count !== 1) throw new Error(`${file}: ${label}: ${count} matches`);
    content = content.replace(find, () => replace);
  }
  if (crlf) content = content.replace(/\n/g, "\r\n");
  fs.writeFileSync(file, content);
  console.log(`patched ${file}`);
}

const zoneStyles = [
  'const ZONE_STYLES: Record<string, { bar: string; row: string; chip: string; dot: string }> = {',
  '  green: {',
  '    bar: "border-l-emerald-400",',
  '    row: "bg-emerald-500/[0.06]",',
  '    chip: "border-emerald-400/25 bg-emerald-500/15 text-emerald-200",',
  '    dot: "bg-emerald-400",',
  '  },',
  '  blue: {',
  '    bar: "border-l-blue-500",',
  '    row: "bg-blue-500/[0.07]",',
  '    chip: "border-blue-400/25 bg-blue-500/15 text-blue-200",',
  '    dot: "bg-blue-500",',
  '  },',
  '  sky: {',
  '    bar: "border-l-sky-400",',
  '    row: "bg-sky-500/[0.06]",',
  '    chip: "border-sky-400/25 bg-sky-500/15 text-sky-200",',
  '    dot: "bg-sky-400",',
  '  },',
  '  purple: {',
  '    bar: "border-l-violet-500",',
  '    row: "bg-violet-500/[0.06]",',
  '    chip: "border-violet-400/25 bg-violet-500/15 text-violet-200",',
  '    dot: "bg-violet-500",',
  '  },',
  '  cyan: {',
  '    bar: "border-l-cyan-400",',
  '    row: "bg-cyan-500/[0.06]",',
  '    chip: "border-cyan-400/25 bg-cyan-500/15 text-cyan-200",',
  '    dot: "bg-cyan-400",',
  '  },',
  '  amber: {',
  '    bar: "border-l-amber-400",',
  '    row: "bg-amber-500/[0.06]",',
  '    chip: "border-amber-400/25 bg-amber-500/15 text-amber-200",',
  '    dot: "bg-amber-400",',
  '  },',
  '  orange: {',
  '    bar: "border-l-orange-500",',
  '    row: "bg-orange-500/[0.06]",',
  '    chip: "border-orange-400/25 bg-orange-500/15 text-orange-200",',
  '    dot: "bg-orange-500",',
  '  },',
  '  red: {',
  '    bar: "border-l-rose-500",',
  '    row: "bg-rose-500/[0.06]",',
  '    chip: "border-rose-400/25 bg-rose-500/15 text-rose-200",',
  '    dot: "bg-rose-500",',
  '  },',
  '  slate: {',
  '    bar: "border-l-slate-700",',
  '    row: "",',
  '    chip: "border-slate-700 bg-slate-800 text-slate-300",',
  '    dot: "bg-slate-600",',
  '  },',
  '};',
  '',
  'function zoneStyle(color?: string) {',
  '  return ZONE_STYLES[String(color || "").toLowerCase()] || ZONE_STYLES.slate;',
  '}',
].join("\n");

const oldZoneClasses = [
  'function zoneClasses(color?: string) {',
  '  if (color === "blue") return "border-l-blue-500 text-blue-400";',
  '  if (color === "amber") return "border-l-amber-500 text-amber-400";',
  '  if (color === "red") return "border-l-red-500 text-red-400";',
  '  return "border-l-slate-600 text-slate-400";',
  '}',
].join("\n");

const compactLegend = [
  '              {(currentStanding.meta?.zones || []).length > 0 && (',
  '                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-white/5 bg-slate-950/45 px-4 py-2">',
  '                  {(currentStanding.meta?.zones || []).map((zone) => {',
  '                    const tone = zoneStyle(zone.color);',
  '                    return (',
  '                      <span key={zone.key} className="inline-flex items-center gap-1.5 text-[9px] font-bold text-slate-300" title={zone.label}>',
  '                        <span className={`h-2.5 w-1 rounded-full ${tone.dot}`} />',
  '                        <span className="font-black">{zone.short || zone.label}</span>',
  '                        <span className="text-slate-500">{zone.from}-{zone.to}</span>',
  '                      </span>',
  '                    );',
  '                  })}',
  '                </div>',
  '              )}',
].join("\n");

patchFile("components/StandingsView.tsx", [
  [
    "interface short label",
    'interface StandingMetaZone {\n  key: string;\n  label: string;\n  color: string;',
    'interface StandingMetaZone {\n  key: string;\n  label: string;\n  short?: string;\n  color: string;',
  ],
  ["zoneClasses", oldZoneClasses, zoneStyles],
  [
    "row zone tone",
    '                  const zone =\n                    currentStanding.meta?.zones?.find(\n                      (item) => row.pos >= item.from && row.pos <= item.to\n                    ) || null;\n\n                  return (',
    '                  const zone =\n                    currentStanding.meta?.zones?.find(\n                      (item) => row.pos >= item.from && row.pos <= item.to\n                    ) || null;\n                  const tone = zoneStyle(zone?.color);\n\n                  return (',
  ],
  [
    "row className",
    'className={`grid cursor-pointer grid-cols-[30px_minmax(145px,1fr)_38px_38px_38px_38px_68px_44px_52px] gap-1 px-4 py-2.5 border-b border-white/5 last:border-0 text-sm items-center hover:bg-white/3 transition border-l-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 ${zoneClasses(zone?.color)}`}',
    'className={`grid cursor-pointer grid-cols-[30px_minmax(145px,1fr)_38px_38px_38px_38px_68px_44px_52px] gap-1 px-4 py-2.5 border-b border-white/5 last:border-0 text-sm items-center hover:bg-white/3 transition border-l-[3px] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 ${tone.bar} ${tone.row}`}',
  ],
  [
    "team cell wrapper",
    '                      <div>\n                        <div className="flex items-center gap-2">\n                          {row.teamId && (',
    '                      <div className="min-w-0">\n                        <div className="flex min-w-0 items-center gap-2">\n                          {row.teamId && (',
  ],
  [
    "team name and chip",
    '                          <span className="text-[11px] font-black text-white truncate">{row.team}</span>\n                        </div>',
    '                          <span className="min-w-0 truncate text-[11px] font-black text-white">{row.team}</span>\n                          {zone && (\n                            <span\n                              title={zone.label}\n                              className={`shrink-0 rounded border px-1 py-0.5 text-[7px] font-black uppercase tracking-wide ${tone.chip}`}\n                            >\n                              {zone.short || zone.label}\n                            </span>\n                          )}\n                        </div>',
  ],
  [
    "compact legend",
    '              <div className="grid grid-cols-[30px_minmax(145px,1fr)_38px_38px_38px_38px_68px_44px_52px] gap-1 px-4 py-2 bg-slate-900/60 text-[8px] font-black text-slate-400 uppercase">',
    `${compactLegend}\n              <div className="grid grid-cols-[30px_minmax(145px,1fr)_38px_38px_38px_38px_68px_44px_52px] gap-1 px-4 py-2 bg-slate-900/60 text-[8px] font-black text-slate-400 uppercase">`,
  ],
  [
    "legend colour dot",
    '                      <div className={`w-2 h-3 rounded-sm ${zone.color === "blue" ? "bg-blue-500" : zone.color === "amber" ? "bg-amber-500" : zone.color === "red" ? "bg-red-500" : "bg-slate-500"}`} />',
    '                      <div className={`h-3 w-1 rounded-full ${zoneStyle(zone.color).dot}`} />',
  ],
  [
    "subtitle hint",
    '          Competities en bekerwedstrijden staan nu apart, per toernooi en ronde.',
    '          Competities en bekerwedstrijden staan nu apart, per toernooi en ronde. De kleurstreep links toont promotie, Europees voetbal, play-offs en degradatie.',
  ],
]);

const oldDeriveMeta = [
  'function deriveStandingMeta(label, rowsCount) {',
  '  const rows = Number(rowsCount || 0);',
  '  const zones = [];',
  '  const notes = [];',
  '',
  '  if (label.includes("Premier League") || label.includes("LaLiga") || label.includes("Serie A") || label.includes("Bundesliga") || label.includes("Ligue 1")) {',
  '    zones.push(',
  '      { key: "ucl", label: "Champions League", color: "blue", from: 1, to: 4 },',
  '      { key: "europe", label: "Europees", color: "amber", from: 5, to: 6 },',
  '      { key: "relegation", label: "Degradatie", color: "red", from: Math.max(rows - 2, 1), to: rows }',
  '    );',
  '  } else if (label.includes("Championship")) {',
  '    zones.push(',
  '      { key: "promotion", label: "Promotie", color: "blue", from: 1, to: 2 },',
  '      { key: "playoffs", label: "Play-offs", color: "amber", from: 3, to: 6 },',
  '      { key: "relegation", label: "Degradatie", color: "red", from: Math.max(rows - 2, 1), to: rows }',
  '    );',
  '    notes.push("Posities 3 tot en met 6 spelen promotie-play-offs.");',
  '  } else if (label.includes("Eerste Divisie")) {',
  '    zones.push(',
  '      { key: "promotion", label: "Promotie", color: "blue", from: 1, to: 2 },',
  '      { key: "period", label: "Play-off zone", color: "amber", from: 3, to: 8 }',
  '    );',
  '    notes.push("Eerste Divisie gebruikt periode- en play-offtickets.");',
  '  } else if (label.includes("Eredivisie")) {',
  '    zones.push(',
  '      { key: "ucl", label: "Champions League", color: "blue", from: 1, to: 3 },',
  '      { key: "playoffs", label: "Europees play-off", color: "amber", from: 4, to: 8 },',
  '      { key: "relegation", label: "Degradatie / nacompetitie", color: "red", from: Math.max(rows - 2, 1), to: rows }',
  '    );',
  '  } else {',
  '    zones.push(',
  '      { key: "top", label: "Topzone", color: "blue", from: 1, to: Math.min(4, rows || 4) },',
  '      { key: "bottom", label: "Gevarenzone", color: "red", from: Math.max(rows - 2, 1), to: rows || 1 }',
  '    );',
  '  }',
  '',
  '  return {',
  '    format: "league",',
  '    zones,',
  '    notes,',
  '  };',
  '}',
].join("\n");

patchFile("scripts/server-worker.js", [
  [
    "zone import",
    'import { mergeCatalogStandings, sameTeam } from "../shared/standingsCatalog.js";',
    'import { mergeCatalogStandings, sameTeam } from "../shared/standingsCatalog.js";\nimport { deriveStandingZones } from "../shared/standingZones.js";',
  ],
  [
    "deriveStandingMeta",
    oldDeriveMeta,
    'function deriveStandingMeta(label, rowsCount) {\n  return deriveStandingZones(label, rowsCount, "league");\n}',
  ],
  [
    "context zone keys",
    '  if (homeZone?.key === "relegation" || awayZone?.key === "relegation") notes.push("degradatiedruk");\n  if (homeZone?.key === "ucl" || awayZone?.key === "ucl" || homeZone?.key === "promotion" || awayZone?.key === "promotion") notes.push("topstrijd");\n  if (homeZone?.key === "playoffs" || awayZone?.key === "playoffs" || homeZone?.key === "period" || awayZone?.key === "period") notes.push("play-off druk");',
    '  if (["relegation", "relegation_playoff"].some((key) => homeZone?.key === key || awayZone?.key === key)) notes.push("degradatiedruk");\n  if (["ucl", "ucl_qualification", "europe", "conference", "promotion", "direct"].some((key) => homeZone?.key === key || awayZone?.key === key)) notes.push("topstrijd");\n  if (["playoffs", "period", "relegation_playoff"].some((key) => homeZone?.key === key || awayZone?.key === key)) notes.push("play-off druk");',
  ],
]);

patchFile("shared/standingsCatalog.js", [
  [
    "zone import",
    'import { isCompleteBalancedTable } from "./standingsIntegrity.js";',
    'import { isCompleteBalancedTable } from "./standingsIntegrity.js";\nimport { deriveStandingZones } from "./standingZones.js";',
  ],
  [
    "meta zones",
    '      meta: {\n        ...(base?.meta || {}),\n        format: competition.format,',
    '      meta: {\n        ...(base?.meta || {}),\n        format: competition.format,\n        zones: deriveStandingZones(label, rows.length, competition.format).zones,',
  ],
]);

patchFile("scripts/standings-self-heal.js", [
  [
    "zone import",
    'import { sameTeam } from "../shared/standingsCatalog.js";',
    'import { sameTeam } from "../shared/standingsCatalog.js";\nimport { deriveStandingZones } from "../shared/standingZones.js";',
  ],
  [
    "meta zones",
    '    meta: {\n      format: competition.format,\n      notes: [',
    '    meta: {\n      format: competition.format,\n      zones: deriveStandingZones(label, sorted.length, competition.format).zones,\n      notes: [',
  ],
]);
