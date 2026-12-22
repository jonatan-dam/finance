// T067 ingest schedule: when a fetch is due (src/ingest/SPEC.md § When a fetch is due; acceptance criteria
// F1 to F5 and F26; examples R1 to R15). The shared setup is synthetic: 06:00 and 16:00 in Europe/Oslo,
// at most 4 attempts a day, consent "c1" until 2026-12-31. `winter` and `summer` give Oslo wall-clock times.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  afterAttempt,
  consentWith,
  EMPTY_STATE,
  endlessConsent,
  fetchAt,
  lastAt,
  osloMinute,
  rulesWith,
  SCHEDULE,
  skip,
  summer,
  winter,
} from "../../tests/helpers/schedule.js";
import {
  type Consent,
  decideFetch,
  type FetchDecision,
  type FetchState,
  type ScheduleRules,
} from "./index.js";

/** decideFetch with the shared consent and rules, unless others are given. */
function decide(
  state: FetchState | null,
  now: Date,
  o: { readonly consent?: Consent | null; readonly rules?: ScheduleRules } = {},
): FetchDecision {
  const consent = o.consent === undefined ? consentWith() : o.consent;
  return decideFetch(state, consent, o.rules ?? SCHEDULE, now);
}

const D = "2026-03-10";
const NEXT = "2026-03-11";
const MINUTE = 60_000;

describe("F25 decideFetch gives the answers of examples R1 to R15", () => {
  it("R1 no attempt yet: fetch, with the local day and minute", () => {
    expect(decide(null, new Date("2026-03-10T08:00Z"))).toStrictEqual(fetchAt(D, "09:00"));
  });

  it("R2 last 06:00, at 15:59: not-due", () => {
    expect(decide(lastAt(D, "06:00"), winter(D, "15:59"))).toStrictEqual(skip("not-due"));
  });

  it("R3 last 06:00, at 16:00: fetch", () => {
    expect(decide(lastAt(D, "06:00"), winter(D, "16:00"))).toStrictEqual(fetchAt(D, "16:00"));
  });

  it("R4 last 06:00, at 00:30 the next day: fetch, for yesterday's 16:00", () => {
    expect(decide(lastAt(D, "06:00"), winter(NEXT, "00:30"))).toStrictEqual(fetchAt(NEXT, "00:30"));
  });

  it("R5 four sync times, last 16:00: not-due at 00:30 the next day, fetch at 06:00", () => {
    const rules = rulesWith({ times: ["06:00", "11:00", "16:00", "21:00"] });
    const state = lastAt(D, "16:00", 3);
    expect(decide(state, winter(NEXT, "00:30"), { rules })).toStrictEqual(skip("not-due"));
    expect(decide(state, winter(NEXT, "06:00"), { rules })).toStrictEqual(fetchAt(NEXT, "06:00"));
  });

  it("R6 last 10:00, the fourth of the day, at 16:00: daily-limit", () => {
    expect(decide(lastAt(D, "10:00", 4), winter(D, "16:00"))).toStrictEqual(skip("daily-limit"));
  });

  it("R7 sync time 02:30 fetched at 02:35, at 02:31 in the repeated hour: not-due", () => {
    const rules = rulesWith({ times: ["02:30"] });
    const state = lastAt("2026-10-25", "02:35");
    const now = new Date("2026-10-25T01:31Z");
    expect(decide(state, now, { rules })).toStrictEqual(skip("not-due"));
  });

  it("R8 sync time 02:30 on the day that skips it, at 03:00: fetch at 03:00", () => {
    const rules = rulesWith({ times: ["02:30"] });
    const now = new Date("2026-03-29T01:00Z");
    expect(decide(lastAt("2026-03-28", "02:30"), now, { rules })).toStrictEqual(
      fetchAt("2026-03-29", "03:00"),
    );
  });

  it("R9 last attempt two days ahead of now: clock", () => {
    expect(decide(lastAt("2026-03-12", "06:00"), winter(D, "16:00"))).toStrictEqual(skip("clock"));
  });

  it("R10 paused until 15:30Z: paused at 15:29Z, fetch at 15:30Z", () => {
    const state = lastAt(D, "06:00", 1, { pausedUntil: "2026-03-10T15:30:00.000Z" });
    expect(decide(state, new Date("2026-03-10T15:29Z"))).toStrictEqual(skip("paused"));
    expect(decide(state, new Date("2026-03-10T15:30Z"))).toStrictEqual(fetchAt(D, "16:30"));
  });

  it("R11 the bank said that consent c1 has expired: consent-expired with c1, fetch with c2", () => {
    const state: FetchState = { ...EMPTY_STATE, expiredConsent: "c1" };
    const now = winter(D, "16:00");
    expect(decide(state, now)).toStrictEqual(skip("consent-expired"));
    expect(decide(state, now, { consent: consentWith({ id: "c2" }) })).toStrictEqual(
      fetchAt(D, "16:00"),
    );
  });

  it("R12 a consent with an invalid Date as its end: consent-expired", () => {
    const consent = consentWith({ validUntil: new Date(Number.NaN) });
    expect(decide(null, winter(D, "16:00"), { consent })).toStrictEqual(skip("consent-expired"));
  });

  it('R13 pausedUntil "not a time": paused', () => {
    const state = lastAt(D, "06:00", 1, { pausedUntil: "not a time" });
    expect(decide(state, winter(D, "16:00"))).toStrictEqual(skip("paused"));
  });

  it("R14 sync time 00:00 at local midnight: fetch, at 00:00 of the new day", () => {
    const rules = rulesWith({ times: ["00:00", "12:00"] });
    const now = new Date("2026-03-09T23:00Z");
    expect(decide(lastAt("2026-03-09", "12:00"), now, { rules })).toStrictEqual(
      fetchAt(D, "00:00"),
    );
  });

  it("R15 the clock was put back after an attempt at 20:00: not-due at 16:00, fetch at 06:00 the next day", () => {
    const state = lastAt(D, "20:00", 2);
    expect(decide(state, winter(D, "16:00"))).toStrictEqual(skip("not-due"));
    expect(decide(state, winter(NEXT, "06:00"))).toStrictEqual(fetchAt(NEXT, "06:00"));
  });
});

