// T080 import command: accountLine and needsAttention (src/import-command/SPEC.md § Output, § Exit codes; criterion
// IC10, and IC9 for the forms). Every SkipReason, every kind of FetchOutcome and every kind of both parts of `retried`
// and `imported` has its expected text and code here.
import { beforeAll, describe, expect, it } from "vitest";
import type { AccountOutcome, FetchOutcome, ImportOutcome, SkipReason } from "../ingest/index.js";

/** The two internal functions, with the signatures of the SPEC (§ Import command, "Internal (T080)"). */
type Output = {
  readonly accountLine: (outcome: AccountOutcome, bankProblem: boolean) => string;
  readonly needsAttention: (outcome: AccountOutcome) => boolean;
};
let output: Output;
beforeAll(async () => {
  // output.ts is not part of the public API, so there is no stub of it: it is found when the tests run.
  const file = new URL("./output.ts", import.meta.url).href;
  output = (await import(/* @vite-ignore */ file)) as Output;
});

const NOTHING: ImportOutcome = { transactions: { kind: "none" }, balance: { kind: "none" } };
const outcome = (over: Partial<AccountOutcome>): AccountOutcome => ({
  accountId: "acc-003",
  retried: null,
  fetch: { kind: "skipped", reason: "not-due" },
  imported: null,
  ...over,
});

/** Every reason, with whether it gives exit code 2. */
const REASONS: Readonly<Record<SkipReason, boolean>> = {
  "not-due": false,
  "daily-limit": false,
  paused: false,
  busy: false,
  stopped: true,
  "not-linked": true,
  "no-consent": true,
  "consent-expired": true,
  clock: true,
};
const reasons = Object.entries(REASONS) as [SkipReason, boolean][];

const attempted = (transactions: string, balances: string): FetchOutcome => ({
  kind: "attempted",
  transactions,
  balances,
});
/** The other kinds of FetchOutcome: the outcome, its text, and whether it gives exit code 2. */
const FETCHES: readonly (readonly [FetchOutcome, string, boolean])[] = [
  [attempted("ok", "ok"), "fetched, transactions ok, balance ok", false],
  [attempted("network", "ok"), "fetched, transactions network, balance ok", true],
  [attempted("ok", "server-error"), "fetched, transactions ok, balance server-error", true],
  [
    attempted("rate-limited", "rate-limited"),
    "fetched, transactions rate-limited, balance rate-limited",
    true,
  ],
  [
    attempted("consent-expired", "unexpected"),
    "fetched, transactions consent-expired, balance unexpected",
    true,
  ],
  [{ kind: "error", code: "storage" }, "error, storage", true],
  [{ kind: "error", code: "stored-invalid" }, "error, stored-invalid", true],
  [{ kind: "error", code: "conflict" }, "error, conflict", true],
];

/** Every kind of each part of an ImportOutcome, with its text and whether it gives exit code 2. */
const TRANSACTIONS: readonly (readonly [ImportOutcome["transactions"], string, boolean])[] = [
  [{ kind: "none" }, "none", false],
  [
    { kind: "imported", inserted: 1, updated: 2, events: 3, leftOut: 4 },
    "inserted 1 updated 2 events 3 left out 4",
    false,
  ],
  [
    { kind: "imported", inserted: 0, updated: 0, events: 0, leftOut: 0 },
    "inserted 0 updated 0 events 0 left out 0",
    false,
  ],
  [{ kind: "failed", code: "unsupported-currency" }, "failed unsupported-currency", true],
];
const BALANCES: readonly (readonly [ImportOutcome["balance"], string, boolean])[] = [
  [{ kind: "none" }, "none", false],
  [{ kind: "saved" }, "saved", false],
  [{ kind: "failed", code: "missing-balance-type" }, "failed missing-balance-type", true],
];
const IMPORTS = TRANSACTIONS.flatMap(([transactions, left, leftCode]) =>
  BALANCES.map(([balance, right, rightCode]) => ({
    value: { transactions, balance } satisfies ImportOutcome,
    text: `transactions ${left}, balance ${right}`,
    attention: leftCode || rightCode,
  })),
);

describe("IC10 accountLine", () => {
  it.each(reasons)("skipped with %s: the reason, and nothing after it", (reason) => {
    const line = output.accountLine(outcome({ fetch: { kind: "skipped", reason } }), false);
    expect(line).toBe(`acc-003: skipped, ${reason}`);
  });

  it("after a problem of the bank, bank-problem takes the place of no-consent and of no other reason", () => {
    for (const [reason] of reasons) {
      const line = output.accountLine(outcome({ fetch: { kind: "skipped", reason } }), true);
      const shown = reason === "no-consent" ? "bank-problem" : reason;
      expect(line).toBe(`acc-003: skipped, ${shown}`);
    }
  });

  it.each(FETCHES)("%o has its text", (fetch, text) => {
    expect(output.accountLine(outcome({ fetch }), false)).toBe(`acc-003: ${text}`);
  });

  it("each kind of both parts of a leftover and of an import has its text, the leftover first", () => {
    for (const { value, text } of IMPORTS) {
      expect(output.accountLine(outcome({ retried: value }), false)).toBe(
        `acc-003: skipped, not-due; leftover: ${text}`,
      );
      const fetch = attempted("ok", "ok");
      expect(output.accountLine(outcome({ fetch, imported: value }), false)).toBe(
        `acc-003: fetched, transactions ok, balance ok; import: ${text}`,
      );
      expect(output.accountLine(outcome({ fetch, retried: value, imported: NOTHING }), false)).toBe(
        `acc-003: fetched, transactions ok, balance ok; leftover: ${text}; import: transactions none, balance none`,
      );
    }
  });

  it("a leftover is also shown for an account of a bank with a problem", () => {
    const fetch: FetchOutcome = { kind: "skipped", reason: "no-consent" };
    expect(output.accountLine(outcome({ fetch, retried: NOTHING }), true)).toBe(
      "acc-003: skipped, bank-problem; leftover: transactions none, balance none",
    );
  });
});

describe("IC10 needsAttention", () => {
  it.each(reasons)("skipped with %s: %s", (reason, attention) => {
    expect(output.needsAttention(outcome({ fetch: { kind: "skipped", reason } }))).toBe(attention);
  });

  it.each(FETCHES)("%o (%s): %s", (fetch, _text, attention) => {
    expect(output.needsAttention(outcome({ fetch }))).toBe(attention);
  });

  it("a failed part of a leftover or of an import gives true, and counts never do", () => {
    for (const { value, text, attention } of IMPORTS) {
      expect(output.needsAttention(outcome({ retried: value })), text).toBe(attention);
      const fetch = attempted("ok", "ok");
      expect(output.needsAttention(outcome({ fetch, imported: value })), text).toBe(attention);
      expect(
        output.needsAttention(outcome({ fetch, retried: value, imported: NOTHING })),
        text,
      ).toBe(attention);
    }
  });

  it("a complete import does not hide a fetch that needs attention", () => {
    const imported: ImportOutcome = { ...NOTHING, balance: { kind: "saved" } };
    expect(output.needsAttention(outcome({ fetch: attempted("network", "ok"), imported }))).toBe(
      true,
    );
  });
});
