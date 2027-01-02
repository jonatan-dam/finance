// T214 planner-web: the page of one fund (src/planner-web/SPEC.md § Investments, Fund page and Texts for figures; criterion
// W123, examples J6 and J7). In the texts below a space between digits and before `kr` and `%` stands for U+00A0, as in the
// SPEC's tables. Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type HtmlElement, textLines } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { IO, movement, opening, value } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_MARKS,
  BEFORE_OPENING,
  below,
  COUNTS,
  coveredText,
  ENTRIES_NOTE,
  figureElement,
  figures,
  FUND_NOTE,
  fundDocs,
  fundPageOf,
  J1,
  J2,
  J4,
  J6_LATER,
  laterText,
  lineAfter,
  linksIn,
  marks,
  nb,
  NOTES,
  overviewOf,
  paragraphs,
  pathsInOrder,
  placesOf,
  tableOf,
  tables,
  textBefore,
  titleOf,
  UNKNOWN,
} from "../../tests/helpers/planner-web-investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { signedIn } from "../../tests/helpers/planner-web.js";

/** The page of fund A with these documents. */
const shown = async (documents: readonly unknown[]): Promise<HtmlElement> =>
  fundPageOf(await signedIn(), documents);

const OPENING = "Opening holding";
const MOVEMENTS = "Movements";
const VALUES = "Values";
const COLUMNS = {
  [OPENING]: ["Day", "Paid in", "Change"],
  [MOVEMENTS]: ["Day", "Type", "Amount", "How it counts", "Change"],
  [VALUES]: ["Day", "Value", "How it counts", "Change"],
} as const;
const EMPTY = {
  [OPENING]: "No opening holding is entered.",
  [MOVEMENTS]: "No movements are entered.",
  [VALUES]: "No values are entered.",
} as const;
type Rows = readonly (readonly string[])[];
type Entries = Readonly<Record<keyof typeof COLUMNS, Rows>>;

/** The last cell of every row (T217). Where its links lead is checked in planner-web.corrections-pages.test.ts. */
const CHANGE = "Correct Withdraw";

/** Each of the three tables has exactly these rows, each with the cell `CHANGE` after it, or its text stands in its place. */
function expectEntries(root: HtmlElement, entries: Entries): void {
  const filled: string[] = [];
  for (const heading of [OPENING, MOVEMENTS, VALUES] as const) {
    const rows = entries[heading];
    if (rows.length === 0) {
      expect(lineAfter(root, heading), heading).toBe(EMPTY[heading]);
      continue;
    }
    filled.push(heading);
    const { columns, rows: found } = tableOf(root, heading);
    expect(columns, heading).toEqual(COLUMNS[heading]);
    expect(found, heading).toEqual(rows.map((row) => [...row.map(nb), CHANGE]));
    expect(textLines(root), heading).not.toContain(EMPTY[heading]);
  }
  expect(tables(root).map(({ heading }) => heading)).toEqual(filled);
}

