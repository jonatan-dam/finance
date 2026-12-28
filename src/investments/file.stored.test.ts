// T140 investments: a file against the stored documents (src/investments/SPEC.md § File: Which fund a row means, Entries
// that are stored already; acceptance criteria IF7, IF9 and IF10). Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  added,
  callsFor,
  CHANGED_M1,
  COMPOSED,
  DECOMPOSED,
  example,
  type FileExample,
  fileOf,
  forFund,
  newFund,
  O,
  P,
  pOf,
  purchaseOf,
  readFile,
  STORED_MOVEMENTS,
  STORED_OPENINGS_AND_VALUES,
  V,
  WHICH_FUND,
  wrongRows,
} from "../../tests/helpers/investment-files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fund,
  noFund,
  noMovement,
  noOpening,
  opening,
  value,
} from "../../tests/helpers/investments.js";

function expectResult({ file, documents, expected }: FileExample): void {
  expect(readFile(file, documents)).toStrictEqual({ result: expected, calls: callsFor(expected) });
}

describe("IF7 a row means the fund that has its name, or a new one", () => {
  it.each(WHICH_FUND)("$name", expectResult);

  it.each([
    example(
      "a stored name that is not in NFC is the same name",
      fileOf(pOf(COMPOSED)),
      [fund("A", DECOMPOSED)],
      added([purchaseOf("id-1")]),
    ),
    example(
      "a former name that is not in NFC is the same name",
      fileOf(pOf(COMPOSED)),
      [fund("A", DECOMPOSED), fund("A", "Example fund D")],
      wrongRows([2, "former-fund"]),
    ),
    example(
      "a fund that was withdrawn and is back",
      fileOf(P),
      [fund("A"), noFund("A"), fund("A")],
      added([purchaseOf("id-1")]),
    ),
    example(
      "two funds had the name, and one of them was withdrawn",
      fileOf(P),
      [fund("A"), fund("B", "Example fund A"), noFund("A")],
      added([purchaseOf("id-1", "fund-b")]),
    ),
    example(
      "the text of a group is no name of a fund",
      fileOf(pOf("Stocks")),
      [fund("A", "Example fund A", "Stocks")],
      added([newFund("id-1", "Stocks"), purchaseOf("id-2", "id-1")]),
    ),
  ])("$name", expectResult);
});

describe("IF9 movements that are stored already are counted", () => {
  it.each(STORED_MOVEMENTS)("$name", expectResult);

  it.each([
    example(
      "a movement that was changed and is back counts once",
      fileOf(P, P),
      [fund("A"), purchaseOf("m1"), CHANGED_M1, purchaseOf("m1")],
      added([purchaseOf("id-1")], [[2, "stored"]]),
    ),
    example(
      "a withdrawn movement counts once, also when two of its documents have the content",
      fileOf(P, P),
      [fund("A"), purchaseOf("m1"), CHANGED_M1, purchaseOf("m1"), noMovement("m1")],
      added([purchaseOf("id-1")], [[2, "corrected"]]),
    ),
    example(
      "the rows are counted in the order of the file, also with other rows between them",
      fileOf(P, V, P, O, P, P),
      [
        fund("A"),
        purchaseOf("m1"),
        purchaseOf("m2"),
        CHANGED_M1,
        purchaseOf("m3"),
        noMovement("m3"),
      ],
      added(
        [value("A", "01-31", 110_000), opening("A", "2029-12-31", 500_000), purchaseOf("id-1")],
        [
          [2, "stored"],
          [4, "corrected"],
          [6, "corrected"],
        ],
      ),
    ),
    example(
      "a movement stays that of its fund when the fund gets another name",
      fileOf(pOf("Example fund D")),
      [fund("A"), purchaseOf("m1"), fund("A", "Example fund D")],
      added([], [[2, "stored"]]),
    ),
  ])("$name", expectResult);
});

describe("IF10 an opening or a value that is stored already", () => {
  it.each(STORED_OPENINGS_AND_VALUES)("$name", expectResult);

  it.each([
    example(
      "the opening counts",
      fileOf(O),
      [fund("A"), opening("A", "2029-12-31", 500_000)],
      added([], [[2, "stored"]]),
    ),
    example(
      "the opening was withdrawn",
      fileOf(O),
      [fund("A"), opening("A", "2029-12-31", 500_000), noOpening("A")],
      added([], [[2, "corrected"]]),
    ),
    example(
      "another opening was withdrawn",
      fileOf(O),
      [fund("A"), opening("A", "2029-11-30", 500_000), noOpening("A")],
      added([opening("A", "2029-12-31", 500_000)]),
    ),
    example(
      "an opening with an unknown amount got an amount",
      fileOf("Example fund A;opening;2029-12-31;"),
      [fund("A"), opening("A", "2029-12-31", null), opening("A", "2029-12-31", 500_000)],
      added([], [[2, "corrected"]]),
    ),
    example(
      "an opening of 0 is not an opening with an unknown amount",
      fileOf("Example fund A;opening;2029-12-31;"),
      [fund("A"), opening("A", "2029-12-31", 0)],
      wrongRows([2, "differs-from-stored"]),
    ),
    example(
      "a value of 0 is stored, and is no withdrawn value",
      fileOf(V.replace(";1100", ";0")),
      [fund("A"), value("A", "01-31", 0)],
      added([], [[2, "stored"]]),
    ),
    example(
      "a value that was withdrawn is not a value of 0",
      fileOf(V.replace(";1100", ";0")),
      [fund("A"), value("A", "01-31", 110_000), value("A", "01-31", null)],
      added([value("A", "01-31", 0)]),
    ),
    example(
      "a value that was changed and is back counts",
      fileOf(V),
      [
        fund("A"),
        value("A", "01-31", 110_000),
        value("A", "01-31", 120_000),
        value("A", "01-31", 110_000),
      ],
      added([], [[2, "stored"]]),
    ),
    example(
      "a value and an opening of another fund or day do not matter",
      fileOf(V, O),
      [
        fund("A"),
        fund("B"),
        value("B", "01-31", 120_000),
        value("A", "02-28", 120_000),
        opening("B", "2029-12-31", 600_000),
      ],
      added([value("A", "01-31", 110_000), opening("A", "2029-12-31", 500_000)]),
    ),
    example(
      "rows for a stored fund that has no such entry, and for a new fund",
      fileOf(V, V.replace("fund A", "fund B")),
      [fund("A")],
      added([
        newFund("id-1", "Example fund B"),
        value("A", "01-31", 110_000),
        forFund("id-1", value("B", "01-31", 110_000)),
      ]),
    ),
  ])("$name", expectResult);
});
