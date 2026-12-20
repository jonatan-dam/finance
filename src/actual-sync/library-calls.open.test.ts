// T057 Library calls: `open` (src/actual-sync/SPEC.md § The client › Library calls, "Opening"; acceptance
// criteria B4 and B5), with a stand-in library in memory. Results are as the app sees them after its check.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Answer,
  BUDGETS,
  CODES,
  FAILING,
  gives,
  INIT,
  libraryCalls,
  libraryError,
  named,
  OPEN_SITES,
  OPENED,
  rejects,
  session,
  START,
} from "../../tests/helpers/library-calls.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure, success } from "../../tests/helpers/library.js";

const ENCRYPTED = { ...START, encryptionPassword: "synthetic-password" };
const STEPS = ["load", ...OPEN_SITES.map(({ method }) => method), "getServerVersion"];

/** Other budgets, with more fields than the app needs. */
const OTHER = { id: "local-8", groupId: "other-budget", name: "Invented 1" };
const ANOTHER = { id: "local-9", groupId: "another-budget", name: "Invented 2" };
const RIGHT = { id: "local-1", groupId: "synthetic-budget" };
const WITHOUT_ID = { groupId: "synthetic-budget" };

describe("B4 the steps of open, in order, each once and with exactly its arguments", () => {
  it("nothing is loaded before open", () => {
    let loads = 0;
    libraryCalls(() => {
      loads += 1;
      return Promise.reject(new Error("not needed"));
    });
    expect(loads).toBe(0);
  });

  it("without an encryption password: downloadBudget has no second argument", async () => {
    const { client, calls } = session();
    expect(await client.open(START)).toStrictEqual(OPENED);
    expect(calls).toStrictEqual([
      ["load", START],
      ["init", INIT],
      ["downloadBudget", "synthetic-budget"],
      ["getBudgets"],
      ["loadBudget", "local-1"],
      ["sync"],
      ["getServerVersion"],
    ]);
  });

  it("with an encryption password: only downloadBudget gets it", async () => {
    const { client, calls } = session();
    expect(await client.open(ENCRYPTED)).toStrictEqual(OPENED);
    expect(calls).toStrictEqual([
      ["load", ENCRYPTED],
      ["init", INIT],
      ["downloadBudget", "synthetic-budget", { password: "synthetic-password" }],
      ["getBudgets"],
      ["loadBudget", "local-1"],
      ["sync"],
      ["getServerVersion"],
    ]);
  });

  for (const [what, budgets] of [
    ["the only item", [RIGHT]],
    ["between other budgets", [OTHER, RIGHT, ANOTHER]],
    ["before the same budget without an id", [RIGHT, WITHOUT_ID]],
    ["after the same budget without an id, and other budgets", [OTHER, WITHOUT_ID, ANOTHER, RIGHT]],
    [
      'next to the same budget with the id "", null or a number',
      [{ ...RIGHT, id: "" }, { ...RIGHT, id: null }, RIGHT, { ...RIGHT, id: 7 }],
    ],
    [
      "next to a budget whose id is the budget id",
      [{ id: "synthetic-budget", groupId: "other-budget" }, RIGHT],
    ],
  ] as const)
    it(`loadBudget gets the id of the downloaded budget: ${what}`, async () => {
      const { client, calls } = session({ getBudgets: gives(budgets) });
      expect(await client.open(START)).toStrictEqual(OPENED);
      expect(calls.filter(([name]) => name === "loadBudget")).toStrictEqual([
        ["loadBudget", "local-1"],
      ]);
    });
});

describe("B4 serverVersion", () => {
  it("is the version that the library gives, as it is", async () => {
    for (const version of ["26.12.0", "1.0", "invented text"]) {
      const { client } = session({ getServerVersion: gives({ version, more: 1 }) });
      expect(await client.open(START)).toStrictEqual(success({ serverVersion: version }));
    }
  });

  const unknown: readonly (readonly [string, Answer])[] = [
    ...FAILING.map(([how, fails]) => [how, fails(libraryError("network-failure"))] as const),
    ["rejects with undefined", rejects(undefined)],
    ['gives {error: "no-server"}', gives({ error: "no-server" })],
    ["gives null", gives(null)],
    ["gives undefined", gives(undefined)],
    ["gives a text", gives("26.12.0")],
    ["gives a version that is a number", gives({ version: 26 })],
    ["gives a version that is null", gives({ version: null })],
    ["gives a version that is an object", gives({ version: { major: 26 } })],
  ];
  for (const [what, answer] of unknown)
    it(`is null, and open succeeds, when getServerVersion ${what}`, async () => {
      const { client, calls } = session({ getServerVersion: answer });
      expect(await client.open(START)).toStrictEqual(success({ serverVersion: null }));
      expect(named(calls)).toEqual(STEPS);
    });
});

describe("B5 the first step that fails gives the result, and no later step is called", () => {
  for (const { method } of OPEN_SITES)
    for (const [how, fails] of FAILING)
      it(`${method} ${how}`, async () => {
        for (const [code, kind] of [...CODES, ["unknown-code", "failed"]] as const) {
          const { client, calls } = session({ [method]: fails(libraryError(code)) });
          expect(await client.open(START), code).toStrictEqual(failure(kind));
          expect(named(calls), code).toEqual(STEPS.slice(0, STEPS.indexOf(method) + 1));
        }
      });

  for (const [how, fails] of FAILING)
    it(`load ${how}: failed, also with a code in the table`, async () => {
      for (const error of [
        ...CODES.map(([code]) => libraryError(code)),
        new Error("x"),
        undefined,
      ]) {
        const { client, calls } = session({ load: fails(error) });
        expect(await client.open(START)).toStrictEqual(failure("failed"));
        expect(named(calls)).toEqual(["load"]);
      }
    });

  it("a budget file that does not fit the library, after a download that succeeded: incompatible", async () => {
    const { client, calls } = session({
      downloadBudget: gives(undefined),
      loadBudget: rejects(libraryError("out-of-sync-migrations")),
      sync: rejects(new Error("no budget is open")),
    });
    expect(await client.open(START)).toStrictEqual(failure("incompatible"));
    expect(named(calls)).toEqual(["load", "init", "downloadBudget", "getBudgets", "loadBudget"]);
  });
});

describe("B5 an answer of getBudgets without exactly one right item gives invalid-response", () => {
  const wrong: readonly (readonly [string, unknown])[] = [
    ["null", null],
    ["undefined", undefined],
    ["an object", { 0: RIGHT, length: 1 }],
    ["a text", "local-1"],
    ["a list with null before the right item", [null, RIGHT]],
    ["a list with null after the right item", [...BUDGETS, null]],
    ["a list with a text in it", [RIGHT, "local-1"]],
    ["an empty list", []],
    ["a list with only other budgets", [OTHER, ANOTHER]],
    ["the id is missing", [OTHER, WITHOUT_ID]],
    ['the id is ""', [{ ...RIGHT, id: "" }]],
    ["the id is a number", [{ ...RIGHT, id: 1 }]],
    ["two matching items", [RIGHT, OTHER, { ...RIGHT, id: "local-2" }]],
    ["two equal matching items", [RIGHT, RIGHT]],
  ];
  for (const [what, budgets] of wrong)
    it(what, async () => {
      const { client, calls } = session({ getBudgets: gives(budgets) });
      expect(await client.open(START)).toStrictEqual(failure("invalid-response"));
      expect(named(calls)).toEqual(["load", "init", "downloadBudget", "getBudgets"]);
    });
});
