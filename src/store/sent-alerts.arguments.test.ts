// T109 sent alerts: arguments and closed stores (src/store/SPEC.md § Sent alerts › Valid list, Arguments,
// Calls; § Acceptance criteria › Sent alerts SA7). `expectRejects` checks that a message holds none of the
// synthetic markers; "nothing is written" is checked over every table. Console is spied in every test.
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
import type { SentAlertRepository } from "./index.js";

installGuards();

const MARK = MARKERS.document;
const STORED = ["other:stored"];

/** An open store without a list, or with one at revision 1, and a check that no row has changed. */
async function storeWith(list: "no list" | "a list") {
  const { path, store } = await freshStore();
  if (list === "a list") okOf(await store.sentAlerts.save(0, STORED));
  const before = dumpStore(path);
  return {
    store,
    a: store.sentAlerts,
    revision: list === "a list" ? 1 : 0,
    expectUnchanged: () => {
      expect(dumpStore(path)).toEqual(before);
    },
  };
}

/** `save` rejects with a RangeError that names `argument` and not the other one, and holds no marker. */
async function expectRefused(
  a: SentAlertRepository,
  revision: unknown,
  keys: unknown,
  argument: "revision" | "keys",
) {
  const { message } = await expectRejects(
    a.save(revision as number, keys as readonly string[]),
    RangeError,
  );
  expect(message).toMatch(new RegExp(`\\b${argument}\\b`));
  expect(message).not.toMatch(argument === "keys" ? /\brevision\b/ : /\bkeys\b/);
}

const BAD_REVISIONS: readonly [string, unknown][] = [
  ["-1", -1],
  ["1.5", 1.5],
  ["NaN", NaN],
  ["Infinity", Infinity],
  ["2^53", 2 ** 53],
  ['the text "1"', "1"],
  ["undefined", undefined],
  ["a text with a marker", MARK],
];

/** An array of `length` with only the given elements; the others are holes. */
const withHoles = (length: number, elements: Record<number, string>): unknown =>
  Object.assign(new Array<string>(length), elements);

/** Lists that are not valid; those that can carry a marker do. */
const BAD_KEYS: readonly [string, unknown][] = [
  ["undefined", undefined],
  ["null", null],
  ["a string", MARK],
  ["an object", { [MARK]: MARK }],
  ["an object like an array", { 0: MARK, length: 1 }],
  ["a set", new Set([MARK])],
  ["a hole in the middle", withHoles(3, { 0: `a-${MARK}`, 2: `c-${MARK}` })],
  ["a hole at the start", withHoles(2, { 1: MARK })],
  ["a hole at the end", withHoles(2, { 0: MARK })],
  ["only a hole", withHoles(1, {})],
  ["a number after a string", [MARK, 1]],
  ["only a number", [1]],
  ["null in the list", [null, MARK]],
  ["a list in the list", [[MARK]]],
  ["two keys out of order", [`b-${MARK}`, `a-${MARK}`]],
  ["the last two of three keys out of order", [`a-${MARK}`, `c-${MARK}`, `b-${MARK}`]],
  ["a key twice", [MARK, MARK]],
  ["the empty string twice", ["", ""]],
  ["a key twice, not side by side", [`a-${MARK}`, `b-${MARK}`, `a-${MARK}`]],
  ["code-point order instead of code-unit order", ["\uffff", "\u{10000}"]],
  ["alphabetical order that ignores case", ["a", "B"]],
];

describe("SA7 RangeError that names revision: not a safe integer of at least 0", () => {
  for (const [what, bad] of BAD_REVISIONS) {
    it(`${what} is refused with and without a saved list, also when keys is wrong too, and nothing is written`, async () => {
      for (const list of ["no list", "a list"] as const) {
        const { a, expectUnchanged } = await storeWith(list);
        await expectRefused(a, bad, [MARK], "revision");
        await expectRefused(a, bad, undefined, "revision");
        await expectRefused(a, bad, [MARK, MARK], "revision");
        expectUnchanged();
      }
    });
  }

  it("the smallest and the largest safe integer of the rule are accepted as arguments", async () => {
    const { a } = await storeWith("no list");
    expectError(await a.save(Number.MAX_SAFE_INTEGER, STORED), { kind: "revision-conflict" });
    expect(await a.save(0, STORED)).toStrictEqual({ ok: true, value: 1 });
  });
});

describe("SA7 RangeError that names keys: not an array of strings in strictly ascending code-unit order", () => {
  for (const [what, bad] of BAD_KEYS) {
    it(`${what} is refused with and without a saved list, and nothing is written`, async () => {
      for (const list of ["no list", "a list"] as const) {
        const { a, revision, expectUnchanged } = await storeWith(list);
        await expectRefused(a, revision, bad, "keys");
        // Also with a revision that is not the stored one: the arguments are checked first.
        await expectRefused(a, 9, bad, "keys");
        expectUnchanged();
      }
    });
  }

  it("lists at the edge of the rule are accepted: none, one key, and keys that differ only in case or length", async () => {
    const { a } = await storeWith("no list");
    for (const [i, keys] of [[], ["a"], ["B", "a"], ["a", "a\0", "aa"]].entries()) {
      expect(await a.save(i, keys)).toStrictEqual({ ok: true, value: i + 1 });
      expect(okOf(await a.get())).toStrictEqual({ revision: i + 1, keys });
    }
  });
});

describe("SA7 after close()", () => {
  it("get and save with valid arguments give storage, and nothing is written", async () => {
    for (const list of ["no list", "a list"] as const) {
      const { store, a, revision, expectUnchanged } = await storeWith(list);
      store.close();
      expectError(await a.get(), { kind: "storage" });
      expectError(await a.save(revision, [MARK]), { kind: "storage" });
      expectError(await a.save(9, []), { kind: "storage" });
      expectUnchanged();
    }
  });

  it("wrong arguments still reject", async () => {
    const { store, a } = await storeWith("a list");
    store.close();
    await expectRefused(a, -1, [MARK], "revision");
    await expectRefused(a, 1, [MARK, MARK], "keys");
  });
});
