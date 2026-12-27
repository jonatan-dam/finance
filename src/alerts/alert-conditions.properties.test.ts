// T098 alerts: property tests for consentAlerts, balanceAlerts and planAlerts (src/alerts/SPEC.md § Invariants, the
// list "Alert conditions"). Each property counts what it met, and requires every kind at least once. All data is
// synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALERT,
  alertOf,
  at,
  CODES,
  type ConsentRules,
  compared,
  consent,
  FIRST_MS,
  failed,
  gap,
  keysOf,
  LAST_MS,
  later,
  REASONS,
  SUBJECT,
  TEXT,
  tally,
  unknown,
} from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addDays, byCodeUnits } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js"; // also the fixed fast-check seed
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/reconcile.js";
import type { AccountBalanceCheck } from "../reconcile/index.js";
import type { Alert, AlertConditions, ConsentEnd } from "./index.js";
import { balanceAlerts, consentAlerts, planAlerts } from "./index.js";

const RUNS = { numRuns: 1_000 };
const DAY = 86_400_000;

// ---- Generators ----

const zoneArb = fc.constantFrom(
  "Europe/Oslo",
  "UTC",
  "America/New_York",
  "Asia/Kolkata",
  "Pacific/Kiritimati",
  "Pacific/Pago_Pago",
);
const warnDaysArb = fc.array(
  fc.oneof(
    { weight: 9, arbitrary: fc.integer({ min: 1, max: 40 }) },
    { weight: 1, arbitrary: fc.constantFrom(1, MAX) },
  ),
  { minLength: 1, maxLength: 5 },
);
const rulesArb: fc.Arbitrary<ConsentRules> = fc.record({
  warnDays: warnDaysArb,
  timezone: zoneArb,
});

/** A time that is in the years 1970 to 9999 in every zone of `zoneArb`; often in 2026. */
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

/** Any valid Date; mostly from two days before `now` to 45 days after it. */
const endArb = (now: Date): fc.Arbitrary<Date> =>
  fc.oneof(
    {
      weight: 6,
      arbitrary: fc.integer({ min: -2 * DAY, max: 45 * DAY }).map((ms) => later(now, ms)),
    },
    { weight: 1, arbitrary: fc.integer({ min: FIRST_MS, max: LAST_MS }).map(at) },
    { weight: 1, arbitrary: fc.constantFrom(FIRST_MS, now.getTime(), LAST_MS).map(at) },
  );

/** Ids that look like a part of a key, and any other text that is not empty. */
const idArb = fc.oneof(
  fc.constantFrom("c1", "c2", "1:c1", "14:c1", "4:c1", "consent-ended:c1", ":", "2026-03-03:c1"),
  fc.string({ minLength: 1 }),
);
const consentArb = (now: Date): fc.Arbitrary<ConsentEnd> =>
  fc.record({ id: idArb, validUntil: endArb(now) });
const bankArb = (now: Date) => fc.option(consentArb(now), { freq: 6 });

const consentInputArb = nowArb.chain((now) =>
  fc.record({
    now: fc.constant(now),
    rules: rulesArb,
    consents: fc.array(bankArb(now), { maxLength: 5 }),
  }),
);

const amountArb = fc.oneof(fc.constantFrom(-MAX, -1, 1, MAX), fc.integer({ min: 1, max: 900_000 }));
const newerArb = fc.constantFrom(0, 1, 40);
/** Between one and four confirmed gaps that follow each other, and sometimes one that is not confirmed. */
const gapsArb = fc
  .record({
    first: fc.integer({ min: 0, max: 300 }),
    differences: fc.array(amountArb, { minLength: 1, maxLength: 4 }),
    open: fc.boolean(),
  })
  .map(({ first, differences, open }) => {
    const all = open ? [...differences, 5_000] : differences;
    return all.map((difference, i) =>
      gap(
        addDays("2026-01-01", first + i),
        addDays("2026-01-01", first + i + 1),
        i < differences.length,
        difference,
      ),
    );
  });
