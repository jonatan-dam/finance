// T058 Library calls: the points of T057 that had no test (src/actual-sync/SPEC.md § The client › Library calls,
// "Before open" and "Errors"; acceptance criterion B16 and examples W15 and W16), with the stand-in library.
// Results are as the app sees them after its check.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Answers,
  BUDGETS,
  gives,
  LATER_SITES,
  libraryError,
  OPENED,
  opened,
  rejects,
  START,
  session,
  transaction,
} from "../../tests/helpers/library-calls.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure } from "../../tests/helpers/library.js";

/** Ways in which `open` fails, each at another step. */
const FAILED_OPENS: readonly { readonly how: string; readonly answers: Answers }[] = [
  { how: "load rejects", answers: { load: rejects(new Error("an invented failure")) } },
  {
    how: "init rejects with token-expired",
    answers: { init: rejects(libraryError("token-expired")) },
  },
  {
    how: "downloadBudget rejects with budget-not-found",
    answers: { downloadBudget: rejects(libraryError("budget-not-found")) },
  },
  { how: "getBudgets gives null", answers: { getBudgets: gives(null) } },
  {
    how: "loadBudget rejects with out-of-sync-migrations",
    answers: { loadBudget: rejects(libraryError("out-of-sync-migrations")) },
  },
  {
    how: "sync rejects with network-failure",
    answers: { sync: rejects(libraryError("network-failure")) },
  },
];

describe("B16 a call made before open gives failed and calls nothing in the library", () => {
  for (const site of LATER_SITES) {
    it(`${site.name}, with no open before it`, async () => {
      const s = session();
      expect(await site.make(s.client)).toStrictEqual(failure("failed"));
      expect(s.calls).toStrictEqual([]);
    });
  }

  it("all six in a row, with no open: each gives failed, and neither load nor the library is called", async () => {
    const s = session();
    for (const site of LATER_SITES)
      expect(await site.make(s.client)).toStrictEqual(failure("failed"));
    expect(s.calls).toStrictEqual([]);
  });
});

describe("B16 a call made after an open that failed gives failed and calls nothing in the library", () => {
  for (const { how, answers } of FAILED_OPENS) {
    for (const site of LATER_SITES) {
      it(`${site.name}, after an open where ${how}`, async () => {
        const s = session(answers);
        const result = await s.client.open(START);
        expect(result.ok).toBe(false);
        s.calls.length = 0;
        s.answer({ load: gives(undefined), init: gives({}) });
        expect(await site.make(s.client)).toStrictEqual(failure("failed"));
        expect(s.calls).toStrictEqual([]);
      });
    }
  }
});

describe("B16 after a refused redirect, an answer of the wrong form gives invalid-response, not redirected", () => {
  it("a getBudgets answer that is not a list, during open", async () => {
    const s = session({ getBudgets: gives({ id: "local-1", groupId: "synthetic-budget" }) });
    s.refuse("redirect");
    expect(await s.client.open(START)).toStrictEqual(failure("invalid-response"));
  });

  it("a getBudgets answer of null, during open", async () => {
    const s = session({ getBudgets: gives(null) });
    s.refuse("redirect");
    expect(await s.client.open(START)).toStrictEqual(failure("invalid-response"));
  });

  it("an accounts answer of null", async () => {
    const s = await opened({ getAccounts: gives(null) });
    s.refuse("redirect");
    expect(await s.client.accounts()).toStrictEqual(failure("invalid-response"));
  });

  it("an entries answer with an amount of 0.5", async () => {
    const s = await opened({ getTransactions: gives([transaction({ amount: 0.5 })]) });
    s.refuse("redirect");
    expect(await s.client.entries("act-001")).toStrictEqual(failure("invalid-response"));
  });

  it("the same after a refused address: invalid-response, not failed", async () => {
    const s = await opened({ getAccounts: gives(null) });
    s.refuse("address");
    expect(await s.client.accounts()).toStrictEqual(failure("invalid-response"));
  });

  it("with the right form and no failure, the answer after a refused redirect is given (B7)", async () => {
    const s = session({ getBudgets: gives(BUDGETS) });
    s.refuse("redirect");
    expect(await s.client.open(START)).toStrictEqual(OPENED);
  });
});

describe("W15 before open", () => {
  it('entries("act-001") with no open before it: no library call, failed', async () => {
    const s = session();
    expect(await s.client.entries("act-001")).toStrictEqual(failure("failed"));
    expect(s.calls).toStrictEqual([]);
  });
});

describe("W16 wrong answer after a redirect", () => {
  it("accounts after a refused redirect, getAccounts resolves with null: getAccounts() called, invalid-response", async () => {
    const s = await opened({ getAccounts: gives(null) });
    s.refuse("redirect");
    expect(await s.client.accounts()).toStrictEqual(failure("invalid-response"));
    expect(s.calls).toStrictEqual([["getAccounts"]]);
  });
});
