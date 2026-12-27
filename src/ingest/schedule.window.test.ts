// T067 ingest schedule: which dates to ask for (src/ingest/SPEC.md § Which dates; acceptance criterion F6;
// examples W1 to W4; the invariant on fetchWindow). Shared rules: 10 days of overlap, 90 days for the
// first fetch. All values are synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addDays, daysBetween } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { WINDOW_RULES } from "../../tests/helpers/schedule.js";
import { fetchWindow } from "./index.js";

const overlap = (overlapDays: number) => ({ ...WINDOW_RULES, overlapDays });
const first = (firstFetchDays: number) => ({ ...WINDOW_RULES, firstFetchDays });

describe("F25 fetchWindow gives the windows of examples W1 to W4", () => {
  it("W1 nothing imported yet: 90 days back", () => {
    expect(fetchWindow(null, "2026-03-10", WINDOW_RULES)).toStrictEqual({
      from: "2025-12-10",
      to: "2026-03-10",
    });
  });

  it("W2 imported to yesterday: 10 days before that", () => {
    expect(fetchWindow("2026-03-10", "2026-03-11", WINDOW_RULES)).toStrictEqual({
      from: "2026-02-28",
      to: "2026-03-11",
    });
  });

  it("W3 imported to today, in a leap year: from 29 February", () => {
    expect(fetchWindow("2028-03-10", "2028-03-10", WINDOW_RULES)).toStrictEqual({
      from: "2028-02-29",
      to: "2028-03-10",
    });
  });

  it("W4 the start would be after today: from is today", () => {
    expect(fetchWindow("2026-03-25", "2026-03-20", overlap(2))).toStrictEqual({
      from: "2026-03-20",
      to: "2026-03-20",
    });
  });
});

describe("F6 fetchWindow counts calendar days", () => {
  for (const { name, importedTo, days, from } of [
    { name: "a month end", importedTo: "2026-05-03", days: 3, from: "2026-04-30" },
    { name: "a year end", importedTo: "2027-01-04", days: 10, from: "2026-12-25" },
    { name: "the end of February", importedTo: "2026-03-01", days: 1, from: "2026-02-28" },
    { name: "29 February", importedTo: "2028-03-01", days: 1, from: "2028-02-29" },
    { name: "29 February 2000", importedTo: "2000-03-01", days: 1, from: "2000-02-29" },
    { name: "February 2100", importedTo: "2100-03-01", days: 1, from: "2100-02-28" },
    { name: "a whole leap year", importedTo: "2028-12-31", days: 366, from: "2027-12-31" },
    { name: "a year below 100", importedTo: "0050-03-01", days: 1, from: "0050-02-28" },
  ]) {
    it(`the overlap goes across ${name}`, () => {
      const today = importedTo;
      expect(fetchWindow(importedTo, today, overlap(days))).toStrictEqual({ from, to: today });
    });

    it(`the first fetch goes across ${name}`, () => {
      const today = importedTo;
      expect(fetchWindow(null, today, first(days))).toStrictEqual({ from, to: today });
    });
  }

  it("a long stop is covered by one longer window", () => {
    expect(fetchWindow("2025-06-15", "2026-03-10", WINDOW_RULES)).toStrictEqual({
      from: "2025-06-05",
      to: "2026-03-10",
    });
  });

  it("no overlap: from is the last imported day", () => {
    expect(fetchWindow("2026-03-08", "2026-03-10", overlap(0))).toStrictEqual({
      from: "2026-03-08",
      to: "2026-03-10",
    });
  });

  it("imported to a day after today: the overlap counts from that day, and from is at most today", () => {
    const today = "2026-03-10";
    expect(fetchWindow("2026-03-12", today, overlap(3)).from).toBe("2026-03-09");
    expect(fetchWindow("2026-03-12", today, overlap(2)).from).toBe(today);
    expect(fetchWindow("2026-03-12", today, overlap(1)).from).toBe(today);
  });

  it("the earliest possible start is 0000-01-01", () => {
    expect(fetchWindow(null, "0000-01-02", first(1)).from).toBe("0000-01-01");
    expect(fetchWindow("0000-01-05", "0000-01-06", overlap(4)).from).toBe("0000-01-01");
  });
});

describe("Invariant (T067): from ≤ to, to = today, and from ≤ importedTo", () => {
  const dayArb = fc.integer({ min: 0, max: 40_000 }).map((n) => addDays("2000-01-01", n));
  const nearArb = fc.tuple(dayArb, fc.integer({ min: -40, max: 40 }));
  const rulesArb = fc.record({
    overlapDays: fc.integer({ min: 0, max: 60 }),
    firstFetchDays: fc.integer({ min: 1, max: 3650 }),
  });

  it("after an import, from is importedTo − overlapDays, or today when that is later", () => {
    fc.assert(
      fc.property(nearArb, rulesArb, ([today, offset], rules) => {
        const importedTo = addDays(today, offset);
        const { from, to } = fetchWindow(importedTo, today, rules);
        expect(to).toBe(today);
        expect(from <= to).toBe(true);
        expect(from <= importedTo).toBe(true);
        expect(daysBetween(from, today)).toBe(Math.max(0, rules.overlapDays - offset));
      }),
    );
  });

  it("before any import, from is firstFetchDays before today", () => {
    fc.assert(
      fc.property(dayArb, rulesArb, (today, rules) => {
        const { from, to } = fetchWindow(null, today, rules);
        expect(to).toBe(today);
        expect(from <= to).toBe(true);
        expect(daysBetween(from, today)).toBe(rules.firstFetchDays);
      }),
    );
  });
});
