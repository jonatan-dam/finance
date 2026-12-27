// T098 alerts: wrong input to consentAlerts, and the ends of what it accepts (src/alerts/SPEC.md § Wrong input;
// acceptance criterion AL11). All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALERT,
  at,
  type ConsentRules,
  consent,
  FIRST_MS,
  LAST_MS,
  later,
  RULES,
} from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js";
import type { ConsentEnd } from "./index.js";
import { consentAlerts } from "./index.js";

const NOW = at("2026-03-12T12:00:00.000Z");
const GOOD = consent("c1", "2026-03-15T22:30:00.000Z");
const INVALID = new Date(Number.NaN);

/** Lists for which a wrong rule or a wrong `now` must be found: empty, no alert due, and one alert due. */
const LISTS: readonly { readonly about: string; readonly list: readonly (ConsentEnd | null)[] }[] =
  [
    { about: "empty list", list: [] },
    { about: "only null", list: [null] },
    { about: "no alert due", list: [consent("c1", LAST_MS)] },
    { about: "ended", list: [consent("c1", FIRST_MS)] },
    { about: "ends soon", list: [GOOD] },
  ];

/** The RangeError that consentAlerts throws; fails the test when it throws nothing or another error. */
function rangeErrorOf(
  consents: readonly (ConsentEnd | null)[],
  rules: ConsentRules,
  now: Date,
  about: string,
): RangeError {
  let caught: unknown;
  try {
    consentAlerts(consents, rules, now);
  } catch (error) {
    caught = error;
  }
  expect(caught, about).toBeInstanceOf(RangeError);
  return caught as RangeError;
}

/** The message and that of its cause, which would be printed with it. */
const wordsOf = ({ message, cause }: RangeError): string =>
  `${message} ${cause instanceof Error ? cause.message : JSON.stringify(cause ?? null)}`;

/** Expects a RangeError for every list, with a message that names the argument. */
function refusesRules(rules: ConsentRules, now: Date, name: RegExp, about: string): void {
  for (const { about: which, list } of LISTS)
    expect(rangeErrorOf(list, rules, now, `${about}, ${which}`).message).toMatch(name);
}

describe("AL11 warnDays must hold at least one safe integer from 1, and nothing else", () => {
  it("an empty list throws RangeError", () => {
    refusesRules({ ...RULES, warnDays: [] }, NOW, /warnDays/, "no warning day");
  });

  it("each other number throws RangeError, alone, first and last", () => {
    for (const n of [0, -1, -MAX, 0.5, 1.5, 13.999, MAX + 1, Number.NaN, Infinity, -Infinity])
      for (const warnDays of [[n], [n, 14], [14, 3, n]])
        refusesRules({ ...RULES, warnDays }, NOW, /warnDays/, warnDays.join(", "));
  });

  it("1 and 2^53 − 1 are accepted", () => {
    const lastDay = at("2026-03-15T12:00:00.000Z");
    expect(consentAlerts([GOOD], { ...RULES, warnDays: [1] }, lastDay)).toStrictEqual({
      due: [ALERT.ending(1, "c1")],
      over: [],
    });
    expect(consentAlerts([GOOD], { ...RULES, warnDays: [MAX] }, NOW)).toStrictEqual({
      due: [ALERT.ending(MAX, "c1")],
      over: [],
    });
  });
});

describe("AL11 timezone must be a time zone that the runtime accepts", () => {
  it("each other text throws RangeError", () => {
    for (const timezone of ["", " ", "Marker/Zone", "Europe/Oslo-x", "Europe/", "Europe/Oslo "])
      refusesRules({ ...RULES, timezone }, NOW, /timezone/, JSON.stringify(timezone));
  });
});

describe("AL11 now must be a valid Date in the years 1970 to 9999 of the time zone", () => {
  it("a Date without a valid time throws RangeError", () => {
    refusesRules(RULES, INVALID, /\bnow\b/, "invalid Date");
  });

  it.each([
    {
      timezone: "Europe/Oslo",
      first: "1969-12-31T23:00:00.000Z",
      last: "9999-12-31T22:59:59.999Z",
    },
    { timezone: "UTC", first: "1970-01-01T00:00:00.000Z", last: "9999-12-31T23:59:59.999Z" },
    {
      timezone: "America/New_York",
      first: "1970-01-01T05:00:00.000Z",
      last: "+010000-01-01T04:59:59.999Z",
    },
  ])("the first and the last accepted millisecond in $timezone", ({ timezone, first, last }) => {
    const rules = { ...RULES, timezone };
    const list = [consent("c1", FIRST_MS), consent("c2", LAST_MS)];
    for (const now of [first, last])
      expect(consentAlerts(list, rules, at(now)), now).toStrictEqual({
        due: [ALERT.ended("c1")],
        over: [],
      });
    refusesRules(rules, later(at(first), -1), /\bnow\b/, "before the first");
    refusesRules(rules, later(at(last), 1), /\bnow\b/, "after the last");
  });

  it("times far outside those years throw RangeError, also in a year with the digits of a good one", () => {
    for (const now of [
      FIRST_MS,
      LAST_MS,
      "0000-06-01T00:00:00.000Z",
      "-002025-06-01T00:00:00.000Z", // 2026 before our era
      "+012026-06-01T00:00:00.000Z",
    ])
      refusesRules(RULES, at(now), /\bnow\b/, String(now));
  });
});

