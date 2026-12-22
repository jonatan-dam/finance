// T067 ingest schedule: exported types and purity (src/ingest/SPEC.md § Schedule; acceptance criterion F28).
// The list of exported functions is checked by D23 in dedup.boundaries.test.ts, and the static source
// checks (no clock, no network, no node: import) by D18 there. All data is synthetic.
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
// Type-only imports: these fail `pnpm typecheck` if a SPEC type is not exported from index.ts.
import type {
  Consent,
  FetchDecision,
  FetchState,
  LocalMinute,
  ScheduleRules,
  SkipReason,
  WindowRules,
} from "./index.js";

const fsCalls = vi.hoisted(() => [] as string[]);

// Every function of node:fs is wrapped to record its name, then calls the real one.
vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const wrapped: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(real)) {
    wrapped[name] =
      typeof value === "function" && /^[a-z]/.test(name)
        ? (...args: unknown[]) => {
            fsCalls.push(name);
            return (value as (...a: unknown[]) => unknown)(...args);
          }
        : value;
  }
  return { ...wrapped, default: wrapped };
});

// Loaded after the mock.
const { decideFetch, fetchWindow } = await import("./index.js");
const h = await import("../../tests/helpers/schedule.js");

/** `value` with every object in it frozen; a `Date` keeps its setters, so the tests compare its time. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** Fresh arguments that reach the last rule of decideFetch, and the answer. */
function dueArguments() {
  const state: FetchState = h.lastAt("2026-03-10", "06:00", 1, {
    pausedUntil: "2026-03-10T10:00:00.000Z",
    expiredConsent: "c0",
    importedTo: "2026-03-10",
    raws: [{ number: 1, day: "2026-03-10" }],
  });
  const consent: Consent = h.consentWith();
  const rules: ScheduleRules = { ...h.SCHEDULE, times: [...h.SCHEDULE.times] };
  return { state, consent, rules, now: h.winter("2026-03-10", "16:00") };
}
const DUE: FetchDecision = h.fetchAt("2026-03-10", "16:00");

describe("F28 index.ts exports the types of § Schedule that T067 builds (checked by the type checker)", () => {
  it("LocalMinute, FetchState, Consent, ScheduleRules, SkipReason, FetchDecision and WindowRules", () => {
    type All = [
      LocalMinute,
      FetchState,
      Consent,
      ScheduleRules,
      SkipReason,
      FetchDecision,
      WindowRules,
    ];
    const count: All["length"] = 7;
    expect(count).toBe(7);
  });

  it("SkipReason has exactly the nine SPEC reasons", () => {
    const reasons: Record<SkipReason, true> = {
      stopped: true,
      "not-linked": true,
      "no-consent": true,
      "consent-expired": true,
      clock: true,
      paused: true,
      "not-due": true,
      "daily-limit": true,
      busy: true,
    };
    expect(Object.keys(reasons)).toHaveLength(9);
  });
});

describe("F28 decideFetch and fetchWindow do not change their arguments", () => {
  it("decideFetch: frozen arguments work, and every value and Date is the same afterwards", () => {
    const { state, consent, rules, now } = deepFreeze(dueArguments());
    expect(decideFetch(state, consent, rules, now)).toStrictEqual(DUE);
    expect({ state, consent, rules, now }).toStrictEqual(dueArguments());
  });

  it("fetchWindow: frozen rules work and are the same afterwards", () => {
    const rules: WindowRules = deepFreeze({ overlapDays: 10, firstFetchDays: 90 });
    expect(fetchWindow("2026-03-10", "2026-03-11", rules).from).toBe("2026-02-28");
    expect(fetchWindow(null, "2026-03-10", rules).from).toBe("2025-12-10");
    expect(rules).toStrictEqual({ overlapDays: 10, firstFetchDays: 90 });
  });
});

describe("F28 decideFetch and fetchWindow do no I/O", () => {
  let spies: Pick<MockInstance, "mock">[] = [];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    spies = [
      vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no network in tests")),
      ...(["log", "info", "warn", "error", "debug"] as const).map((method) =>
        vi.spyOn(console, method).mockImplementation(() => undefined),
      ),
    ];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("no node:fs call, request or console output, and the machine's clock does not matter", () => {
    for (const clock of ["2001-01-01T00:00:00Z", "2026-03-10T15:00:00Z", "2050-01-01T00:00:00Z"]) {
      vi.setSystemTime(new Date(clock));
      const { state, consent, rules, now } = dueArguments();
      fsCalls.length = 0;
      const decision = decideFetch(state, consent, rules, now);
      const window = fetchWindow(null, "2026-03-10", h.WINDOW_RULES);
      expect(fsCalls).toEqual([]);
      expect(decision).toStrictEqual(DUE);
      expect(window).toStrictEqual({ from: "2025-12-10", to: "2026-03-10" });
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
