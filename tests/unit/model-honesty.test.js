import { describe, expect, it } from "vitest";
import { buildConfidenceCeilings, buildEvidenceSummary, buildStrategyVerdicts, HONESTY } from "../../shared/modelHonesty";

function bucket(key, matches, avgConfidence, observedOutcomeRate) {
  return { key, label: key, matches, avgConfidence, observedOutcomeRate };
}

describe("confidence ceilings", () => {
  it("adviseert een plafond boven de gemeten werkelijkheid", () => {
    const [row] = buildConfidenceCeilings([bucket("hoog", 200, 0.83, 0.39)]);
    expect(row.ceiling).toBeCloseTo(0.44, 5);
    expect(row.gap).toBeCloseTo(0.44, 5);
    expect(row.overconfident).toBe(true);
    expect(row.measurable).toBe(true);
  });

  it("geeft geen advies bij een te kleine steekproef", () => {
    const [row] = buildConfidenceCeilings([bucket("klein", 20, 0.9, 0.1)]);
    expect(row.measurable).toBe(false);
    expect(row.overconfident).toBe(false);
  });

  it("kapt het adviesplafond af op het maximum", () => {
    const [row] = buildConfidenceCeilings([bucket("zeker", 150, 0.9, 0.93)]);
    expect(row.ceiling).toBe(HONESTY.maximumCeiling);
    expect(row.overconfident).toBe(false);
  });
});

describe("strategy verdicts", () => {
  const overall = { outcomeHitRate: 0.47, exactHitRate: 0.09 };

  it("noemt een strategie pas een voordeel bij genoeg steekproef en verschil", () => {
    const verdicts = buildStrategyVerdicts(
      [
        { key: "sterk", matches: 300, outcomeHitRate: 0.52, exactHitRate: 0.11 },
        { key: "gelijk", matches: 300, outcomeHitRate: 0.48, exactHitRate: 0.09 },
        { key: "klein", matches: 40, outcomeHitRate: 0.9, exactHitRate: 0.5 },
      ],
      overall
    );
    expect(verdicts.find((row) => row.key === "sterk")?.verdict).toBe("edge");
    expect(verdicts.find((row) => row.key === "gelijk")?.verdict).toBe("no-edge");
    expect(verdicts.find((row) => row.key === "klein")?.verdict).toBe("thin-sample");
  });
});

describe("evidence summary", () => {
  it("blokkeert winstbewijs zolang odds en sluitkoersen ontbreken", () => {
    const summary = buildEvidenceSummary({
      coverage: { oddsAtPrediction: 0.13, snapshots: 0.51, clv: 0.03 },
      gate: { overallMeetsGate: false },
      ceilings: buildConfidenceCeilings([bucket("hoog", 200, 0.83, 0.39)]),
      verdicts: buildStrategyVerdicts([{ key: "top-5", matches: 300, outcomeHitRate: 0.48, exactHitRate: 0.1 }], {
        outcomeHitRate: 0.47,
        exactHitRate: 0.09,
      }),
    });
    expect(summary.blocked).toBe(2);
    expect(summary.headline).toContain("Nog geen winstbewijs");
    expect(summary.items.find((item) => item.key === "calibration")?.status).toBe("warn");
    expect(summary.items.find((item) => item.key === "strategies")?.status).toBe("warn");
  });

  it("noemt de metingen compleet als de poort gehaald is", () => {
    const summary = buildEvidenceSummary({
      coverage: { oddsAtPrediction: 0.72, snapshots: 0.9, clv: 0.66 },
      gate: { overallMeetsGate: true },
      ceilings: [],
      verdicts: [],
    });
    expect(summary.blocked).toBe(0);
    expect(summary.headline).toContain("poort is gehaald");
  });
});
