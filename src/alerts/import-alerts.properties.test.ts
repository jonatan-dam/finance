// T108 alerts: property tests for importAlerts (src/alerts/SPEC.md § Invariants, the list "Import that fails or
// stops"). Each property counts what it met, and requires every kind at least once. All data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { at, FIRST_MS, LAST_MS, later, messageOf, tally } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  dayOfNumber,
  FIRST_DAY,
  type ImportRules,
  imported,
  LAST_DAY,
  NEVER_TRIED,
  neverImported,
  numberOfDay,
  type Outcome,
  resultOf,
  STOPPED_TEXT,
  STORED_INVALID,
  stoppedKey,
} from "../../tests/helpers/import-alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js"; // also the fixed fast-check seed
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/reconcile.js";
import type { AccountImport, ImportProgress } from "./index.js";
import { importAlerts, planAlerts } from "./index.js";

const RUNS = { numRuns: 1_000 };
const DAY = 86_400_000;

// ---- The table of the SPEC, as the expected result ----

const ZONES = [
  "Europe/Oslo",
  "UTC",
  "America/New_York",
  "Asia/Kolkata",
  "Pacific/Kiritimati",
  "Pacific/Pago_Pago",
] as const;
const FORMATS = new Map<string, Intl.DateTimeFormat>(
  ZONES.map((timeZone) => [
    timeZone,
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }),
  ]),
);

/** The number of the calendar day of `now` in the time zone. */
function todayIn(timezone: string, now: Date): number {
  const [month, day, year] = (FORMATS.get(timezone)?.format(now) ?? "").split("/");
  return numberOfDay(`${year ?? ""}-${month ?? ""}-${day ?? ""}`);
}

/** The number of the stored day, or null for a kind without one. */
function storedDay(progress: ImportProgress): number | null {
  if (progress.kind === "imported") return numberOfDay(progress.to);
  if (progress.kind === "never-imported") return numberOfDay(progress.lastTried);
  return null;
}

/** The number of the first rule of the table that applies to the account. */
function ruleOf({ consentEnd, progress }: AccountImport, rules: ImportRules, now: Date): number {
  if (consentEnd === null) return 1;
  if (consentEnd !== "unreadable" && now.getTime() >= consentEnd.getTime()) return 2;
  if (progress.kind === "stored-invalid") return 3;
  if (progress.kind === "never-tried") return 4;
  const age = todayIn(rules.timezone, now) - (storedDay(progress) ?? 0);
  const tooFarAway = Math.abs(age) > rules.maxAgeDays;
  if (progress.kind === "never-imported") return progress.triedOnOtherDay || tooFarAway ? 5 : 6;
  return tooFarAway ? 7 : 8;
}

const outcomeOf = (rule: number): Outcome =>
  rule === 8 ? "over" : [3, 4, 5, 7].includes(rule) ? "due" : "none";

// ---- Generators ----

/** A time that is in the years 1970 to 9999 in every zone of `ZONES`; often in 2026. */
const nowArb = fc
  .oneof(
    {
      weight: 3,
      arbitrary: fc.integer({ min: Date.UTC(2026, 0, 1), max: Date.UTC(2026, 11, 31) }),
    },
    {
      weight: 1,
      arbitrary: fc.integer({
        min: Date.UTC(1970, 0, 1, 12),
        max: Date.UTC(9999, 11, 31, 10) - 1,
      }),
    },
  )
  .map(at);

const maxAgeArb = fc.oneof(
  { weight: 8, arbitrary: fc.integer({ min: 1, max: 40 }) },
  { weight: 1, arbitrary: fc.constantFrom(1, 3650, MAX) },
);
const rulesArb: fc.Arbitrary<ImportRules> = fc.record({
  maxAgeDays: maxAgeArb,
  timezone: fc.constantFrom(...ZONES),
});

/** A real day of the years 0000 to 9999: mostly near today, often at a limit or one day past it. */
function dayArb(today: number, { maxAgeDays }: ImportRules): fc.Arbitrary<string> {
  const [first, last] = [numberOfDay(FIRST_DAY), numberOfDay(LAST_DAY)];
  const near = (days: number): number => Math.min(Math.max(today + days, first), last);
  return fc
    .oneof(
      { weight: 4, arbitrary: fc.integer({ min: -60, max: 60 }).map(near) },
      {
        weight: 4,
        arbitrary: fc
          .constantFrom(maxAgeDays, maxAgeDays + 1, -maxAgeDays, -maxAgeDays - 1)
          .map(near),
      },
      { weight: 1, arbitrary: fc.integer({ min: first, max: last }) },
      { weight: 1, arbitrary: fc.constantFrom(first, last) },
    )
    .map(dayOfNumber);
}

