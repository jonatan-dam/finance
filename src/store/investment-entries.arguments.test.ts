// T137 investment entries: arguments and closed stores (src/store/SPEC.md § Investment entries › Arguments, Calls;
// § Acceptance criteria › Investment entries IS9). `expectRejects` checks that a message holds none of the synthetic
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
import type { InvestmentEntryRepository } from "./index.js";

installGuards();

const MARK = MARKERS.document;
const STORED = { _synthetic: true, value: 110_000 };
const GOOD = { _synthetic: true, note: MARK };

/** An open store with one entry, and a check that no row has changed. */
async function storeWithEntry() {
  const { path, store } = await freshStore();
  okOf(await store.investmentEntries.add([STORED]));
  const before = dumpStore(path);
  return {
    store,
    e: store.investmentEntries,
    expectUnchanged: () => {
      expect(dumpStore(path)).toEqual(before);
    },
  };
}

/** The call rejects with a TypeError that names `documents`, and gives no number, count or position. */
async function expectRefused(e: InvestmentEntryRepository, documents: unknown) {
  const { message } = await expectRejects(e.add(documents as readonly unknown[]), TypeError);
  expect(message).toMatch(/\bdocuments\b/);
  expect(message).not.toMatch(/\d/);
}

const NOT_ARRAYS: readonly [string, unknown][] = [
  ["undefined", undefined],
  ["null", null],
  ["an object", GOOD],
  ["an object with a length and an element", { 0: GOOD, length: 1 }],
  ["a string", MARK],
  ["a Set", new Set([GOOD])],
];

const cyclic = (): unknown => {
  const document: Record<string, unknown> = { note: MARK };
  document.self = document;
  return document;
};

/** Three documents of which the one at `at` is `bad`. */
const withBad = (at: number, bad: unknown): unknown[] =>
  [0, 1, 2].map((i) => (i === at ? bad : GOOD));

/** Three documents with a hole at `at`. */
function withHole(at: number): unknown[] {
  const documents = new Array<unknown>(3);
  for (const i of [0, 1, 2]) if (i !== at) documents[i] = GOOD;
  return documents;
}

const throwing = {
  toJSON() {
    throw new Error(MARK);
  },
};

const BAD_ELEMENTS: readonly [string, (at: number) => unknown[]][] = [
  ["undefined", (at) => withBad(at, undefined)],
  ["a hole", withHole],
  ["a function", (at) => withBad(at, () => MARK)],
  ["a symbol", (at) => withBad(at, Symbol(MARK))],
  ["a cyclic object", (at) => withBad(at, cyclic())],
  ["1n", (at) => withBad(at, 1n)],
  ["an object whose toJSON throws an error with a marker", (at) => withBad(at, throwing)],
];

describe("IS9 TypeError that names documents: not an array", () => {
  for (const [what, bad] of NOT_ARRAYS) {
    it(`${what} is refused, and nothing is written`, async () => {
      const { e, expectUnchanged } = await storeWithEntry();
      await expectRefused(e, bad);
      expectUnchanged();
    });
  }
});

describe("IS9 TypeError that names documents: JSON.stringify cannot write an element", () => {
  for (const [what, make] of BAD_ELEMENTS) {
    for (const [where, at] of [
      ["the first", 0],
      ["the last", 2],
    ] as const) {
      it(`${what} as ${where} of three elements refuses the whole call, and nothing is written`, async () => {
        const { e, expectUnchanged } = await storeWithEntry();
        await expectRefused(e, make(at));
        expectUnchanged();
        expect(okOf(await e.list())).toStrictEqual([STORED]);
      });
    }
  }
});

describe("IS9 after close()", () => {
  it("list, an add of no documents and an add of a valid document give storage, and nothing is written", async () => {
    const { store, e, expectUnchanged } = await storeWithEntry();
    store.close();
    expectError(await e.list(), { kind: "storage" });
    expectError(await e.add([]), { kind: "storage" });
    expectError(await e.add([GOOD]), { kind: "storage" });
    expectUnchanged();
  });

  it("wrong arguments still reject", async () => {
    const { store, e } = await storeWithEntry();
    store.close();
    await expectRefused(e, undefined);
    await expectRefused(e, withBad(2, undefined));
  });
});
