import { describe, expect, it } from "vitest";
import {
  MARKET_WEIGHT,
  bestPricesByOutcome,
  parseDecimalPrice,
  priceSpread,
  resolveMarketWeight,
  selectBestQuote,
} from "../../shared/oddsPricing.js";

describe("odds pricing across providers", () => {
  it("ignores prices that are not a usable decimal quote", () => {
    expect(parseDecimalPrice("2.10")).toBe(2.1);
    expect(parseDecimalPrice(1)).toBeNull();
    expect(parseDecimalPrice(0)).toBeNull();
    expect(parseDecimalPrice("n/a")).toBeNull();
    expect(parseDecimalPrice(undefined)).toBeNull();
  });

  it("picks the highest price and names its bookmaker", () => {
    const best = selectBestQuote([
      { bookmaker: "A", price: 2.05 },
      { bookmaker: "B", price: 2.2 },
      { bookmaker: "C", price: 1.95 },
    ]);
    expect(best).toEqual({ price: 2.2, bookmaker: "B", provider: null });
  });

  it("skips invalid quotes while searching", () => {
    const best = selectBestQuote([{ bookmaker: "A", price: 1 }, { bookmaker: "B", decimal: 1.85 }]);
    expect(best.price).toBe(1.85);
    expect(best.bookmaker).toBe("B");
  });

  it("returns null when no provider has a usable quote", () => {
    expect(selectBestQuote([])).toBeNull();
    expect(selectBestQuote([{ price: 1 }])).toBeNull();
  });

  it("reports the spread between the cheapest and best quote", () => {
    expect(priceSpread([{ price: 1.9 }, { price: 2.2 }])).toBe(0.3);
    expect(priceSpread([{ price: 2.1 }])).toBe(0);
    expect(priceSpread([])).toBe(0);
  });

  it("groups best prices per outcome", () => {
    const best = bestPricesByOutcome([
      { outcome: "home", bookmaker: "A", price: 2.0 },
      { outcome: "Home", bookmaker: "B", price: 2.15 },
      { outcome: "away", bookmaker: "A", price: 3.4 },
      { outcome: "draw", bookmaker: "A", price: 1 },
    ]);
    expect(best.home).toMatchObject({ price: 2.15, bookmaker: "B", quotes: 2 });
    expect(best.home.spread).toBe(0.15);
    expect(best.away).toMatchObject({ price: 3.4, quotes: 1 });
    expect(best.draw).toBeUndefined();
  });

  it("only allows market weight when a market actually exists", () => {
    expect(resolveMarketWeight({ status: "available", quotes: [{ price: 2 }] })).toBe(MARKET_WEIGHT.MARKET);
    expect(resolveMarketWeight({ status: "partial", odds: { home: 2 } })).toBe(MARKET_WEIGHT.MARKET);
    expect(resolveMarketWeight({ status: "not_found" })).toBe(MARKET_WEIGHT.MODEL_ONLY);
    expect(resolveMarketWeight({ status: "provider_error", quotes: [{ price: 2 }] })).toBe(MARKET_WEIGHT.MODEL_ONLY);
    expect(resolveMarketWeight({ status: "available", quotes: [] })).toBe(MARKET_WEIGHT.MODEL_ONLY);
    expect(resolveMarketWeight(null)).toBe(MARKET_WEIGHT.MODEL_ONLY);
  });
});