const checkArb: fc.Arbitrary<AccountBalanceCheck> = fc.oneof(
  fc.tuple(idArb, newerArb).map(([id, newer]) => compared(id, "equal", [], newer)),
  fc
    .tuple(idArb, gapsArb, newerArb)
    .map(([id, gaps, newer]) => compared(id, "mismatch", gaps, newer)),
  fc
    .tuple(idArb, amountArb, newerArb)
    .map(([id, difference, newer]) =>
      compared(id, "unconfirmed", [gap("2026-03-08", "2026-03-09", false, difference)], newer),
    ),
  fc.tuple(idArb, fc.constantFrom(...REASONS)).map(([id, reason]) => unknown(id, reason)),
  fc.tuple(idArb, fc.constantFrom(...CODES)).map(([id, code]) => failed(id, code)),
);
const checksArb = fc.uniqueArray(checkArb, {
  selector: ({ accountId }) => accountId,
  maxLength: 5,
});

/** Alerts of every kind, two of most, so that texts repeat and keys were often sent before. */
const POOL: readonly Alert[] = [
  ALERT.ending(14, "c1"),
  ALERT.ending(3, "c1"),
  ALERT.ending(3, "c2"),
  ALERT.ended("c1"),
  ALERT.ended("c2"),
  ALERT.gap("2026-03-03", "acc-001"),
  ALERT.gap("2026-03-06", "acc-001"),
  ALERT.failed("acc-B"),
  ALERT.failed("acc-a"),
];
const someAlerts = fc.array(fc.constantFrom(...POOL), { maxLength: 5 });
const someKeys = someAlerts.map(keysOf);
const foundArb: fc.Arbitrary<AlertConditions[]> = fc.array(
  fc.record({ due: someAlerts, over: someKeys }),
  { maxLength: 3 },
);
const sentArb = fc
  .tuple(
    someKeys,
    fc.array(fc.constantFrom("other:x", "", "Other:y", "\u{1F600}", "\uFF5E"), { maxLength: 3 }),
  )
  .chain(([keys, others]) => {
    const all = [...keys, ...others];
    return fc.shuffledSubarray(all, { minLength: all.length });
  });
const planInputArb = fc.record({ found: foundArb, sentKeys: sentArb });

const dueKeysOf = (found: readonly AlertConditions[]): string[] =>
  found.flatMap(({ due }) => keysOf(due));

// ---- Calendar days, as a reference ----

const formats = new Map<string, Intl.DateTimeFormat>();

/** The year of `date` in the time zone, and its calendar day as a number of days. For years of our era only. */
function localDay(date: Date, timezone: string): { year: number; day: number } {
  let format = formats.get(timezone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      calendar: "gregory",
      numberingSystem: "latn",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
    formats.set(timezone, format);
  }
  const parts = format.formatToParts(date);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const year = part("year");
  return { year, day: Date.UTC(year, part("month") - 1, part("day")) / DAY };
}

