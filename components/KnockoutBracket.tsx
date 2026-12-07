import React from "react";

export interface KnockoutLeg {
  leg: string;
  date?: string | null;
  homeTeam: string;
  awayTeam: string;
  score?: string | null;
  status?: string;
}

export interface KnockoutTie {
  id: string;
  homeTeam: string;
  awayTeam: string;
  kickoff?: string | null;
  aggregateScore?: string | null;
  winner?: string | null;
  status?: string;
  legs?: KnockoutLeg[];
}

export interface KnockoutStage {
  key: string;
  label: string;
  order: number;
  ties: KnockoutTie[];
}

export interface KnockoutBracketData {
  league: string;
  season?: string | null;
  updated?: number;
  stages: KnockoutStage[];
}

function isFinalStage(stage: KnockoutStage) {
  return stage.key === "final" || /^finale?$/i.test(String(stage.label || "").trim());
}

function dateLabel(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("nl-NL", { day: "2-digit", month: "short" });
}

function aggregateScores(tie: KnockoutTie) {
  const match = String(tie.aggregateScore || "").match(/^(\d+)-(\d+)$/);
  return match ? { home: match[1], away: match[2] } : null;
}

function statusLabel(tie: KnockoutTie) {
  if (tie.status === "LIVE") return "Live";
  if (tie.status === "FT") return tie.aggregateScore ? `Agg. ${tie.aggregateScore}` : "Gespeeld";
  return "Nog niet gespeeld";
}

function TieCard({ tie, side }: { tie: KnockoutTie; side: "left" | "right" | "final"; key?: React.Key }) {
  const scores = aggregateScores(tie);
  const legs = tie.legs || [];
  const isFinal = side === "final";
  const connector =
    side === "left"
      ? "after:absolute after:-right-3 after:top-1/2 after:h-px after:w-3 after:bg-white/15"
      : side === "right"
        ? "before:absolute before:-left-3 before:top-1/2 before:h-px before:w-3 before:bg-white/15"
        : "";
  return (
    <div
      className={`relative rounded-xl border p-3 ${connector} ${
        isFinal
          ? "border-amber-400/40 bg-amber-500/10 shadow-[0_0_24px_rgba(251,191,36,0.08)]"
          : "border-white/10 bg-slate-900/70"
      }`}
    >
      <div className="mb-2 flex items-center justify-between gap-2 text-[9px] font-black uppercase text-slate-400">
        <span className={isFinal ? "text-amber-200" : ""}>{isFinal ? "Finale" : statusLabel(tie)}</span>
        <span>{dateLabel(tie.kickoff) || ""}</span>
      </div>
      <div className="space-y-1.5">
        {[tie.homeTeam, tie.awayTeam].map((team, index) => {
          const won = tie.winner === team;
          const score = scores ? (index === 0 ? scores.home : scores.away) : null;
          return (
            <div key={`${tie.id}-${team}`} className="flex items-center justify-between gap-2">
              <span className={`truncate text-[11px] font-black ${won ? "text-white" : "text-slate-300"}`}>
                {team}
              </span>
              <span
                className={`min-w-5 rounded-md px-1.5 py-0.5 text-center text-[10px] font-black ${
                  won ? "bg-emerald-500/15 text-emerald-200" : "bg-slate-800 text-slate-300"
                }`}
              >
                {score ?? "-"}
              </span>
            </div>
          );
        })}
      </div>
      {legs.length > 1 && (
        <div className="mt-2 border-t border-white/5 pt-1.5 text-[8px] font-bold text-slate-500">
          {legs.map((leg) => `${leg.leg}: ${leg.score || "-"}`).join(" · ")}
        </div>
      )}
    </div>
  );
}

const KnockoutBracket: React.FC<{ bracket: KnockoutBracketData }> = ({ bracket }) => {
  const stages = (bracket.stages || [])
    .filter((stage) => (stage.ties || []).length > 0)
    .sort((left, right) => Number(left.order || 0) - Number(right.order || 0));
  const finalStage = stages.find(isFinalStage) || null;
  const sideStages = stages.filter((stage) => !isFinalStage(stage));
  if (sideStages.length === 0) return null;

  const split = (ties: KnockoutTie[]) => {
    const middle = Math.ceil(ties.length / 2);
    return [ties.slice(0, middle), ties.slice(middle)];
  };
  const leftColumns = sideStages
    .map((stage) => ({ stage, ties: split(stage.ties)[0] }))
    .filter((column) => column.ties.length > 0);
  const rightColumns = sideStages
    .map((stage) => ({ stage, ties: split(stage.ties)[1] }))
    .filter((column) => column.ties.length > 0)
    .reverse();
  const finalTie = finalStage?.ties?.[0] || null;

  return (
    <div className="glass-card rounded-2xl border border-white/5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-black uppercase text-white">{bracket.league}</div>
          <div className="text-[10px] text-slate-500">
            Knock-out bracket · linkerhelft en rechterhelft komen samen in de finale
          </div>
        </div>
        <div className="rounded-full border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 text-[9px] font-black uppercase text-amber-200">
          {sideStages.length} ronde(s)
        </div>
      </div>

      <div className="mt-4 overflow-x-auto scrollbar-hide pb-2">
        <div className="flex min-w-max items-stretch gap-4">
          {leftColumns.map(({ stage, ties }) => (
            <div key={`left-${stage.key}`} className="flex w-[230px] flex-col gap-3">
              <div className="text-center text-[10px] font-black uppercase text-slate-400">{stage.label}</div>
              <div className="flex flex-1 flex-col justify-around gap-3">
                {ties.map((tie) => (
                  <TieCard key={tie.id} tie={tie} side="left" />
                ))}
              </div>
            </div>
          ))}

          <div className="flex w-[250px] flex-col gap-3">
            <div className="text-center text-[10px] font-black uppercase text-amber-300">Finale</div>
            <div className="flex flex-1 flex-col justify-center">
              {finalTie ? (
                <TieCard tie={finalTie} side="final" />
              ) : (
                <div className="rounded-xl border border-dashed border-amber-400/30 bg-amber-500/5 p-4 text-center">
                  <div className="text-2xl">🏆</div>
                  <div className="mt-1 text-[10px] font-black uppercase text-amber-200">Nog niet bekend</div>
                  <div className="mt-1 text-[9px] font-bold text-slate-500">
                    Winnaar linkerhelft · winnaar rechterhelft
                  </div>
                </div>
              )}
            </div>
          </div>

          {rightColumns.map(({ stage, ties }) => (
            <div key={`right-${stage.key}`} className="flex w-[230px] flex-col gap-3">
              <div className="text-center text-[10px] font-black uppercase text-slate-400">{stage.label}</div>
              <div className="flex flex-1 flex-col justify-around gap-3">
                {ties.map((tie) => (
                  <TieCard key={tie.id} tie={tie} side="right" />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-2 text-[9px] text-slate-500">
        Tweeluiken worden opgeteld; de winnaar staat groen. De bracket verschijnt zodra de play-offs zijn begonnen.
      </div>
    </div>
  );
};

export default KnockoutBracket;
