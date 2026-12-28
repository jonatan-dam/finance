// T140 investments: no leak, wrong arguments, and arguments that are not changed (src/investments/SPEC.md § File: Thrown
// errors; acceptance criterion IF11). Every fund, id, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  added,
  ALL_EXAMPLES,
  countingIds,
  EXAMPLE,
  EXAMPLE_DRAFTS,
  fileOf,
  MOST_BYTES,
  P,
  pOf,
  purchaseOf,
  utf8,
  wrongRows,
} from "../../tests/helpers/investment-files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { cast, fund, noFund, noMovement, stored, TODAY } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/reconcile.js";
import { readInvestmentFile } from "./index.js";

/** Values that no message may hold; each stands in an argument below. */
const PRIVATE = ["secret", "987654", "9876,54", "2029"] as const;
const SECRET_FILE = utf8(fileOf("Secret fund;purchase;2029-01-10;9876,54"));

/** `run` throws a TypeError whose message holds none of the private values. */
function expectTypeError(run: () => unknown): void {
  let thrown: unknown = null;
  try {
    run();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(TypeError);
  const { message } = thrown as TypeError;
  for (const text of PRIVATE) expect(message.toLowerCase()).not.toContain(text);
}

/** A source of ids that gives these, one after the other. */
function idsOf(...ids: readonly unknown[]): () => string {
  const left = [...ids];
  return () => cast(left.shift());
}

const keysIn = (x: unknown): string[] =>
  typeof x === "object" && x !== null
    ? Object.entries(x).flatMap(([key, inner]) => [
        ...(Array.isArray(x) ? [] : [key]),
        ...keysIn(inner),
      ])
    : [];

describe("IF11 an error about a file holds nothing from the file", () => {
  it("each refused file of the examples: no key but kind, rows, row and rule, and only the texts of the SPEC", () => {
    const refusedFiles = ALL_EXAMPLES.filter(({ expected }) => !expected.ok);
    expect(refusedFiles.length).toBeGreaterThanOrEqual(50);
    for (const { name, file, documents, expected } of refusedFiles) {
      const bytes = typeof file === "string" ? utf8(file) : file;
      const result = readInvestmentFile(bytes, documents, TODAY, countingIds().newId);
      if (result.ok) expect.unreachable(`${name} is accepted`);
      const keys = new Set(keysIn(result.error));
      expect(["kind", "rows", "row", "rule"], name).toEqual(expect.arrayContaining([...keys]));
      expect(result, name).toStrictEqual(expected);
    }
  });
});

describe("IF11 a wrong argument is a TypeError with a message that holds none of the values", () => {
  // Each case also with a file that is too large and a stored document that is not valid: arguments come first.
  const FILES = [SECRET_FILE, new Uint8Array(MOST_BYTES + 1)];
  const DOCUMENTS = [[], [{ secret: 987_654 }]];
  const { newId } = countingIds();

  it.each<[string, unknown]>([
    ["undefined", undefined],
    ["null", null],
    ["the text of the file", "fund;kind;day;amount\nSecret fund;value;2029-01-10;9876,54"],
    ["an array of numbers", [...SECRET_FILE]],
    ["an ArrayBuffer", SECRET_FILE.slice().buffer],
    ["a DataView", new DataView(SECRET_FILE.slice().buffer)],
    ["another typed array", new Uint16Array(4)],
    ["an object with a length", { length: 0 }],
  ])("bytes is not a Uint8Array: %s", (_name, bytes) => {
    for (const documents of DOCUMENTS)
      expectTypeError(() => readInvestmentFile(cast(bytes), documents, TODAY, newId));
  });

  it.each<[string, unknown]>([
    ["undefined", undefined],
    ["null", null],
    ["a text", "secret"],
    ["one document instead of a list", stored(fund("A", "Secret fund"))],
    ["an object with a length", { length: 0 }],
    ["a Set", new Set([stored(fund("A", "Secret fund"))])],
  ])("documents is not an array: %s", (_name, documents) => {
    for (const file of FILES)
      expectTypeError(() => readInvestmentFile(file, cast(documents), TODAY, newId));
  });

  it.each<[string, unknown]>([
    ["2029-02-29", "2029-02-29"],
    ["2029-6-30", "2029-6-30"],
    ["a time too", "2029-06-30T00:00:00Z"],
    ["a text", "secret"],
    ["an empty text", ""],
    ["undefined", undefined],
    ["null", null],
    ["a number", 20_290_630],
    ["a list with a day", ["2029-06-30"]],
  ])("today is not a valid calendar date: %s", (_name, today) => {
    for (const file of FILES)
      for (const documents of DOCUMENTS)
        expectTypeError(() => readInvestmentFile(file, documents, cast(today), newId));
  });

  it.each<[string, unknown]>([
    ["undefined", undefined],
    ["null", null],
    ["an id", "secret-1"],
    ["a list of ids", ["secret-1"]],
    ["an object", {}],
  ])("newId is not a function: %s", (_name, notAFunction) => {
    for (const file of FILES)
      for (const documents of DOCUMENTS)
        expectTypeError(() => readInvestmentFile(file, documents, TODAY, cast(notAFunction)));
  });
});

describe("IF11 newId must give a valid id that nothing has yet", () => {
  // Two new funds and three movements: the calls 1 and 2 are for the funds, and 3 to 5 for the movements.
  const FILE = utf8(fileOf(P, pOf("Secret fund"), P));
  const read = (documents: readonly unknown[], ...ids: readonly unknown[]) =>
    readInvestmentFile(FILE, documents, TODAY, idsOf(...ids));

  it.each<[string, unknown]>([
    ["undefined", undefined],
    ["null", null],
    ["a number", 987_654],
    ["an empty text", ""],
    ["capital letters", "SECRET"],
    ["a space", "secret 1"],
    ["a line end", "secret\n"],
    ["a hyphen at the start", "-secret"],
    ["65 characters", "secret".padEnd(65, "x")],
    ["a list with an id", ["secret"]],
  ])("not the form of an id, for a fund and for a movement: %s", (_name, id) => {
    expectTypeError(() => read([], id, "b", "c", "d", "e"));
    expectTypeError(() => read([], "a", "b", "c", "d", id));
  });

  it("an id of 64 characters is accepted", () => {
    const longest = "x".repeat(64);
    expect(read([], longest, "b", "c", "d", "0-")).toMatchObject({ ok: true });
    expect(read([], "a", "b", "c", "d", longest)).toMatchObject({ ok: true });
  });

  it("an id that this result already has, as a fund or as a movement", () => {
    expectTypeError(() => read([], "secret", "secret", "c", "d", "e"));
    expectTypeError(() => read([], "secret", "b", "secret", "d", "e"));
    expectTypeError(() => read([], "a", "b", "secret", "d", "secret"));
  });

  it.each([
    ["the id of a fund that counts", [fund("C")], "fund-c"],
    ["the id of a withdrawn fund", [fund("C"), noFund("C")], "fund-c"],
    ["the id of a movement that counts", [fund("C"), purchaseOf("secret", "fund-c")], "secret"],
    [
      "the id of a withdrawn movement",
      [fund("C"), purchaseOf("secret", "fund-c"), noMovement("secret")],
      "secret",
    ],
    ["the id of a movement that never had content", [noMovement("secret")], "secret"],
  ])("an id that a stored document has: %s", (_name, entries, id) => {
    const documents = entries.map(stored);
    expect(read(documents, "a", "b", "c", "d", "e")).toMatchObject({ ok: true });
    expectTypeError(() => read(documents, id, "b", "c", "d", "e"));
    expectTypeError(() => read(documents, "a", "b", "c", "d", id));
  });

  it("an error that newId throws is not caught", () => {
    const error = new RangeError("no more ids");
    const throwing = (): never => {
      throw error;
    };
    let thrown: unknown = null;
    try {
      readInvestmentFile(FILE, [], TODAY, throwing);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBe(error);
    // A file that is refused, or that adds no fund and no movement, asks for no id.
    const wrong = utf8(fileOf(P, "x"));
    expect(readInvestmentFile(wrong, [], TODAY, throwing)).toStrictEqual(wrongRows([3, "columns"]));
  });
});

describe("IF11 no argument is changed", () => {
  it("the bytes and the documents stay the same, and frozen documents are accepted", () => {
    expect(ALL_EXAMPLES.length).toBeGreaterThan(0);
    for (const { name, file, documents, expected } of ALL_EXAMPLES) {
      const original = typeof file === "string" ? utf8(file) : file;
      const bytes = original.slice();
      const list = structuredClone(documents);
      const call = () => readInvestmentFile(bytes, list, TODAY, countingIds().newId);
      expect(call(), name).toStrictEqual(expected);
      expect(Buffer.compare(bytes, original), name).toBe(0);
      expect(list, name).toStrictEqual(documents);
      deepFreeze(list);
      expect(call(), name).toStrictEqual(expected);
    }
  }, 20_000);

  it("only the bytes that the Uint8Array shows are read; a Buffer is a Uint8Array too", () => {
    const around = utf8(`x${EXAMPLE}x`);
    for (const bytes of [around.subarray(1, -1), Buffer.from(EXAMPLE)])
      expect(readInvestmentFile(bytes, [], TODAY, countingIds().newId)).toStrictEqual(
        added(EXAMPLE_DRAFTS),
      );
  });
});