describe("§ Invariants, properties of consentAlerts", () => {
  it("AL2, AL3 at most one alert is due for a consent, and it is the one of the first rule that applies", () => {
    const met = tally("ended", "after the year 9999", "too early", "last day", "of several", "any");
    const oneArb = nowArb.chain((now) =>
      fc.record({ now: fc.constant(now), rules: rulesArb, one: consentArb(now) }),
    );
    fc.assert(
      fc.property(oneArb, ({ now, rules, one }) => {
        const result = consentAlerts([one], rules, now);
        expect(result.over).toEqual([]);
        if (now >= one.validUntil) {
          met.count("ended");
          expect(result.due).toStrictEqual([ALERT.ended(one.id)]);
          return;
        }
        const end = localDay(one.validUntil, rules.timezone);
        if (end.year > 9999) {
          met.count("after the year 9999");
          expect(result.due).toEqual([]);
          return;
        }
        const left = end.day - localDay(now, rules.timezone).day;
        const reached = rules.warnDays.filter((n) => n >= left);
        if (reached.length === 0) {
          met.count("too early");
          expect(result.due).toEqual([]);
          return;
        }
        met.count("any");
        if (left === 0) met.count("last day");
        if (new Set(reached).size > 1) met.count("of several");
        expect(result.due).toStrictEqual([ALERT.ending(Math.min(...reached), one.id)]);
      }),
      { numRuns: 3_000 },
    );
    met.expectEach();
  }, 20_000);

  it("whatever the end of one consent is, the alerts of the others stay the same, in the order of the input", () => {
    const met = tally("null", "an alert", "no alert", "several alerts");
    fc.assert(
      fc.property(consentInputArb, ({ now, rules, consents }) => {
        const apart = consents.map((one) => consentAlerts([one], rules, now).due);
        const together = consentAlerts(consents, rules, now);
        expect(together).toStrictEqual({ due: apart.flat(), over: [] });
        for (const [i, one] of consents.entries())
          met.count(one === null ? "null" : apart[i]?.length === 0 ? "no alert" : "an alert");
        if (together.due.length > 1) met.count("several alerts");
      }),
      RUNS,
    );
    met.expectEach();
  }, 20_000);

  it("as now moves forward, the warning days get ever lower, then the consent has ended, and none comes back", () => {
    const met = tally("no alert first", "a lower warning day", "ended after a warning day");
    const forwardArb = nowArb.chain((end) =>
      fc.record({
        end: fc.constant(end),
        rules: rulesArb,
        // Each is a run, so long before or after the end; below it is kept within the times that `now` can have.
        moves: fc.array(fc.integer({ min: -45 * DAY, max: 2 * DAY }), {
          minLength: 2,
          maxLength: 12,
        }),
      }),
    );
    const FIRST_NOW = Date.UTC(1970, 0, 1, 12);
    const LAST_NOW = Date.UTC(9999, 11, 31, 10) - 1;
    fc.assert(
      fc.property(forwardArb, ({ end, rules, moves }) => {
        const nows = moves
          .map((ms) => Math.min(Math.max(end.getTime() + ms, FIRST_NOW), LAST_NOW))
          .sort((a, b) => a - b);
        // The rank of what is due: none, then the warning day, then 0 for the end.
        const ranks = nows.map((ms) => {
          const [alert] = consentAlerts([consent("c1", end)], rules, at(ms)).due;
          if (alert === undefined) return Infinity;
          if (alert.key === ALERT.ended("c1").key) return 0;
          return Number(/^consent-ending:([0-9]+):c1$/.exec(alert.key)?.[1]);
        });
        expect(ranks).toEqual([...ranks].sort((a, b) => (a === b ? 0 : b - a)));
        const seen = [...new Set(ranks)];
        if (seen[0] === Infinity && seen.length > 1) met.count("no alert first");
        if (seen.filter((n) => n > 0 && n < Infinity).length > 1) met.count("a lower warning day");
        if (seen.length > 1 && seen.at(-1) === 0 && seen.at(-2) !== Infinity)
          met.count("ended after a warning day");
      }),
      { numRuns: 500 },
    );
    met.expectEach();
  }, 20_000);
});

