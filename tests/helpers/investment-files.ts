// Files with investment entries for the tests of src/investments (T140; src/investments/SPEC.md § File): how a file is
// written, and the examples FF1 to FF12, FU1 to FU9, FM1 to FM8, FV1 to FV9 and the tables "One wrong row" and
// "Amounts". Test code only; nothing here is the implementation. Every fund, id, day and amount is synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { MoneyResult } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/investments
import type {
  InvestmentDraft,
  InvestmentFileError,
  InvestmentFileResult,
  InvestmentRowRule,
  MovementType,
} from "../../src/investments/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/investments
import { readInvestmentFile } from "../../src/investments/index.js";
import {
  fund,
  LARGEST,
  movement,
  noFund,
  noMovement,
  opening,
  stored,
  TODAY,
  value,
} from "./investments.js";
import { deepFreeze } from "./reconcile.js";

/** The limits of a file as § File states them; IF1 checks the exported constants. */
export const MOST_BYTES = 262_144;
export const MOST_ROWS = 2_000;

export const HEADER = "fund;kind;day;amount";

/** The example of § File; its rows are lines 2 to 6. */
export const EXAMPLE_ROWS = [
  "Example fund A;opening;2029-12-31;10000",
  "Example fund A;purchase;2030-01-10;500",
  "Example fund A;value;2030-01-31;11000,50",
  "Example fund B;opening;2029-12-31;",
  "Example fund B;payout;2030-04-10;30.00",
] as const;

/** The rows "P", "V" and "O" of the examples. */
export const P = EXAMPLE_ROWS[1];
export const V = "Example fund A;value;2030-01-31;1100";
export const O = "Example fund A;opening;2029-12-31;5000";
/** The row P with another name. */
export const pOf = (name: string): string => P.replace("Example fund A", name);

/** The text of a file with the header and these rows, each with its line end. */
export const fileOf = (...rows: readonly string[]): string =>
  [HEADER, ...rows].map((line) => `${line}\n`).join("");
export const EXAMPLE = fileOf(...EXAMPLE_ROWS);

export const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

// ---- A call, and its result ----

export type FileResult = MoneyResult<InvestmentFileResult, InvestmentFileError>;

/** A source of ids that gives `id-1`, `id-2` and so on, and counts its calls. */
export function countingIds() {
  let calls = 0;
  return {
    newId: (): string => {
      calls += 1;
      return `id-${String(calls)}`;
    },
    calls: (): number => calls,
  };
}

/** What `readInvestmentFile` gives for the file, and how often it asked for an id. The documents are frozen. */
export function readFile(
  file: string | Uint8Array,
  documents: readonly unknown[] = [],
  today: string = TODAY,
): { readonly result: FileResult; readonly calls: number } {
  const ids = countingIds();
  const bytes = typeof file === "string" ? utf8(file) : file;
  const result = readInvestmentFile(bytes, deepFreeze(documents), today, ids.newId);
  return { result, calls: ids.calls() };
}

type Skipped = InvestmentFileResult["skipped"][number];

/** An accepted file: these drafts as documents, the names of the new funds among them, and the skipped rows. */
export function added(
  drafts: readonly InvestmentDraft[],
  skipped: readonly (readonly [row: number, reason: Skipped["reason"]])[] = [],
): FileResult {
  return {
    ok: true,
    value: {
      documents: drafts.map(stored),
      newFunds: drafts.flatMap((d) => (d.kind === "fund" && d.fund !== null ? [d.fund.name] : [])),
      skipped: skipped.map(([row, reason]) => ({ row, reason })),
    },
  };
}

export const refused = (kind: Exclude<InvestmentFileError["kind"], "rows">): FileResult => ({
  ok: false,
  error: { kind },
});

export const wrongRows = (
  ...rows: readonly (readonly [row: number, rule: InvestmentRowRule])[]
): FileResult => ({
  ok: false,
  error: { kind: "rows", rows: rows.map(([row, rule]) => ({ row, rule })) },
});

/** The calls of `newId` that the SPEC asks for: one for each new fund and each new movement. */
export const callsFor = (expected: FileResult): number =>
  expected.ok
    ? expected.value.documents.filter(({ kind }) => kind === "fund" || kind === "movement").length
    : 0;