describe("F1 when several rules apply, decideFetch returns the first one", () => {
  // Now is 16:05. Each state is one to which the named rules apply, and no other.
  const now = winter(D, "16:05");
  const paused = { pausedUntil: "2026-03-10T20:00:00.000Z" };
  const expired = { expiredConsent: "c1" };
  const past = consentWith({ validUntil: new Date("2026-03-01T00:00:00Z") });

  it("no consent before clock, paused and not-due", () => {
    const state = lastAt(NEXT, "06:00", 4, { ...paused, ...expired });
    expect(decide(state, now, { consent: null })).toStrictEqual(skip("no-consent"));
  });

  it("no consent for an account without a state", () => {
    expect(decide(null, now, { consent: null })).toStrictEqual(skip("no-consent"));
  });

  it("consent-expired (by its end) before clock, paused and not-due", () => {
    const state = lastAt(NEXT, "06:00", 4, paused);
    expect(decide(state, now, { consent: past })).toStrictEqual(skip("consent-expired"));
  });

  it("consent-expired (by the bank's answer) before clock, paused and not-due", () => {
    const state = lastAt(NEXT, "06:00", 4, { ...paused, ...expired });
    expect(decide(state, now)).toStrictEqual(skip("consent-expired"));
  });

  it("clock before paused and not-due", () => {
    expect(decide(lastAt(NEXT, "06:00", 4, paused), now)).toStrictEqual(skip("clock"));
  });

  it("paused before not-due and daily-limit", () => {
    expect(decide(lastAt(D, "16:00", 4, paused), now)).toStrictEqual(skip("paused"));
  });

  it("paused before daily-limit when the account is due", () => {
    expect(decide(lastAt(D, "10:00", 4, paused), now)).toStrictEqual(skip("paused"));
  });

  it("paused also for an account without an attempt", () => {
    expect(decide({ ...EMPTY_STATE, ...paused }, now)).toStrictEqual(skip("paused"));
  });

  it("not-due before daily-limit", () => {
    expect(decide(lastAt(D, "16:00", 4), now)).toStrictEqual(skip("not-due"));
  });
});

