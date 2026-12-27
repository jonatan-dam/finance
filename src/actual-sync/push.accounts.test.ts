// T048 Actual push: which accounts are pushed, and the balance read back (src/actual-sync/SPEC.md
// § Push, § Balances; acceptance criteria P1 and P12). Example values are synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { entry, m } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers (fixed fast-check seed)
import { MAX } from "../../tests/helpers/money.js";
import type { ActualAccount, ActualEntry, PushAccountConfig } from "./index.js";
import { actualBalance, resolvePushTargets } from "./index.js";

/** A configured account mapped to an account in Actual. */
function mapped(id: string, actualId: string, startDate = "2026-03-01"): PushAccountConfig {
  return { id, actual: { account_id: actualId, start_date: startDate } };
}
const open = (actualAccountId: string): ActualAccount => ({ actualAccountId, closed: false });
const closed = (actualAccountId: string): ActualAccount => ({ actualAccountId, closed: true });

describe("P1 resolvePushTargets", () => {
  it("gives a target for an account mapped to an open Actual account, with its own start date", () => {
    const accounts = [
      mapped("acc-001", "act-001", "2026-03-01"),
      mapped("acc-002", "act-002", "2025-12-31"),
    ];
    expect(resolvePushTargets(accounts, [open("act-002"), open("act-001")])).toStrictEqual({
      targets: [
        { accountId: "acc-001", actualAccountId: "act-001", startDate: "2026-03-01" },
        { accountId: "acc-002", actualAccountId: "act-002", startDate: "2025-12-31" },
      ],
      issues: [],
    });
  });

  it("gives unmapped for an account without `actual`", () => {
    expect(resolvePushTargets([{ id: "acc-001" }], [open("act-001")])).toStrictEqual({
      targets: [],
      issues: [{ accountId: "acc-001", reason: "unmapped" }],
    });
  });

  it("gives not-found when the Actual account does not exist, also when Actual has no accounts", () => {
    const expected = { targets: [], issues: [{ accountId: "acc-001", reason: "not-found" }] };
    const accounts = [mapped("acc-001", "act-001")];
    expect(resolvePushTargets(accounts, [open("act-002")])).toStrictEqual(expected);
    expect(resolvePushTargets(accounts, [])).toStrictEqual(expected);
  });

  it("matches on the Actual account id, not on the app's own account id", () => {
    expect(resolvePushTargets([mapped("acc-001", "act-001")], [open("acc-001")]).issues).toEqual([
      { accountId: "acc-001", reason: "not-found" },
    ]);
  });

  it("gives closed when the Actual account is closed", () => {
    expect(resolvePushTargets([mapped("acc-001", "act-001")], [closed("act-001")])).toStrictEqual({
      targets: [],
      issues: [{ accountId: "acc-001", reason: "closed" }],
    });
  });

  it("gives empty lists when no account is configured", () => {
    expect(resolvePushTargets([], [open("act-001")])).toStrictEqual({ targets: [], issues: [] });
  });

  it("keeps the input order, not the id order, and an issue does not affect the other accounts", () => {
    const accounts = [
      mapped("acc-009", "act-009"),
      { id: "acc-008" },
      mapped("acc-003", "act-003"),
      mapped("acc-007", "act-007"),
      mapped("acc-001", "act-001"),
      mapped("acc-002", "act-002"),
    ];
    const actual = [open("act-001"), open("act-003"), closed("act-007"), open("act-009")];
    const { targets, issues } = resolvePushTargets(accounts, actual);
    expect(targets.map((t) => t.accountId)).toEqual(["acc-009", "acc-003", "acc-001"]);
    expect(issues).toEqual([
      { accountId: "acc-008", reason: "unmapped" },
      { accountId: "acc-007", reason: "closed" },
      { accountId: "acc-002", reason: "not-found" },
    ]);
  });

  it("property: each account appears exactly once, as a target or an issue, each list in input order", () => {
    const actualId = fc.constantFrom("act-1", "act-2", "act-3", "act-4");
    const accountsArb = fc.uniqueArray(
      fc
        .record({ n: fc.integer({ min: 1, max: 20 }), to: fc.option(actualId, { nil: null }) })
        .map(({ n, to }) =>
          to === null ? { id: `acc-${String(n)}` } : mapped(`acc-${String(n)}`, to),
        ),
      { maxLength: 8, selector: (a) => a.id },
    );
    const actualArb = fc.uniqueArray(
      fc.record({ actualAccountId: actualId, closed: fc.boolean() }),
      { maxLength: 4, selector: (a) => a.actualAccountId },
    );
    fc.assert(
      fc.property(accountsArb, actualArb, (accounts, actual) => {
        const { targets, issues } = resolvePushTargets(accounts, actual);
        const openIds = new Set<string>(
          actual.filter((a) => !a.closed).map((a) => a.actualAccountId),
        );
        const isTarget = (a: PushAccountConfig) => openIds.has(a.actual?.account_id ?? "");
        const ids = (xs: readonly PushAccountConfig[]) => xs.map((a) => a.id);
        expect(targets.map((t) => t.accountId)).toEqual(ids(accounts.filter(isTarget)));
        expect(issues.map((i) => i.accountId)).toEqual(ids(accounts.filter((a) => !isTarget(a))));
      }),
    );
  });
});

