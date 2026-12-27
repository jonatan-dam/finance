// T098 alerts: consentAlerts (src/alerts/SPEC.md § Consent that ends soon; acceptance criteria AL2 to AL5 and the
// examples A1 to A17 of AL12). All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALERT,
  at,
  CONSENT_EXAMPLES,
  type ConsentRules,
  consent,
  keysOf,
  later,
  messageOf,
  RULES,
  TEXT,
} from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js";
import type { Alert } from "./index.js";
import { consentAlerts, planAlerts } from "./index.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const due = (...alerts: readonly Alert[]) => ({ due: alerts, over: [] });
const rules = (warnDays: readonly number[], timezone = RULES.timezone): ConsentRules => ({
  warnDays,
  timezone,
});

/** The result for the one consent `c1`. */
const forEnd = (end: string | Date, now: string | Date, r: ConsentRules = RULES) =>
  consentAlerts([consent("c1", end)], r, now instanceof Date ? now : at(now));

describe("AL12 the consent examples of the SPEC", () => {
  it("the fixture holds A1 to A17", () => {
    const ids = new Set(CONSENT_EXAMPLES.map(({ name }) => name.split(" ")[0]));
    expect([...ids]).toEqual(Array.from({ length: 17 }, (_, i) => `A${String(i + 1)}`));
    for (const { consents, rules: r, now, expected } of CONSENT_EXAMPLES)
      expect(consentAlerts(consents, r, now)).toStrictEqual(expected);
  });

  it.each(CONSENT_EXAMPLES)("$name", ({ consents, rules: r, now, expected }) => {
    expect(consentAlerts(consents, r, now)).toStrictEqual(expected);
  });
});

describe("AL2 the lowest warning day that is not below the days left", () => {
  // The end is on 20 March 2026 at 11:00 UTC; `left` calendar days before it, `now` is at noon.
  const END = "2026-03-20T11:00:00.000Z";
  const daysBefore = (left: number): Date => later(at("2026-03-20T10:00:00.000Z"), -left * DAY);

  it("more days left than every warning day gives no alert; exactly as many gives one", () => {
    expect(forEnd(END, daysBefore(15))).toStrictEqual(due());
    expect(forEnd(END, daysBefore(14))).toStrictEqual(due(ALERT.ending(14, "c1")));
    expect(forEnd(END, daysBefore(2), rules([1]))).toStrictEqual(due());
    expect(forEnd(END, daysBefore(1), rules([1]))).toStrictEqual(due(ALERT.ending(1, "c1")));
  });

  it("only the nearest warning day is due, for every number of days left", () => {
    const nearest = new Map<number, number | null>([
      [31, null],
      [30, 30],
      [15, 30],
      [14, 14],
      [8, 14],
      [7, 7],
      [2, 7],
      [1, 1],
      [0, 1],
    ]);
    for (const [left, n] of nearest)
      expect(forEnd(END, daysBefore(left), rules([30, 14, 7, 1])), String(left)).toStrictEqual(
        n === null ? due() : due(ALERT.ending(n, "c1")),
      );
  });

  it("the order of warnDays and repeated numbers have no effect", () => {
    for (const warnDays of [
      [14, 7, 3],
      [3, 7, 14],
      [7, 14, 3],
      [7, 3, 3, 14, 7, 14],
    ]) {
      const about = warnDays.join(", ");
      expect(forEnd(END, daysBefore(15), rules(warnDays)), about).toStrictEqual(due());
      expect(forEnd(END, daysBefore(8), rules(warnDays)), about).toStrictEqual(
        due(ALERT.ending(14, "c1")),
      );
      expect(forEnd(END, daysBefore(7), rules(warnDays)), about).toStrictEqual(
        due(ALERT.ending(7, "c1")),
      );
      expect(forEnd(END, daysBefore(3), rules(warnDays)), about).toStrictEqual(
        due(ALERT.ending(3, "c1")),
      );
    }
  });

  it("warning days are compared as numbers, not as text", () => {
    expect(forEnd(END, daysBefore(8), rules([9, 10, 100]))).toStrictEqual(
      due(ALERT.ending(9, "c1")),
    );
    expect(forEnd(END, daysBefore(10), rules([100, 9, 10]))).toStrictEqual(
      due(ALERT.ending(10, "c1")),
    );
  });

  it("a consent that is shorter than a warning day gives that alert at once", () => {
    expect(forEnd(END, daysBefore(5), rules([90]))).toStrictEqual(due(ALERT.ending(90, "c1")));
  });

  it("an end after the year 9999 in the time zone gives no alert, however high the warning day", () => {
    const now = "2026-03-12T12:00:00.000Z";
    const highest = due(ALERT.ending(MAX, "c1"));
    for (const { timezone, last } of [
      { timezone: "Europe/Oslo", last: "9999-12-31T22:59:59.999Z" },
      { timezone: "UTC", last: "9999-12-31T23:59:59.999Z" },
      { timezone: "Pacific/Kiritimati", last: "9999-12-31T09:59:59.999Z" },
      { timezone: "Pacific/Pago_Pago", last: "+010000-01-01T10:59:59.999Z" },
    ]) {
      expect(forEnd(last, now, rules([MAX], timezone)), timezone).toStrictEqual(highest);
      expect(forEnd(later(at(last), 1), now, rules([MAX], timezone)), timezone).toStrictEqual(
        due(),
      );
    }
    // Far after it, also in a year whose last four digits are those of `now`.
    for (const end of ["+012026-03-15T12:00:00.000Z", "+100000-01-01T00:00:00.000Z"])
      expect(forEnd(end, now, rules([MAX])), end).toStrictEqual(due());
  });
});