describe("F2 due from the minute of a sync time, once per sync time", () => {
  it("without an attempt an account is due at every minute of the day, with or without a state", () => {
    const start = winter(D, "00:00").getTime();
    for (let i = 0; i < 1440; i += 1) {
      const now = new Date(start + i * MINUTE);
      const { day, time } = osloMinute(now);
      expect(decide(null, now)).toStrictEqual(fetchAt(day, time));
      expect(decide(EMPTY_STATE, now)).toStrictEqual(fetchAt(day, time));
    }
  });

  it("without an attempt an account is due before the first sync time, also with as many sync times as attempts", () => {
    const rules = rulesWith({ maxPerDay: 2 });
    expect(decide(null, winter(D, "00:30"), { rules })).toStrictEqual(fetchAt(D, "00:30"));
  });

  it("not due in the last millisecond before a sync time, due in its first", () => {
    const state = lastAt(D, "06:00");
    expect(decide(state, winter(D, "15:59:59.999"))).toStrictEqual(skip("not-due"));
    expect(decide(state, winter(D, "16:00:00.000"))).toStrictEqual(fetchAt(D, "16:00"));
  });

  it("the seconds of now are dropped from `at`", () => {
    expect(decide(null, winter(D, "09:07:59.999"))).toStrictEqual(fetchAt(D, "09:07"));
  });

  it("an attempt in the minute of a sync time counts as made for it", () => {
    const state = lastAt(D, "16:00", 2);
    expect(decide(state, winter(D, "16:00:59.999"))).toStrictEqual(skip("not-due"));
    expect(decide(state, winter(D, "23:59"))).toStrictEqual(skip("not-due"));
  });

  it("an attempt one minute before a sync time does not count for it", () => {
    expect(decide(lastAt(D, "15:59", 2), winter(D, "16:00"))).toStrictEqual(fetchAt(D, "16:00"));
  });

  it("asked every minute of a day, the account is fetched exactly at its sync times", () => {
    let state = lastAt("2026-03-09", "16:00");
    const fetched: string[] = [];
    const start = winter(D, "00:00").getTime();
    for (let i = 0; i < 1440; i += 1) {
      const answer = decide(state, new Date(start + i * MINUTE));
      if (answer.kind !== "fetch") continue;
      fetched.push(`${answer.at.day} ${answer.at.time}`);
      state = afterAttempt(state, answer.at);
    }
    expect(fetched).toEqual([`${D} 06:00`, `${D} 16:00`]);
  });

  it("several missed sync times, on one day or over many days, give one fetch", () => {
    const rules = rulesWith({ times: ["06:00", "11:00", "16:00"] });
    for (const before of [lastAt("2026-03-09", "16:00"), lastAt("2026-02-20", "06:00")]) {
      const answer = decide(before, winter(D, "16:20"), { rules });
      expect(answer).toStrictEqual(fetchAt(D, "16:20"));
      const after = afterAttempt(before, { day: D, time: "16:20" });
      expect(decide(after, winter(D, "16:20"), { rules })).toStrictEqual(skip("not-due"));
      expect(decide(after, winter(D, "23:59"), { rules })).toStrictEqual(skip("not-due"));
    }
  });

  it("the day and the sync times are those of the configured time zone", () => {
    // 02:00Z on 03-11 is 22:00 on 03-10 in New York (UTC-4) and 03:00 on 03-11 in Oslo (UTC+1).
    const now = new Date("2026-03-11T02:00Z");
    const rules = rulesWith({ times: ["06:00", "21:00"], timezone: "America/New_York" });
    expect(decide(null, now, { rules })).toStrictEqual(fetchAt(D, "22:00"));
    expect(decide(lastAt(D, "20:59"), now, { rules })).toStrictEqual(fetchAt(D, "22:00"));
    expect(decide(lastAt(D, "21:00"), now, { rules })).toStrictEqual(skip("not-due"));
  });
});

