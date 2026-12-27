// T104 alerts: taxCardAlerts (src/alerts/SPEC.md § Tax-card gap; acceptance criteria TA2, TA3 and TA4 and the examples
// T1 to T10). All data is synthetic; amounts in øre.
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { messageOf } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  NONE,
  oneAlert,
  TAX_CARD_EXAMPLES,
  TAX_TEXT,
  taxGap,
  THRESHOLD,
  UNKNOWN_REASONS,
} from "../../tests/helpers/tax-card-alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { unknownResult } from "../../tests/helpers/tax-card-gap.js";
import type { Money } from "../core/index.js";
import type { TaxCardGap } from "../tax/index.js";
import { planAlerts, taxCardAlerts } from "./index.js";

/** The card counts on less interest than expected, so a gap is above 0. */
const LESS = { card: 10_000_000, expected: 15_000_000 };
/** The card counts on more interest than expected, so a gap is below 0. */
const MORE = { card: 15_000_000, expected: 10_000_000 };

describe("TA4 the tax-card examples of the SPEC", () => {
  it("the fixture holds T1 to T10", () => {
    expect(TAX_CARD_EXAMPLES.map(({ name }) => name.split(" ")[0])).toEqual(
      Array.from({ length: 10 }, (_, i) => `T${String(i + 1)}`),
    );
    for (const { gap, threshold, expected } of TAX_CARD_EXAMPLES)
      expect(taxCardAlerts(gap, threshold)).toStrictEqual(expected);
  });

  it.each(TAX_CARD_EXAMPLES)("$name", ({ gap, threshold, expected }) => {
    expect(taxCardAlerts(gap, threshold)).toStrictEqual(expected);
  });
});

describe("TA2 one alert is due when the gap is above the threshold or below its negative", () => {
  it.each([0, 1, 200_000, 4_000_000])(
    "threshold %i: none at either limit, one alert 1 øre outside it",
    (limit) => {
      const threshold = m(limit);
      expect(taxCardAlerts(taxGap(LESS, limit), threshold)).toStrictEqual(NONE);
      expect(taxCardAlerts(taxGap(MORE, -limit), threshold)).toStrictEqual(NONE);
      expect(taxCardAlerts(taxGap(LESS, limit + 1), threshold)).toStrictEqual(
        oneAlert("too much", LESS),
      );
      expect(taxCardAlerts(taxGap(MORE, -limit - 1), threshold)).toStrictEqual(
        oneAlert("too little", MORE),
      );
    },
  );

  it("between the limits none is due, also for a gap of 0 with different amounts", () => {
    for (const gap of [0, 1, 199_999])
      expect(taxCardAlerts(taxGap(LESS, gap), THRESHOLD), String(gap)).toStrictEqual(NONE);
    for (const gap of [0, -1, -199_999])
      expect(taxCardAlerts(taxGap(MORE, gap), THRESHOLD), String(gap)).toStrictEqual(NONE);
    expect(taxCardAlerts(taxGap(LESS, 0), m(0))).toStrictEqual(NONE);
  });

  it("the same limits at the ends of the range of Money", () => {
    const less = { card: 0, expected: MAX };
    const more = { card: MAX, expected: 0 };
    expect(taxCardAlerts(taxGap(less, MAX), m(MAX))).toStrictEqual(NONE);
    expect(taxCardAlerts(taxGap(more, -MAX), m(MAX))).toStrictEqual(NONE);
    expect(taxCardAlerts(taxGap(less, MAX), m(MAX - 1))).toStrictEqual(oneAlert("too much", less));
    expect(taxCardAlerts(taxGap(more, -MAX), m(MAX - 1))).toStrictEqual(
      oneAlert("too little", more),
    );
  });

  it("unknown gives no alert, whatever the reason and the threshold", () => {
    expect(UNKNOWN_REASONS).toHaveLength(5);
    for (const reason of UNKNOWN_REASONS)
      for (const threshold of [m(0), THRESHOLD, m(MAX)])
        expect(taxCardAlerts(unknownResult(reason), threshold), reason.kind).toStrictEqual(NONE);
  });
});