describe("AL3 before the end, at the end and after it", () => {
  it("one millisecond before the end only `ends soon`; at the end and after it only `ended`", () => {
    for (const end of [
      "1970-01-02T00:00:00.001Z",
      "2026-03-15T22:30:00.000Z",
      "2026-03-15T23:00:00.000Z", // midnight in the time zone
      "2026-03-29T01:00:00.000Z", // the clock goes forward
      "2026-10-25T01:00:00.000Z", // the clock goes back
      "9999-12-31T22:59:59.999Z", // the last millisecond of the year 9999 in the time zone
    ]) {
      expect(forEnd(end, later(at(end), -1)), end).toStrictEqual(due(ALERT.ending(3, "c1")));
      expect(forEnd(end, end), end).toStrictEqual(due(ALERT.ended("c1")));
    }
    for (const ms of [1, HOUR, DAY, 5_000 * DAY])
      expect(
        forEnd("2026-03-15T22:30:00.000Z", later(at("2026-03-15T22:30:00.000Z"), ms)),
      ).toStrictEqual(due(ALERT.ended("c1")));
  });

  it("an end before 1970 has passed, also before the first `now` that is accepted", () => {
    const first = "1970-01-01T00:00:00.000Z";
    for (const end of [
      "1969-12-31T23:59:59.999Z",
      "1969-06-01T12:00:00.000Z",
      "1900-01-01T00:00:00.000Z",
      "0000-01-01T00:00:00.000Z",
      "-002026-03-20T12:00:00.000Z",
    ]) {
      expect(forEnd(end, first), end).toStrictEqual(due(ALERT.ended("c1")));
      expect(forEnd(end, "2026-03-01T12:00:00.000Z"), end).toStrictEqual(due(ALERT.ended("c1")));
    }
  });

  it("null gives no alert, and the other entries keep the order of the input", () => {
    const now = at("2026-03-12T12:00:00.000Z");
    const ended = consent("z-ended", "2026-03-01T12:00:00.000Z");
    const near = consent("m-near", "2026-03-15T22:30:00.000Z");
    const far = consent("k-far", "2026-08-01T12:00:00.000Z");
    const soon = consent("a-soon", "2026-03-22T12:00:00.000Z");
    const alerts = {
      ended: ALERT.ended("z-ended"),
      near: ALERT.ending(3, "m-near"),
      soon: ALERT.ending(14, "a-soon"),
    };
    expect(consentAlerts([null, ended, null, far, near, soon], RULES, now)).toStrictEqual(
      due(alerts.ended, alerts.near, alerts.soon),
    );
    expect(consentAlerts([soon, near, far, ended, null], RULES, now)).toStrictEqual(
      due(alerts.soon, alerts.near, alerts.ended),
    );
    expect(consentAlerts([null, null], RULES, now)).toStrictEqual(due());
    expect(consentAlerts([], RULES, now)).toStrictEqual(due());
  });
});

