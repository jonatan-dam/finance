// T140 investments: a whole file (src/investments/SPEC.md § File: Form of the file, Rules for the whole file, Result;
// acceptance criteria IF2, IF3, IF4 and IF8). Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  added,
  callsFor,
  EXAMPLE,
  EXAMPLE_DRAFTS,
  EXAMPLE_ROWS,
  fileOf,
  FORMS,
  forFund,
  HEADER,
  MOST_BYTES,
  MOST_ROWS,
  newFund,
  P,
  purchaseOf,
  readFile,
  refused,
  REFUSED_FILES,
  SAME_FILE_TWICE,
  spaced,
  utf8,
  V,
  withBytes,
  wrongRows,
} from "../../tests/helpers/investment-files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fund, movement, stored, value } from "../../tests/helpers/investments.js";

describe("IF2 the example gives its documents in the order of the SPEC", () => {
  it("FF1 gives the 7 documents, the two new funds and no skipped row, with 4 calls of newId", () => {
    const { result, calls } = readFile(EXAMPLE);
    expect(result).toStrictEqual({
      ok: true,
      value: {
        documents: [
          {
            version: 1,
            kind: "fund",
            fundId: "id-1",
            fund: { name: "Example fund A", group: null },
          },
          {
            version: 1,
            kind: "fund",
            fundId: "id-2",
            fund: { name: "Example fund B", group: null },
          },
          {
            version: 1,
            kind: "opening",
            fundId: "id-1",
            opening: { day: "2029-12-31", paidIn: 1_000_000 },
          },
          {
            version: 1,
            kind: "movement",
            movementId: "id-3",
            movement: { fundId: "id-1", type: "purchase", day: "2030-01-10", amount: 50_000 },
          },
          { version: 1, kind: "value", fundId: "id-1", day: "2030-01-31", value: 1_100_050 },
          {
            version: 1,
            kind: "opening",
            fundId: "id-2",
            opening: { day: "2029-12-31", paidIn: null },
          },
          {
            version: 1,
            kind: "movement",
            movementId: "id-4",
            movement: { fundId: "id-2", type: "payout", day: "2030-04-10", amount: 3_000 },
          },
        ],
        newFunds: ["Example fund A", "Example fund B"],
        skipped: [],
      },
    });
    expect(calls).toBe(4);
  });

  it("new funds come first, in the order of their first row, and then the entries in the order of the rows", () => {
    const rows = [
      "Example fund C;purchase;2030-03-10;500",
      "Example fund B;value;2030-02-28;1100",
      "Example fund A;sale;2030-01-10;500",
      "Example fund C;value;2030-01-31;1100",
      "Example fund B;purchase;2030-01-10;500",
    ];
    expect(readFile(fileOf(...rows), [fund("B")].map(stored)).result).toStrictEqual(
      added([
        newFund("id-1", "Example fund C"),
        newFund("id-2", "Example fund A"),
        forFund("id-1", movement("id-3", "purchase", "C", "03-10", 50_000)),
        value("B", "02-28", 110_000),
        purchaseOf("id-4", "id-2", "sale"),
        forFund("id-1", value("C", "01-31", 110_000)),
        purchaseOf("id-5", "fund-b"),
      ]),
    );
  });
});

describe("IF3 another form of the same file gives the same result", () => {
  it.each(FORMS)("$name", ({ file, expected }) => {
    expect(readFile(file)).toStrictEqual({ result: expected, calls: 4 });
  });

  it.each([
    ["with tabs around each field", spaced(EXAMPLE, "\t")],
    ["with no-break spaces around each field", spaced(EXAMPLE, "\u00A0")],
    ["with a CR before each semicolon", EXAMPLE.replaceAll(";", "\r;")],
    ["with some lines that end with LF and some with CRLF", EXAMPLE.replace(/500\n/, "500\r\n")],
  ])("the example %s", (_name, file) => {
    expect(readFile(file)).toStrictEqual({ result: added(EXAMPLE_DRAFTS), calls: 4 });
  });

  it("empty lines have nothing but white space and semicolons; they are skipped, and counted as lines", () => {
    const empty = ["", ";", ";;;", ";;;;;;", " \t", " ; ;\t;\r", "\uFEFF"];
    expect(readFile(fileOf(...empty, ...EXAMPLE_ROWS)).result).toStrictEqual(added(EXAMPLE_DRAFTS));
    // The header is line 1, so the wrong row after the empty lines is line 9.
    expect(readFile(fileOf(...empty, "x")).result).toStrictEqual(wrongRows([9, "columns"]));
  });

  it.each([
    ["CR", "\r"],
    ["a vertical tab", "\u000B"],
    ["a form feed", "\u000C"],
    ["U+0085", "\u0085"],
    ["U+2028", "\u2028"],
  ])("%s ends no line", (_name, character) => {
    // Two rows with it between them are one line of 7 fields; inside a name it breaks the text rule.
    const file = fileOf(`${P}${character}${P}`, P.replace(" ", character));
    expect(readFile(file).result).toStrictEqual(wrongRows([2, "columns"], [3, "fund"]));
  });
});

