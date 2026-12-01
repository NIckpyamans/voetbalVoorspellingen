// Console-errorbudget. Een dashboard dat stil vol fouten loopt is erger dan een
// dashboard dat een keer klaagt: daarom tellen we fouten en waarschuwingen en
// bewaren we de eerste unieke meldingen. De momentopname staat op
// window.__footyaiConsoleBudget, zodat een e2e-check of supportmelding kan zien
// of het budget overschreden is.
//
// De wrapper roept altijd de originele consolefunctie aan: ontwikkelaars zien
// niets minder dan voorheen.

export type ConsoleBudgetSnapshot = {
  errors: number;
  warnings: number;
  budget: number;
  exceeded: boolean;
  samples: string[];
  installedAt: number | null;
};

export const DEFAULT_ERROR_BUDGET = 3;
const MAX_SAMPLES = 5;

const state = {
  errors: 0,
  warnings: 0,
  samples: [] as string[],
  installedAt: null as number | null,
  installed: false,
};

function describe(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`.slice(0, 240);
  if (typeof value === "string") return value.slice(0, 240);
  try {
    return String(JSON.stringify(value)).slice(0, 240);
  } catch {
    return String(value).slice(0, 240);
  }
}

function record(kind: "error" | "warning", message: string) {
  if (kind === "error") state.errors += 1;
  else state.warnings += 1;
  const entry = `${kind}: ${message}`;
  if (state.samples.length < MAX_SAMPLES && !state.samples.includes(entry)) state.samples.push(entry);
}

export function getConsoleBudgetSnapshot(budget = DEFAULT_ERROR_BUDGET): ConsoleBudgetSnapshot {
  return {
    errors: state.errors,
    warnings: state.warnings,
    budget,
    exceeded: state.errors > budget,
    samples: [...state.samples],
    installedAt: state.installedAt,
  };
}

export function resetConsoleBudget() {
  state.errors = 0;
  state.warnings = 0;
  state.samples = [];
  state.installedAt = null;
  state.installed = false;
}

type ConsoleLike = {
  error: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
};

export function installConsoleErrorBudget(target?: ConsoleLike): ConsoleBudgetSnapshot {
  if (state.installed) return getConsoleBudgetSnapshot();
  const consoleTarget: ConsoleLike | null = target || (typeof console !== "undefined" ? console : null);
  if (!consoleTarget) return getConsoleBudgetSnapshot();

  const originalError = consoleTarget.error.bind(consoleTarget);
  const originalWarn = consoleTarget.warn.bind(consoleTarget);

  consoleTarget.error = (...args: unknown[]) => {
    record("error", args.map(describe).join(" "));
    originalError(...args);
  };
  consoleTarget.warn = (...args: unknown[]) => {
    record("warning", args.map(describe).join(" "));
    originalWarn(...args);
  };

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("error", (event: any) => {
      record("error", describe(event?.error || event?.message || "window error"));
    });
    window.addEventListener("unhandledrejection", (event: any) => {
      record("error", describe(event?.reason || "unhandled rejection"));
    });
  }

  state.installed = true;
  state.installedAt = Date.now();
  if (typeof window !== "undefined") {
    (window as any).__footyaiConsoleBudget = () => getConsoleBudgetSnapshot();
  }
  return getConsoleBudgetSnapshot();
}
