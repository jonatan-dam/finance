// T071 consents: arguments, closed stores and errors (src/store/SPEC.md § Consents › Arguments, Calls;
// § Acceptance criteria › Consents CO6). `expectRejects` checks that a message holds none of the synthetic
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

installGuards();

const BANK = "bank-b";
const NOTE = MARKERS.document;
const DOC = { _synthetic: true, note: NOTE };

/** An open store with `BANK` at revision 1, and a check that no row has changed. */
async function filledStore() {
  const { path, store } = await freshStore();
  okOf(await store.consents.save(BANK, 0, { _synthetic: true }));
  const before = dumpStore(path);
  return {
    store,
    c: store.consents,
    expectUnchanged: () => {
      expect(dumpStore(path)).toEqual(before);
    },
  };
}

const BAD_BANK_IDS: readonly unknown[] = [
  "",
  "Bank-B",
  "-a",
  "a b",
  "bank-b\n",
  42,
  "bank_b",
  "bånk",
  `bank-${MARKERS.id}`,
];

const BAD_REVISIONS: readonly [string, unknown][] = [
  ["-1", -1],
  ["1.5", 1.5],
  ["NaN", NaN],
  ["Infinity", Infinity],
  ["2^53", 2 ** 53],
  ['the text "1"', "1"],
];

/** Documents that `JSON.stringify` cannot write; those that can carry a marker do. */
const UNWRITABLE: readonly [string, () => unknown][] = [
  ["undefined", () => undefined],
  ["a function", () => () => NOTE],
  ["a symbol", () => Symbol(NOTE)],
  ["the bigint 1n", () => 1n],
  ["a bigint under a marker key", () => ({ [NOTE]: 1n })],
  [
    "a cyclic object",
    () => {
      const doc: Record<string, unknown> = {};
      doc[NOTE] = { back: doc };
      return doc;
    },
  ],
  [
    "a toJSON that throws",
    () => ({
      toJSON: () => {
        throw new Error(NOTE);
      },
    }),
  ],
];

describe("CO6 RangeError: a bank id that does not match ^[a-z0-9][a-z0-9-]*$", () => {
  for (const bad of BAD_BANK_IDS) {
    it(`${JSON.stringify(bad)} is refused by get and save, and nothing is written`, async () => {
      const { c, expectUnchanged } = await filledStore();
      const id = bad as string;
      await expectRejects(c.get(id), RangeError);
      await expectRejects(c.save(id, 0, DOC), RangeError);
      expectUnchanged();
    });
  }

  it("bank ids at the edge of the rule are accepted: one character, a digit first, a hyphen last, 100 characters", async () => {
    const { c } = await filledStore();
    for (const id of ["a", "0-a-", "a".repeat(100)]) {
      expect(await c.save(id, 0, { id })).toStrictEqual({ ok: true, value: 1 });
      expect(okOf(await c.get(id))).toStrictEqual({ revision: 1, document: { id } });
    }
  });
});

describe("CO6 RangeError: a revision that is not a safe integer of at least 0", () => {
  for (const [what, bad] of BAD_REVISIONS) {
    it(`${what} is refused by save, with and without a row, and nothing is written`, async () => {
      const { c, expectUnchanged } = await filledStore();
      await expectRejects(c.save(BANK, bad as number, DOC), RangeError);
      await expectRejects(c.save("bank-new", bad as number, DOC), RangeError);
      expectUnchanged();
    });
  }
});

describe("CO6 TypeError: a document that JSON.stringify cannot write", () => {
  for (const [what, make] of UNWRITABLE) {
    it(`${what} is refused by save, and nothing is written`, async () => {
      const { c, expectUnchanged } = await filledStore();
      await expectRejects(c.save(BANK, 1, make()), TypeError);
      await expectRejects(c.save("bank-new", 0, make()), TypeError);
      expectUnchanged();
    });
  }
});

describe("CO6 order of the checks", () => {
  for (const [what, bankId, revision] of [
    ["a wrong bank id", "Bank-B", 1],
    ["a wrong revision", BANK, -1],
  ] as const) {
    it(`${what} together with a document that cannot be written gives RangeError, and the document is not serialised`, async () => {
      const { c, expectUnchanged } = await filledStore();
      for (const [, make] of UNWRITABLE)
        await expectRejects(c.save(bankId, revision, make()), RangeError);
      let serialised = 0;
      const counting = {
        toJSON: () => {
          serialised += 1;
          return {};
        },
      };
      await expectRejects(c.save(bankId, revision, counting), RangeError);
      expect(serialised).toBe(0);
      expectUnchanged();
    });
  }

  it("a document that cannot be written is reported before a revision conflict", async () => {
    const { c, expectUnchanged } = await filledStore();
    await expectRejects(c.save(BANK, 0, undefined), TypeError);
    await expectRejects(c.save("bank-new", 5, 1n), TypeError);
    expectUnchanged();
  });
});

describe("CO6 after close()", () => {
  it("every call with valid arguments gives storage, and nothing is written", async () => {
    const { store, c, expectUnchanged } = await filledStore();
    store.close();
    expectError(await c.get(BANK), { kind: "storage" });
    expectError(await c.get("bank-new"), { kind: "storage" });
    expectError(await c.save(BANK, 1, DOC), { kind: "storage" });
    expectError(await c.bankIds(), { kind: "storage" });
    expectUnchanged();
  });

  it("wrong arguments still reject", async () => {
    const { store, c } = await filledStore();
    store.close();
    await expectRejects(c.get("Bank-B"), RangeError);
    await expectRejects(c.save(BANK, -1, DOC), RangeError);
    await expectRejects(c.save(BANK, 1, undefined), TypeError);
  });
});
