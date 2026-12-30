// T180 SB1 adapter, parsing: the day of an item (SPEC.md § Parsing, Dates; acceptance criterion SP5 with the
// examples P5). A day is counted in Norway, whatever the time zone of the process is.
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  D1,
  expectSeen,
  expectSkipped,
  item,
  transactionOf,
} from "../../../tests/helpers/sb1-parse.js";

const ms = (instant: string): number => Date.parse(instant);

/** Instants as JSON numbers, with their day in Norway. */
const DAYS = [
  { what: "P5: midnight, winter time", date: D1, day: "2026-03-02" },
  { what: "P5: one millisecond before", date: String(Number(D1) - 1), day: "2026-03-01" },
  {
    what: "P5: midnight, summer time",
    date: String(ms("2026-06-30T22:00:00Z")),
    day: "2026-07-01",
  },
  {
    what: "one millisecond before midnight, summer time",
    date: String(ms("2026-06-30T22:00:00Z") - 1),
    day: "2026-06-30",
  },
  { what: "P5: the first day", date: String(ms("1999-12-31T23:00:00Z")), day: "2000-01-01" },
  {
    what: "the last millisecond of the last day",
    date: String(ms("2099-12-31T23:00:00Z") - 1),
    day: "2099-12-31",
  },
] as const;

/** Values that give no day. */
const NO_DAY = [
  { what: "P5: before the first day", date: String(ms("1999-12-31T23:00:00Z") - 1) },
  { what: "P5: after the last day", date: String(ms("2099-12-31T23:00:00Z")) },
  { what: "P5: seconds", date: String(Number(D1) / 1000) },
  { what: "P5: digits with .0", date: `${D1}.0` },
  { what: "P5: digits in a text", date: `"${D1}"` },
  { what: "P5: a day as a text", date: '"2026-03-02"' },
  { what: "P5: -1", date: "-1" },
  { what: "P5: 20 digits", date: "17724060000000000000" },
  // As a text, "20500-01-01" is between the first and the last day.
  { what: "a year of five digits", date: String(Date.UTC(20_500, 0, 1)) },
  { what: "P5: null", date: "null" },
  { what: "absent", date: undefined },
  { what: "0", date: "0" },
  { what: "an exponent", date: "1772406e6" },
  { what: "a list", date: `[${D1}]` },
] as const;

/** Checks `date` as the day of a booked and of a pending item. */
function expectDay(date: string, day: string) {
  const booked = transactionOf(item({ date, interestDate: undefined }));
  expect(booked).toMatchObject({ status: "booked", transactionDate: day, bookingDate: day });
  expect(booked.fields).toMatchObject({ transaction_date: day, value_date: null });
  const pending = transactionOf(
    item({ date, interestDate: undefined, bookingStatus: '"PENDING"' }),
  );
  expect(pending).toMatchObject({ status: "pending", transactionDate: day, bookingDate: null });
  expect(pending.fields).toMatchObject({ transaction_date: day, value_date: null });
}

describe("SP5 date", () => {
  it.each(DAYS)("$what gives $day", ({ date, day }) => {
    expectDay(date, day);
  });

  it.each(NO_DAY)('$what is skipped with the reason "date"', ({ date }) => {
    expectSkipped(item({ date }), "date");
    expectSkipped(item({ date, bookingStatus: '"PENDING"' }), "date");
  });
});

describe("SP5 interestDate", () => {
  it.each(DAYS)("$what gives the value_date $day, and changes no other day", ({ date, day }) => {
    const transaction = transactionOf(item({ interestDate: date }));
    expect(transaction.fields.value_date).toBe(day);
    expect(transaction.fields.transaction_date).toBe("2026-03-02");
    expect(transaction).toMatchObject({ transactionDate: "2026-03-02", bookingDate: "2026-03-02" });
  });

  it.each(NO_DAY)("$what gives value_date null, and the item is not skipped", ({ date }) => {
    expect(transactionOf(item({ interestDate: date })).fields.value_date).toBeNull();
  });
});

describe("SP5 any time zone of the process", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    { zone: "UTC", offset: 0 },
    { zone: "Europe/Oslo", offset: -60 },
    { zone: "Pacific/Kiritimati", offset: -840 },
    { zone: "Pacific/Pago_Pago", offset: 660 },
  ])("TZ=$zone gives the same days", ({ zone, offset }) => {
    vi.stubEnv("TZ", zone);
    expect(new Date(Number(D1)).getTimezoneOffset(), "the time zone of the test applies").toBe(
      offset,
    );
    for (const { date, day } of DAYS) expectDay(date, day);
    for (const { date } of NO_DAY) expectSkipped(item({ date }), "date");
  });
});

describe("SP5 any instant", () => {
  const HOUR = 3_600_000;

  /** 01:00 UTC on the last Sunday of a month with 31 days, when the clock changes in Norway. */
  function clockChange(year: number, month: "03" | "10"): number {
    const last = new Date(`${String(year)}-${month}-31T01:00:00Z`);
    return last.getTime() - last.getUTCDay() * 24 * HOUR;
  }

  /** Hours that Norway is ahead of UTC, by the rule for summer time and without a table of time zones. */
  function hoursAhead(instant: number): 1 | 2 {
    const year = new Date(instant).getUTCFullYear();
    return instant >= clockChange(year, "03") && instant < clockChange(year, "10") ? 2 : 1;
  }

  const first = ms("1999-12-31T23:00:00Z");
  const last = ms("2099-12-31T23:00:00Z") - 1;

  it("property: from 2000 to 2099 the day is that of the clock in Norway", () => {
    const near = fc
      .tuple(
        fc.integer({ min: 1, max: 36_523 }),
        fc.constantFrom(-2 * HOUR, -2 * HOUR - 1, -HOUR, -HOUR - 1, 0, -1),
      )
      .map(([days, shift]) => ms("2000-01-01T00:00:00Z") + days * 24 * HOUR + shift);
    const seen = { winter: 0, summer: 0, otherDayThanUtc: 0 };
    fc.assert(
      fc.property(fc.oneof(near, fc.integer({ min: first, max: last })), (instant) => {
        const ahead = hoursAhead(instant);
        const day = new Date(instant + ahead * HOUR).toISOString().slice(0, 10);
        expect(transactionOf(item({ date: String(instant) })).transactionDate).toBe(day);
        seen[ahead === 1 ? "winter" : "summer"] += 1;
        if (!new Date(instant).toISOString().startsWith(day)) seen.otherDayThanUtc += 1;
      }),
      { numRuns: 500 },
    );
    expectSeen(seen);
  });
});
