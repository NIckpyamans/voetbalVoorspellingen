import React from "react";
import { BestBet } from "../types";
import { scoreOutcome } from "../shared/scoreOutcome";

interface BestBetCardProps {
  bet: BestBet & {
    status?: string;
    score?: string | null;
    bestBetRank?: number | null;
    exactScoreReasons?: string[];
    exactScoreConfidence?: number;
  };
}

const BestBetCard: React.FC<BestBetCardProps> = ({ bet }) => {
  const exactProbability = Number(bet.exactProb || 0);
  const selectionStrength = Number(bet.exactScoreConfidence || 0);
  const confidence = Number(bet.confidence || 0);
  const isFinished = ["FT", "AET", "PEN"].includes(String(bet.status || "").toUpperCase());
  const scoreWasExact = isFinished && bet.score === `${bet.predHomeGoals}-${bet.predAwayGoals}`;
  const predictedOutcome = scoreOutcome(`${bet.predHomeGoals}-${bet.predAwayGoals}`);
  const actualOutcome = scoreOutcome(bet.score);
  const outcomeWasCorrect = isFinished && actualOutcome != null && predictedOutcome === actualOutcome;
  const resultLabel = scoreWasExact
    ? "exact goed"
    : outcomeWasCorrect
      ? "winnaar/gelijk goed"
      : "winnaar/gelijk fout";
  const resultStyle = scoreWasExact
    ? "bg-green-500/15 text-green-300"
    : outcomeWasCorrect
      ? "bg-blue-500/15 text-blue-300"
      : "bg-red-500/15 text-red-300";
  const reasons = Array.isArray(bet.exactScoreReasons) ? bet.exactScoreReasons.slice(0, 2) : [];
  const readiness = bet.wagerReadiness;
  const scoreCoverage = bet.scoreCoverage;
  const missingStars = [
    ...(bet.lineupSummary?.starPlayerImpact?.home?.missing || []),
    ...(bet.lineupSummary?.starPlayerImpact?.away?.missing || []),
  ].slice(0, 2);
  const readinessStyle = readiness?.status === "eligible"
    ? "bg-green-500/15 text-green-300 border-green-400/20"
    : readiness?.status === "watch"
      ? "bg-amber-500/15 text-amber-200 border-amber-400/20"
      : "bg-slate-700/60 text-slate-300 border-white/10";

  // Kans-first: de 1X2-verdeling is het hoofdproduct. De exacte score is een
  // bonus en haalt historisch maar een fractie van de 1X2-hitrate.
  const rawHome = Math.max(0, Number(bet.homeProb || 0));
  const rawDraw = Math.max(0, Number(bet.drawProb || 0));
  const rawAway = Math.max(0, Number(bet.awayProb || 0));
  const rawTotal = rawHome + rawDraw + rawAway;
  const homeShare = rawTotal > 0 ? rawHome / rawTotal : 0;
  const drawShare = rawTotal > 0 ? rawDraw / rawTotal : 0;
  const awayShare = rawTotal > 0 ? rawAway / rawTotal : 0;

  return (
    <div className="relative overflow-hidden bg-gradient-to-br from-slate-900 via-slate-900 to-slate-800 border border-yellow-500/25 rounded-2xl p-4 shadow-xl hover:border-yellow-400/60 transition-all group">
      <div className="absolute -right-8 -top-8 h-20 w-20 rounded-full bg-yellow-500/10 blur-xl" />
      <div className="relative flex justify-between items-start mb-2">
        <span className="text-[8px] font-black text-yellow-400 uppercase tracking-widest line-clamp-1">{bet.league}</span>
        <div className="flex items-center gap-1">
          {bet.bestBetRank && (
            <span className="rounded-full bg-yellow-500 text-slate-950 px-2 py-0.5 text-[9px] font-black">#{bet.bestBetRank}</span>
          )}
          <div className="w-6 h-6 rounded-full bg-yellow-500/10 flex items-center justify-center">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3 text-yellow-400" aria-hidden="true">
              <path d="M12 22a10 10 0 100-20 10 10 0 000 20z" />
              <path d="M12 18a6 6 0 100-12 6 6 0 000 12z" />
              <path d="M12 14a2 2 0 100-4 2 2 0 000 4z" />
            </svg>
          </div>
        </div>
      </div>

      {rawTotal > 0 && (
        <div className="relative mt-1 mb-2 rounded-xl border border-white/10 bg-slate-950/45 p-2">
          <div className="flex items-center justify-between text-[8px] font-black uppercase tracking-wider">
            <span className="text-cyan-200">1X2-kans (model)</span>
            <span className="text-slate-500">hoofdproduct</span>
          </div>
          <div className="mt-1 grid grid-cols-3 gap-1 text-center">
            <div className="rounded-lg bg-slate-800/70 px-1 py-1">
              <div className="text-[8px] font-black uppercase text-slate-400">Thuis</div>
              <div className="text-sm font-black text-white">{Math.round(homeShare * 100)}%</div>
            </div>
            <div className="rounded-lg bg-slate-800/70 px-1 py-1">
              <div className="text-[8px] font-black uppercase text-slate-400">Gelijk</div>
              <div className="text-sm font-black text-white">{Math.round(drawShare * 100)}%</div>
            </div>
            <div className="rounded-lg bg-slate-800/70 px-1 py-1">
              <div className="text-[8px] font-black uppercase text-slate-400">Uit</div>
              <div className="text-sm font-black text-white">{Math.round(awayShare * 100)}%</div>
            </div>
          </div>
          <div className="mt-1 flex h-1 overflow-hidden rounded-full bg-slate-800" aria-hidden="true">
            <span className="bg-cyan-400" style={{ width: `${homeShare * 100}%` }} />
            <span className="bg-slate-400" style={{ width: `${drawShare * 100}%` }} />
            <span className="bg-rose-400" style={{ width: `${awayShare * 100}%` }} />
          </div>
        </div>
      )}

      {Array.isArray(scoreCoverage?.topScores) && scoreCoverage.topScores.length > 0 && (
        <div className="mt-2 rounded-xl border border-blue-400/10 bg-slate-950/35 p-2">
          <div className="text-[8px] font-black uppercase tracking-wider text-slate-500">Meest waarschijnlijke scores</div>
          <div className="mt-1 flex flex-wrap gap-1">
            {scoreCoverage.topScores.slice(0, 3).map((item: any) => (
              <span key={item.score} className="rounded-md bg-slate-800/80 px-1.5 py-0.5 text-[8px] font-black text-slate-300">
                {item.score} {Math.round(Number(item.probability || 0) * 100)}%
              </span>
            ))}
          </div>
          <div className="mt-1 text-[8px] font-bold text-blue-200">
            Top-3 samen {Math.round(Number(scoreCoverage.top3 || 0) * 100)}% · top-5 {Math.round(Number(scoreCoverage.top5 || 0) * 100)}%
          </div>
        </div>
      )}

      <div className="relative text-center mb-3">
        <div className="text-[10px] font-bold text-slate-400 line-clamp-1 mb-1">{bet.homeTeam} v {bet.awayTeam}</div>
        <div className="text-2xl font-black text-white tracking-tighter">{bet.predHomeGoals}-{bet.predAwayGoals}</div>
        {isFinished && (
          <div className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[8px] font-black ${resultStyle}`}>
            Uitslag {bet.score || "-"} - {resultLabel}
          </div>
        )}
      </div>

      <div className="relative grid grid-cols-3 gap-2 pt-2 border-t border-white/5">
        <div>
          <span className="text-[7px] text-slate-500 font-bold uppercase">Exacte score (bonus)</span>
          <span className="block text-xs font-black text-yellow-300">{Math.round(exactProbability * 100)}%</span>
        </div>
        <div>
          <span className="text-[7px] text-slate-500 font-bold uppercase" title="Samengesteld modelvertrouwen; geen gekalibreerde winstkans of garantie">Modelvertrouwen</span>
          <span className="block text-xs font-black text-blue-400">{Math.round(confidence * 100)}%</span>
        </div>
        <div>
          <span className="text-[7px] text-slate-500 font-bold uppercase">Selectiesterkte</span>
          <span className="block text-xs font-black text-emerald-300">{Math.round(selectionStrength * 100)}%</span>
        </div>
      </div>

      {readiness && (
        <div className="relative mt-2 space-y-1.5">
          <div className={`rounded-lg border px-2 py-1 text-[8px] font-black ${readinessStyle}`}>
            {readiness.label}
          </div>
          <div className="flex items-center justify-between text-[8px] font-bold text-slate-400">
            <span>1X2: <strong className="text-white">{readiness.recommendedOutcome}</strong></span>
            <span>1X2-modelkans <strong className="text-blue-300">{Math.round(readiness.modelProbability * 100)}%</strong></span>
            <span>odd <strong className="text-yellow-200">{readiness.marketOdds?.toFixed(2) || "-"}</strong></span>
          </div>
          <div className="text-[8px] font-bold text-slate-400" title={`Pre-match compleetheid ${Math.round(readiness.evidenceCoverage.score * 100)}% op drie verplichte signalen; H2H is contextueel.`}>
            Bewijs {Math.round(readiness.evidenceCoverage.score * 100)}% · opstelling {readiness.evidenceCoverage.lineupConfirmedPrematch ? "✓" : "mist"} · odds {readiness.evidenceCoverage.oddsCompleteFreshPrematch ? "✓" : "mist"} · H2H {readiness.evidenceCoverage.h2hAvailable ? "aanwezig" : "mist"}
          </div>
          {readiness.blockers.length > 0 && (
            <div className="text-[8px] leading-snug text-slate-500 line-clamp-2" title={readiness.blockers.join("; ")}>
              Nog nodig: {readiness.blockers.slice(0, 2).join("; ")}
            </div>
          )}
        </div>
      )}

      {bet.lineupSummary?.confirmed && missingStars.length > 0 && (
        <div className="relative mt-2 rounded-lg border border-rose-400/20 bg-rose-500/10 px-2 py-1 text-[8px] font-bold text-rose-200">
          Sterspeler niet in wedstrijdselectie: {missingStars.map((player) => player.name).join(", ")}
        </div>
      )}

      {reasons.length > 0 && (
        <div className="relative mt-2 flex flex-wrap gap-1">
          {reasons.map((reason) => (
            <span key={reason} className="rounded-full bg-slate-700/70 px-2 py-0.5 text-[8px] font-bold text-slate-300">
              {reason}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

export default BestBetCard;