describe("§ Invariants, keys and texts", () => {
  type Condition =
    | { readonly kind: "ending"; readonly n: number; readonly id: string }
    | { readonly kind: "ended"; readonly id: string }
    | { readonly kind: "gap"; readonly to: string; readonly id: string }
    | { readonly kind: "failed"; readonly id: string };

  const conditionArb: fc.Arbitrary<Condition> = fc.oneof(
    fc.record({
      kind: fc.constant("ending" as const),
      n: fc.constantFrom(1, 4, 14, 141, MAX),
      id: idArb,
    }),
    fc.record({ kind: fc.constant("ended" as const), id: idArb }),
    fc.record({
      kind: fc.constant("gap" as const),
      to: fc.constantFrom("2026-03-03", "2026-03-04"),
      id: idArb,
    }),
    fc.record({ kind: fc.constant("failed" as const), id: idArb }),
  );

  /** The alert that the module gives for a condition; `other` changes what is not a part of the condition. */
  function alertFor(c: Condition, other: boolean): Alert | undefined {
    const end = at(other ? "2027-06-10T12:00:00.000Z" : "2026-03-10T12:00:00.000Z");
    const oslo = { timezone: "Europe/Oslo" };
    switch (c.kind) {
      case "ending":
        return consentAlerts([consent(c.id, end)], { ...oslo, warnDays: [c.n] }, later(end, -1))
          .due[0];
      case "ended":
        return consentAlerts([consent(c.id, end)], { ...oslo, warnDays: [other ? 9 : 3] }, end)
          .due[0];
      case "gap": {
        const one = gap(other ? "2026-02-01" : "2026-03-02", c.to, true, other ? -MAX : 1);
        return balanceAlerts([compared(c.id, "mismatch", [one])]).due[0];
      }
      case "failed":
        return balanceAlerts([failed(c.id, other ? "storage" : "stored-invalid")]).due[0];
    }
  }

  it("two different conditions never have the same key, and the same one always has the same key and text", () => {
    const met = tally("ending", "ended", "gap", "failed", "the same condition", "the same id");
    const pairArb = fc.oneof(
      fc.tuple(conditionArb, conditionArb),
      conditionArb.map((c): [Condition, Condition] => [c, c]),
    );
    fc.assert(
      fc.property(pairArb, ([a, b]) => {
        const [one, two] = [alertFor(a, false), alertFor(b, true)];
        expect(one).toBeDefined();
        expect(two).toBeDefined();
        if (JSON.stringify(a) === JSON.stringify(b)) {
          met.count("the same condition");
          expect(two).toStrictEqual(one);
        } else {
          if (a.id === b.id) met.count("the same id");
          expect(two?.key).not.toBe(one?.key);
        }
        met.count(a.kind);
      }),
      RUNS,
    );
    met.expectEach();
  }, 20_000);

  it("AL8 every line of every message is one of the fixed texts, whatever the input holds", () => {
    const met = tally("ending", "ended", "gap", "failed", "no message");
    const inputArb = fc.record({ consents: consentInputArb, checks: checksArb });
    fc.assert(
      fc.property(inputArb, ({ consents: { consents, rules, now }, checks }) => {
        const found = [consentAlerts(consents, rules, now), balanceAlerts(checks)];
        const { message } = planAlerts(found, []);
        if (message === null) {
          met.count("no message");
          return;
        }
        expect(Object.keys(message).sort()).toEqual(["lines", "subject"]);
        expect(message.subject).toBe(SUBJECT);
        expect(message.lines.length).toBeGreaterThan(0);
        const ending = rules.warnDays.map(TEXT.ending);
        for (const line of message.lines) {
          expect([...ending, TEXT.ended, TEXT.gap, TEXT.failed]).toContain(line);
          if (ending.includes(line)) met.count("ending");
          if (line === TEXT.ended) met.count("ended");
          if (line === TEXT.gap) met.count("gap");
          if (line === TEXT.failed) met.count("failed");
        }
      }),
      RUNS,
    );
    met.expectEach();
  }, 20_000);
});