const progressArb = (today: number, rules: ImportRules): fc.Arbitrary<ImportProgress> =>
  fc.oneof(
    { weight: 4, arbitrary: dayArb(today, rules).map(imported) },
    {
      weight: 4,
      arbitrary: fc
        .tuple(dayArb(today, rules), fc.boolean())
        .map(([day, other]) => neverImported(day, other)),
    },
    { weight: 1, arbitrary: fc.constant(NEVER_TRIED) },
    { weight: 1, arbitrary: fc.constant(STORED_INVALID) },
  );

const endArb = (now: Date): fc.Arbitrary<AccountImport["consentEnd"]> =>
  fc.oneof(
    { weight: 1, arbitrary: fc.constantFrom(null, "unreadable" as const) },
    {
      weight: 5,
      arbitrary: fc.integer({ min: -5 * DAY, max: 60 * DAY }).map((ms) => later(now, ms)),
    },
    {
      weight: 1,
      arbitrary: fc.constantFrom(FIRST_MS, now.getTime(), now.getTime() + 1, LAST_MS).map(at),
    },
  );

/** Ids that look like a part of a key, and any other text that is not empty. */
const idArb = fc.oneof(
  fc.constantFrom("acc-001", "acc-002", "1:acc-001", "import-stopped:acc-001", ":", "2026-03-10"),
  fc.string({ minLength: 1 }),
);

type Input = {
  readonly accounts: readonly AccountImport[];
  readonly rules: ImportRules;
  readonly now: Date;
};

/** Up to six accounts with different ids, or exactly one. */
const inputArb = (size: "any" | "one" = "any"): fc.Arbitrary<Input> =>
  fc.tuple(nowArb, rulesArb).chain(([now, rules]) => {
    const accountArb: fc.Arbitrary<AccountImport> = fc.record({
      accountId: idArb,
      consentEnd: endArb(now),
      progress: progressArb(todayIn(rules.timezone, now), rules),
    });
    return fc.record({
      now: fc.constant(now),
      rules: fc.constant(rules),
      accounts: fc.uniqueArray(accountArb, {
        selector: ({ accountId }) => accountId,
        minLength: size === "one" ? 1 : 0,
        maxLength: size === "one" ? 1 : 6,
      }),
    });
  });