// ---- Entries of a fund with any id ----

export const newFund = (fundId: string, name: string): InvestmentDraft => ({
  kind: "fund",
  fundId,
  fund: { name, group: null },
});

/** The same entry, for the fund with this id. */
export function forFund(fundId: string, draft: InvestmentDraft): InvestmentDraft {
  if (draft.kind !== "movement") return { ...draft, fundId };
  return { ...draft, movement: draft.movement && { ...draft.movement, fundId } };
}

/** The movement of the row P, for the fund with this id. */
export const purchaseOf = (
  movementId: string,
  fundId = "fund-a",
  type: MovementType = "purchase",
): InvestmentDraft => forFund(fundId, movement(movementId, type, "A", "01-10", 50_000));

// ---- The examples ----

export type FileExample = {
  readonly name: string;
  readonly file: string | Uint8Array;
  /** The stored documents. */
  readonly documents: readonly unknown[];
  readonly expected: FileResult;
};

export const example = (
  name: string,
  file: string | Uint8Array,
  entries: readonly InvestmentDraft[],
  expected: FileResult,
): FileExample => ({ name, file, documents: entries.map(stored), expected });

/** What FF1 gives: 7 documents, two of them new funds. */
export const EXAMPLE_DRAFTS: readonly InvestmentDraft[] = [
  newFund("id-1", "Example fund A"),
  newFund("id-2", "Example fund B"),
  forFund("id-1", opening("A", "2029-12-31", 1_000_000)),
  purchaseOf("id-3", "id-1"),
  forFund("id-1", value("A", "01-31", 1_100_050)),
  forFund("id-2", opening("B", "2029-12-31", null)),
  forFund("id-2", movement("id-4", "payout", "B", "04-10", 3_000)),
];

/** The text with this space on both sides of each field, an empty one at the end of a line included. */
export const spaced = (text: string, space: string): string =>
  text.replace(/[^;\n]+|(?<=;)(?=\n)/g, (field) => `${space}${field}${space}`);

/** FF2: the example in another form. */
export const FORMS: readonly FileExample[] = (
  [
    ["with CRLF", EXAMPLE.replaceAll("\n", "\r\n")],
    ["with a byte order mark", `\uFEFF${EXAMPLE}`],
    ["with two byte order marks", `\uFEFF\uFEFF${EXAMPLE}`],
    ["without an end at the last line", EXAMPLE.slice(0, -1)],
    ["with a space on both sides of each field, header included", spaced(EXAMPLE, " ")],
    ["with ;;; and an empty line at the end", `${EXAMPLE};;;\n\n`],
    [
      "with the amounts 0500,0 and 11000.5 in lines 3 and 4",
      EXAMPLE.replace(";500\n", ";0500,0\n").replace(";11000,50\n", ";11000.5\n"),
    ],
  ] as const
).map(([name, file]) => example(`FF2 the example ${name}`, file, [], added(EXAMPLE_DRAFTS)));

/** The text in UTF-8, with these bytes in place of each `~`. */
export const withBytes = (text: string, ...bytes: readonly number[]): Uint8Array =>
  Uint8Array.from([...utf8(text)].flatMap((b) => (b === 0x7e ? bytes : [b])));

const NOT_VALID: readonly unknown[] = [{}];

