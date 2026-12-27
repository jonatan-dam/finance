// T108 alerts: wrong input to importAlerts, and the ends of what it accepts (src/alerts/SPEC.md § Import that fails or
// stops, "Wrong input"; acceptance criterion IA9). All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { at, FIRST_MS, LAST_MS, later } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  FIRST_DAY,
  IMPORT_RULES,
  type ImportRules,
  imported,
  LAST_DAY,
  NEVER_TRIED,
  NOW,
  neverImported,
  type Outcome,
  resultOf,
  STORED_INVALID,
  TODAY,
} from "../../tests/helpers/import-alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js";
import type { AccountImport, ImportProgress } from "./index.js";
import { importAlerts } from "./index.js";

const INVALID = new Date(Number.NaN);
const WORKS = account("acc-001", imported(TODAY));

/** Lists for which a wrong rule or a wrong `now` must be found: without an account, and one per result. */
const LISTS: readonly { readonly about: string; readonly list: readonly AccountImport[] }[] = [
  { about: "no account", list: [] },
  { about: "no consent", list: [account("acc-001", NEVER_TRIED, null)] },
  { about: "consent ended", list: [account("acc-001", NEVER_TRIED, at(FIRST_MS))] },
  { about: "never tried", list: [account("acc-001", NEVER_TRIED)] },
  { about: "state not valid", list: [account("acc-001", STORED_INVALID, "unreadable")] },
  { about: "works", list: [WORKS] },
];

