// T128 loan balances: arguments and closed stores (src/store/SPEC.md § Loan balances › Arguments, Calls;
// § Acceptance criteria › Loan balances LB7). `expectRejects` checks that a message holds none of the synthetic
// markers; "nothing is written" is checked over every table. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectError,
  expectRejects,
  freshStore,
  installGuards,
  MARKERS,
  okOf,
} from "../../tests/helpers/scenarios.js";
import type { LoanBalanceRepository } from "./index.js";

installGuards();

const MARK = MARKERS.document;
const STORED = { _synthetic: true, balance: 110_000 };

/** An open store with one entry of `loan-a`, and a check that no row has changed. */
async function storeWithEntry() {
  const { path, store } = await freshStore();
  okOf(await store.loanBalances.add("loan-a", STORED));
  const before = dumpStore(path);
  return {
    store,
    b: store.loanBalances,
    expectUnchanged: () => {
      expect(dumpStore(path)).toEqual(before);
    },
  };
}

/** The message names `argument` and not the other one. */
function expectNames(message: string, argument: "loanId" | "document") {
  expect(message).toMatch(new RegExp(`\\b${argument}\\b`));
  expect(message).not.toMatch(argument === "loanId" ? /\bdocument\b/ : /\bloanId\b/);
}

async function expectBadId(call: Promise<unknown>) {
  expectNames((await expectRejects(call, RangeError)).message, "loanId");
}

async function expectBadDocument(b: LoanBalanceRepository, document: unknown) {
  expectNames((await expectRejects(b.add("loan-a", document), TypeError)).message, "document");
}

const BAD_IDS: readonly [string, unknown][] = [
  ['""', ""],
  ['"Loan-A"', "Loan-A"],
  ['"-a"', "-a"],
  ['"a b"', "a b"],
  ['"loan-a\\n"', "loan-a\n"],
  ['"\\nloan-a"', "\nloan-a"],
  ['"loan_a"', "loan_a"],
  ['"lån"', "lån"],
  ["a text with a marker", `${MARK} `],
  ["a number", 1],
  ["undefined", undefined],
  ["null", null],
  ["a list with a valid id", ["loan-a"]],
];

const cyclic = (): unknown => {
  const document: Record<string, unknown> = { note: MARK };
  document.self = document;
  return document;
};

const BAD_DOCUMENTS: readonly [string, unknown][] = [
  ["undefined", undefined],
  ["a function", () => MARK],
  ["a symbol", Symbol(MARK)],
  ["a cyclic object", cyclic()],
  ["1n", 1n],
  ["an object with 1n in it", { note: MARK, balance: 1n }],
  [
    "an object whose toJSON throws an error with a marker",
    {
      toJSON() {
        throw new Error(MARK);
      },
    },
  ],
];

describe("LB7 RangeError that names loanId: not a loan id of the config rules", () => {
  for (const [what, bad] of BAD_IDS) {
    it(`${what} is refused by list and add, also when the document is wrong too, and nothing is written`, async () => {
      const { b, expectUnchanged } = await storeWithEntry();
      const loanId = bad as string;
      await expectBadId(b.list(loanId));
      await expectBadId(b.add(loanId, { _synthetic: true, note: MARK }));
      for (const [, document] of BAD_DOCUMENTS) await expectBadId(b.add(loanId, document));
      expectUnchanged();
    });
  }

  it("ids at the edge of the rule are accepted: one letter, one digit, a hyphen at the end, and 200 characters", async () => {
    const { b } = await storeWithEntry();
    for (const loanId of ["a", "0", "z-", "9--9", "a".repeat(200)]) {
      expect(await b.add(loanId, STORED)).toStrictEqual({ ok: true, value: null });
      expect(await b.list(loanId)).toStrictEqual({ ok: true, value: [STORED] });
    }
  });
});

describe("LB7 TypeError that names document: JSON.stringify cannot write it", () => {
  for (const [what, bad] of BAD_DOCUMENTS) {
    it(`${what} is refused, and nothing is written`, async () => {
      const { b, expectUnchanged } = await storeWithEntry();
      await expectBadDocument(b, bad);
      expectUnchanged();
    });
  }
});

describe("LB7 after close()", () => {
  it("list and add with valid arguments give storage, also for a loan without entries, and nothing is written", async () => {
    const { store, b, expectUnchanged } = await storeWithEntry();
    store.close();
    for (const loanId of ["loan-a", "loan-b"]) {
      expectError(await b.list(loanId), { kind: "storage" });
      expectError(await b.add(loanId, { _synthetic: true, note: MARK }), { kind: "storage" });
    }
    expectUnchanged();
  });

  it("wrong arguments still reject", async () => {
    const { store, b } = await storeWithEntry();
    store.close();
    await expectBadId(b.list("Loan-A"));
    await expectBadId(b.add("Loan-A", undefined));
    await expectBadDocument(b, undefined);
  });
});
