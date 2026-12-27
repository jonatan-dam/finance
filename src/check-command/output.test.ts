// T093 check command: accountLines and needsAttention (src/check-command/SPEC.md § Output, § Exit codes; criteria CK7,
// CK8 and CK10). Every kind, every reason of `unknown` and every code of `error` has its expected text and its exit
// code here. All values are synthetic.
import { beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze, gap } from "../../tests/helpers/reconcile.js";
import { ore } from "../core/index.js";
import type { AccountBalanceCheck, BalanceComparison, BalanceUnknown } from "../reconcile/index.js";

/** The two internal functions, with the signatures of the SPEC (§ Check command, "Internal"). */
type Output = {
  readonly accountLines: (check: AccountBalanceCheck, showAmounts: boolean) => readonly string[];
  readonly needsAttention: (check: AccountBalanceCheck) => boolean;
};
let output: Output;
beforeAll(async () => {
  // output.ts is not part of the public API, so there is no stub of it: it is found when the tests run.
  const file = new URL("./output.ts", import.meta.url).href;
  output = (await import(/* @vite-ignore */ file)) as Output;
});

type Result = AccountBalanceCheck["result"];
/** The result of one account; frozen, because both functions are pure. */
const checkOf = (result: Result): AccountBalanceCheck =>
  deepFreeze({ accountId: "acc-003", result });
const lines = (result: Result, showAmounts: boolean): readonly string[] =>
  output.accountLines(checkOf(result), showAmounts);

/** The three counts differ, so that a line with two of them exchanged is wrong. */
const comparison = (over: Partial<BalanceComparison> = {}): BalanceComparison => ({
  kind: "mismatch",
  from: mar(1),
  to: mar(9),
  compared: 7,
  newerNotCompared: 4,
  difference: ore(-15_000),
  gaps: [gap(1, 2, -12_000), gap(6, 9, -3_000, false)],
  ...over,
});

const REASONS: Readonly<Record<BalanceUnknown["reason"], true>> = {
  "not-configured": true,
  "balance-includes-pending": true,
  "too-few-balances": true,
};
type Code = Extract<Result, { readonly kind: "error" }>["code"];
const CODES: Readonly<Record<Code, true>> = {
  storage: true,
  "stored-invalid": true,
  "amount-out-of-range": true,
};
const reasons = Object.keys(REASONS) as BalanceUnknown["reason"][];
const codes = Object.keys(CODES) as Code[];
const KINDS = ["equal", "mismatch", "unconfirmed"] as const;

describe("CK7 accountLines without amounts", () => {
  it.each(KINDS)("%s: the kind and the three counts, in one line", (kind) => {
    expect(lines(comparison({ kind }), false)).toEqual([
      `acc-003: ${kind}, compared 7, newer not compared 4, gaps 2`,
    ]);
  });

  it.each([
    [0, []],
    [1, [gap(1, 2, -12_000)]],
    [2, [gap(1, 2, -12_000), gap(6, 9, -3_000, false)]],
  ] as const)("%i gaps: the number, and no line of a gap", (count, gaps) => {
    expect(lines(comparison({ gaps }), false)).toEqual([
      `acc-003: mismatch, compared 7, newer not compared 4, gaps ${String(count)}`,
    ]);
  });

  it.each(reasons)("unknown with %s", (reason) => {
    expect(lines({ kind: "unknown", reason }, false)).toEqual([`acc-003: unknown, ${reason}`]);
  });

  it.each(codes)("error with %s", (code) => {
    expect(lines({ kind: "error", code }, false)).toEqual([`acc-003: error, ${code}`]);
  });
});

/** Differences in øre and how they are shown in kroner. */
const AMOUNTS = [
  [0, "0.00"],
  [5, "0.05"],
  [-5, "-0.05"],
  [123_456, "1234.56"],
  [-12_000, "-120.00"],
  [Number.MAX_SAFE_INTEGER, "90071992547409.91"],
  [-Number.MAX_SAFE_INTEGER, "-90071992547409.91"],
] as const;

describe("CK8 accountLines with amounts", () => {
  it.each(KINDS)("%s: the days and the difference follow, then one line for each gap", (kind) => {
    expect(lines(comparison({ kind }), true)).toEqual([
      `acc-003: ${kind}, compared 7, newer not compared 4, gaps 2, from 2026-03-01 to 2026-03-09, difference -150.00 kr`,
      "acc-003: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, confirmed",
      "acc-003: gap from 2026-03-06 to 2026-03-09, difference -30.00 kr, not confirmed",
    ]);
  });

  it("without gaps there is only the line of the account", () => {
    expect(lines(comparison({ kind: "equal", gaps: [], difference: ore(0) }), true)).toEqual([
      "acc-003: equal, compared 7, newer not compared 4, gaps 0, from 2026-03-01 to 2026-03-09, difference 0.00 kr",
    ]);
  });

  it.each(AMOUNTS)("a difference of %i øre is shown as %s", (difference, text) => {
    const [account] = lines(comparison({ difference: ore(difference) }), true);
    expect(account).toBe(
      `acc-003: mismatch, compared 7, newer not compared 4, gaps 2, from 2026-03-01 to 2026-03-09, difference ${text} kr`,
    );
    const [, first] = lines(comparison({ gaps: [gap(3, 5, difference)] }), true);
    expect(first).toBe(
      `acc-003: gap from 2026-03-03 to 2026-03-05, difference ${text} kr, confirmed`,
    );
  });

  it.each(reasons)("unknown with %s has the same line as without amounts", (reason) => {
    expect(lines({ kind: "unknown", reason }, true)).toEqual([`acc-003: unknown, ${reason}`]);
  });

  it.each(codes)("error with %s has the same line as without amounts", (code) => {
    expect(lines({ kind: "error", code }, true)).toEqual([`acc-003: error, ${code}`]);
  });
});

describe("CK10 needsAttention", () => {
  it.each([
    ["equal", false],
    ["mismatch", true],
    ["unconfirmed", false],
  ] as const)("%s: %s, whatever the gaps and the counts", (kind, attention) => {
    expect(output.needsAttention(checkOf(comparison({ kind })))).toBe(attention);
    const bare = comparison({ kind, gaps: [], newerNotCompared: 0, difference: ore(0) });
    expect(output.needsAttention(checkOf(bare))).toBe(attention);
  });

  it.each(reasons)("unknown with %s: false", (reason) => {
    expect(output.needsAttention(checkOf({ kind: "unknown", reason }))).toBe(false);
  });

  it.each(codes)("error with %s: true", (code) => {
    expect(output.needsAttention(checkOf({ kind: "error", code }))).toBe(true);
  });
});
