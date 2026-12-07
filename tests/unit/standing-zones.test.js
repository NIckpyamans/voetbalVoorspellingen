import { describe, expect, it } from "vitest";
import { deriveStandingZones } from "../../shared/standingZones.js";

const activeCompetitions = [
  ["Netherlands - Eredivisie", 18],
  ["Netherlands - Eerste Divisie", 20],
  ["Germany - Bundesliga", 18],
  ["Germany - 2. Bundesliga", 18],
  ["England - Premier League", 20],
  ["England - Championship", 24],
  ["France - Ligue 1", 18],
  ["France - Ligue 2", 18],
  ["Europe - Champions League", 36],
  ["Europe - Europa League", 36],
  ["Europe - Conference League", 36],
];

describe("standing zone colours", () => {
  it("marks Champions League, Europe, play-offs and relegation in the Eredivisie", () => {
    const { zones } = deriveStandingZones("Netherlands - Eredivisie", 18);
    const zoneAt = (position) => zones.find((item) => position >= item.from && position <= item.to);
    expect(zoneAt(1)?.key).toBe("ucl");
    expect(zoneAt(3)?.key).toBe("europe");
    expect(zoneAt(4)?.key).toBe("playoffs");
    expect(zoneAt(16)?.key).toBe("relegation_playoff");
    expect(zoneAt(18)?.key).toBe("relegation");
  });

  it("uses the UEFA top-8, play-offs and eliminated split", () => {
    const { zones } = deriveStandingZones("Europe - Champions League", 36);
    expect(zones.find((item) => item.from === 1 && item.to === 8)?.key).toBe("direct");
    expect(zones.find((item) => item.from === 9 && item.to === 24)?.key).toBe("playoffs");
    expect(zones.find((item) => item.from === 25 && item.to === 36)?.key).toBe("eliminated");
  });

  it("never gives an active competition two zones for the same position", () => {
    for (const [label, rows] of activeCompetitions) {
      const { zones } = deriveStandingZones(label, rows);
      expect(zones.length).toBeGreaterThan(0);
      for (let position = 1; position <= rows; position += 1) {
        const matches = zones.filter((item) => position >= item.from && position <= item.to);
        expect(matches.length, `${label} positie ${position}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it("keeps a neutral fallback for a table without known rules", () => {
    const { zones } = deriveStandingZones("Somewhere - Regional League", 12);
    expect(zones.map((item) => item.key)).toEqual(["ucl", "relegation"]);
    expect(zones.every((item) => item.color && item.short)).toBe(true);
  });
});
