// Poort voor ROI/CLV-bewijs. Een ROI- of CLV-getal is pas iets waard als er
// genoeg échte odds, genoeg vóór aftrap vastgelegde kansen en genoeg
// sluitkoersen zijn. Deze module is de enige plek waar die drempels staan,
// zodat dashboard en Cijfers-pagina hetzelfde oordeel vellen over dezelfde
// /api/health-payload.
//
// Let op de niveaus:
// - volledige odds en snapshots zijn per competitie beschikbaar
//   (metricCoverage.oddsComplete met metricCoverage.odds als terugval);
// - sluitkoersen (CLV) zijn nu alleen projectbreed beschikbaar, dus die eis
//   geldt projectbreed en niet per competitie. Zodra de analytics CLV per
//   competitie levert, vult de UI dat hier automatisch in.

export const COVERAGE_GATE = {
  minimumLeagueSample: 50,
  minimumCompleteOddsShare: 0.4,
  minimumSnapshotShare: 0.6,
  minimumClvShare: 0.4,
} as const;

export type CoverageGateLeague = {
  key: string;
  matches: number;
  completeOdds: number;
  snapshotShare: number;
  clv: number | null;
  oddsMeetsGate: boolean;
  snapshotMeetsGate: boolean;
  meetsGate: boolean;
  blocking: string[];
};

export type CoverageGate = {
  minimumLeagueSample: number;
  minimumCompleteOddsShare: number;
  minimumSnapshotShare: number;
  minimumClvShare: number;
  evaluable: boolean;
  leaguesInScope: number;
  leaguesMeetingGate: number;
  projectClv: number | null;
  clvMeetsGate: boolean;
  overallMeetsGate: boolean;
  note: string;
  perLeague: CoverageGateLeague[];
};

function share(value: any): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : 0;
}

// Per competitie levert de analytics soms alleen `odds` en niet `oddsComplete`.
// Zonder deze terugval las de poort die competitie als 0% dekking en blokkeerde
// hij op odds die er in werkelijkheid wel waren.
function leagueOddsCoverage(league: any): number {
  return share(league?.metricCoverage?.oddsComplete ?? league?.metricCoverage?.odds);
}

function leagueSnapshotShare(league: any): number {
  return share(league?.metricCoverage?.snapshot ?? league?.metricCoverage?.snapshots);
}

export function buildCoverageGate(
  byLeague: any[] | null | undefined,
  overall: any = null,
  coverage: any = null
): CoverageGate {
  const perLeague: CoverageGateLeague[] = (Array.isArray(byLeague) ? byLeague : [])
    .filter((league) => Number(league?.matches || 0) >= COVERAGE_GATE.minimumLeagueSample)
    .map((league) => {
      const matches = Number(league.matches || 0);
      const completeOdds = leagueOddsCoverage(league);
      const snapshotShare = leagueSnapshotShare(league);
      const rawClv = league?.metricCoverage?.clv;
      const clv = rawClv == null ? null : share(rawClv);
      const oddsMeetsGate = completeOdds >= COVERAGE_GATE.minimumCompleteOddsShare;
      const snapshotMeetsGate = snapshotShare >= COVERAGE_GATE.minimumSnapshotShare;
      const blocking: string[] = [];
      if (!oddsMeetsGate) blocking.push("odds");
      if (!snapshotMeetsGate) blocking.push("snapshot");
      if (clv != null && clv < COVERAGE_GATE.minimumClvShare) blocking.push("clv");
      return {
        key: String(league.key || "unknown"),
        matches,
        completeOdds,
        snapshotShare,
        clv,
        oddsMeetsGate,
        snapshotMeetsGate,
        meetsGate: blocking.length === 0,
        blocking,
      };
    })
    .sort((left, right) => right.matches - left.matches || left.key.localeCompare(right.key));

  const evaluable = Number(overall?.matches || 0) >= COVERAGE_GATE.minimumLeagueSample;
  const leaguesMeetingGate = perLeague.filter((league) => league.meetsGate).length;
  const rawProjectClv = coverage?.clv;
  const projectClv = rawProjectClv == null ? null : share(rawProjectClv);
  const clvMeetsGate = projectClv != null && projectClv >= COVERAGE_GATE.minimumClvShare;

  return {
    minimumLeagueSample: COVERAGE_GATE.minimumLeagueSample,
    minimumCompleteOddsShare: COVERAGE_GATE.minimumCompleteOddsShare,
    minimumSnapshotShare: COVERAGE_GATE.minimumSnapshotShare,
    minimumClvShare: COVERAGE_GATE.minimumClvShare,
    evaluable,
    leaguesInScope: perLeague.length,
    leaguesMeetingGate,
    projectClv,
    clvMeetsGate,
    overallMeetsGate:
      evaluable && perLeague.length > 0 && leaguesMeetingGate === perLeague.length && clvMeetsGate,
    note: "ROI en CLV gelden pas als bewijs vanaf 40% volledige odds en 60% vóór aftrap vastgelegde kansen per competitie (minimaal 50 duels) en 40% sluitkoersen projectbreed.",
    perLeague: perLeague.slice(0, 24),
  };
}