/** The RangeError that importAlerts throws; fails the test when it throws nothing or another error. */
function rangeErrorOf(
  accounts: readonly AccountImport[],
  rules: ImportRules,
  now: Date,
  about: string,
): RangeError {
  let caught: unknown;
  try {
    importAlerts(accounts, rules, now);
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
function refusesRules(rules: ImportRules, now: Date, name: RegExp, about: string): void {
  for (const { about: which, list } of LISTS)
    expect(rangeErrorOf(list, rules, now, `${about}, ${which}`).message).toMatch(name);
}

/** Expects a RangeError wherever the wrong account is in the list, with a message that names the argument. */
function refusesAccount(wrong: AccountImport, name: RegExp, about: string): void {
  const others = [WORKS, account("acc-002", NEVER_TRIED, null), account("acc-003", STORED_INVALID)];
  for (const [i, list] of [[wrong], [wrong, ...others], [...others, wrong]].entries())
    expect(rangeErrorOf(list, IMPORT_RULES, NOW, `${about}, list ${String(i)}`).message).toMatch(
      name,
    );
}

describe("IA9 maxAgeDays must be a safe integer from 1", () => {
  it("each other number throws RangeError, also without any account", () => {
    for (const maxAgeDays of [
      0,
      -0,
      -1,
      -3,
      -MAX,
      0.5,
      1.5,
      2.999,
      MAX + 1,
      Number.NaN,
      Infinity,
      -Infinity,
    ])
      refusesRules({ ...IMPORT_RULES, maxAgeDays }, NOW, /maxAgeDays/, String(maxAgeDays));
  });

  it("1 and 2^53 − 1 are accepted", () => {
    const list = [
      account("acc-001", imported("2026-03-09")),
      account("acc-002", imported("2026-03-08")),
      account("acc-003", imported(FIRST_DAY)),
      account("acc-004", imported(LAST_DAY)),
    ];
    expect(importAlerts(list, { ...IMPORT_RULES, maxAgeDays: 1 }, NOW)).toStrictEqual(
      resultOf(["acc-001", "over"], ["acc-002", "due"], ["acc-003", "due"], ["acc-004", "due"]),
    );
    expect(importAlerts(list, { ...IMPORT_RULES, maxAgeDays: MAX }, NOW)).toStrictEqual(
      resultOf(["acc-001", "over"], ["acc-002", "over"], ["acc-003", "over"], ["acc-004", "over"]),
    );
  });
});

describe("IA9 timezone must be a time zone that the runtime accepts", () => {
  it("each other text throws RangeError, also without any account", () => {
    for (const timezone of ["", " ", "Marker/Zone", "Europe/Oslo-x", "Europe/", "Europe/Oslo "])
      refusesRules({ ...IMPORT_RULES, timezone }, NOW, /timezone/, JSON.stringify(timezone));
  });
});

describe("IA9 now must be a valid Date in the years 1970 to 9999 of the time zone", () => {
  it("a Date without a valid time throws RangeError, also without any account", () => {
    refusesRules(IMPORT_RULES, INVALID, /\bnow\b/, "invalid Date");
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
    const rules = { ...IMPORT_RULES, timezone };
    const list = [
      account("acc-001", imported("1970-01-01"), "unreadable"),
      account("acc-002", imported(LAST_DAY), "unreadable"),
    ];
    expect(importAlerts(list, rules, at(first)), "first").toStrictEqual(
      resultOf(["acc-001", "over"], ["acc-002", "due"]),
    );
    expect(importAlerts(list, rules, at(last)), "last").toStrictEqual(
      resultOf(["acc-001", "due"], ["acc-002", "over"]),
    );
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
      refusesRules(IMPORT_RULES, at(now), /\bnow\b/, String(now));
  });
});

describe("IA9 a consentEnd must be a valid Date", () => {
  it("a Date without a valid time throws RangeError, for each kind of progress and place in the list", () => {
    for (const progress of [
      imported(TODAY),
      imported("2026-01-01"),
      neverImported(TODAY, false),
      neverImported(TODAY, true),
      NEVER_TRIED,
      STORED_INVALID,
    ])
      refusesAccount(
        account("acc-009", progress, INVALID),
        /consentEnd|accounts/,
        JSON.stringify(progress),
      );
  });

  it("the first and the last Date of JavaScript are accepted", () => {
    const list = [FIRST_MS, FIRST_MS + 1, LAST_MS - 1, LAST_MS].map((ms, i) =>
      account(`acc-00${String(i + 1)}`, NEVER_TRIED, at(ms)),
    );
    expect(importAlerts(list, IMPORT_RULES, NOW)).toStrictEqual(
      resultOf(["acc-003", "due"], ["acc-004", "due"]),
    );
  });
});

describe("IA9 to and lastTried must be a real calendar day in the form YYYY-MM-DD", () => {
  /** Every way in which an account can hold a day, with the name of the field. */
  const HOLDERS: readonly {
    readonly name: RegExp;
    readonly progress: (day: string) => ImportProgress;
  }[] = [
    { name: /\bto\b|progress|accounts/, progress: imported },
    { name: /lastTried|progress|accounts/, progress: (day) => neverImported(day, false) },
    { name: /lastTried|progress|accounts/, progress: (day) => neverImported(day, true) },
  ];
  /** Without a consent and with an ended one no rule looks at the day, but it is checked all the same. */
  const ENDS: readonly AccountImport["consentEnd"][] = [
    later(NOW, 1),
    "unreadable",
    null,
    NOW,
    at(FIRST_MS),
  ];

  it.each([
    { about: "a day that its month does not have", days: ["2026-04-31", "2026-02-30"] },
    { about: "29 February outside a leap year", days: ["2026-02-29", "1900-02-29", "0100-02-29"] },
    {
      about: "day 0 or 32, month 0 or 13",
      days: ["2026-03-00", "2026-03-32", "2026-00-10", "2026-13-10"],
    },
    {
      about: "another number of digits",
      days: ["2026-3-10", "2026-03-1", "226-03-10", "10000-01-01"],
    },
    { about: "a sign and six digits for the year", days: ["+002026-03-10", "-000001-12-31"] },
    { about: "other signs between the parts", days: ["20260310", "2026/03/10", "2026-03.10"] },
    { about: "something before or after it", days: [" 2026-03-10", "2026-03-10 ", "2026-03-10\n"] },
    { about: "a time as well", days: ["2026-03-10T00:00:00.000Z", "2026-03-10T12:00"] },
    { about: "no digits", days: ["", "MARKER", "YYYY-MM-DD", "٢٠٢٦-٠٣-١٠"] },
  ])("$about throws RangeError, whatever the consent is", ({ days }) => {
    for (const day of days)
      for (const { name, progress } of HOLDERS)
        for (const end of ENDS)
          refusesAccount(
            account("acc-009", progress(day), end),
            name,
            `${JSON.stringify(progress(day))}, ${String(end)}`,
          );
  });

  it("every real day is accepted, with its exact age: 0000-01-01, 9999-12-31 and the days between", () => {
    // The age on 2026-03-10, counted in whole days of the calendar.
    for (const [day, age] of [
      ["0000-01-01", 740_050],
      ["0000-02-29", 739_991],
      ["0001-01-01", 739_684],
      ["0099-12-31", 703_526],
      ["0100-01-01", 703_525],
      ["1969-12-31", 20_523],
      ["1970-01-01", 20_522],
      ["2000-02-29", 9_506],
      ["9999-12-31", -2_912_374],
    ] as const) {
      const size = Math.abs(age);
      const outcome = (progress: ImportProgress, maxAgeDays: number) =>
        importAlerts([account("acc-001", progress)], { ...IMPORT_RULES, maxAgeDays }, NOW);
      const is = (what: Outcome) => resultOf(["acc-001", what]);
      expect(outcome(imported(day), size), day).toStrictEqual(is("over"));
      expect(outcome(imported(day), size - 1), day).toStrictEqual(is("due"));
      expect(outcome(neverImported(day, false), size), day).toStrictEqual(is("none"));
      expect(outcome(neverImported(day, false), size - 1), day).toStrictEqual(is("due"));
      expect(outcome(neverImported(day, true), size), day).toStrictEqual(is("due"));
    }
  });
});

describe("IA9 no message holds a value", () => {
  const marked = account("MARKER-ID", imported("2026-03-07"));

  it.each([
    { name: "maxAgeDays below 1", rules: { ...IMPORT_RULES, maxAgeDays: -8_765_432 } },
    { name: "maxAgeDays with a fraction", rules: { ...IMPORT_RULES, maxAgeDays: 8765.25 } },
    { name: "timezone", rules: { ...IMPORT_RULES, timezone: "Marker/Zone" } },
    { name: "now too early", now: at("1961-07-23T12:34:56.789Z") },
    { name: "now too late", now: at("+017613-07-23T12:34:56.789Z") },
    { name: "now not valid", now: INVALID },
    { name: "consentEnd", wrong: account("MARKER-WRONG", imported("2026-03-07"), INVALID) },
    { name: "to", wrong: account("MARKER-WRONG", imported("1961-07-32")) },
    { name: "to with other text", wrong: account("MARKER-WRONG", imported("MARKER")) },
    { name: "lastTried", wrong: account("MARKER-WRONG", neverImported("1961-07-32", false)) },
    {
      name: "lastTried, no consent",
      wrong: account("MARKER-WRONG", neverImported("MARKER", true), null),
    },
  ])("$name", ({ name, rules, now, wrong }) => {
    const error = rangeErrorOf(
      wrong === undefined ? [marked] : [marked, wrong],
      rules ?? IMPORT_RULES,
      now ?? NOW,
      name,
    );
    expect(error.message).not.toBe("");
    const words = wordsOf(error);
    for (const value of [
      /marker/i,
      /oslo/i,
      /8[ ,_.]?765/,
      /1961|17613|2026/,
      /07-23|07-32|03-07|jul/i,
      /12:34|56\.789/,
    ])
      expect(words).not.toMatch(value);
    // The time in milliseconds is a value too.
    if (now !== undefined && !Number.isNaN(now.getTime()))
      expect(words).not.toContain(String(Math.abs(now.getTime())));
  });
});
