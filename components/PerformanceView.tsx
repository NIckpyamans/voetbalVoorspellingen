import { useEffect, useMemo, useState } from "react";

// Publieke meetlat: laat zien hoe het model het echt doet in plaats van alleen
// de vetste pick. Alles komt uit /api/health (modelPerformance + backtestSummary),
// dus er is geen tweede databron of extra endpoint nodig.
//
// URL-state: de filters staan in de hash (#cijfers?competitie=...&maand=...) en
// worden met history.replaceState bijgewerkt. Zo is elke selectie deelbaar en
// blijft hij staan na een refresh, zonder een echte router in App.tsx te bouwen.

const ROUTE = "cijfers";
const DEFAULT_MAX_AGE_MINUTES = 180;

type Filters = { league: string; month: string };

function readFilters(): Filters {
  if (typeof window === "undefined") return { league: "", month: "" };
  const raw = String(window.location.hash || "").replace(/^#/, "");
  const queryIndex = raw.indexOf("?");
  if (queryIndex === -1) return { league: "", month: "" };
  const params = new URLSearchParams(raw.slice(queryIndex + 1));
  return { league: params.get("competitie") || "", month: params.get("maand") || "" };
}

function writeFilters(next: Filters) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams();
  if (next.league) params.set("competitie", next.league);
  if (next.month) params.set("maand", next.month);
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

function FilterBar({
  filters,
  leagueOptions,
  monthOptions,
  onChange,
  onCopy,
  copied,
}: {
  filters: Filters;
  leagueOptions: { key: string; matches: number }[];
  monthOptions: string[];
  onChange: (next: Filters) => void;
  onCopy: () => void;
  copied: boolean;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[9px] font-black uppercase tracking-wider text-slate-500">Competitie</span>
          <select
            value={filters.league}
            onChange={(event) => onChange({ ...filters, league: event.target.value })}
            className="max-w-[240px] rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-[11px] font-bold text-slate-200"
          >
            <option value="">Alle competities</option>
            {leagueOptions.map((league) => (
              <option key={league.key} value={league.key}>
                {league.key} ({league.matches})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[9px] font-black uppercase tracking-wider text-slate-500">Maandvenster</span>
          <select
            value={filters.month}
            onChange={(event) => onChange({ ...filters, month: event.target.value })}
            className="rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-[11px] font-bold text-slate-200"
          >
            <option value="">Alle maanden</option>
            {monthOptions.map((month) => (
              <option key={month} value={month}>
                {month}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={onCopy}
          className="rounded-lg border border-cyan-400/25 bg-cyan-500/10 px-3 py-1.5 text-[10px] font-black uppercase tracking-wide text-cyan-200 hover:bg-cyan-500/20"
        >
          {copied ? "Link gekopieerd" : "Kopieer link"}
        </button>
        {(filters.league || filters.month) && (
          <button
            type="button"
            onClick={() => onChange({ league: "", month: "" })}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-[10px] font-black uppercase tracking-wide text-slate-300 hover:bg-white/10"
          >
            Filters wissen
          </button>
        )}
        <span className="ml-auto text-[10px] font-bold text-slate-500">
          {filters.league || filters.month ? "Gefilterde weergave · deelbaar via de URL" : "Deelbare URL-state per competitie en maand"}
        </span>
      </div>
    </div>
  );
}

const PerformanceView = () => {
  const [health, setHealth] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [filters, setFilters] = useState<Filters>(() => readFilters());
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch("/api/health", { cache: "no-store", signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((payload) => {
        if (!cancelled) setHealth(payload || null);
      })
      .catch((fetchError) => {
        if (cancelled || fetchError?.name === "AbortError") return;
        setError("De modelcijfers konden niet worden geladen. Probeer het opnieuw.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [reloadKey]);

  // Deep links en de terug-knop: lees de hash opnieuw als iemand van buiten
  // (bijvoorbeeld een gedeelde link) dezelfde route met andere filters opent.
  useEffect(() => {
    const sync = () => setFilters(readFilters());
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  useEffect(() => {
    writeFilters(filters);
  }, [filters]);

  const data = health?.data || {};
  const worker = health?.worker || {};
  const performance = data.modelPerformance || null;
  const overall = performance?.overall || null;
  const backtest = data.backtestSummary || null;
  const byLeague = Array.isArray(performance?.byLeague) ? performance.byLeague : [];
  const calibrationBuckets = Array.isArray(performance?.calibrationBuckets)
    ? performance.calibrationBuckets.filter((bucket: any) => Number(bucket?.matches || 0) > 0)
    : [];
  const windows = Array.isArray(backtest?.windows) ? backtest.windows.slice(0, 18) : [];
  const strategies = Array.isArray(backtest?.strategies) ? backtest.strategies : [];
  const coverage = performance?.metricCoverage || backtest?.metricCoverage || {};
  const definitions = performance?.metricDefinitions || {};
  const calibrationSummary = performance?.calibrationSummary || null;
  const correction = calibrationSummary?.calibrationCorrection || null;
  const projectedBuckets = Array.isArray(correction?.projectedBuckets) ? correction.projectedBuckets : [];
  const generatedAt = performance?.generatedAt || backtest?.generatedAt || null;
  const sampleSize = Number(overall?.matches || data.reviewCount || 0);
  const { ageMinutes, maxAgeMinutes, stale } = freshness(worker);
  const oddsCoverage = coverage.oddsAtPrediction ?? coverage.odds;
  const oddsPartial = coverage.oddsAtPredictionAny ?? null;

  const leagueOptions = useMemo(
    () =>
      byLeague
        .filter((league: any) => league?.key)
        .map((league: any) => ({ key: String(league.key), matches: Number(league.matches || 0) })),
    [byLeague]
  );
  const monthOptions = useMemo(() => windows.map((window: any) => String(window.key || "")).filter(Boolean), [windows]);
  const selectedLeague = useMemo(
    () => byLeague.find((league: any) => String(league?.key || "") === filters.league) || null,
    [byLeague, filters.league]
  );
  const visibleLeagues = filters.league
    ? byLeague.filter((league: any) => String(league?.key || "") === filters.league)
    : byLeague.slice(0, 12);
  const visibleWindows = filters.month
    ? windows.filter((window: any) => String(window?.key || "") === filters.month)
    : windows.slice(0, 6);

  const copyLink = () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}${window.location.pathname}#${window.location.hash.replace(/^#/, "") || ROUTE}`;
    const clipboard = (navigator as any)?.clipboard;
    const done = () => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    };
    if (clipboard?.writeText) {
      clipboard.writeText(url).then(done).catch(done);
      return;
    }
    done();
  };

  const correctionBucket = (key: string) =>
    projectedBuckets.find((bucket: any) => String(bucket?.key || "") === String(key)) || null;

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-white">Onze cijfers</h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">
              Dit is de meetlat van het model, niet een belofte. Alle cijfers komen uit geëvalueerde voorspellingen:
              per wedstrijd is de kans vóór aftrap vastgelegd en daarna met de echte uitslag vergeleken.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReloadKey((value) => value + 1)}
            className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[10px] font-black uppercase tracking-wide text-slate-200 hover:bg-white/10"
          >
            Verversen
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-2 text-[10px] font-bold">
          <span
            title={`Zelfde bron als de header: worker.lastRun uit /api/health · drempel ${maxAgeMinutes} minuten`}
            className={`rounded-full border px-2.5 py-1 ${stale ? "border-amber-400/30 bg-amber-500/10 text-amber-200" : "border-emerald-400/25 bg-emerald-500/10 text-emerald-200"}`}
          >
            Data {ageLabel(ageMinutes)} oud{stale ? " · verouderd" : ""}
          </span>
          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300">
            Model {worker?.workerVersion || "onbekend"}
          </span>
          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300">
            {sampleSize.toLocaleString("nl-NL")} geëvalueerde voorspellingen
          </span>
          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300">
            {Number(data.predictionSnapshots || 0).toLocaleString("nl-NL")} snapshots
          </span>
        </div>
      </div>

      {loading && (
        <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-6 text-sm font-bold text-slate-400">
          Cijfers laden...
        </div>
      )}

      {!loading && error && (
        <div className="rounded-2xl border border-rose-400/25 bg-rose-500/10 p-4 text-sm font-bold text-rose-100">
          {error}
        </div>
      )}

      {!loading && !error && !overall && (
        <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4 text-sm font-bold text-amber-100">
          Er zijn nog geen geëvalueerde voorspellingen gevonden. Zodra wedstrijden zijn afgerond en geëvalueerd, verschijnen
          hier de hitrate, kalibratie en dekkingscijfers.
        </div>
      )}

      {!loading && !error && overall && (
        <>
          <FilterBar
            filters={filters}
            leagueOptions={leagueOptions}
            monthOptions={monthOptions}
            onChange={setFilters}
            onCopy={copyLink}
            copied={copied}
          />

          {selectedLeague && (
            <div className="rounded-2xl border border-cyan-400/20 bg-cyan-500/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-black text-white">{selectedLeague.key}</div>
                <div className="text-[10px] font-bold text-cyan-200">
                  {Number(selectedLeague.matches || 0).toLocaleString("nl-NL")} geëvalueerde duels · odds{" "}
                  {pct(selectedLeague?.metricCoverage?.oddsComplete ?? selectedLeague?.metricCoverage?.odds)}
                </div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] md:grid-cols-4">
                <div className="rounded-xl border border-white/10 bg-slate-950/40 p-2">
                  <div className="text-[9px] font-black uppercase tracking-wider text-slate-500">1X2 goed</div>
                  <div className={`text-base font-black ${toneForHitRate(selectedLeague.outcomeHitRate)}`}>
                    {pct(selectedLeague.outcomeHitRate)}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-950/40 p-2">
                  <div className="text-[9px] font-black uppercase tracking-wider text-slate-500">Exact</div>
                  <div className="text-base font-black text-white">{pct(selectedLeague.exactHitRate)}</div>
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-950/40 p-2">
                  <div className="text-[9px] font-black uppercase tracking-wider text-slate-500">Brier</div>
                  <div className="text-base font-black text-white">{number(selectedLeague.avgBrierScore)}</div>
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-950/40 p-2">
                  <div className="text-[9px] font-black uppercase tracking-wider text-slate-500">Log loss</div>
                  <div className="text-base font-black text-white">{number(selectedLeague.avgLogLoss)}</div>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">
            <Kpi
              label="1X2 goed"
              value={pct(overall.outcomeHitRate)}
              hint={`n = ${Number(overall.matches || 0).toLocaleString("nl-NL")}`}
              tone={toneForHitRate(overall.outcomeHitRate)}
            />
            <Kpi
              label="Exacte score"
              value={pct(overall.exactHitRate)}
              hint="bonus, geen hoofdproduct"
              tone={toneForHitRate(overall.exactHitRate)}
            />
            <Kpi label="Brier" value={number(overall.avgBrierScore)} hint="lager is beter" />
            <Kpi label="Log loss" value={number(overall.avgLogLoss)} hint="lager is beter" />
            <Kpi
              label="Kalibratiefout"
              value={number(calibrationSummary?.averageAbsoluteError)}
              hint={calibrationSummary?.status ? `oordeel: ${calibrationSummary.status}` : undefined}
              tone={toneForError(calibrationSummary?.averageAbsoluteError)}
            />
            <Kpi
              label="Echte odds"
              value={pct(oddsCoverage)}
              hint={`volledige 1X2-quote · CLV ${pct(coverage.clv)}`}
              tone={Number(oddsCoverage) >= 0.6 ? "text-emerald-300" : "text-rose-300"}
            />
          </div>

          <div className="rounded-2xl border border-cyan-400/20 bg-cyan-500/5 p-3 text-[11px] leading-relaxed text-cyan-100">
            <strong className="font-black">Hoe je dit leest.</strong> {performance?.summary || backtest?.summary || ""} Bij
            minder dan 100 geëvalueerde duels zijn de percentages indicatief. Een hoge hitrate zonder odds-dekking zegt nog
            niets over winst: daarom staan ROI en CLV pas centraal zodra echte odds voldoende gedekt zijn.
          </div>

          {calibrationBuckets.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-white">Kalibratie: wat het model zegt versus wat er gebeurt</h3>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Als het model bij &quot;hoog vertrouwen&quot; 66% zegt maar 52% goed zit, is het te stellig. Dit is de
                    belangrijkste controle op de getoonde kansen.
                  </p>
                </div>
                <span
                  className={`rounded-full border px-2.5 py-1 text-[9px] font-black uppercase tracking-wide ${
                    correction?.applied
                      ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-200"
                      : "border-white/10 bg-white/5 text-slate-300"
                  }`}
                >
                  {correction?.applied
                    ? `Correctie actief · ${correction.scope === "competition" ? "per competitie" : "globaal"} · ${Number(correction.sampleMatches || 0).toLocaleString("nl-NL")} duels`
                    : "Correctie nog niet actief"}
                </span>
              </div>

              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full text-left text-[11px]">
                  <thead className="text-[9px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-1 pr-3">Groep</th>
                      <th className="py-1 pr-3">n</th>
                      <th className="py-1 pr-3">Modelvertrouwen</th>
                      <th className="py-1 pr-3">Werkelijk 1X2 goed</th>
                      <th className="py-1 pr-3">Afwijking</th>
                      <th className="py-1">Na correctie</th>
                    </tr>
                  </thead>
                  <tbody className="text-slate-300">
                    {calibrationBuckets.map((bucket: any) => {
                      const deviation = Number(bucket?.calibrationError);
                      const projected = correctionBucket(bucket.key);
                      return (
                        <tr key={bucket.key} className="border-t border-white/5">
                          <td className="py-1.5 pr-3 font-bold text-white">{bucket.label || bucket.key}</td>
                          <td className="py-1.5 pr-3">{Number(bucket.matches || 0).toLocaleString("nl-NL")}</td>
                          <td className="py-1.5 pr-3">{pct(bucket.avgConfidence)}</td>
                          <td className="py-1.5 pr-3">{pct(bucket.observedOutcomeRate)}</td>
                          <td className={`py-1.5 pr-3 font-bold ${Number.isFinite(deviation) ? (Math.abs(deviation) <= 0.05 ? "text-emerald-300" : Math.abs(deviation) <= 0.1 ? "text-amber-200" : "text-rose-300") : "text-slate-400"}`}>
                            {Number.isFinite(deviation) ? `${deviation > 0 ? "+" : ""}${(deviation * 100).toFixed(1)} pp` : "—"}
                          </td>
                          <td className="py-1.5">
                            {projected ? (
                              <span className="text-slate-200">
                                {pct(projected.correctedProbability)}
                                <span className="ml-1 text-[9px] font-bold text-slate-500">
                                  ({Number(projected.correctedError) > 0 ? "+" : ""}
                                  {(Number(projected.correctedError) * 100).toFixed(1)} pp)
                                </span>
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
                &quot;Na correctie&quot; is de in-sample projectie van de isotonic-curve op dezelfde buckets
                {correction?.acceptance?.minimumSamplePerBucket
                  ? ` (alleen groepen met minimaal ${correction.acceptance.minimumSamplePerBucket} duels tellen mee)`
                  : ""}
                . Doel is een afwijking van maximaal 5 pp; het echte bewijs komt uit nieuwe voorspellingen die pas na
                publicatie zijn geëvalueerd.
              </p>
            </div>
          )}

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-4">
              <h3 className="text-sm font-black text-white">
                {filters.league ? "Geselecteerde competitie" : "Per competitie"}
              </h3>
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full text-left text-[11px]">
                  <thead className="text-[9px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-1 pr-3">Competitie</th>
                      <th className="py-1 pr-3">n</th>
                      <th className="py-1 pr-3">1X2</th>
                      <th className="py-1 pr-3">Exact</th>
                      <th className="py-1 pr-3">Brier</th>
                      <th className="py-1">Odds</th>
                    </tr>
                  </thead>
                  <tbody className="text-slate-300">
                    {visibleLeagues.map((league: any) => (
                      <tr key={league.key} className="border-t border-white/5">
                        <td className="max-w-[150px] truncate py-1.5 pr-3 font-bold text-white" title={league.key}>
                          {league.key || "onbekend"}
                        </td>
                        <td className="py-1.5 pr-3">{Number(league.matches || 0).toLocaleString("nl-NL")}</td>
                        <td className={`py-1.5 pr-3 font-bold ${toneForHitRate(league.outcomeHitRate)}`}>{pct(league.outcomeHitRate)}</td>
                        <td className="py-1.5 pr-3">{pct(league.exactHitRate)}</td>
                        <td className="py-1.5 pr-3">{number(league.avgBrierScore)}</td>
                        <td className="py-1.5">{pct(league?.metricCoverage?.oddsComplete ?? league?.metricCoverage?.odds)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
                De odds-kolom is de strikte definitie (volledige 1X2-quote). Waar die laag is, zijn ROI en CLV niet te
                bewijzen — daar zit het eerstvolgende datawerk.
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-4">
              <h3 className="text-sm font-black text-white">{filters.month ? "Geselecteerd maandvenster" : "Laatste maandvensters"}</h3>
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full text-left text-[11px]">
                  <thead className="text-[9px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-1 pr-3">Maand</th>
                      <th className="py-1 pr-3">n</th>
                      <th className="py-1 pr-3">1X2</th>
                      <th className="py-1 pr-3">Exact</th>
                      <th className="py-1">Brier</th>
                    </tr>
                  </thead>
                  <tbody className="text-slate-300">
                    {visibleWindows.map((window: any) => (
                      <tr key={window.key} className="border-t border-white/5">
                        <td className="py-1.5 pr-3 font-bold text-white">{window.key}</td>
                        <td className="py-1.5 pr-3">{Number(window.matches || 0).toLocaleString("nl-NL")}</td>
                        <td className={`py-1.5 pr-3 font-bold ${toneForHitRate(window.outcomeHitRate)}`}>{pct(window.outcomeHitRate)}</td>
                        <td className="py-1.5 pr-3">{pct(window.exactHitRate)}</td>
                        <td className="py-1.5">{number(window.avgBrierScore)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-4">
              <h3 className="text-sm font-black text-white">Datadekking</h3>
              <p className="mt-1 text-[11px] text-slate-400">
                Eén definitie per KPI, uit dezelfde bron als de API. Zonder dekking zijn hitrate en ROI niet te vergelijken
                met de markt.
              </p>
              <div className="mt-3 space-y-2">
                <CoverageBar
                  label={definitions?.oddsAtPrediction?.label || "Echte odds bij voorspelling"}
                  value={coverage.oddsAtPrediction ?? coverage.odds}
                  hint={definitions?.oddsAtPrediction?.formula}
                />
                {oddsPartial != null && (
                  <CoverageBar
                    label={definitions?.oddsAtPredictionAny?.label || "Odds (deels bruikbaar)"}
                    value={oddsPartial}
                    hint={definitions?.oddsAtPredictionAny?.formula}
                  />
                )}
                <CoverageBar
                  label={definitions?.clv?.label || "CLV (closing odds)"}
                  value={coverage.clv}
                  hint={definitions?.clv?.formula}
                />
                <CoverageBar
                  label={definitions?.snapshots?.label || "Snapshot-backed evaluaties"}
                  value={coverage.snapshots}
                  hint={definitions?.snapshots?.formula}
                />
                <CoverageBar
                  label={definitions?.brier?.label || "Brier beschikbaar"}
                  value={coverage.brier}
                  hint={definitions?.brier?.formula}
                />
                <CoverageBar
                  label={definitions?.logLoss?.label || "Log loss beschikbaar"}
                  value={coverage.logLoss}
                  hint={definitions?.logLoss?.formula}
                />
              </div>
            </div>

            {strategies.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-4">
                <h3 className="text-sm font-black text-white">Per selectiestrategie</h3>
                <p className="mt-1 text-[11px] text-slate-400">
                  Zo zie je of &quot;hoog vertrouwen&quot; of de Top-5 daadwerkelijk beter presteert dan de rest.
                </p>
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full text-left text-[11px]">
                    <thead className="text-[9px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="py-1 pr-3">Strategie</th>
                        <th className="py-1 pr-3">n</th>
                        <th className="py-1 pr-3">1X2</th>
                        <th className="py-1">Exact</th>
                      </tr>
                    </thead>
                    <tbody className="text-slate-300">
                      {strategies.map((strategy: any) => (
                        <tr key={strategy.key} className="border-t border-white/5">
                          <td className="max-w-[190px] truncate py-1.5 pr-3 font-bold text-white" title={strategy.key}>
                            {strategy.key}
                          </td>
                          <td className="py-1.5 pr-3">{Number(strategy.matches || 0).toLocaleString("nl-NL")}</td>
                          <td className={`py-1.5 pr-3 font-bold ${toneForHitRate(strategy.outcomeHitRate)}`}>{pct(strategy.outcomeHitRate)}</td>
                          <td className="py-1.5">{pct(strategy.exactHitRate)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <p className="text-[10px] leading-relaxed text-slate-500">
            Bron: geëvalueerde prediction snapshots en reviews
            {generatedAt ? ` · rapport gemaakt ${new Date(generatedAt).toLocaleString("nl-NL")}` : ""}. Kansen zijn
            kansinschattingen, geen garantie op uitslagen. Bij een kleine steekproef of ontbrekende odds zeggen deze cijfers
            vooral iets over de datakwaliteit, niet over winstgevendheid.
          </p>
        </>
      )}
    </section>
  );
};

export default PerformanceView;
