// T174 planner-web: the current day of a page with stored data, through `runPlannerWeb` with a clock that the test moves
// (src/planner-web/SPEC.md § Baseline from stored data, Startup and reading, The day; criterion W130, example S8). The day
// shows in two places: which rate from the facts applies, and which loan balance is old. The functions of `day.ts` have
// their own tests in planner-web.day.test.ts. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Json } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { NBSP } from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { sourceRow } from "../../tests/helpers/planner-web-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { get, installStartupGuards, type Visitor } from "../../tests/helpers/startup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addRateFacts,
  FACT_RATE,
  fill,
  lastLogged,
  setUpE2,
  sourcesOf,
  visit,
} from "../../tests/helpers/startup-stored.js";

installStartupGuards();

const PATIENCE_MS = 30_000;

const FIRST_RATE = `Entered loan balance, rate 4${NBSP}% from synthetic.rate.p1 [V]`;
const NEXT_RATE = `Entered loan balance, rate 5,25${NBSP}% from synthetic.rate.p2 [U]`;

/** The Source and the Day cell of the loan on the list page, loaded again. */
const loanCells = async (visitor: Visitor): Promise<readonly string[]> =>
  sourceRow(await sourcesOf(visitor), "debts.loan-001").slice(3, 5);

/** A running page whose loan has the balance of `balanceDay`, and whose rate changes after the day `lastDay`. */
async function pageAt(
  now: string,
  days: { readonly lastDay: string; readonly nextDay: string; readonly balanceDay: string },
  edits: Readonly<Record<string, Json>> = {},
) {
  const setup = await setUpE2({ "loans[0].rate": FACT_RATE, ...edits });
  addRateFacts(setup, days.lastDay, days.nextDay);
  await fill(setup, { balances: [[days.balanceDay, 12_000_000]] });
  const clock = { now: Date.parse(now) };
  const { visitor } = await visit(setup, clock);
  return { clock, visitor };
}

describe("W130 the day of the page (example S8)", { timeout: PATIENCE_MS }, () => {
  // The balance is from `oldBefore` of the earlier of the two days, so it becomes old at midnight.
  const WINTER = { lastDay: "2030-01-14", nextDay: "2030-01-15", balanceDay: "2029-11-30" };
  const SUMMER = { lastDay: "2030-07-14", nextDay: "2030-07-15", balanceDay: "2030-05-30" };
  it.each([
    ["Oslo in winter", "Europe/Oslo", "2030-01-14T22:59:59.999Z", WINTER],
    ["Oslo in summer", "Europe/Oslo", "2030-07-14T21:59:59.999Z", SUMMER],
    // Six hours after Oslo, so `sync.timezone` decides.
    ["New York in winter", "America/New_York", "2030-01-15T04:59:59.999Z", WINTER],
  ])(
    "at midnight in %s the rate of the new day applies, and the balance of 45 days before the old day is old",
    async (_name, timezone, now, days) => {
      const { clock, visitor } = await pageAt(now, days, { "sync.timezone": timezone });
      expect(await loanCells(visitor)).toEqual([FIRST_RATE, days.balanceDay]);
      clock.now += 1;
      expect(await loanCells(visitor)).toEqual([
        NEXT_RATE,
        `${days.balanceDay}, older than 45 days`,
      ]);
    },
  );

  it.each([
    [1, "2030-02-28", "2030-02-27"],
    [10, "2030-02-19", "2030-02-18"],
    [3_650, "2020-03-03", "2020-03-02"],
  ])(
    "with old_after_days %i on 2030-03-01, the balance of %s is not old and that of %s is",
    async (old_after_days, fresh, old) => {
      const days = { lastDay: "2029-12-31", nextDay: "2030-01-01" };
      const edits = { "planner_web.stored_baseline": { old_after_days } };
      const cells: string[] = [];
      for (const balanceDay of [fresh, old]) {
        const { visitor } = await pageAt("2030-03-01T12:00:00Z", { ...days, balanceDay }, edits);
        cells.push((await loanCells(visitor))[1] ?? "");
      }
      expect(cells).toEqual([fresh, `${old}, older than ${String(old_after_days)} days`]);
    },
  );
});

describe("W130 a clock outside the years 1970 to 9999", { timeout: PATIENCE_MS }, () => {
  // In Oslo, one hour ahead of UTC on both days. The visitor signs in on the last day that is accepted.
  it.each([
    ["before 1970", Date.UTC(1970, 0, 1) - 3_600_000, -1],
    ["after 9999", Date.UTC(10_000, 0, 1) - 3_600_000 - 1, 1],
  ])(
    "%s: the first refused instant gives 500 with internal-error, and the one next to it works",
    async (_name, accepted, step) => {
      const clock = { now: accepted };
      const { run, visitor } = await visit(await setUpE2(), clock);
      expect(lastLogged(run)).toMatchObject({ route: "list", status: 200, event: null });
      clock.now += step;
      const { status, body } = await get(visitor, "/");
      expect(status).toBe(500);
      expect(body).not.toContain("data-baseline-sources");
      expect(lastLogged(run)).toMatchObject({
        route: "list",
        status: 500,
        event: "internal-error",
      });
    },
  );
});