/** FF3 to FF9: files that are refused as a whole. */
export const REFUSED_FILES: readonly FileExample[] = [
  example(
    "FF3 one byte too many, none of it valid UTF-8",
    new Uint8Array(MOST_BYTES + 1).fill(0xff),
    [],
    refused("too-large"),
  ),
  ...(
    [
      ["the byte E6 in a name", withBytes(EXAMPLE.replace("fund B", "fund ~"), 0xe6)],
      ["the bytes FF FE 66 00", Uint8Array.of(0xff, 0xfe, 0x66, 0x00)],
    ] as const
  ).map(([name, file]) => example(`FF4 ${name}`, file, [], refused("encoding"))),
  ...(
    [
      ["an empty file", ""],
      ["the example without line 1", EXAMPLE.slice(HEADER.length + 1)],
      ["the example after an empty line", `\n${EXAMPLE}`],
      ["the example with a comma in place of each semicolon", EXAMPLE.replaceAll(";", ",")],
      ["the example with CR in place of each LF", EXAMPLE.replaceAll("\n", "\r")],
      ["the header with capital letters", EXAMPLE.replace(HEADER, "Fund;Kind;Day;Amount")],
      ["the header with a fifth field", EXAMPLE.replace(HEADER, `${HEADER};`)],
    ] as const
  ).map(([name, file]) => example(`FF5 ${name}`, file, [], refused("header"))),
  example("FF6 the header alone", HEADER, [], refused("no-rows")),
  example("FF6 the header and ;;;", fileOf(";;;"), [], refused("no-rows")),
  {
    name: "FF7 one row too many, and a stored document that is not valid",
    file: fileOf(...Array.from({ length: MOST_ROWS + 1 }, () => P)),
    documents: NOT_VALID,
    expected: refused("too-many-rows"),
  },
  {
    name: "FF8 the example, and a stored document that is not valid",
    file: EXAMPLE,
    documents: NOT_VALID,
    expected: refused("stored-invalid"),
  },
  {
    name: "FF9 a wrong row, and a stored document that is not valid",
    file: fileOf("x"),
    documents: NOT_VALID,
    expected: refused("stored-invalid"),
  },
];

export const FF10: FileExample = example(
  "FF10 two wrong rows, and an empty line between them",
  fileOf(P, "Example fund A;fee;2030-01-10;500", "", "Example fund A;purchase;2030-02-30;x"),
  [],
  wrongRows([3, "kind"], [5, "day"]),
);

const ALL_STORED = [2, 3, 4, 5, 6].map((row) => [row, "stored"] as const);

/** FF11 and FF12: the same file twice. */
export const SAME_FILE_TWICE: readonly FileExample[] = [
  example("FF11 the example again", EXAMPLE, EXAMPLE_DRAFTS, added([], ALL_STORED)),
  example(
    "FF12 the example again, with one more row",
    `${EXAMPLE}Example fund B;value;2030-04-30;2000\n`,
    EXAMPLE_DRAFTS,
    added([forFund("id-2", value("B", "04-30", 200_000))], ALL_STORED),
  ),
];

/** A name of 101 letters. */
const LONG_NAME = "a".repeat(101);

/** The table "One wrong row", without `repeated`. */
export const WRONG_ROWS: readonly (readonly [InvestmentRowRule, string])[] = [
  ["quote", '"Example fund A";purchase;2030-01-10;500'],
  ["quote", '"Example; fund A";purchase;2030-01-10;500'],
  ["columns", "Example fund A;purchase;2030-01-10"],
  ["columns", "Example fund A;purchase;2030-01-10;500;"],
  ["columns", "Example fund A;purchase;2030-01-10;1;000"],
  ["fund", ";purchase;2030-01-10;500"],
  ["fund", `${LONG_NAME};purchase;2030-01-10;500`],
  ["kind", "Example fund A;Purchase;2030-01-10;500"],
  ["kind", "Example fund A;fee;2030-01-10;500"],
  ["kind", "Example fund A;;2030-01-10;500"],
  ["kind", "Example fund A;fee;2030-02-30;500"],
  ["day", "Example fund A;purchase;10.01.2030;500"],
  ["day", "Example fund A;purchase;2030-02-30;500"],
  ["day", "Example fund A;purchase;;500"],
  ["day-in-future", "Example fund A;purchase;2030-07-01;x"],
];

/** The table "One wrong row", with fund A stored. */
export const ONE_WRONG_ROW: readonly FileExample[] = [
  ...WRONG_ROWS.map(([rule, row]) =>
    example(
      `${rule}: ${row.replace(LONG_NAME, "101 letters a")}`,
      fileOf(row),
      [fund("A")],
      wrongRows([2, rule]),
    ),
  ),
  ...[V, "Example fund A;opening;2029-12-31;"].map((row) =>
    example(`repeated: ${row}, twice`, fileOf(row, row), [fund("A")], wrongRows([3, "repeated"])),
  ),
];