describe("AL4 days left are calendar days in the time zone", () => {
  /** The days left from 1 to 40, read from the nearest of the warning days 1 to 40. */
  const COUNTING = Array.from({ length: 40 }, (_, i) => i + 1);
  const expectDaysLeft = (end: string, now: Date, timezone: string, days: number): void => {
    expect(
      forEnd(end, now, rules(COUNTING, timezone)),
      `${now.toISOString()} in ${timezone}`,
    ).toStrictEqual(due(ALERT.ending(days, "c1")));
  };

  it.each([
    {
      name: "a week without a change of the clock",
      timezone: "Europe/Oslo",
      end: "2026-03-15T22:30:00.000Z",
      midnight: "2026-03-10T23:00:00.000Z",
      after: 4,
    },
    {
      name: "the clock goes forward, first midnight before it",
      timezone: "Europe/Oslo",
      end: "2026-03-31T12:00:00.000Z",
      midnight: "2026-03-28T23:00:00.000Z",
      after: 2,
    },
    {
      name: "the clock goes forward, first midnight after it",
      timezone: "Europe/Oslo",
      end: "2026-03-31T12:00:00.000Z",
      midnight: "2026-03-29T22:00:00.000Z",
      after: 1,
    },
    {
      name: "the clock goes back, first midnight before it",
      timezone: "Europe/Oslo",
      end: "2026-10-27T12:00:00.000Z",
      midnight: "2026-10-24T22:00:00.000Z",
      after: 2,
    },
    {
      name: "the clock goes back, first midnight after it",
      timezone: "Europe/Oslo",
      end: "2026-10-27T12:00:00.000Z",
      midnight: "2026-10-25T23:00:00.000Z",
      after: 1,
    },
    {
      name: "west of UTC, the clock goes forward on 8 March",
      timezone: "America/New_York",
      end: "2026-03-11T03:30:00.000Z",
      midnight: "2026-03-07T05:00:00.000Z",
      after: 3,
    },
    {
      name: "a zone that differs from UTC by 5.5 hours",
      timezone: "Asia/Kolkata",
      end: "2026-03-15T12:00:00.000Z",
      midnight: "2026-03-10T18:30:00.000Z",
      after: 4,
    },
    {
      name: "across 29 February",
      timezone: "UTC",
      end: "2028-03-02T12:00:00.000Z",
      midnight: "2028-02-28T00:00:00.000Z",
      after: 3,
    },
    {
      name: "across the end of a year",
      timezone: "UTC",
      end: "2027-01-02T12:00:00.000Z",
      midnight: "2026-12-31T00:00:00.000Z",
      after: 2,
    },
  ])("the result changes at midnight there: $name", ({ timezone, end, midnight, after }) => {
    expectDaysLeft(end, later(at(midnight), -1), timezone, after + 1);
    expectDaysLeft(end, at(midnight), timezone, after);
  });

  it("hours do not count: a minute can be one day, and almost two days can be one", () => {
    expectDaysLeft("2026-03-15T23:00:30.000Z", at("2026-03-15T22:59:30.000Z"), RULES.timezone, 1);
    expectDaysLeft("2026-03-15T22:59:59.999Z", at("2026-03-13T23:00:00.000Z"), RULES.timezone, 1);
  });

  it("two time zones differ where their calendar days differ", () => {
    // In Kiritimati (UTC+14) the end is already on the next day; in Pago Pago (UTC−11) `now` is still on the day before.
    const end = "2026-03-15T12:00:00.000Z";
    const now = at("2026-03-10T09:00:00.000Z");
    expectDaysLeft(end, now, "UTC", 5);
    expectDaysLeft(end, now, "Pacific/Kiritimati", 6);
    expectDaysLeft(end, now, "Pacific/Pago_Pago", 6);
    expectDaysLeft(end, at("2026-03-10T11:00:00.000Z"), "Pacific/Pago_Pago", 5);
  });
});

describe("AL5 a renewal has a new id, so its alerts are new", () => {
  it.each([
    {
      name: "ends soon",
      now: "2026-03-13T12:00:00.000Z",
      alert: (id: string) => ALERT.ending(3, id),
    },
    { name: "ended", now: "2026-03-16T12:00:00.000Z", alert: ALERT.ended },
  ])("$name: planned for the new id, although that of the old id was sent", ({ now, alert }) => {
    const end = "2026-03-15T22:30:00.000Z";
    const old = consentAlerts([consent("c1", end)], RULES, at(now));
    const renewed = consentAlerts([consent("c2", end)], RULES, at(now));
    expect(old).toStrictEqual(due(alert("c1")));
    expect(renewed).toStrictEqual(due(alert("c2")));

    const sent = planAlerts([old], []).keysIfSent;
    expect(planAlerts([old], sent).message).toBeNull();
    expect(planAlerts([renewed], sent)).toStrictEqual({
      message: messageOf(alert("c2").text),
      keysIfSent: [alert("c1").key, alert("c2").key],
      keysIfNotSent: [alert("c1").key],
    });
  });

  it("each warning day and the end give one message, whatever the number of runs", () => {
    const end = "2026-03-15T22:30:00.000Z";
    let sent: readonly string[] = [];
    const lines: string[] = [];
    // A run every six hours from 1 to 20 March.
    for (let run = 0; run < 80; run += 1) {
      const found = forEnd(end, later(at("2026-03-01T00:00:00.000Z"), run * 6 * HOUR));
      expect(keysOf(found.due)).toHaveLength(1);
      const plan = planAlerts([found], sent);
      lines.push(...(plan.message?.lines ?? []));
      sent = plan.keysIfSent;
    }
    expect(lines).toEqual([TEXT.ending(14), TEXT.ending(3), TEXT.ended]);
  });
});
