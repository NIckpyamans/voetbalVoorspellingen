import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_ERROR_BUDGET,
  getConsoleBudgetSnapshot,
  installConsoleErrorBudget,
  resetConsoleBudget,
} from "../../shared/consoleBudget";

function fakeConsole() {
  const calls = { error: [], warn: [] };
  return {
    calls,
    target: {
      error: (...args) => calls.error.push(args),
      warn: (...args) => calls.warn.push(args),
    },
  };
}

describe("console error budget", () => {
  beforeEach(() => {
    resetConsoleBudget();
  });

  it("counts errors, keeps the original console working and reports the budget", () => {
    const fake = fakeConsole();
    installConsoleErrorBudget(fake.target);
    fake.target.error("eerste fout");
    fake.target.error("tweede fout");
    fake.target.warn("waarschuwing");

    const snapshot = getConsoleBudgetSnapshot();
    expect(snapshot.errors).toBe(2);
    expect(snapshot.warnings).toBe(1);
    expect(snapshot.budget).toBe(DEFAULT_ERROR_BUDGET);
    expect(snapshot.exceeded).toBe(false);
    expect(fake.calls.error).toHaveLength(2);
    expect(fake.calls.warn).toHaveLength(1);
  });

  it("exceeds the budget only above the threshold and dedupes samples", () => {
    const fake = fakeConsole();
    installConsoleErrorBudget(fake.target);
    for (let index = 0; index < DEFAULT_ERROR_BUDGET + 1; index += 1) fake.target.error("zelfde fout");

    const snapshot = getConsoleBudgetSnapshot();
    expect(snapshot.errors).toBe(DEFAULT_ERROR_BUDGET + 1);
    expect(snapshot.exceeded).toBe(true);
    expect(snapshot.samples).toEqual(["error: zelfde fout"]);
  });

  it("resets all counters", () => {
    installConsoleErrorBudget(fakeConsole().target);
    resetConsoleBudget();
    expect(getConsoleBudgetSnapshot()).toMatchObject({ errors: 0, warnings: 0, exceeded: false, samples: [] });
  });
});