describe("TA3 the key holds the year and the two interest amounts, and the texts are fixed", () => {
  /** The key of the one alert that is due. */
  const keyOf = (gap: TaxCardGap, threshold: Money = THRESHOLD): string | undefined => {
    const { due } = taxCardAlerts(gap, threshold);
    expect(due).toHaveLength(1);
    return due[0]?.key;
  };

  it("the key and the text of each direction, written out", () => {
    expect(taxCardAlerts(taxGap(LESS, 1_000_000), THRESHOLD).due).toStrictEqual([
      {
        key: "tax-card-gap:2030:10000000:15000000",
        text: "The tax card counts on less interest than expected, so it may withhold too much tax. To see it: pnpm finance:check --show-amounts",
      },
    ]);
    expect(taxCardAlerts(taxGap(MORE, -1_000_000), THRESHOLD).due).toStrictEqual([
      {
        key: "tax-card-gap:2030:15000000:10000000",
        text: "The tax card counts on more interest than expected, so it may withhold too little tax. To see it: pnpm finance:check --show-amounts",
      },
    ]);
  });

  it("the numbers are in plain decimal digits, from 0 to the largest Money", () => {
    expect(keyOf(taxGap({ card: 0, expected: MAX }, MAX))).toBe(
      "tax-card-gap:2030:0:9007199254740991",
    );
    expect(keyOf(taxGap({ card: MAX, expected: 0 }, -MAX))).toBe(
      "tax-card-gap:2030:9007199254740991:0",
    );
  });

  it("another year, card interest or expected interest gives another key", () => {
    const keys = [
      LESS,
      { ...LESS, year: 2031 },
      { ...LESS, card: 10_000_001 },
      { ...LESS, expected: 15_000_001 },
      MORE,
    ].map((interest) => keyOf(taxGap(interest, interest === MORE ? -1_000_000 : 1_000_000)));
    expect(keys).toEqual([
      "tax-card-gap:2030:10000000:15000000",
      "tax-card-gap:2031:10000000:15000000",
      "tax-card-gap:2030:10000001:15000000",
      "tax-card-gap:2030:10000000:15000001",
      "tax-card-gap:2030:15000000:10000000",
    ]);
  });

  it("another gap, zone or threshold with the same three gives the same key", () => {
    const key = "tax-card-gap:2030:10000000:15000000";
    for (const zone of [false, true])
      for (const gap of [200_001, 750_000, 1_000_000, 5_000_000])
        for (const threshold of [m(0), m(1), THRESHOLD])
          expect(keyOf(taxGap(LESS, gap, zone), threshold)).toBe(key);
  });

  it("in the message the alert is only its fixed text, and its key is remembered", () => {
    const key = "tax-card-gap:2030:15000000:10000000";
    const found = [taxCardAlerts(taxGap(MORE, -1_000_000), THRESHOLD)];
    expect(planAlerts(found, [])).toStrictEqual({
      message: messageOf(TAX_TEXT["too little"]),
      keysIfSent: [key],
      keysIfNotSent: [],
    });
  });
});

describe("TA4 a threshold that is not a core Money from 0 throws RangeError", () => {
  const GAPS: readonly { readonly about: string; readonly gap: TaxCardGap }[] = [
    { about: "too much", gap: taxGap(LESS, 1_000_000) },
    { about: "too little", gap: taxGap(MORE, -1_000_000) },
    { about: "no gap", gap: taxGap({ card: 0, expected: 0 }, 0) },
    ...UNKNOWN_REASONS.map((reason) => ({
      about: `unknown, ${reason.kind}`,
      gap: unknownResult(reason),
    })),
  ];

  /** The messages of the RangeError for every kind of result, with that of its cause. */
  function refusals(threshold: unknown, about: string): string[] {
    return GAPS.map(({ about: which, gap }) => {
      let caught: unknown;
      try {
        taxCardAlerts(gap, threshold as Money);
      } catch (error) {
        caught = error;
      }
      expect(caught, `${about}, ${which}`).toBeInstanceOf(RangeError);
      const { message, cause } = caught as RangeError;
      expect(message, `${about}, ${which}`).toMatch(/threshold/);
      return `${message} ${cause instanceof Error ? cause.message : JSON.stringify(cause ?? null)}`;
    });
  }

  it.each([
    { about: "the first below 0", threshold: -1 },
    { about: "the lowest Money", threshold: -MAX },
    { about: "a fraction between 0 and 1", threshold: 0.5 },
    { about: "a fraction above 1", threshold: 200_000.5 },
    { about: "a fraction below 0", threshold: -0.5 },
    { about: "the first above the safe integers", threshold: MAX + 1 },
    { about: "the first below the safe integers", threshold: -MAX - 1 },
    { about: "infinite", threshold: Infinity },
    { about: "infinite below 0", threshold: -Infinity },
    { about: "not a number", threshold: Number.NaN },
    { about: "minus zero, which is no core Money", threshold: -0 },
    { about: "undefined", threshold: undefined },
    { about: "a text", threshold: "200000" },
  ])("$about, for every kind of result", ({ about, threshold }) => {
    expect(refusals(threshold, about)).toHaveLength(8);
  });

  it("0 and the largest Money are accepted, for every kind of result", () => {
    const due = (threshold: number) =>
      GAPS.map(({ gap }) => taxCardAlerts(gap, m(threshold)).due.length);
    expect(due(0)).toEqual([1, 1, 0, 0, 0, 0, 0, 0]);
    expect(due(MAX)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("the message does not hold the value", () => {
    for (const { threshold, value } of [
      { threshold: -8_765_432, value: /8[ ,_.\u00a0]?765/ },
      { threshold: 8_765_432.25, value: /8[ ,_.\u00a0]?765|87[ ,_.\u00a0]?654/ },
      { threshold: 9_123_456_789_012_346, value: /9[ ,_.\u00a0]?123|91[ ,_.\u00a0]?234/ },
      { threshold: "MARKER", value: /marker/i },
    ])
      for (const words of refusals(threshold, String(threshold))) expect(words).not.toMatch(value);
  });
});

describe("§ Tax-card gap, Imports: the code logs nothing", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("no example writes to the console, stdout or stderr", () => {
    const spies = [
      ...(["log", "info", "warn", "error", "debug"] as const).map((name) =>
        vi.spyOn(console, name).mockImplementation(() => undefined),
      ),
      ...[process.stdout, process.stderr].map((stream) =>
        vi.spyOn(stream, "write").mockImplementation(() => true),
      ),
    ];
    const due = TAX_CARD_EXAMPLES.map(
      ({ gap, threshold }) => taxCardAlerts(gap, threshold).due.length,
    );
    const calls = spies.map((spy) => spy.mock.calls.length);
    vi.restoreAllMocks();
    expect(due).toEqual([1, 1, 0, 1, 0, 1, 0, 1, 1, 0]);
    expect(calls).toEqual(spies.map(() => 0));
  });
});
