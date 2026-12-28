// T140 investments: the rows of a file and their amounts (src/investments/SPEC.md § File: Form of the file, Rules for a
// row; acceptance criteria IF5 and IF6). Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  added,
  amountExample,
  AMOUNTS,
  callsFor,
  COMPOSED,
  DECOMPOSED,
  FF10,
  fileOf,
  newFund,
  O,
  ONE_WRONG_ROW,
  P,
  pOf,
  purchaseOf,
  readFile,
  V,
  wrongRows,
} from "../../tests/helpers/investment-files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fund, LARGEST, movement, stored, TODAY, value } from "../../tests/helpers/investments.js";

const FUND_A = [stored(fund("A"))];

describe("IF5 a wrong row is reported by its line number and the first rule that it breaks", () => {
  it.each(ONE_WRONG_ROW)("$name", ({ file, documents, expected }) => {
    expect(readFile(file, documents)).toStrictEqual({ result: expected, calls: 0 });
  });

  it("FF10 gives each wrong row once, by line number, and newId is not called", () => {
    expect(readFile(FF10.file)).toStrictEqual({ result: FF10.expected, calls: 0 });
  });

  it.each([
    ["quote before columns", '"', "quote"],
    ["quote, in another field than the name", 'Example fund A;purchase;2030-01-10;"500"', "quote"],
    ["quote, inside a name", 'Example "fund" A;purchase;2030-01-10;500', "quote"],
    ["columns before fund", ";fee;x", "columns"],
    ["fund before kind", ";fee;2030-01-10;500", "fund"],
    ["kind before amount", "Example fund A;fee;2030-01-10;x", "kind"],
    ["day before amount", "Example fund A;purchase;x;x", "day"],
    ["day-in-future, with a right amount", "Example fund A;value;2030-07-01;500", "day-in-future"],
  ] as const)("%s", (_name, row, rule) => {
    expect(readFile(fileOf(P, row), FUND_A).result).toStrictEqual(wrongRows([3, rule]));
  });

  it("amount before ambiguous-fund and former-fund, and these two before repeated", () => {
    const wrongAmount = V.replace(";1100", ";x");
    const twoWithTheName = [fund("A"), fund("B", "Example fund A")].map(stored);
    const renamed = [fund("A"), fund("A", "Example fund D")].map(stored);
    for (const [documents, rule] of [
      [twoWithTheName, "ambiguous-fund"],
      [renamed, "former-fund"],
    ] as const)
      expect(readFile(fileOf(wrongAmount, V, V), documents).result).toStrictEqual(
        wrongRows([2, "amount"], [3, rule], [4, rule]),
      );
  });

  it.each([
    ["U+0000", "\u0000"],
    ["U+007F", "\u007F"],
    ["U+200B", "\u200B"],
    ["U+200E", "\u200E"],
    ["U+202E", "\u202E"],
    ["U+2066", "\u2066"],
    ["U+FEFF inside the name", "\uFEFF"],
  ])("fund: a name with %s", (_name, character) => {
    const row = pOf(`Example${character}fund A`);
    expect(readFile(fileOf(row)).result).toStrictEqual(wrongRows([2, "fund"]));
  });

  it("fund: the longest name has 100 characters after the text rule", () => {
    for (const [name, inDocument] of [
      ["a".repeat(100), "a".repeat(100)],
      ["e\u0301".repeat(100), "\u00E9".repeat(100)],
    ] as const)
      expect(readFile(fileOf(pOf(name))).result).toStrictEqual(
        added([newFund("id-1", inDocument), purchaseOf("id-2", "id-1")]),
      );
    const tooLong = pOf("e\u0301".repeat(101));
    expect(readFile(fileOf(tooLong)).result).toStrictEqual(wrongRows([2, "fund"]));
  });

  it.each(["PURCHASE", "fund", "movement", "buy", "constructor", "purchase sale"])(
    "kind: %s is none of the five",
    (kind) => {
      const row = `Example fund A;${kind};2030-01-10;500`;
      expect(readFile(fileOf(row), FUND_A).result).toStrictEqual(wrongRows([2, "kind"]));
    },
  );

  it.each(["2030-1-10", "30-01-10", "2030-01-10T00:00", "20300110", "2029-02-29", "2030-13-01"])(
    "day: %s is no calendar date YYYY-MM-DD",
    (day) => {
      const row = `Example fund A;purchase;${day};500`;
      expect(readFile(fileOf(row), FUND_A).result).toStrictEqual(wrongRows([2, "day"]));
    },
  );

  it("day-in-future: today and earlier days are allowed, the day after today is not", () => {
    for (const day of [TODAY, "2028-02-29", "0000-01-01"])
      expect(readFile(fileOf(`Example fund A;purchase;${day};500`), FUND_A).result).toStrictEqual(
        added([movement("id-1", "purchase", "A", day, 50_000)]),
      );
    expect(readFile(fileOf(P), FUND_A, "2030-01-10").result).toStrictEqual(
      added([purchaseOf("id-1")]),
    );
    expect(readFile(fileOf(P), FUND_A, "2030-01-09").result).toStrictEqual(
      wrongRows([2, "day-in-future"]),
    );
  });
});

