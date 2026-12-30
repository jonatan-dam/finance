// T174 planner-web: the current day, worked out in `day.ts` (src/planner-web/SPEC.md § Baseline from stored data, Startup
// and reading, The day; criterion W130, example S8). `day.ts` is internal and does not exist before the implementation:
// tests/helpers/startup-stored.ts loads it by path. The page with these days is in planner-web.stored-startup-day.test.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dayIn, daysBefore } from "../../tests/helpers/startup-stored.js";

const OSLO = "Europe/Oslo";
const RUNS = { seed: 174, numRuns: 60 };

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** The first instant of the year 10000 in UTC. */
const YEAR_10000 = Date.UTC(10_000, 0, 1);

describe("W130 example S8", () => {
  it.each([
    ["2030-01-14T22:59:59.999Z", "2030-01-14", "2029-11-30"],
    ["2030-01-14T23:00:00.000Z", "2030-01-15", "2029-12-01"],
    ["2030-07-14T21:59:59.999Z", "2030-07-14", "2030-05-30"],
    ["2030-07-14T22:00:00.000Z", "2030-07-15", "2030-05-31"],
  ])("at %s today is %s, and 45 days earlier is %s", async (now, today, oldBefore) => {
    expect(await dayIn(Date.parse(now), OSLO)).toBe(today);
    expect(await daysBefore(today, 45)).toBe(oldBefore);
  });

  it.each([
    ["2028-03-01", "2028-02-29"],
    ["2030-03-01", "2030-02-28"],
  ])("the day before %s is %s", async (day, before) => {
    expect(await daysBefore(day, 1)).toBe(before);
  });
});

describe("W130 daysBefore", () => {
  it.each([
    ["the end of a month", "2030-05-01", 1, "2030-04-30"],
    ["the end of a year", "2031-01-01", 1, "2030-12-31"],
    ["the end of a year, with more days", "2030-01-10", 45, "2029-11-26"],
    ["29 February, from the day itself", "2028-02-29", 1, "2028-02-28"],
    ["a year with 29 February", "2029-01-01", 366, "2028-01-01"],
    ["a year without 29 February", "2030-01-01", 365, "2029-01-01"],
    ["2000, which has 29 February", "2000-03-01", 1, "2000-02-29"],
    ["2100, which does not", "2100-03-01", 1, "2100-02-28"],
    ["the clock change in spring", "2030-04-01", 1, "2030-03-31"],
    ["the day of the clock change in spring", "2030-03-31", 1, "2030-03-30"],
    ["the clock change in autumn", "2030-10-28", 1, "2030-10-27"],
    ["the day of the clock change in autumn", "2030-10-27", 1, "2030-10-26"],
    ["the largest number of days in the config", "2030-01-14", 3650, "2020-01-17"],
    ["the last day of 9999", "9999-12-31", 1, "9999-12-30"],
  ])("over %s: %s and %i days give %s", async (_name, day, days, before) => {
    expect(await daysBefore(day, days)).toBe(before);
  });

  const isLeap = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const daysIn = (y: number, month: number): number =>
    month === 2 ? (isLeap(y) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
  const text = (y: number, month: number, d: number): string =>
    [String(y), String(month).padStart(2, "0"), String(d).padStart(2, "0")].join("-");

  /** Goes back one day at a time on a calendar of its own, without a date function. */
  function stepBack([y, month, d]: readonly [number, number, number], days: number): string {
    let [year, inYear, day] = [y, month, d];
    for (let left = days; left > 0; left -= 1) {
      day -= 1;
      if (day > 0) continue;
      inYear -= 1;
      if (inYear === 0) [year, inYear] = [year - 1, 12];
      day = daysIn(year, inYear);
    }
    return text(year, inYear, day);
  }

  const calendarDay = fc
    .tuple(fc.integer({ min: 1981, max: 9999 }), fc.integer({ min: 1, max: 12 }), fc.nat())
    .map(([y, month, n]) => [y, month, (n % daysIn(y, month)) + 1] as const);

  it("property: it is the day that counting back on a calendar gives", async () => {
    await fc.assert(
      fc.asyncProperty(calendarDay, fc.integer({ min: 1, max: 3650 }), async (day, days) => {
        expect(await daysBefore(text(...day), days)).toBe(stepBack(day, days));
      }),
      RUNS,
    );
  });

  it("property: going back in two steps is going back once", async () => {
    const days = fc.integer({ min: 1, max: 1800 });
    await fc.assert(
      fc.asyncProperty(calendarDay, days, days, async (day, first, second) => {
        const between = await daysBefore(text(...day), first);
        expect(await daysBefore(between, second)).toBe(
          await daysBefore(text(...day), first + second),
        );
      }),
      RUNS,
    );
  });
});

describe("W130 dayIn", () => {
  it.each([
    ["before the day with the change in spring", "2030-03-30T22:59:59.999Z", "2030-03-30"],
    ["the start of that day, still in winter time", "2030-03-30T23:00:00.000Z", "2030-03-31"],
    ["the end of that day, in summer time", "2030-03-31T21:59:59.999Z", "2030-03-31"],
    ["the day after", "2030-03-31T22:00:00.000Z", "2030-04-01"],
    ["the start of the day with the change in autumn", "2030-10-26T22:00:00.000Z", "2030-10-27"],
    ["the end of that day, 25 hours later", "2030-10-27T22:59:59.999Z", "2030-10-27"],
    ["the day after that", "2030-10-27T23:00:00.000Z", "2030-10-28"],
    ["the end of a year", "2030-12-31T22:59:59.999Z", "2030-12-31"],
    ["the start of a year", "2030-12-31T23:00:00.000Z", "2031-01-01"],
    ["29 February", "2028-02-28T23:00:00.000Z", "2028-02-29"],
  ])("in Oslo, %s: %s is %s", async (_name, now, day) => {
    expect(await dayIn(Date.parse(now), OSLO)).toBe(day);
  });

  it.each([
    ["UTC", "2030-01-15"],
    ["America/New_York", "2030-01-14"],
    ["Asia/Tokyo", "2030-01-15"],
    ["Pacific/Kiritimati", "2030-01-15"],
  ])("one instant, in %s, is %s", async (timezone, day) => {
    expect(await dayIn(Date.parse("2030-01-15T04:59:59.999Z"), timezone)).toBe(day);
  });

  it("in New York the day begins at 05:00 UTC in winter and at 04:00 in summer", async () => {
    const at = (now: string) => dayIn(Date.parse(now), "America/New_York");
    expect(await at("2030-01-15T05:00:00.000Z")).toBe("2030-01-15");
    expect(await at("2030-07-15T03:59:59.999Z")).toBe("2030-07-14");
    expect(await at("2030-07-15T04:00:00.000Z")).toBe("2030-07-15");
  });

  it("property: in UTC it is the date of the instant in ISO form", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: YEAR_10000 - 1 }), async (now) => {
        expect(await dayIn(now, "UTC")).toBe(new Date(now).toISOString().slice(0, 10));
      }),
      RUNS,
    );
  });

  it("property: in a zone with a fixed offset it is the day in UTC that many hours later or earlier", async () => {
    const instant = fc.integer({ min: DAY_MS, max: YEAR_10000 - DAY_MS });
    // The sign in the name of such a zone is the other way round: Etc/GMT-14 is 14 hours ahead of UTC.
    await fc.assert(
      fc.asyncProperty(instant, fc.integer({ min: -12, max: 14 }), async (now, hours) => {
        const zone = `Etc/GMT${hours > 0 ? "-" : "+"}${String(Math.abs(hours))}`;
        expect(await dayIn(now, zone)).toBe(await dayIn(now + hours * HOUR_MS, "UTC"));
      }),
      RUNS,
    );
  });
});