describe("F3 before the first sync time, yesterday's last one counts only with fewer sync times than maxPerDay", () => {
  const early = winter(NEXT, "00:30");

  for (const { maxPerDay, expected } of [
    { maxPerDay: 1, expected: skip("not-due") },
    { maxPerDay: 2, expected: skip("not-due") },
    { maxPerDay: 3, expected: fetchAt(NEXT, "00:30") },
  ]) {
    it(`2 sync times, maxPerDay ${String(maxPerDay)}: ${expected.kind}`, () => {
      const rules = rulesWith({ maxPerDay });
      expect(decide(lastAt(D, "06:00"), early, { rules })).toStrictEqual(expected);
    });
  }

  it("with as many sync times as attempts, a missed day is caught up only from the first sync time", () => {
    const rules = rulesWith({ maxPerDay: 2 });
    const state = lastAt("2026-03-01", "06:00");
    expect(decide(state, winter(NEXT, "05:59"), { rules })).toStrictEqual(skip("not-due"));
    expect(decide(state, winter(NEXT, "06:00"), { rules })).toStrictEqual(fetchAt(NEXT, "06:00"));
  });

  it("an attempt at or after yesterday's last sync time was made for it; one minute earlier was not", () => {
    expect(decide(lastAt(D, "15:59"), early)).toStrictEqual(fetchAt(NEXT, "00:30"));
    expect(decide(lastAt(D, "16:00"), early)).toStrictEqual(skip("not-due"));
    expect(decide(lastAt(D, "23:50"), early)).toStrictEqual(skip("not-due"));
  });

  it("only yesterday's last sync time counts: one fetch after midnight, the next at the first sync time", () => {
    const state = afterAttempt(lastAt(D, "06:00"), { day: NEXT, time: "00:30" });
    expect(decide(state, winter(NEXT, "00:31"))).toStrictEqual(skip("not-due"));
    expect(decide(state, winter(NEXT, "05:59"))).toStrictEqual(skip("not-due"));
    expect(decide(state, winter(NEXT, "06:00"))).toStrictEqual(fetchAt(NEXT, "06:00"));
  });

  // The day before yesterday at 23:00 is before yesterday's 16:00, and yesterday at 16:00 is not.
  for (const { name, before, yesterday, today, now } of [
    {
      name: "a month end",
      before: "2026-02-27",
      yesterday: "2026-02-28",
      today: "2026-03-01",
      now: winter("2026-03-01", "00:30"),
    },
    {
      name: "29 February",
      before: "2028-02-28",
      yesterday: "2028-02-29",
      today: "2028-03-01",
      now: winter("2028-03-01", "00:30"),
    },
    {
      name: "a year end",
      before: "2026-12-30",
      yesterday: "2026-12-31",
      today: "2027-01-01",
      now: winter("2027-01-01", "00:30"),
    },
    {
      name: "the day of 23 hours",
      before: "2026-03-28",
      yesterday: "2026-03-29",
      today: "2026-03-30",
      now: summer("2026-03-30", "00:30"),
    },
    {
      name: "the day of 25 hours",
      before: "2026-10-24",
      yesterday: "2026-10-25",
      today: "2026-10-26",
      now: winter("2026-10-26", "00:30"),
    },
  ]) {
    it(`yesterday is the calendar day before, across ${name}`, () => {
      const consent = endlessConsent();
      expect(decide(lastAt(before, "23:00"), now, { consent })).toStrictEqual(
        fetchAt(today, "00:30"),
      );
      expect(decide(lastAt(yesterday, "16:00"), now, { consent })).toStrictEqual(skip("not-due"));
    });
  }
});

describe("F4 daily-limit from countThatDay = maxPerDay, counted per local day", () => {
  for (const { count, expected } of [
    { count: 3, expected: fetchAt(D, "16:00") },
    { count: 4, expected: skip("daily-limit") },
    { count: 5, expected: skip("daily-limit") },
  ]) {
    it(`${String(count)} attempts today with maxPerDay 4: ${expected.kind}`, () => {
      expect(decide(lastAt(D, "10:00", count), winter(D, "16:00"))).toStrictEqual(expected);
    });
  }

  it("maxPerDay 1: the second sync time of a day gives daily-limit, the next day fetch", () => {
    const rules = rulesWith({ maxPerDay: 1 });
    const state = lastAt(D, "06:00", 1);
    expect(decide(state, winter(D, "16:00"), { rules })).toStrictEqual(skip("daily-limit"));
    expect(decide(state, winter(NEXT, "06:00"), { rules })).toStrictEqual(fetchAt(NEXT, "06:00"));
  });

  it("the count starts again at 00:00 of the new local day, and not a minute before", () => {
    const rules = rulesWith({ times: ["00:00", "23:59"] });
    const state = lastAt(D, "23:00", 4);
    expect(decide(state, winter(D, "23:59"), { rules })).toStrictEqual(skip("daily-limit"));
    expect(decide(state, winter(NEXT, "00:00"), { rules })).toStrictEqual(fetchAt(NEXT, "00:00"));
  });

  it("a new day in UTC does not start the count again while the local day goes on", () => {
    const rules = rulesWith({ times: ["06:00", "21:00"], timezone: "America/New_York" });
    const now = new Date("2026-03-11T02:00Z"); // 22:00 on 03-10 in New York
    expect(decide(lastAt(D, "10:00", 4), now, { rules })).toStrictEqual(skip("daily-limit"));
  });
});

