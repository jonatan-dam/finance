// T095 check command: transferLines (src/check-command/SPEC.md § Output, Transfers; criteria CT5 and CT6). Every kind of
// result and every code of `error` has its expected text here. All values are synthetic.
import { beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { matches, pair, tr } from "../../tests/helpers/transfers.js";
import type { TransferCheck, TransferPair, TransferRecord } from "../reconcile/index.js";

/** The internal function, with the signature of the SPEC (§ Check command, "Internal"). */
type Output = {
  readonly transferLines: (check: TransferCheck, showTransfers: boolean) => readonly string[];
};
let output: Output;
beforeAll(async () => {
  // output.ts is not part of the public API, so there is no stub of it: it is found when the tests run.
  const file = new URL("./output.ts", import.meta.url).href;
  output = (await import(/* @vite-ignore */ file)) as Output;
});

/** The lines of a result; frozen, because the function is pure. */
const lines = (check: TransferCheck, showTransfers: boolean): readonly string[] =>
  output.transferLines(deepFreeze(check), showTransfers);
const matched = (
  pairs: readonly TransferPair[],
  ambiguous: readonly (readonly TransferRecord[])[] = [],
): TransferCheck => ({ kind: "matched", matches: matches(pairs, ambiguous) });

/** Money out of acc-003 on 2026-03-02 and into acc-004 on 2026-03-03. */
const pairOf = (amount: number, id = "x"): TransferPair =>
  pair(tr("acc-003", id, "2026-03-02", -amount), tr("acc-004", id, "2026-03-03", amount));
const PAIRS = [pairOf(50_000, "a"), pairOf(60_000, "b"), pairOf(70_000, "c")];

const GROUP_OF_3 = [
  tr("acc-001", "g1", "2026-03-10", 20_000),
  tr("acc-003", "g2", "2026-03-10", -20_000),
  tr("acc-004", "g3", "2026-03-10", 20_000),
];
const GROUP_OF_4 = [
  tr("acc-004", "h1", "2026-02-27", -12_000),
  tr("acc-001", "h2", "2026-02-28", 12_000),
  tr("acc-003", "h3", "2026-02-28", 12_000),
  tr("acc-004", "h4", "2026-03-01", -12_000),
];

type Failed = Extract<TransferCheck, { readonly kind: "error" }>;
const CODES: Readonly<Record<Failed["code"], true>> = { storage: true, "stored-invalid": true };
const codes = Object.keys(CODES) as Failed["code"][];

/** Each result with its one line. The numbers of pairs and groups differ, so that exchanging them is wrong. */
const RESULTS: readonly (readonly [string, TransferCheck])[] = [
  ["transfers: matched, pairs 0, ambiguous groups 0", matched([])],
  ["transfers: matched, pairs 3, ambiguous groups 0", matched(PAIRS)],
  ["transfers: matched, pairs 0, ambiguous groups 2", matched([], [GROUP_OF_3, GROUP_OF_4])],
  ["transfers: matched, pairs 2, ambiguous groups 1", matched(PAIRS.slice(1), [GROUP_OF_4])],
  [
    "transfers: matched, pairs 1, ambiguous groups 2",
    matched([pairOf(5)], [GROUP_OF_3, GROUP_OF_4]),
  ],
  ["transfers: not-configured", { kind: "not-configured" }],
  ...codes.map(
    (code) =>
      [
        `transfers: error, acc-003, ${code}`,
        { kind: "error", accountId: "acc-003", code },
      ] as const,
  ),
];

describe("CT5 the line of the transfers", () => {
  it.each(RESULTS)("%s: exactly this line without showTransfers", (line, check) => {
    expect(lines(check, false)).toEqual([line]);
  });

  it.each(RESULTS)("%s: the same line first with showTransfers", (line, check) => {
    expect(lines(check, true)[0]).toBe(line);
  });

  /** Without a pair and without a group. */
  const NOTHING_TO_SHOW = RESULTS.filter(
    ([, check]) =>
      check.kind !== "matched" || check.matches.pairs.length + check.matches.ambiguous.length === 0,
  );

  it.each(NOTHING_TO_SHOW)("%s: nothing follows with showTransfers", (line, check) => {
    expect(lines(check, true)).toEqual([line]);
  });
});

describe("CT6 the lines of the pairs and the groups", () => {
  it("two pairs, then two groups, each list in the order of the result, and the groups counted from 1", () => {
    // Neither list is in the order of its days, accounts or amounts, so sorting one again is wrong.
    const later = pair(
      tr("acc-005", "p1", "2026-03-20", -70_000),
      tr("acc-001", "p2", "2026-03-18", 70_000),
    );
    const earlier = pair(
      tr("acc-003", "p3", "2025-12-31", -5_050),
      tr("acc-004", "p4", "2026-01-02", 5_050),
    );
    expect(lines(matched([later, earlier], [GROUP_OF_3, GROUP_OF_4]), true)).toEqual([
      "transfers: matched, pairs 2, ambiguous groups 2",
      "transfer from acc-005 on 2026-03-20 to acc-001 on 2026-03-18, 700.00 kr",
      "transfer from acc-003 on 2025-12-31 to acc-004 on 2026-01-02, 50.50 kr",
      "ambiguous group 1: acc-001 on 2026-03-10, 200.00 kr",
      "ambiguous group 1: acc-003 on 2026-03-10, -200.00 kr",
      "ambiguous group 1: acc-004 on 2026-03-10, 200.00 kr",
      "ambiguous group 2: acc-004 on 2026-02-27, -120.00 kr",
      "ambiguous group 2: acc-001 on 2026-02-28, 120.00 kr",
      "ambiguous group 2: acc-003 on 2026-02-28, 120.00 kr",
      "ambiguous group 2: acc-004 on 2026-03-01, -120.00 kr",
    ]);
  });

  it.each([
    [5, "0.05"],
    [123_456, "1234.56"],
    [Number.MAX_SAFE_INTEGER, "90071992547409.91"],
  ])("a pair of %i øre is shown as %s, without a sign", (amount, text) => {
    expect(lines(matched([pairOf(amount)]), true)).toEqual([
      "transfers: matched, pairs 1, ambiguous groups 0",
      `transfer from acc-003 on 2026-03-02 to acc-004 on 2026-03-03, ${text} kr`,
    ]);
  });
});