describe("W130 the years 1970 to 9999, as days in the time zone", () => {
  /** Fails unless `dayIn` throws a RangeError without the instant, the day's year or the time zone in its message. */
  async function expectRefused(now: number, timezone: string, year: string): Promise<void> {
    let thrown: unknown = null;
    try {
      await dayIn(now, timezone);
    } catch (error) {
      thrown = error;
    }
    expect(thrown, `${String(now)} in ${timezone}`).toBeInstanceOf(RangeError);
    const { message } = thrown as RangeError;
    for (const value of [String(now), year, timezone]) expect(message).not.toContain(value);
  }

  // In January 1970 and in December, Oslo is one hour ahead of UTC and New York five hours behind.
  it.each([
    ["UTC", 0],
    [OSLO, -HOUR_MS],
    ["America/New_York", 5 * HOUR_MS],
  ])("in %s the first instant is %i, and the one before is refused", async (timezone, first) => {
    expect(await dayIn(first, timezone)).toBe("1970-01-01");
    await expectRefused(first - 1, timezone, "1969");
  });

  it.each([
    ["UTC", YEAR_10000],
    [OSLO, YEAR_10000 - HOUR_MS],
    ["America/New_York", YEAR_10000 + 5 * HOUR_MS],
  ])("in %s the first instant refused at the end is %i", async (timezone, end) => {
    expect(await dayIn(end - 1, timezone)).toBe("9999-12-31");
    await expectRefused(end, timezone, "10000");
  });

  it.each([
    ["the year 500", Date.UTC(500, 5, 15), "500"],
    ["2001 before our era, whose number alone would fit", Date.UTC(-2000, 5, 15), "2001"],
    ["the year 12030", Date.UTC(12_030, 5, 15), "12030"],
  ])("%s is refused", async (_name, now, year) => {
    await expectRefused(now, "UTC", year);
  });
});