describe("§ Invariants, properties of importAlerts", () => {
  it("IA2 to IA7 each account gets the result of the first rule that applies, in the order of the input", () => {
    const met = tally("1", "2", "3", "4", "5", "6", "7", "8");
    fc.assert(
      fc.property(inputArb(), ({ accounts, rules, now }) => {
        const expected = accounts.map((one) => {
          const rule = ruleOf(one, rules, now);
          met.count(String(rule) as Parameters<typeof met.count>[0]);
          return [one.accountId, outcomeOf(rule)] as const;
        });
        expect(importAlerts(accounts, rules, now)).toStrictEqual(resultOf(...expected));
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("each account gives at most one entry, and its result does not depend on the other accounts", () => {
    const met = tally("due", "over", "nothing", "several accounts");
    fc.assert(
      fc.property(inputArb(), ({ accounts, rules, now }) => {
        const alone = accounts.map((one) => importAlerts([one], rules, now));
        for (const { due, over } of alone) {
          expect(due.length + over.length).toBeLessThanOrEqual(1);
          met.count(due.length > 0 ? "due" : over.length > 0 ? "over" : "nothing");
        }
        if (accounts.length > 1) met.count("several accounts");
        expect(importAlerts(accounts, rules, now)).toStrictEqual({
          due: alone.flatMap(({ due }) => due),
          over: alone.flatMap(({ over }) => over),
        });
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("a higher maxAgeDays never makes an alert due that was not due with a lower one", () => {
    const met = tally("due with both", "due with the lower one", "due with none");
    fc.assert(
      fc.property(inputArb("one"), maxAgeArb, ({ accounts, rules, now }, other) => {
        const dueWith = (maxAgeDays: number) =>
          importAlerts(accounts, { ...rules, maxAgeDays }, now).due;
        const lower = dueWith(Math.min(rules.maxAgeDays, other));
        const higher = dueWith(Math.max(rules.maxAgeDays, other));
        if (higher.length > 0) {
          met.count("due with both");
          expect(higher).toStrictEqual(lower);
        } else met.count(lower.length > 0 ? "due with the lower one" : "due with none");
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("an alert stays due as now moves forward, until the consent ends", () => {
    const met = tally("still due", "the consent has ended", "became due", "not due");
    const forwardArb = fc.oneof(
      fc.integer({ min: 0, max: 5 * DAY }),
      fc.integer({ min: 0, max: 400 * DAY }),
    );
    fc.assert(
      fc.property(inputArb("one"), forwardArb, ({ accounts, rules, now }, ms) => {
        const [one] = accounts;
        if (one === undefined) return;
        // The property is about stored days that are not after today.
        fc.pre((storedDay(one.progress) ?? -Infinity) <= todayIn(rules.timezone, now));
        const next = later(now, ms);
        fc.pre(next.getTime() < Date.UTC(9999, 11, 31, 10));
        const before = importAlerts(accounts, rules, now).due;
        const after = importAlerts(accounts, rules, next).due;
        if (one.consentEnd instanceof Date && next.getTime() >= one.consentEnd.getTime()) {
          expect(after).toStrictEqual([]);
          if (before.length > 0) met.count("the consent has ended");
        } else if (before.length > 0) {
          met.count("still due");
          expect(after).toStrictEqual(before);
        } else met.count(after.length > 0 ? "became due" : "not due");
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("a key is in over only for an account with the kind imported", () => {
    const met = tally("over", "imported but not over", "another kind");
    fc.assert(
      fc.property(inputArb(), ({ accounts, rules, now }) => {
        const { over } = importAlerts(accounts, rules, now);
        const works = accounts.filter(({ accountId }) => over.includes(stoppedKey(accountId)));
        expect(works).toHaveLength(over.length);
        for (const one of accounts) {
          const isOver = works.includes(one);
          if (isOver) expect(one.progress.kind).toBe("imported");
          met.count(
            isOver
              ? "over"
              : one.progress.kind === "imported"
                ? "imported but not over"
                : "another kind",
          );
        }
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("IA7 every alert has the one fixed text and the key of its account, whatever the ids and days are", () => {
    const met = tally("imported", "never-imported", "never-tried", "stored-invalid");
    fc.assert(
      fc.property(inputArb(), ({ accounts, rules, now }) => {
        for (const { key, text } of importAlerts(accounts, rules, now).due) {
          expect(text).toBe(STOPPED_TEXT);
          const one = accounts.find(({ accountId }) => stoppedKey(accountId) === key);
          expect(one, key).toBeDefined();
          if (one !== undefined) met.count(one.progress.kind);
        }
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("IA8 the message has the one line, and planning again with keysIfSent gives no message", () => {
    const met = tally("one account", "several accounts", "no message");
    fc.assert(
      fc.property(inputArb(), ({ accounts, rules, now }) => {
        const found = [importAlerts(accounts, rules, now)];
        const { message, keysIfSent } = planAlerts(found, []);
        const stopped = accounts
          .filter((one) => outcomeOf(ruleOf(one, rules, now)) === "due")
          .map(({ accountId }) => stoppedKey(accountId));
        met.count(
          stopped.length === 0
            ? "no message"
            : stopped.length === 1
              ? "one account"
              : "several accounts",
        );
        expect(message).toStrictEqual(stopped.length === 0 ? null : messageOf(STOPPED_TEXT));
        expect(new Set(keysIfSent)).toStrictEqual(new Set(stopped));
        expect(planAlerts(found, keysIfSent)).toStrictEqual({
          message: null,
          keysIfSent,
          keysIfNotSent: keysIfSent,
        });
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("the function is pure: the same input gives the same result, and no argument is changed", () => {
    const met = tally("due", "over", "nothing");
    fc.assert(
      fc.property(inputArb(), ({ accounts, rules, now }) => {
        const before = structuredClone({ accounts, rules, now });
        const result = importAlerts(deepFreeze(accounts), deepFreeze(rules), now);
        const saved = structuredClone(result);
        expect(importAlerts(accounts, rules, now)).toStrictEqual(saved);
        // A frozen Date can still be set to another time.
        expect({ accounts, rules, now }).toEqual(before);
        if (result.due.length > 0) met.count("due");
        if (result.over.length > 0) met.count("over");
        if (result.due.length + result.over.length === 0) met.count("nothing");
      }),
      RUNS,
    );
    met.expectEach();
  });
});
