// T186 import command, SB1 route: accountLine and needsAttention for an answer that is not complete and for the codes of
// the route (src/import-command/SPEC.md § Lines and exit codes of the SB1 route; criteria IB8 and IB9).
import { beforeAll, describe, expect, it } from "vitest";
import type { AccountOutcome, FetchOutcome, ImportOutcome } from "../ingest/index.js";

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

const attempted = (code: string): FetchOutcome => ({
  kind: "attempted",
  transactions: code,
  balances: code,
});
const outcome = (over: Partial<AccountOutcome>): AccountOutcome => ({
  accountId: "acc-001",
  retried: null,
  fetch: attempted("ok"),
  imported: null,
  ...over,
});
const importedWith = (incomplete?: readonly string[]): ImportOutcome => ({
  transactions: {
    kind: "imported",
    inserted: 1,
    updated: 0,
    events: 0,
    leftOut: 1,
    ...(incomplete === undefined ? {} : { incomplete }),
  },
  balance: { kind: "saved" },
});
const OK = "acc-001: fetched, transactions ok, balance ok";
const COUNTS = "transactions inserted 1 updated 0 events 0 left out 1";

describe("IB8 an answer that is not complete", () => {
  const REASONS = [["errors"], ["row-limit"], ["skipped"], ["errors", "row-limit", "skipped"]];

  it.each(REASONS.map((reasons) => ({ reasons })))(
    "$reasons is shown after the counts and gives true, for `imported` and for `retried`",
    ({ reasons }) => {
      const text = `${COUNTS} incomplete ${reasons.join(" ")}, balance saved`;
      const now = outcome({ imported: importedWith(reasons) });
      expect(output.accountLine(now, false)).toBe(`${OK}; import: ${text}`);
      expect(output.needsAttention(now)).toBe(true);

      const fetch: FetchOutcome = { kind: "skipped", reason: "not-due" };
      const left = outcome({ fetch, retried: importedWith(reasons) });
      expect(output.accountLine(left, false)).toBe(`acc-001: skipped, not-due; leftover: ${text}`);
      expect(output.needsAttention(left)).toBe(true);
    },
  );

  it("the reasons stay in the order of the outcome", () => {
    const line = output.accountLine(
      outcome({ imported: importedWith(["skipped", "errors"]) }),
      false,
    );
    expect(line).toBe(`${OK}; import: ${COUNTS} incomplete skipped errors, balance saved`);
  });

  it("an empty list gives the line and the result of a complete answer", () => {
    for (const part of [importedWith([]), importedWith()]) {
      const both = outcome({ imported: part, retried: part });
      const text = `${COUNTS}, balance saved`;
      expect(output.accountLine(both, false)).toBe(`${OK}; leftover: ${text}; import: ${text}`);
      expect(output.needsAttention(both)).toBe(false);
    }
  });
});

describe("IB9 the codes of the route", () => {
  it.each([
    "access-stored-invalid",
    "consent-expired",
    "rate-limited",
    "access-busy",
    "access-conflict",
    "access-not-saved",
    "access-storage",
    "access-refresh-failed",
    "access-refused",
    "account-not-listed",
    "unexpected",
    "invalid-response",
  ])("%s for a part is shown as it is and gives 2, for either part", (code) => {
    expect(output.accountLine(outcome({ fetch: attempted(code) }), false)).toBe(
      `acc-001: fetched, transactions ${code}, balance ${code}`,
    );
    const ok = { kind: "attempted", transactions: "ok", balances: "ok" } as const;
    expect(output.needsAttention(outcome({ fetch: { ...ok, transactions: code } }))).toBe(true);
    expect(output.needsAttention(outcome({ fetch: { ...ok, balances: code } }))).toBe(true);
  });
});
