// Eerlijkheid over de cijfers. De Cijfers-pagina laat metingen zien, maar een
// meting zonder oordeel wordt al snel een verkooppraatje. Deze module zet drie
// dingen om in een expliciet, testbaar oordeel:
//
// 1. confidence ceilings: in welke vertrouwensgroep is het model te stellig en
//    welk percentage is met deze steekproef nog verdedigbaar?
// 2. strategy verdicts: presteert een selectiestrategie echt beter dan de rest,
//    of is het verschil kleiner dan de ruis bij deze steekproef?
// 3. een compacte samenvatting van wat de cijfers nu wel en niet bewijzen.
//
// Alle drempels staan hier, zodat UI, tests en rapportage hetzelfde oordeel
// vellen over dezelfde /api/health-payload.

export const HONESTY = {
  minimumBucketSample: 100,
  minimumStrategySample: 100,
  minimumDifference: 0.02,
  ceilingMargin: 0.05,
  maximumCeiling: 0.95,
} as const;

export type ConfidenceCeiling = {
  key: string;
  label: string;
  matches: number;
  avgConfidence: number;
  observed: number;
  ceiling: number;
  gap: number;
  measurable: boolean;
  overconfident: boolean;
};

export type StrategyVerdict = {
  key: string;
  matches: number;
  outcomeHitRate: number;
  exactHitRate: number;
  outcomeDelta: number;
  exactDelta: number;
  verdict: "edge" | "no-edge" | "thin-sample";
};

export type EvidenceItem = {
  key: string;
  status: "ok" | "warn" | "blocked";
  text: string;
};

export type EvidenceSummary = {
  headline: string;
  blocked: number;
  items: EvidenceItem[];
};

function ratio(value: any): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : 0;
}

function count(value: any): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function buildConfidenceCeilings(
  buckets: any[] | null | undefined,
  options: { minimumSample?: number; margin?: number; maximumCeiling?: number } = {}
): ConfidenceCeiling[] {
  const minimumSample = count(options.minimumSample) || HONESTY.minimumBucketSample;
  const margin = Number.isFinite(Number(options.margin)) ? Number(options.margin) : HONESTY.ceilingMargin;
  const maximumCeiling = Number.isFinite(Number(options.maximumCeiling))
    ? Number(options.maximumCeiling)
    : HONESTY.maximumCeiling;

  return (Array.isArray(buckets) ? buckets : [])
    .filter((bucket) => count(bucket?.matches) > 0)
    .map((bucket) => {
      const matches = count(bucket.matches);
      const avgConfidence = ratio(bucket.avgConfidence);
      const observed = ratio(bucket.observedOutcomeRate);
      const gap = avgConfidence - observed;
      const measurable = matches >= minimumSample;
      // Het adviesplafond is de gemeten werkelijkheid plus een kleine marge; zo
      // blijft de getoonde kans binnen wat deze steekproef kan dragen.
      const ceiling = Math.min(maximumCeiling, Math.round((observed + margin) * 100) / 100);
      return {
        key: String(bucket.key || "unknown"),
        label: String(bucket.label || bucket.key || "unknown"),
        matches,
        avgConfidence,
        observed,
        ceiling,
        gap,
        measurable,
        overconfident: measurable && gap > margin,
      };
    })
    .sort((left, right) => right.avgConfidence - left.avgConfidence);
}

export function buildStrategyVerdicts(
  strategies: any[] | null | undefined,
  overall: any = null,
  options: { minimumSample?: number; minimumDifference?: number } = {}
): StrategyVerdict[] {
  const minimumSample = count(options.minimumSample) || HONESTY.minimumStrategySample;
  const minimumDifference = Number.isFinite(Number(options.minimumDifference))
    ? Number(options.minimumDifference)
    : HONESTY.minimumDifference;
  const baseOutcome = ratio(overall?.outcomeHitRate);
  const baseExact = ratio(overall?.exactHitRate);

  return (Array.isArray(strategies) ? strategies : [])
    .filter((strategy) => count(strategy?.matches) > 0)
    .map((strategy) => {
      const matches = count(strategy.matches);
      const outcomeHitRate = ratio(strategy.outcomeHitRate);
      const exactHitRate = ratio(strategy.exactHitRate);
      const outcomeDelta = outcomeHitRate - baseOutcome;
      const exactDelta = exactHitRate - baseExact;
      const verdict: StrategyVerdict["verdict"] =
        matches < minimumSample
          ? "thin-sample"
          : outcomeDelta >= minimumDifference || exactDelta >= minimumDifference
            ? "edge"
            : "no-edge";
      return {
        key: String(strategy.key || "unknown"),
        matches,
        outcomeHitRate,
        exactHitRate,
        outcomeDelta,
        exactDelta,
        verdict,
      };
    })
    .sort((left, right) => right.matches - left.matches);
}