/** One row for fund A on 2030-01-10, and its entry; "amount": the row breaks that rule. */
export function amountExample(
  kind: "opening" | "value" | MovementType,
  text: string,
  amount: number | null | "amount",
): FileExample {
  const entry = (ore: number | null): InvestmentDraft => {
    if (kind === "opening") return opening("A", "01-10", ore);
    if (ore === null) throw new Error("test helper: only an opening has an unknown amount");
    if (kind === "value") return value("A", "01-10", ore);
    return movement("id-1", kind, "A", "01-10", ore);
  };
  return example(
    `${kind} "${text}"`,
    fileOf(`Example fund A;${kind};2030-01-10;${text}`),
    [fund("A")],
    amount === "amount" ? wrongRows([2, "amount"]) : added([entry(amount)]),
  );
}

/** The table "Amounts". */
export const AMOUNTS: readonly FileExample[] = [
  ...["500", "500,00", "500.0", "0500"].map((text) => amountExample("purchase", text, 50_000)),
  amountExample("purchase", "0,01", 1),
  amountExample("purchase", "1000000000", LARGEST),
  ...[
    "",
    "0",
    "0,00",
    "-500",
    "+500",
    "1 000",
    "1.000",
    "1,000",
    "1.000,00",
    "5,",
    ",5",
    "500 kr",
    "5e2",
    "1000000000,01",
    "0".repeat(13),
  ].map((text) => amountExample("purchase", text, "amount")),
  amountExample("opening", "0", 0),
  amountExample("value", "0", 0),
  amountExample("opening", "", null),
  amountExample("value", "", "amount"),
  amountExample("value", "-1", "amount"),
];

/** One name in two Unicode forms: the second one is NFC. */
export const DECOMPOSED = "Example fund e\u0301";
export const COMPOSED = "Example fund \u00E9";

/** FU1 to FU9: which fund a row means. */
export const WHICH_FUND: readonly FileExample[] = [
  example(
    "FU1 the fund that has the name",
    fileOf(P),
    [fund("A", "Example fund A", "Stocks")],
    added([purchaseOf("id-1")]),
  ),
  example(
    "FU2 no fund ever had the name",
    fileOf(P),
    [fund("B")],
    added([newFund("id-1", "Example fund A"), purchaseOf("id-2", "id-1")]),
  ),
  example(
    "FU3 the fund was renamed",
    fileOf(P),
    [fund("A"), fund("A", "Example fund D")],
    wrongRows([2, "former-fund"]),
  ),
  example(
    "FU4 the fund was withdrawn",
    fileOf(P),
    [fund("A"), noFund("A")],
    wrongRows([2, "former-fund"]),
  ),
  example(
    "FU5 another fund has the name now",
    fileOf(P),
    [fund("A"), fund("A", "Example fund D"), fund("B", "Example fund A")],
    added([purchaseOf("id-1", "fund-b")]),
  ),
  example(
    "FU6 two funds have the name",
    fileOf(P),
    [fund("A"), fund("B"), fund("B", "Example fund A")],
    wrongRows([2, "ambiguous-fund"]),
  ),
  example(
    "FU7 the name in small letters is another name",
    fileOf(pOf("example fund a")),
    [fund("A")],
    added([newFund("id-1", "example fund a"), purchaseOf("id-2", "id-1")]),
  ),
  example(
    "FU8 the name in another Unicode form is the same name",
    fileOf(pOf(DECOMPOSED)),
    [fund("A", COMPOSED)],
    added([purchaseOf("id-1")]),
  ),
  example(
    "FU9 a new name in two Unicode forms is one fund",
    fileOf(pOf(DECOMPOSED), pOf(COMPOSED)),
    [],
    added([newFund("id-1", COMPOSED), purchaseOf("id-2", "id-1"), purchaseOf("id-3", "id-1")]),
  ),
];

/** The movement `m1` of the row P, corrected to another amount. */
export const CHANGED_M1 = movement("m1", "purchase", "A", "01-10", 60_000);