describe("IF4 a file that is refused as a whole gives the first error of the table", () => {
  it.each(REFUSED_FILES)("$name", ({ file, documents, expected }) => {
    expect(readFile(file, documents)).toStrictEqual({ result: expected, calls: 0 });
  });

  it("a file of exactly MAX_FILE_BYTES bytes is accepted, and one with one byte more is too large", () => {
    const largest = EXAMPLE.padEnd(MOST_BYTES, " ");
    expect(utf8(largest)).toHaveLength(MOST_BYTES);
    expect(readFile(largest).result).toStrictEqual(added(EXAMPLE_DRAFTS));
    expect(readFile(`${largest} `).result).toStrictEqual(refused("too-large"));
  });

  it("bytes are counted, not characters", () => {
    const file = `${EXAMPLE}${"\u00A0".repeat(MOST_BYTES / 2)}`;
    expect(file.length).toBeLessThan(MOST_BYTES);
    expect(readFile(file).result).toStrictEqual(refused("too-large"));
  });

  it("a file with exactly MAX_FILE_ROWS rows is accepted, and one with one row more has too many", () => {
    const rows = Array.from({ length: MOST_ROWS }, () => P);
    const expected = added([
      newFund("id-1", "Example fund A"),
      ...rows.map((_row, i) => purchaseOf(`id-${String(i + 2)}`, "id-1")),
    ]);
    // The header and the empty lines are no rows.
    const { result, calls } = readFile(fileOf("", ...rows, ";;;", ""));
    expect(result).toStrictEqual(expected);
    expect(calls).toBe(callsFor(expected));
    expect(readFile(fileOf(...rows, P)).result).toStrictEqual(refused("too-many-rows"));
  }, 20_000);

  it.each([
    ["half of a surrogate pair", [0xed, 0xa0, 0x80]],
    ["a longer form than needed", [0xc0, 0xaf]],
    ["a character without its last byte", [0xe2, 0x82]],
  ])("bytes that are not valid UTF-8, also at the end of the file: %s", (_name, bytes) => {
    for (const text of [`${EXAMPLE}~`, `~${EXAMPLE}`, "x~"])
      expect(readFile(withBytes(text, ...bytes)).result).toStrictEqual(refused("encoding"));
  });

  it.each([
    ["a byte order mark alone", "\uFEFF"],
    ["three fields", "fund;kind;day"],
    ["another order", "fund;day;kind;amount"],
    ["quotes", '"fund";"kind";"day";"amount"'],
    ["another name", "name;kind;day;amount"],
    ["a space inside a name", "fund;kind;da y;amount"],
    ["semicolons only", ";;;"],
  ])("another header: %s", (_name, header) => {
    expect(readFile(EXAMPLE.replace(HEADER, header)).result).toStrictEqual(refused("header"));
    expect(readFile(header).result).toStrictEqual(refused("header"));
  });

  it("header and no-rows come before stored-invalid, and too-many-rows before any wrong row", () => {
    expect(readFile("x", [{}]).result).toStrictEqual(refused("header"));
    expect(readFile(HEADER, [{}]).result).toStrictEqual(refused("no-rows"));
    const wrong = Array.from({ length: MOST_ROWS + 1 }, () => "x");
    expect(readFile(fileOf(...wrong)).result).toStrictEqual(refused("too-many-rows"));
  });
});

describe("IF8 the same file twice adds nothing the second time", () => {
  it.each(SAME_FILE_TWICE)("$name", ({ file, documents, expected }) => {
    expect(readFile(file, documents)).toStrictEqual({ result: expected, calls: 0 });
  });

  it("the documents of the first call are those that the second call finds", () => {
    const first = readFile(fileOf(P, V, P)).result;
    if (!first.ok) expect.unreachable("the file is right");
    expect(first.value.documents).toHaveLength(4);
    expect(readFile(fileOf(P, V, P), first.value.documents)).toStrictEqual({
      result: added(
        [],
        [
          [2, "stored"],
          [3, "stored"],
          [4, "stored"],
        ],
      ),
      calls: 0,
    });
  });
});