// De samenvatting zegt in één blik wat er nu wel en niet bewezen is. Bewust
// kort: dit is de regel die iemand leest als hij verder niets leest.
export function buildEvidenceSummary(input: {
  coverage?: any;
  gate?: any;
  ceilings?: ConfidenceCeiling[];
  verdicts?: StrategyVerdict[];
} = {}): EvidenceSummary {
  const coverage = input.coverage || {};
  const gate = input.gate || null;
  const ceilings = Array.isArray(input.ceilings) ? input.ceilings : [];
  const verdicts = Array.isArray(input.verdicts) ? input.verdicts : [];
  const items: EvidenceItem[] = [];

  const odds = coverage.oddsAtPrediction ?? coverage.odds;
  const oddsShare = ratio(odds);
  const snapshotShare = ratio(coverage.snapshots ?? coverage.snapshot);
  const clvShare = ratio(coverage.clv);

  items.push({
    key: "odds",
    status: oddsShare >= 0.4 ? "ok" : "blocked",
    text:
      oddsShare >= 0.4
        ? `Odds-dekking ${pct(oddsShare)}: ROI is te berekenen.`
        : `Odds-dekking ${pct(oddsShare)}: een ROI of CLV is nog niet te bewijzen.`,
  });
  items.push({
    key: "snapshot",
    status: snapshotShare >= 0.6 ? "ok" : "warn",
    text:
      snapshotShare >= 0.6
        ? `Snapshot-dekking ${pct(snapshotShare)}: de meeste kansen zijn vóór aftrap vastgelegd.`
        : `Snapshot-dekking ${pct(snapshotShare)}: een deel van de evaluaties is niet vóór aftrap vastgelegd.`,
  });
  items.push({
    key: "clv",
    status: clvShare >= 0.4 ? "ok" : "blocked",
    text:
      clvShare >= 0.4
        ? `Sluitkoersen ${pct(clvShare)}: CLV is meetbaar.`
        : `Sluitkoersen ${pct(clvShare)}: CLV zegt nu nog niets over scherpte tegen de markt.`,
  });

  const overconfident = ceilings.filter((ceiling) => ceiling.overconfident);
  items.push({
    key: "calibration",
    status: overconfident.length === 0 ? "ok" : "warn",
    text:
      overconfident.length === 0
        ? "Kalibratie: geen vertrouwensgroep wijkt meer dan de marge af."
        : `Kalibratie: ${overconfident.length} vertrouwensgroep(en) zijn te stellig, oplopend tot ${Math.round(
            Math.max(...overconfident.map((ceiling) => ceiling.gap)) * 100
          )} pp.`,
  });

  const withEdge = verdicts.filter((verdict) => verdict.verdict === "edge");
  items.push({
    key: "strategies",
    status: withEdge.length === 0 ? "warn" : "ok",
    text:
      withEdge.length === 0
        ? "Selectiestrategieën: geen enkele strategie verslaat de rest met meer dan 2 pp."
        : `Selectiestrategieën met bewezen voordeel: ${withEdge.map((verdict) => verdict.key).join(", ")}.`,
  });

  const blocked = items.filter((item) => item.status === "blocked").length;
  const headline = gate?.overallMeetsGate
    ? "De poort is gehaald: ROI en CLV zijn hier bewijs, geen belofte."
    : blocked > 0
      ? `Nog geen winstbewijs: ${blocked} van ${items.length} voorwaarden ontbreken.`
      : `Geen winstbewijs, maar de metingen zijn wel compleet genoeg om te volgen.`;

  return { headline, blocked, items };
}