describe("W123 the figures, marks and entries of a fund (J6 and J7)", () => {
  const LATER_2 = nb(laterText("2 movements", "100,00 kr", "50,00 kr"));
  const IO11_OPENING = [["2029-12-31", "5 000,00 kr"]];
  const IO11_VALUES = [["2029-12-01", "4 800,00 kr", COUNTS.newest]];

  it.each<[string, readonly unknown[], Record<string, string>, Record<string, string>, Entries]>([
    [
      "J6, IO9",
      fundDocs("A", IO.IO9.entries),
      {
        paidIn: "5 000,00 kr",
        received: "0,00 kr",
        value: "5 200,00 kr",
        day: "2029-12-31",
        gain: "+200,00 kr",
        share: "100,00 %",
      },
      { covered: coveredText("2 movements") },
      {
        [OPENING]: [["2029-12-31", "5 000,00 kr"]],
        [MOVEMENTS]: [
          ["2029-06-01", "Sale", "50,00 kr", COUNTS.covered],
          ["2029-12-31", "Purchase", "1 000,00 kr", COUNTS.covered],
        ],
        [VALUES]: [["2029-12-31", "5 200,00 kr", COUNTS.newest]],
      },
    ],
    [
      "J6, IO11",
      fundDocs("A", IO.IO11.entries),
      {
        paidIn: "5 000,00 kr",
        received: "0,00 kr",
        value: "4 800,00 kr",
        day: "2029-12-01",
        gain: UNKNOWN.valueBeforeOpening,
        share: "100,00 %",
      },
      { "before-opening": BEFORE_OPENING },
      { [OPENING]: IO11_OPENING, [MOVEMENTS]: [], [VALUES]: IO11_VALUES },
    ],
    [
      "J6, IO11 with two later movements",
      J6_LATER,
      {
        paidIn: "5 100,00 kr",
        received: "50,00 kr",
        value: "4 800,00 kr",
        day: "2029-12-01",
        gain: UNKNOWN.valueBeforeOpening,
        share: "100,00 %",
      },
      { "before-opening": BEFORE_OPENING, later: LATER_2 },
      {
        [OPENING]: IO11_OPENING,
        [MOVEMENTS]: [
          ["2030-01-10", "Purchase", "100,00 kr", COUNTS.later],
          ["2030-01-20", "Sale", "50,00 kr", COUNTS.later],
        ],
        [VALUES]: IO11_VALUES,
      },
    ],
    [
      "J7, IO1",
      fundDocs("A", IO.IO1.entries),
      {
        paidIn: "1 000,00 kr",
        received: "0,00 kr",
        value: "1 100,00 kr",
        day: "2030-02-28",
        gain: "+100,00 kr",
        share: "100,00 %",
      },
      {},
      {
        [OPENING]: [],
        [MOVEMENTS]: [["2030-01-10", "Purchase", "1 000,00 kr", COUNTS.counted]],
        [VALUES]: [
          ["2030-01-31", "900,00 kr", COUNTS.notUsed],
          ["2030-02-28", "1 100,00 kr", COUNTS.newest],
        ],
      },
    ],
    [
      "J7, IO5",
      fundDocs("A", IO.IO5.entries),
      {
        paidIn: "1 000,00 kr",
        received: "30,00 kr",
        value: "1 010,00 kr",
        day: "2030-04-30",
        gain: "+40,00 kr",
        share: "100,00 %",
      },
      {},
      {
        [OPENING]: [],
        [MOVEMENTS]: [
          ["2030-01-10", "Purchase", "1 000,00 kr", COUNTS.counted],
          ["2030-04-10", "Payout", "30,00 kr", COUNTS.counted],
        ],
        [VALUES]: [["2030-04-30", "1 010,00 kr", COUNTS.newest]],
      },
    ],
    [
      "J7, IO10",
      fundDocs("A", IO.IO10.entries),
      {
        paidIn: UNKNOWN.openingUnknown,
        received: "0,00 kr",
        value: "6 500,00 kr",
        day: "2030-02-28",
        gain: UNKNOWN.openingUnknown,
        share: "100,00 %",
      },
      {},
      {
        [OPENING]: [["2029-12-31", "Unknown: not entered"]],
        [MOVEMENTS]: [["2030-01-10", "Purchase", "1 000,00 kr", COUNTS.counted]],
        [VALUES]: [["2030-02-28", "6 500,00 kr", COUNTS.newest]],
      },
    ],
    [
      "J7, IO15",
      fundDocs("A", IO.IO15.entries),
      {
        paidIn: "1 000,00 kr",
        received: "0,00 kr",
        value: "6 500,00 kr",
        day: "2030-01-31",
        gain: UNKNOWN.gainNotEntered,
        share: "100,00 %",
      },
      { later: laterText("1 movement", "1 000,00 kr", "0,00 kr") },
      {
        [OPENING]: [],
        [MOVEMENTS]: [["2030-02-10", "Purchase", "1 000,00 kr", COUNTS.later]],
        [VALUES]: [["2030-01-31", "6 500,00 kr", COUNTS.newest]],
      },
    ],
    [
      "J7, IO16",
      fundDocs("A", IO.IO16.entries),
      {
        paidIn: UNKNOWN.paidInNotEntered,
        received: "0,00 kr",
        value: UNKNOWN.noValue,
        day: UNKNOWN.noValue,
        gain: UNKNOWN.noValue,
        share: UNKNOWN.noValue,
      },
      {},
      { [OPENING]: [], [MOVEMENTS]: [], [VALUES]: [] },
    ],
  ])("%s", async (_name, documents, figure, mark, entries) => {
    const root = await shown(documents);
    const nbsp = (texts: Record<string, string>) =>
      Object.fromEntries(Object.entries(texts).map(([path, text]) => [`fund.${path}`, nb(text)]));
    expect(figures(root)).toEqual(nbsp(figure));
    expect(marks(root)).toEqual(nbsp(mark));
    expectEntries(root, entries);
  });
});