describe("§ Invariants, properties of planAlerts", () => {
  it("again with keysIfSent as sentKeys: no message, and the same keys", () => {
    const met = tally("a message", "no message", "a key is over");
    fc.assert(
      fc.property(planInputArb, ({ found, sentKeys }) => {
        const { message, keysIfSent } = planAlerts(found, sentKeys);
        expect(planAlerts(found, keysIfSent)).toStrictEqual({
          message: null,
          keysIfSent,
          keysIfNotSent: keysIfSent,
        });
        met.count(message === null ? "no message" : "a message");
        if (sentKeys.some((key) => !keysIfSent.includes(key))) met.count("a key is over");
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("again with keysIfNotSent as sentKeys: the same message", () => {
    const met = tally("a message", "no message", "a key is over");
    fc.assert(
      fc.property(planInputArb, ({ found, sentKeys }) => {
        const plan = planAlerts(found, sentKeys);
        expect(planAlerts(found, plan.keysIfNotSent)).toStrictEqual(plan);
        met.count(plan.message === null ? "no message" : "a message");
        if (sentKeys.some((key) => !plan.keysIfNotSent.includes(key))) met.count("a key is over");
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("keysIfNotSent holds only sentKeys, keysIfSent holds all of it, and both are ascending without repeats", () => {
    const met = tally("a new key", "a repeated key", "two keys");
    fc.assert(
      fc.property(planInputArb, ({ found, sentKeys }) => {
        const { keysIfSent, keysIfNotSent } = planAlerts(found, sentKeys);
        expect(keysIfNotSent.filter((key) => !sentKeys.includes(key))).toEqual([]);
        expect(keysIfNotSent.filter((key) => !keysIfSent.includes(key))).toEqual([]);
        for (const keys of [keysIfSent, keysIfNotSent])
          expect(keys).toEqual([...new Set(keys)].sort(byCodeUnits));
        if (keysIfSent.length > keysIfNotSent.length) met.count("a new key");
        if (new Set(sentKeys).size < sentKeys.length) met.count("a repeated key");
        if (keysIfNotSent.length > 1) met.count("two keys");
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("no message is lost: every due alert is in keysIfNotSent, or its text is in the message", () => {
    const met = tally("sent before", "in the message", "sent before and over in the same run");
    fc.assert(
      fc.property(planInputArb, ({ found, sentKeys }) => {
        const { message, keysIfSent, keysIfNotSent } = planAlerts(found, sentKeys);
        const over = found.flatMap((one) => one.over);
        for (const key of dueKeysOf(found)) {
          expect(keysIfSent).toContain(key);
          if (keysIfNotSent.includes(key)) {
            met.count("sent before");
            if (over.includes(key)) met.count("sent before and over in the same run");
          } else {
            met.count("in the message");
            expect(message?.lines).toContain(alertOf(key).text);
          }
        }
      }),
      RUNS,
    );
    met.expectEach();
  });
});

describe("§ Invariants, the functions are pure", () => {
  it("consentAlerts: the same input gives the same result, and no argument is changed", () => {
    const met = tally("an alert");
    fc.assert(
      fc.property(consentInputArb, (input) => {
        const before = structuredClone(input);
        const { consents, rules, now } = deepFreeze(input);
        const result = consentAlerts(consents, rules, now);
        expect(consentAlerts(consents, rules, now)).toStrictEqual(result);
        // A frozen Date can still be set to another time.
        expect(input).toEqual(before);
        if (result.due.length > 0) met.count("an alert");
      }),
      RUNS,
    );
    met.expectEach();
  }, 20_000);

  it("balanceAlerts: the same input gives the same result, and no argument is changed", () => {
    const met = tally("an alert", "over");
    fc.assert(
      fc.property(checksArb, (checks) => {
        const before = structuredClone(checks);
        const result = balanceAlerts(deepFreeze(checks));
        expect(balanceAlerts(checks)).toStrictEqual(result);
        expect(checks).toStrictEqual(before);
        if (result.due.length > 0) met.count("an alert");
        if (result.over.length > 0) met.count("over");
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("planAlerts: the same input gives the same result, and no argument is changed", () => {
    const met = tally("a message", "no message");
    fc.assert(
      fc.property(planInputArb, (input) => {
        const before = structuredClone(input);
        const { found, sentKeys } = deepFreeze(input);
        const result = planAlerts(found, sentKeys);
        expect(planAlerts(found, sentKeys)).toStrictEqual(result);
        expect(input).toEqual(before);
        met.count(result.message === null ? "no message" : "a message");
      }),
      RUNS,
    );
    met.expectEach();
  });
});