describe("F5 a sync time in the skipped or the repeated hour gives exactly one fetch", () => {
  const rules = rulesWith({ times: ["02:30"] });

  /** The UTC times of the fetches when the account is asked every minute from `from` until `to`. */
  function fetchesBetween(first: FetchState, from: string, to: string): string[] {
    let state = first;
    const fetched: string[] = [];
    for (let t = Date.parse(from); t < Date.parse(to); t += MINUTE) {
      const now = new Date(t);
      const answer = decide(state, now, { rules });
      if (answer.kind !== "fetch") continue;
      expect(answer.at).toStrictEqual(osloMinute(now));
      fetched.push(now.toISOString().slice(0, 16));
      state = afterAttempt(state, answer.at);
    }
    return fetched;
  }

  it("02:30 on the day that skips 02:00 to 03:00: one fetch, at 03:00", () => {
    const state = lastAt("2026-03-28", "02:30");
    expect(fetchesBetween(state, "2026-03-28T23:00Z", "2026-03-29T22:00Z")).toEqual([
      "2026-03-29T01:00",
    ]);
  });

  it("02:30 on the day that has it twice: one fetch, at the first 02:30", () => {
    const state = lastAt("2026-10-24", "02:30");
    expect(fetchesBetween(state, "2026-10-24T22:00Z", "2026-10-25T23:00Z")).toEqual([
      "2026-10-25T00:30",
    ]);
  });

  it("02:30 on the day that has it twice, the machine off at the first: one fetch, at the second 02:30", () => {
    const state = lastAt("2026-10-24", "02:30");
    expect(fetchesBetween(state, "2026-10-25T01:00Z", "2026-10-25T23:00Z")).toEqual([
      "2026-10-25T01:30",
    ]);
  });
});

describe("F26 input that cannot be read never leads to a fetch; the ends are exact", () => {
  const now = winter(D, "16:00");
  const justAfter = new Date(now.getTime() + 1);

  it("an invalid validUntil gives consent-expired, also when a later rule applies", () => {
    const consent = consentWith({ validUntil: new Date("not a date") });
    for (const state of [null, lastAt(D, "06:00"), lastAt(D, "16:00"), lastAt(NEXT, "06:00")])
      expect(decide(state, now, { consent })).toStrictEqual(skip("consent-expired"));
  });

  for (const pausedUntil of ["", "not a time", "2026-13-01T00:00:00.000Z"]) {
    it(`pausedUntil ${JSON.stringify(pausedUntil)} gives paused, with and without an attempt`, () => {
      expect(decide(lastAt(D, "06:00", 1, { pausedUntil }), now)).toStrictEqual(skip("paused"));
      expect(decide({ ...EMPTY_STATE, pausedUntil }, now)).toStrictEqual(skip("paused"));
    });
  }

  it("at exactly validUntil: consent-expired; one millisecond before: fetch", () => {
    const at = (validUntil: Date) => decide(null, now, { consent: consentWith({ validUntil }) });
    expect(at(new Date(now.getTime()))).toStrictEqual(skip("consent-expired"));
    expect(at(justAfter)).toStrictEqual(fetchAt(D, "16:00"));
  });

  it("at exactly pausedUntil: not paused; one millisecond before: paused", () => {
    const at = (end: Date) =>
      decide(lastAt(D, "06:00", 1, { pausedUntil: end.toISOString() }), now);
    expect(at(now)).toStrictEqual(fetchAt(D, "16:00"));
    expect(at(justAfter)).toStrictEqual(skip("paused"));
  });
});
