import { describe, expect, it } from "vitest";
import {
  buildIsotonicConfidenceCurve,
  calibrateOutcomeProbabilities,
  interpolateCalibrationCurve,
  METRIC_DEFINITIONS,
} from "../../scripts/prediction-analytics.js";

// Buckets zoals ze in de echte reviewdata voorkomen: laag vertrouwen presteert
// beter dan het model zegt, hoog vertrouwen juist veel slechter.
const historicalBuckets = [
  { key: "0-45", label: "laag <45%", matches: 400, avgConfidence: 0.38, observedOutcomeRate: 0.49 },
  { key: "45-55", label: "45-55%", matches: 800, avgConfidence: 0.5, observedOutcomeRate: 0.5 },
  { key: "55-65", label: "55-65%", matches: 600, avgConfidence: 0.6, observedOutcomeRate: 0.38 },
  { key: "65-75", label: "65-75%", matches: 300, avgConfidence: 0.69, observedOutcomeRate: 0.5 },
  { key: "75-100", label: "hoog 75%+", matches: 120, avgConfidence: 0.83, observedOutcomeRate: 0.39 },
];

const performance = {
  overall: { matches: 2500 },
  calibrationSummary: { averageAbsoluteError: 0.2 },
  calibrationBuckets: historicalBuckets,
};

describe("isotonic confidence curve", () => {
  it("bouwt een monotone curve uit buckets met genoeg duels", () => {
    const curve = buildIsotonicConfidenceCurve(historicalBuckets, {});
    expect(curve.applied).toBe(true);
    expect(curve.method).toBe("isotonic_confidence_curve");
    expect(curve.sampleMatches).toBe(2220);
    expect(curve.points.length).toBeGreaterThan(0);
    for (let index = 1; index < curve.points.length; index += 1) {
      expect(curve.points[index].y).toBeGreaterThanOrEqual(curve.points[index - 1].y);
    }
  });

  it("negeert buckets onder de minimumsteekproef", () => {
    const curve = buildIsotonicConfidenceCurve(
      [{ key: "75-100", matches: 12, avgConfidence: 0.83, observedOutcomeRate: 0.39 }],
      {}
    );
    expect(curve.applied).toBe(false);
    expect(curve.points).toHaveLength(0);
    expect(curve.method).toBe("insufficient_bucket_samples");
  });

  it("interpoleert tussen punten en vlakt buiten het bereik af", () => {
    const curve = buildIsotonicConfidenceCurve(historicalBuckets, {});
    expect(interpolateCalibrationCurve(curve, 0.9)).toBe(curve.points[curve.points.length - 1].y);
    expect(interpolateCalibrationCurve(curve, 0.1)).toBe(curve.points[0].y);
    const middle = (curve.points[0].x + curve.points[curve.points.length - 1].x) / 2;
    const interpolated = interpolateCalibrationCurve(curve, middle);
    expect(interpolated).toBeGreaterThanOrEqual(curve.points[0].y);
    expect(interpolated).toBeLessThanOrEqual(curve.points[curve.points.length - 1].y);
  });

  it("trekt een overconfidente toppick naar de gemeten uitkomst zonder de volgorde te breken", () => {
    const result = calibrateOutcomeProbabilities(
      { homeProb: 0.83, drawProb: 0.12, awayProb: 0.05 },
      performance
    );
    expect(result.applied).toBe(true);
    expect(result.method).toBe("isotonic_confidence_curve_global");
    expect(result.previousTopProbability).toBeCloseTo(0.83, 2);
    expect(result.calibratedTopProbability).toBeLessThan(0.6);
    expect(result.probabilities.homeProb).toBeGreaterThan(result.probabilities.drawProb);
    expect(result.probabilities.drawProb).toBeGreaterThan(result.probabilities.awayProb);
    const sum = result.probabilities.homeProb + result.probabilities.drawProb + result.probabilities.awayProb;
    expect(sum).toBeCloseTo(1, 3);
  });

  it("gebruikt de curve van de competitie zodra die genoeg duels heeft", () => {
    const result = calibrateOutcomeProbabilities(
      { homeProb: 0.7, drawProb: 0.2, awayProb: 0.1 },
      performance,
      {
        segmentPerformance: {
          matches: 320,
          calibrationBuckets: [
            { key: "65-75", matches: 180, avgConfidence: 0.69, observedOutcomeRate: 0.44 },
            { key: "75-100", matches: 90, avgConfidence: 0.82, observedOutcomeRate: 0.35 },
          ],
        },
      }
    );
    expect(result.method).toBe("isotonic_confidence_curve_competition");
    expect(result.calibrationScope).toBe("competition");
    expect(result.calibratedTopProbability).toBeLessThan(0.7);
  });

  it("valt terug op de oude shrinkage als er nog geen curve te bouwen is", () => {
    const result = calibrateOutcomeProbabilities(
      { homeProb: 0.62, drawProb: 0.22, awayProb: 0.16 },
      { ...performance, calibrationBuckets: [] }
    );
    expect(result.method).not.toBe("isotonic_confidence_curve_global");
    expect(result.probabilities.homeProb).toBeGreaterThan(result.probabilities.drawProb);
  });
});

describe("metric definitions", () => {
  it("legt één strikte en één losse odds-definitie vast", () => {
    expect(METRIC_DEFINITIONS.oddsAtPrediction.formula).toContain("volledige 1X2-quote");
    expect(METRIC_DEFINITIONS.oddsAtPredictionAny.formula).toContain("minimaal één quote");
    expect(METRIC_DEFINITIONS.clv.denominator).toBe("alle geëvalueerde voorspellingen");
  });
});
