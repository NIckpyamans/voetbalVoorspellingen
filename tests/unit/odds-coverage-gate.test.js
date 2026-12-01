import { describe, expect, it } from "vitest";
import { buildCoverageGate, COVERAGE_GATE } from "../../shared/coverageGate";

function league(key, matches, completeOdds, snapshot = 0.9, clv = null) {
  return { key, matches, metricCoverage: { oddsComplete: completeOdds, snapshot, clv } };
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

  it("blocks a competition whose probabilities are not snapshot-backed", () => {
    const gate = buildCoverageGate([league("Geen bewijs", 90, 0.5, 0.3)], { matches: 90 }, { clv: 0.5 });
    const row = gate.perLeague[0];
    expect(row?.snapshotShare).toBeCloseTo(0.3, 5);
    expect(row?.snapshotMeetsGate).toBe(false);
    expect(row?.blocking).toEqual(["snapshot"]);
    expect(gate.overallMeetsGate).toBe(false);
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
    expect(COVERAGE_GATE.minimumSnapshotShare).toBe(0.6);
    expect(COVERAGE_GATE.minimumClvShare).toBe(0.4);
  });

  it("falls back to the plain odds share when oddsComplete is missing", () => {
    const gate = buildCoverageGate(
      [{ key: "Zonder oddsComplete", matches: 60, metricCoverage: { odds: 0.5, snapshot: 0.9 } }],
      { matches: 60 },
      { clv: 0.03 }
    );
    expect(gate.perLeague[0]?.completeOdds).toBe(0.5);
    expect(gate.perLeague[0]?.oddsMeetsGate).toBe(true);
    expect(gate.perLeague[0]?.blocking).toEqual([]);
    expect(gate.overallMeetsGate).toBe(false);
  });
});