/** FM1 to FM8: movements that are stored already. */
export const STORED_MOVEMENTS: readonly FileExample[] = [
  example(
    "FM1 two equal rows, no movement stored",
    fileOf(P, P),
    [fund("A")],
    added([purchaseOf("id-1"), purchaseOf("id-2")]),
  ),
  example(
    "FM2 two equal rows, one such movement counts",
    fileOf(P, P),
    [fund("A"), purchaseOf("m1")],
    added([purchaseOf("id-1")], [[2, "stored"]]),
  ),
  example(
    "FM3 one row, two such movements count",
    fileOf(P),
    [fund("A"), purchaseOf("m1"), purchaseOf("m2")],
    added([], [[2, "stored"]]),
  ),
  example(
    "FM4 the movement was changed",
    fileOf(P),
    [fund("A"), purchaseOf("m1"), CHANGED_M1],
    added([], [[2, "corrected"]]),
  ),
  example(
    "FM5 the movement was withdrawn",
    fileOf(P),
    [fund("A"), purchaseOf("m1"), noMovement("m1")],
    added([], [[2, "corrected"]]),
  ),
  example(
    "FM6 three equal rows, one such movement counts and one was withdrawn",
    fileOf(P, P, P),
    [fund("A"), purchaseOf("m1"), noMovement("m1"), purchaseOf("m2")],
    added(
      [purchaseOf("id-1")],
      [
        [2, "stored"],
        [3, "corrected"],
      ],
    ),
  ),
  example(
    "FM7 the movement was corrected to another fund",
    fileOf(P, pOf("Example fund B")),
    [fund("A"), fund("B"), purchaseOf("m1"), purchaseOf("m1", "fund-b")],
    added(
      [],
      [
        [2, "corrected"],
        [3, "stored"],
      ],
    ),
  ),
  example(
    "FM8 movements with another amount, day, type or fund",
    fileOf(P),
    [
      fund("A"),
      fund("B"),
      movement("m1", "purchase", "A", "01-10", 50_001),
      movement("m2", "purchase", "A", "01-11", 50_000),
      purchaseOf("m3", "fund-a", "sale"),
      purchaseOf("m4", "fund-b"),
    ],
    added([purchaseOf("id-1")]),
  ),
];

/** FV1 to FV9: openings and values that are stored already. */
export const STORED_OPENINGS_AND_VALUES: readonly FileExample[] = [
  example(
    "FV1 the value counts",
    fileOf(V),
    [fund("A"), value("A", "01-31", 110_000)],
    added([], [[2, "stored"]]),
  ),
  example(
    "FV2 the value was changed",
    fileOf(V),
    [fund("A"), value("A", "01-31", 110_000), value("A", "01-31", 120_000)],
    added([], [[2, "corrected"]]),
  ),
  example(
    "FV3 the value was withdrawn",
    fileOf(V),
    [fund("A"), value("A", "01-31", 110_000), value("A", "01-31", null)],
    added([], [[2, "corrected"]]),
  ),
  example(
    "FV4 another value counts",
    fileOf(V),
    [fund("A"), value("A", "01-31", 120_000)],
    wrongRows([2, "differs-from-stored"]),
  ),
  example(
    "FV5 another value was withdrawn",
    fileOf(V),
    [fund("A"), value("A", "01-31", 120_000), value("A", "01-31", null)],
    added([value("A", "01-31", 110_000)]),
  ),
  example(
    "FV6 the opening was changed to another day",
    fileOf(O),
    [fund("A"), opening("A", "2029-12-31", 500_000), opening("A", "2029-11-30", 500_000)],
    added([], [[2, "corrected"]]),
  ),
  example(
    "FV7 an opening of another day counts",
    fileOf(O),
    [fund("A"), opening("A", "2029-11-30", 500_000)],
    wrongRows([2, "differs-from-stored"]),
  ),
  example(
    "FV8 an opening with an unknown amount counts",
    fileOf(O),
    [fund("A"), opening("A", "2029-12-31", null)],
    wrongRows([2, "differs-from-stored"]),
  ),
  example(
    "FV9 the row and the opening that counts both have an unknown amount",
    fileOf("Example fund A;opening;2029-12-31;"),
    [fund("A"), opening("A", "2029-12-31", null)],
    added([], [[2, "stored"]]),
  ),
];

export const ALL_EXAMPLES: readonly FileExample[] = [
  example("FF1 the example", EXAMPLE, [], added(EXAMPLE_DRAFTS)),
  ...FORMS,
  ...REFUSED_FILES,
  FF10,
  ...SAME_FILE_TWICE,
  ...ONE_WRONG_ROW,
  ...AMOUNTS,
  ...WHICH_FUND,
  ...STORED_MOVEMENTS,
  ...STORED_OPENINGS_AND_VALUES,
];