describe("W123 how each entry counts", () => {
  it("one fund has all three kinds of movement: part of the opening, counted, and after the day of the value", async () => {
    const root = await shown(
      fundDocs("A", (x) => [
        opening(x, "2029-12-31", 0),
        movement("a-m1", "purchase", x, "2029-12-30", 100),
        movement("a-m2", "sale", x, "2029-12-31", 200),
        movement("a-m3", "purchase", x, "01-01", 300),
        movement("a-m4", "payout", x, "01-31", 400),
        movement("a-m5", "sale", x, "02-01", 500),
        value(x, "01-31", 1_000),
      ]),
    );
    expectEntries(root, {
      [OPENING]: [["2029-12-31", "0,00 kr"]],
      [MOVEMENTS]: [
        ["2029-12-30", "Purchase", "1,00 kr", COUNTS.covered],
        ["2029-12-31", "Sale", "2,00 kr", COUNTS.covered],
        ["2030-01-01", "Purchase", "3,00 kr", COUNTS.counted],
        ["2030-01-31", "Payout", "4,00 kr", COUNTS.counted],
        ["2030-02-01", "Sale", "5,00 kr", COUNTS.later],
      ],
      [VALUES]: [["2030-01-31", "10,00 kr", COUNTS.newest]],
    });
  });

  it("a movement between an old value and a newer opening is part of the opening, not after the value", async () => {
    const { rows } = tableOf(await shown(ALL_MARKS), MOVEMENTS);
    expect(rows.map(([day, , , counts]) => [day, counts])).toEqual([
      ["2029-12-15", COUNTS.covered],
      ["2030-01-10", COUNTS.later],
      ["2030-01-20", COUNTS.later],
    ]);
  });

  it("without a value no movement is after it, with and without an opening", async () => {
    const entries = (x: "A") => [
      movement("a-m1", "purchase", x, "2029-12-31", 100),
      movement("a-m2", "purchase", x, "01-10", 100),
    ];
    const countsOf = async (documents: readonly unknown[]) =>
      tableOf(await shown(documents), MOVEMENTS).rows.map((row) => row[3]);
    expect(await countsOf(fundDocs("A", () => entries("A")))).toEqual([
      COUNTS.counted,
      COUNTS.counted,
    ]);
    expect(
      await countsOf(fundDocs("A", () => [opening("A", "2029-12-31", 500), ...entries("A")])),
    ).toEqual([COUNTS.covered, COUNTS.counted]);
  });

  it("a corrected and a withdrawn entry are not shown, and movements of one day stand as they were added", async () => {
    const root = await shown(
      fundDocs("A", (x) => [
        movement("a-m1", "purchase", x, "01-10", 100),
        movement("a-m2", "sale", x, "01-10", 200),
        movement("a-m3", "payout", x, "01-09", 300),
        value(x, "01-31", 900),
        value(x, "02-28", 800),
        movement("a-m1", "purchase", x, "01-10", 700),
        { kind: "movement", movementId: "a-m3", movement: null },
        value(x, "02-28", null),
      ]),
    );
    expectEntries(root, {
      [OPENING]: [],
      [MOVEMENTS]: [
        ["2030-01-10", "Purchase", "7,00 kr", COUNTS.counted],
        ["2030-01-10", "Sale", "2,00 kr", COUNTS.counted],
      ],
      [VALUES]: [["2030-01-31", "9,00 kr", COUNTS.newest]],
    });
  });
});

