// T067 ingest schedule: the invariant on decideFetch as a property (src/ingest/SPEC.md § Invariants, T067;
// acceptance criteria F2 to F5). An account starts without a state and is asked at instants that jump back
// and forth around the clock changes of 2026; each `fetch` is saved as step 5 of § Order of a run does.
// All data is synthetic; fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  afterAttempt,
  consentWith,
  osloMinute,
  SCHEDULE,
  skip,
} from "../../tests/helpers/schedule.js";
import { decideFetch, type FetchState, type LocalMinute, type ScheduleRules } from "./index.js";

const MINUTE = 60_000;

const hhmm = (minute: number): string =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** (day, time) as one text; its code-unit order is the order of the pairs. */
const pair = (at: LocalMinute): string => `${at.day} ${at.time}`;

const rulesArb: fc.Arbitrary<ScheduleRules> = fc
  .record({
    minutes: fc.uniqueArray(
      fc.oneof(fc.integer({ min: 0, max: 1439 }), fc.integer({ min: 110, max: 190 })),
      { minLength: 1, maxLength: 6 },
    ),
    maxPerDay: fc.integer({ min: 1, max: 5 }),
  })
  .map(({ minutes, maxPerDay }) => ({
    times: minutes.sort((a, b) => a - b).map(hhmm),
    timezone: SCHEDULE.timezone,
    maxPerDay,
  }));

/** Instants near a clock change of 2026 or an ordinary day, by jumps of up to 2 days, more often forward. */
const instantsArb: fc.Arbitrary<Date[]> = fc
  .record({
    start: fc.constantFrom("2026-03-28T00:00Z", "2026-10-24T00:00Z", "2026-06-29T00:00Z"),
    jumps: fc.array(
      fc.oneof(
        fc.integer({ min: 0, max: 90 }),
        fc.integer({ min: 0, max: 900 }),
        fc.integer({ min: -180, max: 180 }),
        fc.integer({ min: -2880, max: 2880 }),
      ),
      { minLength: 1, maxLength: 60 },
    ),
  })
  .map(({ start, jumps }) => {
    let t = Date.parse(start);
    return jumps.map((minutes) => new Date((t += minutes * MINUTE)));
  });

/** Asks at every instant and saves each fetch; the local minutes of the fetches, in order. */
function fetches(rules: ScheduleRules, instants: readonly Date[]): LocalMinute[] {
  let state: FetchState | null = null;
  const made: LocalMinute[] = [];
  for (const now of instants) {
    const answer = decideFetch(state, consentWith(), rules, now);
    if (answer.kind !== "fetch") continue;
    expect(answer.at).toStrictEqual(osloMinute(now));
    made.push(answer.at);
    state = afterAttempt(state, answer.at);
    expect(decideFetch(state, consentWith(), rules, now)).toStrictEqual(skip("not-due"));
  }
  return made;
}

describe("Invariant (T067): fetches for any rules and any sequence of instants", () => {
  it("the first instant gives a fetch, and no local day has more than maxPerDay", () => {
    fc.assert(
      fc.property(rulesArb, instantsArb, (rules, instants) => {
        const made = fetches(rules, instants);
        expect(made.length).toBeGreaterThan(0);
        const perDay = new Map<string, number>();
        for (const { day } of made) perDay.set(day, (perDay.get(day) ?? 0) + 1);
        expect(Math.max(...perDay.values())).toBeLessThanOrEqual(rules.maxPerDay);
      }),
    );
  });

  it("between two fetches in a row there is a sync time after the first and at or before the second", () => {
    fc.assert(
      fc.property(rulesArb, instantsArb, (rules, instants) => {
        const made = fetches(rules, instants);
        for (const [i, second] of made.entries()) {
          const first = made[i - 1];
          if (first === undefined) continue;
          // If any sync time lies between the two, then so does one on the day of one of them, or the
          // whole day between them has one.
          const days = [first.day, second.day];
          const wholeDayBetween = Date.parse(second.day) - Date.parse(first.day) > 86_400_000;
          const between = days.some((day) =>
            rules.times.some((time) => {
              const sync = pair({ day, time });
              return pair(first) < sync && sync <= pair(second);
            }),
          );
          expect(between || wholeDayBetween, `${pair(first)} then ${pair(second)}`).toBe(true);
        }
      }),
    );
  });
});