describe("IF5 repeated: a second opening of a fund, or a second value of a fund and day", () => {
  it("also with another amount, and an opening also with another day", () => {
    const rows = [
      V,
      O,
      "Example fund A;value;2030-01-31;1200",
      "Example fund A;opening;2029-11-30;5000",
      V,
    ];
    expect(readFile(fileOf(...rows), FUND_A).result).toStrictEqual(
      wrongRows([4, "repeated"], [5, "repeated"], [6, "repeated"]),
    );
  });

  it("not for another day or another fund, and not for movements", () => {
    const rows = [
      V,
      "Example fund A;value;2030-02-28;1100",
      "Example fund B;value;2030-01-31;1100",
    ];
    const documents = [fund("A"), fund("B")].map(stored);
    expect(readFile(fileOf(...rows, P, P), documents).result).toStrictEqual(
      added([
        value("A", "01-31", 110_000),
        value("A", "02-28", 110_000),
        value("B", "01-31", 110_000),
        purchaseOf("id-1"),
        purchaseOf("id-2"),
      ]),
    );
  });

  it("not after an earlier row that breaks one of the rules 1 to 9", () => {
    const rows = [`${V};`, V.replace(";1100", ";-1"), V.replace("2030-01-31", "2030-01-32"), V];
    expect(readFile(fileOf(...rows), FUND_A).result).toStrictEqual(
      wrongRows([2, "columns"], [3, "amount"], [4, "day"]),
    );
  });

  it("also after an earlier row that is stored, or that differs from what is stored", () => {
    const withValue = (amount: number) => [...FUND_A, stored(value("A", "01-31", amount))];
    expect(readFile(fileOf(V, V), withValue(110_000)).result).toStrictEqual(
      wrongRows([3, "repeated"]),
    );
    expect(readFile(fileOf(V, V), withValue(120_000)).result).toStrictEqual(
      wrongRows([2, "differs-from-stored"], [3, "repeated"]),
    );
  });

  it("also for a new fund, with its name in two Unicode forms", () => {
    const rows = [DECOMPOSED, COMPOSED].map((name) => V.replace("Example fund A", name));
    expect(readFile(fileOf(...rows)).result).toStrictEqual(wrongRows([3, "repeated"]));
  });
});

describe("IF6 an amount is read exactly, or the row is wrong", () => {
  it.each(AMOUNTS)("$name", ({ file, documents, expected }) => {
    expect(readFile(file, documents)).toStrictEqual({
      result: expected,
      calls: callsFor(expected),
    });
  });

  it.each([
    amountExample("purchase", "5,5", 550),
    amountExample("purchase", "5.50", 550),
    // Each of these is another number of øre when it is read as a floating-point number and cut off.
    amountExample("sale", "1,15", 115),
    amountExample("payout", "4.35", 435),
    amountExample("value", "1234567,89", 123_456_789),
    amountExample("opening", "0,29", 29),
    // 12 digits are allowed, and 13 are not.
    amountExample("purchase", "000000000500", 50_000),
    amountExample("purchase", "0000000000500", "amount"),
    amountExample("purchase", "0,001", "amount"),
    amountExample("purchase", "\uFF15", "amount"), // a digit, but none of 0 to 9
    amountExample("purchase", "Infinity", "amount"),
    // The limits, for each kind.
    amountExample("sale", "0", "amount"),
    amountExample("payout", "0,00", "amount"),
    amountExample("sale", "", "amount"),
    amountExample("payout", "", "amount"),
    amountExample("opening", "1000000000", LARGEST),
    amountExample("value", "1000000000", LARGEST),
    amountExample("opening", "1000000000,01", "amount"),
    amountExample("value", "1000000000,01", "amount"),
    amountExample("opening", "-1", "amount"),
  ])("$name, more forms and limits", ({ file, documents, expected }) => {
    expect(readFile(file, documents).result).toStrictEqual(expected);
  });
});