describe("AL11 every consent must have an id and a valid end", () => {
  const FAR = consent("c2", LAST_MS);
  const PAST = consent("c3", FIRST_MS);

  /** Expects a RangeError wherever the wrong consent is in the list. */
  const refusesConsent = (wrong: ConsentEnd, name: RegExp): void => {
    for (const [i, list] of [
      [wrong],
      [wrong, GOOD],
      [GOOD, wrong],
      [null, PAST, wrong, FAR],
      [FAR, null, wrong],
    ].entries())
      expect(rangeErrorOf(list, RULES, NOW, `list ${String(i)}`).message).toMatch(name);
  };

  it("a validUntil without a valid time throws RangeError", () => {
    refusesConsent({ id: "c1", validUntil: INVALID }, /validUntil|consents/);
  });

  it("an empty id throws RangeError, whether an alert would be due or not", () => {
    for (const end of [GOOD.validUntil, FAR.validUntil, PAST.validUntil])
      refusesConsent(consent("", end), /\bid\b|consents/);
  });
});

describe("AL11 no message holds a value", () => {
  const marked = consent("MARKER-ID", "2026-03-15T22:30:00.000Z");
  const MARKED_DAYS = [7_654_321, 3];

  it.each([
    { name: "warnDays below 1", rules: { ...RULES, warnDays: [...MARKED_DAYS, -8_765_432] } },
    { name: "warnDays with a fraction", rules: { ...RULES, warnDays: [...MARKED_DAYS, 8765.25] } },
    { name: "timezone", rules: { warnDays: MARKED_DAYS, timezone: "Marker/Zone" } },
    { name: "now too early", now: at("1961-07-23T12:34:56.789Z") },
    { name: "now too late", now: at("+017613-07-23T12:34:56.789Z") },
    { name: "now not valid", now: INVALID },
    { name: "validUntil", wrong: { id: "MARKER-WRONG", validUntil: INVALID } },
    { name: "id", wrong: consent("", "1961-07-23T12:34:56.789Z") },
  ])("$name", ({ name, rules, now, wrong }) => {
    const error = rangeErrorOf(
      [marked, wrong ?? null],
      rules ?? { ...RULES, warnDays: MARKED_DAYS },
      now ?? NOW,
      name,
    );
    expect(error.message).not.toBe("");
    const words = wordsOf(error);
    for (const value of [
      /marker/i,
      /oslo/i,
      /7[ ,_.]?654[ ,_.]?321/,
      /8[ ,_.]?765/,
      /1961|17613|2026/,
      /07-23|jul/i,
      /12:34|56\.789/,
    ])
      expect(words).not.toMatch(value);
    // The time in milliseconds is a value too.
    for (const date of [now, wrong?.validUntil])
      if (date !== undefined && !Number.isNaN(date.getTime()))
        expect(words).not.toContain(String(Math.abs(date.getTime())));
  });
});

describe("AL11 every valid Date is accepted as validUntil", () => {
  it("the first and the last Date of JavaScript, in every kind of time zone", () => {
    for (const timezone of [
      "Europe/Oslo",
      "UTC",
      "America/New_York",
      "Pacific/Kiritimati",
      "Pacific/Pago_Pago",
    ])
      for (const warnDays of [[14, 3], [MAX]]) {
        const about = `${timezone}, ${warnDays.join(", ")}`;
        const result = (ms: number) =>
          consentAlerts([consent("c1", ms), GOOD], { warnDays, timezone }, NOW);
        const good = ALERT.ending(warnDays.at(-1) ?? 0, "c1");
        for (const ms of [FIRST_MS, FIRST_MS + 1])
          expect(result(ms), about).toStrictEqual({ due: [ALERT.ended("c1"), good], over: [] });
        for (const ms of [LAST_MS, LAST_MS - 1])
          expect(result(ms), about).toStrictEqual({ due: [good], over: [] });
      }
  });
});
