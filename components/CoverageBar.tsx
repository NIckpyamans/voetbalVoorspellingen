import { useEffect, useMemo, useState } from "react";
import { buildCoverageGate } from "../shared/coverageGate";

// Publieke meetlat: laat zien hoe het model het echt doet in plaats van alleen
// de vetste pick. Alles komt uit /api/health (modelPerformance + backtestSummary),
// dus er is geen tweede databron of extra endpoint nodig.
//
// URL-state: de filters staan in de hash (#cijfers?competitie=...&maand=...) en
// worden met history.replaceState bijgewerkt. Zo is elke selectie deelbaar en
// blijft hij staan na een refresh, zonder een echte router in App.tsx te bouwen.

const ROUTE = "cijfers";
const DEFAULT_MAX_AGE_MINUTES = 180;

type Filters = { league: string; month: string; date: string; match: string };

const EMPTY_FILTERS: Filters = { league: "", month: "", date: "", match: "" };

function readFilters(): Filters {
  if (typeof window === "undefined") return { ...EMPTY_FILTERS };
  const raw = String(window.location.hash || "").replace(/^#/, "");
  const queryIndex = raw.indexOf("?");
  if (queryIndex === -1) return { ...EMPTY_FILTERS };
  const params = new URLSearchParams(raw.slice(queryIndex + 1));
  return {
    league: params.get("competitie") || "",
    month: params.get("maand") || "",
    date: params.get("datum") || "",
    match: params.get("wedstrijd") || "",
  };
}

function writeFilters(next: Filters) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams();
  if (next.league) params.set("competitie", next.league);
  if (next.month) params.set("maand", next.month);
  if (next.date) params.set("datum", next.date);
  if (next.match) params.set("wedstrijd", next.match);
  const query = params.toString();
  const hash = query ? `#${ROUTE}?${query}` : `#${ROUTE}`;
  if (window.location.hash === hash) return;
  try {
    window.history.replaceState(null, "", hash);
  } catch {
    window.location.hash = hash.slice(1);
  }
}

function pct(value: any, digits = 0): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return `${(number * 100).toFixed(digits)}%`;
}

function number(value: any, digits = 3): string {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "—";
  return numeric.toFixed(digits);
}

function ageLabel(minutes: any): string {
  const numeric = Number(minutes);
  if (!Number.isFinite(numeric)) return "onbekend";
  if (numeric < 60) return `${numeric} min`;
  const hours = Math.floor(numeric / 60);
  const rest = numeric % 60;
  if (hours < 24) return rest ? `${hours}u ${rest}m` : `${hours}u`;
  return `${Math.floor(hours / 24)}d ${hours % 24}u`;
}

// Eén bron voor de leeftijd: worker.lastRun uit /api/health. De server
// berekent ook ageMinutes, maar die veroudert in de cache; de timestamp niet.
function freshness(worker: any): { ageMinutes: number | null; maxAgeMinutes: number; stale: boolean } {
  const lastRun = Number(worker?.lastRun);
  const reportedAge = Number(worker?.ageMinutes);
  const ageMinutes =
    Number.isFinite(lastRun) && lastRun > 0
      ? Math.max(0, Math.round((Date.now() - lastRun) / 60_000))
      : Number.isFinite(reportedAge)
        ? reportedAge
        : null;
  const maxAgeMinutes =
    Number(worker?.maxFreshAgeMinutes) > 0 ? Number(worker.maxFreshAgeMinutes) : DEFAULT_MAX_AGE_MINUTES;
  return { ageMinutes, maxAgeMinutes, stale: ageMinutes != null && ageMinutes > maxAgeMinutes };
}

function toneForHitRate(value: any): string {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "text-slate-400";
  if (numeric >= 0.55) return "text-emerald-300";
  if (numeric >= 0.5) return "text-amber-200";
  return "text-rose-300";
}

function toneForError(value: any): string {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "text-slate-400";
  if (numeric <= 0.08) return "text-emerald-300";
  if (numeric <= 0.14) return "text-amber-200";
  return "text-rose-300";
}

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-3">
      <div className="text-[9px] font-black uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`mt-1 text-xl font-black ${tone || "text-white"}`}>{value}</div>
      {hint && <div className="mt-1 text-[10px] font-bold leading-snug text-slate-500">{hint}</div>}
    </div>
  );
}

function CoverageBar({ label, value, hint }: { label: string; value: any; hint?: string }) {
  const numeric = Number(value);
  const safe = Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : 0;
  return (
    <div>
      <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
        <span title={hint}>{label}</span>
        <span className="text-slate-200">{Number.isFinite(numeric) ? pct(safe) : "—"}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-800">
        <div className="h-full rounded-full bg-cyan-400" style={{ width: `${safe * 100}%` }} />
      </div>
      {hint && <div className="mt-1 text-[9px] leading-snug text-slate-600">{hint}</div>}
    </div>
  );
}

export default CoverageBar;