describe("P12 actualBalance", () => {
  it("gives zero for both when there are no entries", () => {
    expect(actualBalance([])).toStrictEqual({ cleared: 0, uncleared: 0 });
  });

  it("counts a cleared entry as cleared and any other as uncleared", () => {
    const entries = [
      entry({ actualId: "e1", amount: m(-12000), cleared: true }),
      entry({ actualId: "e2", amount: m(-5000), cleared: false }),
    ];
    expect(actualBalance(entries)).toStrictEqual({ cleared: -12000, uncleared: -5000 });
  });

  it("counts a reconciled entry as cleared, also when its cleared flag is false", () => {
    const entries = [
      entry({ actualId: "e1", amount: m(-12000), cleared: false, reconciled: true }),
      entry({ actualId: "e2", amount: m(-3000), cleared: true, reconciled: true }),
    ];
    expect(actualBalance(entries)).toStrictEqual({ cleared: -15000, uncleared: 0 });
  });

  it("counts a split entry and a transfer once, like any other entry", () => {
    const entries = [
      entry({ actualId: "e1", amount: m(-12000), cleared: true, split: true }),
      entry({ actualId: "e2", amount: m(-700), split: true }),
      entry({ actualId: "e3", amount: m(-40), cleared: true, transfer: true }),
      entry({ actualId: "e4", amount: m(-5), transfer: true }),
    ];
    expect(actualBalance(entries)).toStrictEqual({ cleared: -12040, uncleared: -705 });
  });

  it("counts entries that are not the app's own, and entries with the same imported id", () => {
    const entries = [
      entry({ actualId: "start-1", importedId: null, amount: m(1000000), cleared: true }),
      entry({ actualId: "e1", amount: m(-12000), cleared: true }),
      entry({ actualId: "e2", amount: m(-12000), cleared: true }),
    ];
    expect(actualBalance(entries)).toStrictEqual({ cleared: 976000, uncleared: 0 });
  });

  it("throws RangeError when the cleared or the uncleared sum leaves the safe range, like core `sum`", () => {
    for (const cleared of [true, false]) {
      const entries = [
        entry({ actualId: "e1", amount: m(MAX), cleared }),
        entry({ actualId: "e2", amount: m(1), cleared }),
      ];
      expect(() => actualBalance(entries), `cleared ${String(cleared)}`).toThrow(RangeError);
    }
  });

  it("adds cleared and uncleared apart: each may reach the limit of the safe range", () => {
    const entries = [
      entry({ actualId: "e1", amount: m(MAX), cleared: true }),
      entry({ actualId: "e2", amount: m(MAX), cleared: false }),
    ];
    expect(actualBalance(entries)).toStrictEqual({ cleared: MAX, uncleared: MAX });
  });

  it("property: both sums are integers, together the sum of all entries, whatever the order", () => {
    const entriesArb: fc.Arbitrary<ActualEntry[]> = fc
      .array(
        fc.record({
          amount: fc.integer({ min: -10_000_000, max: 10_000_000 }).map(m),
          cleared: fc.boolean(),
          reconciled: fc.boolean(),
          split: fc.boolean(),
        }),
        { maxLength: 12 },
      )
      .map((xs) => xs.map((x, i) => entry({ actualId: `e${String(i)}`, ...x })));
    fc.assert(
      fc.property(entriesArb, (entries) => {
        const balance = actualBalance(entries);
        const total = entries.reduce((acc, e) => acc + e.amount, 0);
        expect(Number.isSafeInteger(balance.cleared)).toBe(true);
        expect(Number.isSafeInteger(balance.uncleared)).toBe(true);
        expect(balance.cleared + balance.uncleared).toBe(total);
        expect(actualBalance([...entries].reverse())).toStrictEqual(balance);
      }),
    );
  });
});