describe("W123 the parts of the fund page", () => {
  it.each([
    ["Stocks", "Group: Stocks", "No group"],
    [null, "No group", "Group:"],
  ])("with the group %s, the page says %s after the three notes", async (group, text, other) => {
    const lines = textLines(await shown(fundDocs("A", IO.IO1.entries, group)));
    const at = lines.indexOf(text);
    expect(lines.slice(at - NOTES.length, at)).toEqual([...NOTES]);
    expect(lines.filter((line) => line.startsWith(other))).toEqual([]);
  });

  it("the title is the fund's name, and the parts are there in the stated order, up to the link to all investments", async () => {
    const root = await shown(fundDocs("A", IO.IO8.entries, "Stocks"));
    expect(titleOf(root)).toBe("Example fund A");
    const parts = [
      ...NOTES,
      "Group: Stocks",
      "Figures",
      FUND_NOTE,
      "Entries",
      ENTRIES_NOTE,
      OPENING,
      MOVEMENTS,
      VALUES,
      "All investments",
    ];
    const places = placesOf(root, parts);
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    for (const note of [...NOTES, FUND_NOTE, ENTRIES_NOTE])
      expect(
        paragraphs(root).filter((text) => text === note),
        note,
      ).toHaveLength(1);
    expect(textLines(root).at(-1)).toBe("All investments");
    expect(linksIn(root).at(-1)).toEqual(["/investments", "All investments"]);
  });

  it("each figure follows its name in the stated order, then the marks come in theirs, and then the note", async () => {
    const root = await shown(ALL_MARKS);
    const names = [
      ["fund.paidIn", "Paid in"],
      ["fund.received", "Received"],
      ["fund.value", "Value"],
      ["fund.day", "Day of the value"],
      ["fund.gain", "Gain or loss"],
      ["fund.share", "Share of the total value"],
    ] as const;
    for (const [path, name] of names)
      expect(textBefore(root, figureElement(root, path)).endsWith(name), path).toBe(true);
    expect(pathsInOrder(root)).toEqual([
      ...names.map(([path]) => path),
      "fund.before-opening",
      "fund.later",
      "fund.covered",
    ]);
    const places = placesOf(root, [
      "Figures",
      nb(laterText("2 movements", "100,00 kr", "50,00 kr")),
      coveredText("1 movement"),
      FUND_NOTE,
      "Entries",
    ]);
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });
});

describe("W123 the same figures as on the overview page", () => {
  it.each([
    ["J1", J1],
    ["J2", J2],
    ["J4", J4],
  ])("%s: each fund has the same figures and marks on both pages", async (_name, documents) => {
    const world = await signedIn();
    const overview = await overviewOf(world, documents);
    for (const id of ["fund-a", "fund-b", "fund-c"]) {
      const root = await fundPageOf(world, documents, id);
      const onFundPage = below(figures(root), "fund.");
      expect(Object.keys(onFundPage), id).toHaveLength(6);
      expect(onFundPage, id).toEqual(below(figures(overview), `funds.${id}.`));
      expect(below(marks(root), "fund."), id).toEqual(below(marks(overview), `funds.${id}.`));
    }
  });

  it("the share is of the total value of every fund, not of this one only (J1)", async () => {
    const world = await signedIn();
    const shares = [];
    for (const id of ["fund-a", "fund-b", "fund-c"])
      shares.push(figures(await fundPageOf(world, J1, id))["fund.share"]);
    expect(shares).toEqual([nb("85,53 %"), nb("14,47 %"), UNKNOWN.noValue]);
  });
});
