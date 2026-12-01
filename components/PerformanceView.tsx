import { useEffect, useState } from "react";

// Publieke meetlat: laat zien hoe het model het echt doet in plaats van alleen
// de vetste pick. Alles komt uit /api/health (modelPerformance + backtestSummary),
// dus er is geen tweede databron of extra endpoint nodig.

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

function CoverageBar({ label, value }: { label: string; value: any }) {
  const numeric = Number(value);
  const safe = Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : 0;
  return (
    <div>
      <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
        <span>{label}</span>
        <span className="text-slate-200">{Number.isFinite(numeric) ? pct(safe) : "—"}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-800">
        <div className="h-full rounded-full bg-cyan-400" style={{ width: `${safe * 100}%` }} />
      </div>
    </div>
  );
}

const PerformanceView = () => {
  const [health, setHealth] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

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

  const data = health?.data || {};
  const worker = health?.worker || {};
  const performance = data.modelPerformance || null;
  const overall = performance?.overall || null;
  const backtest = data.backtestSummary || null;
  const byLeague = Array.isArray(performance?.byLeague) ? performance.byLeague : [];
  const calibrationBuckets = Array.isArray(performance?.calibrationBuckets)
    ? performance.calibrationBuckets.filter((bucket: any) => Number(bucket?.matches || 0) > 0)
    : [];
  const windows = Array.isArray(backtest?.windows) ? backtest.windows.slice(0, 6) : [];
  const strategies = Array.isArray(backtest?.strategies) ? backtest.strategies : [];
  const coverage = performance?.metricCoverage || backtest?.metricCoverage || {};
  const generatedAt = performance?.generatedAt || backtest?.generatedAt || null;
  const sampleSize = Number(overall?.matches || data.reviewCount || 0);
  const stale = Number(worker?.ageMinutes) > 180;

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
          <span className={`rounded-full border px-2.5 py-1 ${stale ? "border-amber-400/30 bg-amber-500/10 text-amber-200" : "border-emerald-400/25 bg-emerald-500/10 text-emerald-200"}`}>
            Data {ageLabel(worker?.ageMinutes)} oud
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
              value={number(performance?.calibrationSummary?.averageAbsoluteError)}
              hint={performance?.calibrationSummary?.status ? `oordeel: ${performance.calibrationSummary.status}` : undefined}
              tone={toneForError(performance?.calibrationSummary?.averageAbsoluteError)}
            />
            <Kpi
              label="Echte odds"
              value={pct(coverage.oddsAtPrediction ?? coverage.odds)}
              hint={`CLV-dekking ${pct(coverage.clv)}`}
              tone={Number(coverage.oddsAtPrediction ?? coverage.odds) >= 0.6 ? "text-emerald-300" : "text-rose-300"}
            />
          </div>

          <div className="rounded-2xl border border-cyan-400/20 bg-cyan-500/5 p-3 text-[11px] leading-relaxed text-cyan-100">
            <strong className="font-black">Hoe je dit leest.</strong> {performance?.summary || backtest?.summary || ""} Bij minder
            dan 100 geëvalueerde duels zijn de percentages indicatief. Een hoge hitrate zonder odds-dekking zegt nog niets over
            winst: daarom staan ROI en CLV pas centraal zodra echte odds voldoende gedekt zijn.
          </div>

          {calibrationBuckets.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-4">
              <h3 className="text-sm font-black text-white">Kalibratie: wat het model zegt versus wat er gebeurt</h3>
              <p className="mt-1 text-[11px] text-slate-400">
                Als het model bij "hoog vertrouwen" 66% zegt maar 52% goed zit, is het te stellig. Dit is de belangrijkste
                controle op de getoonde kansen.
              </p>
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full text-left text-[11px]">
                  <thead className="text-[9px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-1 pr-3">Groep</th>
                      <th className="py-1 pr-3">n</th>
                      <th className="py-1 pr-3">Modelvertrouwen</th>
                      <th className="py-1 pr-3">Werkelijk 1X2 goed</th>
                      <th className="py-1">Afwijking</th>
                    </tr>
                  </thead>
                  <tbody className="text-slate-300">
                    {calibrationBuckets.map((bucket: any) => {
                      const deviation = Number(bucket?.calibrationError);
                      return (
                        <tr key={bucket.key} className="border-t border-white/5">
                          <td className="py-1.5 pr-3 font-bold text-white">{bucket.label || bucket.key}</td>
                          <td className="py-1.5 pr-3">{Number(bucket.matches || 0).toLocaleString("nl-NL")}</td>
                          <td className="py-1.5 pr-3">{pct(bucket.avgConfidence)}</td>
                          <td className="py-1.5 pr-3">{pct(bucket.observedOutcomeRate)}</td>
                          <td className={`py-1.5 font-bold ${Number.isFinite(deviation) ? (Math.abs(deviation) <= 0.05 ? "text-emerald-300" : Math.abs(deviation) <= 0.1 ? "text-amber-200" : "text-rose-300") : "text-slate-400"}`}>
                            {Number.isFinite(deviation) ? `${deviation > 0 ? "+" : ""}${(deviation * 100).toFixed(1)} pp` : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="grid gap-3 lg:grid-cols-2">
            {byLeague.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-4">
                <h3 className="text-sm font-black text-white">Per competitie</h3>
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full text-left text-[11px]">
                    <thead className="text-[9px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="py-1 pr-3">Competitie</th>
                        <th className="py-1 pr-3">n</th>
                        <th className="py-1 pr-3">1X2</th>
                        <th className="py-1 pr-3">Exact</th>
                        <th className="py-1">Brier</th>
                      </tr>
                    </thead>
                    <tbody className="text-slate-300">
                      {byLeague.slice(0, 12).map((league: any) => (
                        <tr key={league.key} className="border-t border-white/5">
                          <td className="max-w-[190px] truncate py-1.5 pr-3 font-bold text-white" title={league.key}>
                            {league.key || "onbekend"}
                          </td>
                          <td className="py-1.5 pr-3">{Number(league.matches || 0).toLocaleString("nl-NL")}</td>
                          <td className={`py-1.5 pr-3 font-bold ${toneForHitRate(league.outcomeHitRate)}`}>{pct(league.outcomeHitRate)}</td>
                          <td className="py-1.5 pr-3">{pct(league.exactHitRate)}</td>
                          <td className="py-1.5">{number(league.avgBrierScore)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {windows.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-4">
                <h3 className="text-sm font-black text-white">Laatste maandvensters</h3>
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
                      {windows.map((window: any) => (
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
            )}
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-4">
              <h3 className="text-sm font-black text-white">Datadekking</h3>
              <p className="mt-1 text-[11px] text-slate-400">
                Zonder dekking zijn hitrate en ROI niet te vergelijken met de markt.
              </p>
              <div className="mt-3 space-y-2">
                <CoverageBar label="Echte odds bij voorspelling" value={coverage.oddsAtPrediction ?? coverage.odds} />
                <CoverageBar label="CLV (closing odds)" value={coverage.clv} />
                <CoverageBar label="Snapshot-backed evaluaties" value={coverage.snapshots} />
                <CoverageBar label="Brier beschikbaar" value={coverage.brier} />
                <CoverageBar label="Log loss beschikbaar" value={coverage.logLoss} />
              </div>
            </div>

            {strategies.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-4">
                <h3 className="text-sm font-black text-white">Per selectiestrategie</h3>
                <p className="mt-1 text-[11px] text-slate-400">
                  Zo zie je of "hoog vertrouwen" of de Top-5 daadwerkelijk beter presteert dan de rest.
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
