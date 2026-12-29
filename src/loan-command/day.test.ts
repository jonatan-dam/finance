// T146 loan command: the calendar day in the time zone (src/loan-command/SPEC.md § Day; criterion LC9 and the invariant of
// `dayIn`). What the command does with a typed day is in enter.test.ts and withdraw.test.ts.
import * as fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { internal } from "../../tests/helpers/loan-command.js";
import type { IsoDate } from "../core/index.js";

let dayIn: (now: Date, timezone: string) => IsoDate;
beforeAll(async () => {
  ({ dayIn } = await internal<{ dayIn: typeof dayIn }>("day"));
});

const DAY_MS = 86_400_000;
const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

describe("LC9 dayIn", () => {
  it.each([
    ["2030-02-09T23:30:00Z", "Europe/Oslo", "2030-02-10"],
    ["2030-02-09T22:59:59.999Z", "Europe/Oslo", "2030-02-09"],
    ["2030-02-09T23:00:00Z", "Europe/Oslo", "2030-02-10"],
    // Summer time: two hours ahead of UTC.
    ["2030-07-09T21:59:59.999Z", "Europe/Oslo", "2030-07-09"],
    ["2030-07-09T22:00:00Z", "Europe/Oslo", "2030-07-10"],
    ["2030-02-10T04:59:59Z", "America/New_York", "2030-02-09"],
    ["2030-12-31T23:30:00Z", "Europe/Oslo", "2031-01-01"],
    ["2028-02-29T12:00:00Z", "UTC", "2028-02-29"],
    ["1970-01-01T00:00:00Z", "UTC", "1970-01-01"],
    ["1969-12-31T23:30:00Z", "Europe/Oslo", "1970-01-01"],
    ["9999-12-31T23:59:59.999Z", "UTC", "9999-12-31"],
  ])("%s in %s is %s", (now, timezone, day) => {
    expect(dayIn(new Date(now), timezone)).toBe(day);
  });

  /** The RangeError of a call; fails the test when it gives a day or another error. */
  function refusal(now: Date, timezone: string): string {
    try {
      dayIn(now, timezone);
    } catch (error) {
      expect(error).toBeInstanceOf(RangeError);
      return (error as RangeError).message;
    }
    throw new Error("test: dayIn gave a day");
  }

  it("an unknown time zone throws a RangeError without the value", () => {
    for (const timezone of ["ZONEMARK/Nowhere", "ZONEMARK", ""])
      expect(refusal(new Date("2030-02-09T23:30:00Z"), timezone)).not.toMatch(/ZONEMARK/i);
  });

  it("an invalid Date throws a RangeError without the value", () => {
    expect(refusal(new Date(Number.NaN), "Europe/Oslo")).not.toMatch(/NaN|\d/);
  });

  it.each([
    ["1969-12-31T23:59:59.999Z", "UTC"],
    ["1970-01-01T00:00:00Z", "America/New_York"],
    ["+010000-01-01T00:00:00Z", "UTC"],
    ["9999-12-31T23:30:00Z", "Europe/Oslo"],
    ["-000100-01-01T00:00:00Z", "UTC"],
    ["-002030-01-01T00:00:00Z", "UTC"],
  ])(
    "%s in %s has a local year outside 1970 to 9999: a RangeError without the value",
    (now, zone) => {
      expect(refusal(new Date(now), zone)).not.toMatch(/1969|10000|2031|\d{4}-\d{2}/);
    },
  );
});

describe("invariant: a valid calendar date at most one day from the UTC day", () => {
  const time = fc.oneof(
    // Two days from the ends, where every zone still has a year from 1970 to 9999.
    fc.integer({ min: 2 * DAY_MS, max: Date.parse("9999-12-30T00:00:00Z") }),
    fc.integer({
      min: Date.parse("2000-01-01T00:00:00Z"),
      max: Date.parse("2040-01-01T00:00:00Z"),
    }),
  );

  it("in any zone", () => {
    const seen = new Set<number>();
    fc.assert(
      fc.property(
        time,
        fc.constantFrom(
          "UTC",
          "Europe/Oslo",
          "America/New_York",
          "Asia/Kolkata",
          "Pacific/Kiritimati",
          "Pacific/Pago_Pago",
        ),
        (ms, timezone) => {
          const day = dayIn(new Date(ms), timezone);
          expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
          expect(utcDay(Date.parse(`${day}T00:00:00Z`))).toBe(day);
          const apart = [-1, 0, 1].find((n) => utcDay(ms + n * DAY_MS) === day);
          expect(apart).toBeDefined();
          if (apart !== undefined) seen.add(apart);
        },
      ),
      { numRuns: 500, seed: 146 },
    );
    expect([...seen].sort((a, b) => a - b)).toEqual([-1, 0, 1]);
  });

  it("in UTC it is the UTC day", () => {
    fc.assert(
      fc.property(time, (ms) => {
        expect(dayIn(new Date(ms), "UTC")).toBe(utcDay(ms));
      }),
      { numRuns: 300, seed: 146 },
    );
  });
});
