import { describe, expect, it } from "vitest";
import { buildCoverageGate, COVERAGE_GATE } from "../../shared/coverageGate";

function league(key, matches, completeOdds, clv = null) {
  return { key, matches, metricCoverage: { oddsComplete: completeOdds, clv } };
}

describe("ROI/CLV coverage gate", () => {
  it("keeps competitions below the sample threshold out of scope", () => {
    const gate = buildCoverageGate([league("Klein", 10, 1)], { matches: 10 }, { clv: 0.9 });
    expect(gate.evaluable).toBe(false);
    expect(gate.leaguesInScope).toBe(0);
    expect(gate.overallMeetsGate).toBe(false);
    expect(gate.perLeague).toEqual([]);
  });

  it("requires complete odds per competition and closing odds project-wide", () => {
    const gate = buildCoverageGate(
      [league("Weinig odds", 60, 0.2), league("Compleet", 80, 0.42)],
      { matches: 140 },
      { clv: 0.41 }
    );
    expect(gate.leaguesInScope).toBe(2);
    expect(gate.leaguesMeetingGate).toBe(1);
    expect(gate.clvMeetsGate).toBe(true);
    expect(gate.overallMeetsGate).toBe(false);
    expect(gate.perLeague.find((row) => row.key === "Weinig odds")?.blocking).toEqual(["odds"]);
  });

  it("blocks on project-wide CLV even when every competition has enough odds", () => {
    const gate = buildCoverageGate([league("Compleet", 80, 0.42)], { matches: 80 }, { clv: 0.03 });
    expect(gate.leaguesMeetingGate).toBe(1);
    expect(gate.clvMeetsGate).toBe(false);
    expect(gate.overallMeetsGate).toBe(false);
  });

  it("marks the gate as met only when both halves pass", () => {
    const gate = buildCoverageGate([league("Compleet", 80, 0.42)], { matches: 80 }, { clv: 0.41 });
    expect(gate.overallMeetsGate).toBe(true);
    expect(COVERAGE_GATE.minimumLeagueSample).toBe(50);
    expect(COVERAGE_GATE.minimumCompleteOddsShare).toBe(0.4);
    expect(COVERAGE_GATE.minimumClvShare).toBe(0.4);
  });

  it("falls back to the plain odds share when oddsComplete is missing", () => {
    const gate = buildCoverageGate(
      [{ key: "Zonder oddsComplete", matches: 60, metricCoverage: { odds: 0.5 } }],
      { matches: 60 },
      { clv: 0.03 }
    );
    expect(gate.perLeague[0]?.completeOdds).toBe(0.5);
    expect(gate.perLeague[0]?.oddsMeetsGate).toBe(true);
    expect(gate.overallMeetsGate).toBe(false);
  });
});
