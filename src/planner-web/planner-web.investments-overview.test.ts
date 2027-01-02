// T214 planner-web: the investment overview page (src/planner-web/SPEC.md § Investments, Texts for figures, Overview page
// and Shares and bars; criteria W119 to W122, examples J1 to J7). In the texts below a space between digits and before
// `kr` and `%` stands for U+00A0, as in the SPEC's tables. Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { declarationsFor, parseCss } from "../../tests/helpers/css.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { elements, type HtmlElement, textLines } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { IO, movement, opening, value } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_MARKS,
  BEFORE_OPENING,
  below,
  bought,
  coveredText,
  figureElement,
  figures,
  fundDocs,
  fundPageOf,
  J1,
  J2,
  J3,
  J4,
  J5,
  J6_LATER,
  laterText,
  linksIn,
  marks,
  nb,
  NOTES,
  OVERVIEW,
  overviewOf,
  paragraphs,
  pathsInOrder,
  placesOf,
  shareBars,
  SHARES_NOTE,
  tableOf,
  tables,
  textBefore,
  titleOf,
  TOTAL_NOTE,
  UNKNOWN,
  UNKNOWN_BEFORE_OPENING,
} from "../../tests/helpers/planner-web-investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { byClass, childElements, only } from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { get, signedIn } from "../../tests/helpers/planner-web.js";

/** The overview page with these documents, and `data-figure` and `data-mark` below `total.`. */
async function shown(documents: readonly unknown[]) {
  const root = await overviewOf(await signedIn(), documents);
  return {
    root,
    total: below(figures(root), "total."),
    totalMarks: below(marks(root), "total."),
  };
}

const figuresOf = (root: HtmlElement, letter: string) =>
  below(figures(root), `funds.fund-${letter.toLowerCase()}.`);
const marksOf = (root: HtmlElement, letter: string) =>
  below(marks(root), `funds.fund-${letter.toLowerCase()}.`);

const totals = (paidIn: string, received: string, worth: string, gain: string) => ({
  paidIn: nb(paidIn),
  received: nb(received),
  value: nb(worth),
  gain: nb(gain),
});
const row = (
  paidIn: string,
  received: string,
  worth: string,
  day: string,
  gain: string,
  share: string,
) => ({ ...totals(paidIn, received, worth, gain), day, share: nb(share) });

const NO_VALUE = UNKNOWN.noValue;
const LATER_B = nb(laterText("1 movement", "500,00 kr", "0,00 kr"));

describe("W119 the total (J1 to J5)", () => {
  it.each([
    [
      "J1",
      J1,
      totals("8 500,00 kr", "0,00 kr", "7 600,00 kr", "+600,00 kr"),
      {
        "value.without": "Without: Example fund C.",
        "gain.without": "Without: Example fund C.",
        "value.days": "Values from 2030-01-31 to 2030-02-28, added up as they are.",
        "value.outdated": "Outdated: Example fund B.",
      },
    ],
    [
      "J2",
      J2,
      totals("2 000,00 kr", "1 200,00 kr", "7 600,00 kr", "+300,00 kr"),
      {
        "paidIn.without": "Without: Example fund C.",
        "gain.without": "Without: Example fund C.",
        "value.days": "Value on 2030-02-28.",
      },
    ],
    ["J3", J3, totals("1 000,00 kr", "1 200,00 kr", "0,00 kr", "+200,00 kr"), {}],
    [
      "J4",
      J4,
      totals("10 000 002,00 kr", "0,00 kr", "10 000 001,00 kr", "-1,00 kr"),
      { "value.days": "Value on 2030-01-31." },
    ],
    ["J5", J5, totals("1 000,00 kr", "0,00 kr", UNKNOWN.everyFund, UNKNOWN.everyFund), {}],
  ])("%s has exactly the stated four figures and marks", async (_name, documents, text, mark) => {
    const { total, totalMarks } = await shown(documents);
    expect(total).toEqual(text);
    expect(totalMarks).toEqual(mark);
  });

  it("each figure follows its name, and its marks stand between it and the next figure", async () => {
    // J1 with C's opening not known, so that each of the three sums leaves a fund out.
    const documents = [
      ...fundDocs("A", IO.IO8.entries),
      ...fundDocs("B", IO.IO3.entries),
      ...fundDocs("C", (x) => [opening(x, "2029-12-31", null)]),
    ];
    const { root } = await shown(documents);
    for (const [path, name] of [
      ["total.paidIn", "Paid in"],
      ["total.received", "Received"],
      ["total.value", "Value"],
      ["total.gain", "Gain or loss"],
    ] as const) {
      const before = textBefore(root, figureElement(root, path));
      expect(before.slice(-name.length - 1).trimStart(), path).toBe(name);
    }
    const paths = pathsInOrder(root).filter((path) => path.startsWith("total."));
    const groups = ["total.paidIn", "total.received", "total.value", "total.gain"].map(
      (path, i, all) =>
        paths
          .slice(paths.indexOf(path), i === 3 ? undefined : paths.indexOf(all[i + 1] ?? ""))
          .sort(),
    );
    expect(groups).toEqual([
      ["total.paidIn", "total.paidIn.without"],
      ["total.received"],
      ["total.value", "total.value.days", "total.value.outdated", "total.value.without"],
      ["total.gain", "total.gain.without"],
    ]);
  });
});

describe("W119 the funds (J1 to J5)", () => {
  const NONE = {};
  it.each([
    [
      "J1",
      J1,
      [
        [row("6 000,00 kr", "0,00 kr", "6 500,00 kr", "2030-02-28", "+500,00 kr", "85,53 %"), NONE],
        [
          row("1 500,00 kr", "0,00 kr", "1 100,00 kr", "2030-01-31", "+100,00 kr", "14,47 %"),
          { later: LATER_B },
        ],
        [row("1 000,00 kr", "0,00 kr", NO_VALUE, NO_VALUE, NO_VALUE, NO_VALUE), NONE],
      ],
    ],
    [
      "J2",
      J2,
      [
        [row("1 000,00 kr", "0,00 kr", "1 100,00 kr", "2030-02-28", "+100,00 kr", "14,47 %"), NONE],
        [row("1 000,00 kr", "1 200,00 kr", "0,00 kr", "2030-05-10", "+200,00 kr", "0,00 %"), NONE],
        [
          row(
            UNKNOWN.openingUnknown,
            "0,00 kr",
            "6 500,00 kr",
            "2030-02-28",
            UNKNOWN.openingUnknown,
            "85,53 %",
          ),
          NONE,
        ],
      ],
    ],
    [
      "J3",
      J3,
      [
        [
          row(
            "1 000,00 kr",
            "1 200,00 kr",
            "0,00 kr",
            "2030-05-10",
            "+200,00 kr",
            UNKNOWN.totalZero,
          ),
          NONE,
        ],
      ],
    ],
    [
      "J4",
      J4,
      [
        [
          row(
            "10 000 000,00 kr",
            "0,00 kr",
            "10 000 000,00 kr",
            "2030-01-31",
            "0,00 kr",
            "100,00 %",
          ),
          NONE,
        ],
        [row("1,00 kr", "0,00 kr", "1,00 kr", "2030-01-31", "0,00 kr", "less than 0,01 %"), NONE],
        [row("1,00 kr", "0,00 kr", "0,00 kr", "2030-01-31", "-1,00 kr", "0,00 %"), NONE],
      ],
    ],
    ["J5", J5, [[row("1 000,00 kr", "0,00 kr", NO_VALUE, NO_VALUE, NO_VALUE, NO_VALUE), NONE]]],
  ])(
    "%s has exactly the stated figures and marks of each fund",
    async (_name, documents, funds) => {
      const { root } = await shown(documents);
      const letters = ["A", "B", "C"].slice(0, funds.length);
      expect(letters.map((x) => [figuresOf(root, x), marksOf(root, x)])).toEqual(funds);
      // And no other fund has a figure or a mark.
      expect(pathsInOrder(root).filter((path) => /^funds\.(?!fund-[abc]\.)/.test(path))).toEqual(
        [],
      );
    },
  );

  it.each([
    ["J1", J1, ["None", LATER_B, "None"]],
    ["J2", J2, ["None", "None", "None"]],
  ])(
    "%s: the table has one row per fund in the order of the overview, each cell under its column, and each name is a link",
    async (_name, documents, notes) => {
      const { root } = await shown(documents);
      const { columns, cells, rows } = tableOf(root, "Funds");
      expect(tables(root)).toHaveLength(1);
      expect(columns).toEqual([
        "Fund",
        "Paid in",
        "Received",
        "Value",
        "Day of the value",
        "Gain or loss",
        "Share",
        "Notes",
      ]);
      const letters = ["A", "B", "C"];
      expect(rows).toEqual(
        letters.map((x, i) => {
          const f = figuresOf(root, x);
          const name = `Example fund ${x}`;
          return [name, f.paidIn, f.received, f.value, f.day, f.gain, f.share, notes[i]];
        }),
      );
      expect(cells.map(([name]) => (name === undefined ? [] : linksIn(name)))).toEqual(
        letters.map((x) => [[`/investments/funds/fund-${x.toLowerCase()}`, `Example fund ${x}`]]),
      );
    },
  );

  it("the funds stand in the order in which they were added, not by name, value or gain", async () => {
    const documents = [
      ...fundDocs("C", bought(200, 300)),
      ...fundDocs("A", bought(900, 100)),
      ...fundDocs("B", bought(100, 900)),
    ];
    const { root } = await shown(documents);
    const names = ["Example fund C", "Example fund A", "Example fund B"];
    expect(tableOf(root, "Funds").rows.map(([name]) => name)).toEqual(names);
    expect(shareBars(root).map(([path]) => path)).toEqual([
      "funds.fund-c",
      "funds.fund-a",
      "funds.fund-b",
    ]);
  });
});

describe("W119 the parts of the overview page", () => {
  it("the title, the notes and the parts are there in the stated order, and the page ends with the link to all scenarios", async () => {
    const { root } = await shown(J1);
    expect(titleOf(root)).toBe("Investments");
    for (const note of [...NOTES, TOTAL_NOTE, SHARES_NOTE])
      expect(
        paragraphs(root).filter((text) => text === note),
        note,
      ).toHaveLength(1);
    const places = placesOf(root, [
      ...NOTES,
      "Total",
      TOTAL_NOTE,
      "Funds",
      "How the value is divided",
      SHARES_NOTE,
      "By fund",
      "By group",
      "All scenarios",
    ]);
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(textLines(root).at(-1)).toBe("All scenarios");
    expect(linksIn(root).at(-1)).toEqual(["/", "All scenarios"]);
  });
});

describe("W120 a figure that is not known has its reason, in each place where it stands", () => {
  const ZERO_ONLY = fundDocs("A", (x) => [value(x, "01-31", 0)]);
  it.each([
    [
      "paid in, opening-unknown (IO10)",
      fundDocs("A", IO.IO10.entries),
      "paidIn",
      UNKNOWN.openingUnknown,
    ],
    [
      "gain, opening-unknown (IO10)",
      fundDocs("A", IO.IO10.entries),
      "gain",
      UNKNOWN.openingUnknown,
    ],
    [
      "paid in, not-entered (IO14)",
      fundDocs("A", IO.IO14.entries),
      "paidIn",
      UNKNOWN.paidInNotEntered,
    ],
    [
      "paid in, not-entered (IO16)",
      fundDocs("A", IO.IO16.entries),
      "paidIn",
      UNKNOWN.paidInNotEntered,
    ],
    ["gain, not-entered (IO14)", fundDocs("A", IO.IO14.entries), "gain", UNKNOWN.gainNotEntered],
    ["gain, not-entered (IO15)", fundDocs("A", IO.IO15.entries), "gain", UNKNOWN.gainNotEntered],
    ["value, no-value (IO13)", J5, "value", NO_VALUE],
    ["day, no-value (IO13)", J5, "day", NO_VALUE],
    ["gain, no-value (IO13)", J5, "gain", NO_VALUE],
    ["share, no-value (IO13)", J5, "share", NO_VALUE],
    [
      "gain, value-before-opening (IO11)",
      fundDocs("A", IO.IO11.entries),
      "gain",
      UNKNOWN.valueBeforeOpening,
    ],
    [
      "gain, value-before-opening and no amount",
      UNKNOWN_BEFORE_OPENING,
      "gain",
      UNKNOWN.valueBeforeOpening,
    ],
    ["share, total-zero (IO6)", J3, "share", UNKNOWN.totalZero],
    ["share, total-zero (only a value of 0)", ZERO_ONLY, "share", UNKNOWN.totalZero],
  ])("%s: on the overview and on the fund page", async (_name, documents, key, text) => {
    const world = await signedIn();
    const overview = await overviewOf(world, documents);
    expect(figures(overview)[`funds.fund-a.${key}`]).toBe(text);
    expect(figures(await fundPageOf(world, documents))[`fund.${key}`]).toBe(text);
    if (key === "share")
      expect(shareBars(overview)).toEqual([["funds.fund-a", `Example fund A: ${text}`, null]]);
  });

  it.each([
    ["paidIn", fundDocs("A", IO.IO10.entries)],
    ["value", J5],
    ["gain", J5],
  ] as const)(
    "total.%s is unknown for every fund, and then no fund is named",
    async (key, documents) => {
      const { total, totalMarks } = await shown(documents);
      expect(total[key]).toBe("Unknown for every fund");
      expect(Object.keys(totalMarks)).not.toContain(`${key}.without`);
    },
  );

  it("what was received is always an amount, also without any entry (IO16)", async () => {
    const { root, total } = await shown(fundDocs("A", IO.IO16.entries));
    expect([total.received, figuresOf(root, "A").received]).toEqual([nb("0,00 kr"), nb("0,00 kr")]);
  });
});

describe("W121 the marks of a fund", () => {
  const covered = (n: 1 | 2) =>
    fundDocs("A", (x) => [
      opening(x, "2029-12-31", 500_000),
      movement("a-m1", "purchase", x, "2029-12-31", 1_000),
      ...(n === 1 ? [] : [movement("a-m2", "payout", x, "2029-06-01", 2_000)]),
      value(x, "2029-12-31", 520_000),
    ]);
  const later = (n: 1 | 2) =>
    fundDocs("A", (x) => [
      value(x, "01-31", 110_000),
      movement("a-m1", "payout", x, "02-01", 2_500),
      ...(n === 1 ? [] : [movement("a-m2", "purchase", x, "02-02", 1_234_567)]),
    ]);
  const LATER_2 = nb(laterText("2 movements", "100,00 kr", "50,00 kr"));

  it.each([
    ["a fund without a mark (IO1)", fundDocs("A", IO.IO1.entries), {}],
    ["movements on the day of the value are not after it (IO4)", fundDocs("A", IO.IO4.entries), {}],
    ["a fund without an entry (IO16)", fundDocs("A", IO.IO16.entries), {}],
    ["covered, 1 movement", covered(1), { covered: coveredText("1 movement") }],
    ["covered, 2 movements", covered(2), { covered: coveredText("2 movements") }],
    ["covered, without a value", covered(1).slice(0, 3), { covered: coveredText("1 movement") }],
    ["later, 1 movement", later(1), { later: nb(laterText("1 movement", "0,00 kr", "25,00 kr")) }],
    [
      "later, 2 movements",
      later(2),
      { later: nb(laterText("2 movements", "12 345,67 kr", "25,00 kr")) },
    ],
    ["before-opening (IO11)", fundDocs("A", IO.IO11.entries), { "before-opening": BEFORE_OPENING }],
    [
      "before-opening, also when the opening has no amount",
      UNKNOWN_BEFORE_OPENING,
      { "before-opening": BEFORE_OPENING },
    ],
    [
      "before-opening and later (J6)",
      J6_LATER,
      { "before-opening": BEFORE_OPENING, later: LATER_2 },
    ],
    [
      "all three",
      ALL_MARKS,
      {
        "before-opening": BEFORE_OPENING,
        later: LATER_2,
        covered: coveredText("1 movement"),
      },
    ],
  ])(
    "%s: exactly the stated marks, in order, in the column Notes",
    async (_name, documents, text) => {
      const { root } = await shown(documents);
      expect(marksOf(root, "A")).toEqual(text);
      const [cell, ...more] = tableOf(root, "Funds").cells.map((cells) => cells.at(-1));
      if (cell === undefined || more.length > 0) throw new Error("not one row");
      const names = Object.keys(text);
      expect(pathsInOrder(cell)).toEqual(names.map((name) => `funds.fund-a.${name}`));
      expect(textLines(cell).join(" ")).toBe(
        names.length === 0 ? "None" : Object.values(text).join(" "),
      );
    },
  );
});

describe("W121 the marks of the total", () => {
  const IO6_A = fundDocs("A", IO.IO6.entries);

  it("names every fund that is left out or outdated, in the order of the overview, with a comma between them", async () => {
    const { totalMarks } = await shown([
      ...fundDocs("D", IO.IO13.entries),
      ...fundDocs("A", IO.IO3.entries),
      ...fundDocs("C", IO.IO16.entries),
      ...fundDocs("B", IO.IO11.entries),
    ]);
    expect(totalMarks).toEqual({
      "paidIn.without": "Without: Example fund C.",
      "value.without": "Without: Example fund D, Example fund C.",
      "gain.without": "Without: Example fund D, Example fund C, Example fund B.",
      "value.days": "Values from 2029-12-01 to 2030-01-31, added up as they are.",
      "value.outdated": "Outdated: Example fund A, Example fund B.",
    });
  });

  it("the days are those of the values that are not 0; without one there is no such mark", async () => {
    const one = await shown([...IO6_A, ...fundDocs("B", IO.IO1.entries)]);
    expect(one.totalMarks).toEqual({ "value.days": "Value on 2030-02-28." });
    const none = await shown([...IO6_A, ...fundDocs("B", bought(100, 0))]);
    expect(none.totalMarks).toEqual({});
  });

  it("a sum that no fund has shows no mark of the funds that are left out (J5 with two funds)", async () => {
    const { total, totalMarks } = await shown([...J5, ...fundDocs("B", IO.IO13.entries)]);
    expect([total.value, total.gain]).toEqual([UNKNOWN.everyFund, UNKNOWN.everyFund]);
    expect(totalMarks).toEqual({});
  });
});

describe("W122 shares and bars", () => {
  const A = "funds.fund-a";
  const B = "funds.fund-b";
  const C = "funds.fund-c";
  it.each([
    [
      "J1",
      J1,
      [
        [A, "Example fund A: 85,53 %", "85.53%"],
        [B, "Example fund B: 14,47 %", "14.47%"],
        [C, `Example fund C: ${NO_VALUE}`, null],
        ["groups.0", "Stocks: 100,00 %, value 7 600,00 kr", "100%"],
        ["groups.1", `Funds without a group: ${NO_VALUE}`, null],
      ],
    ],
    [
      "J1 with C in Stocks too",
      [...J1.slice(0, 8), ...fundDocs("C", IO.IO13.entries, "Stocks")],
      [
        [A, "Example fund A: 85,53 %", "85.53%"],
        [B, "Example fund B: 14,47 %", "14.47%"],
        [C, `Example fund C: ${NO_VALUE}`, null],
        ["groups.0", "Stocks: 100,00 %, value 7 600,00 kr, without Example fund C", "100%"],
      ],
    ],
    [
      "J2",
      J2,
      [
        [A, "Example fund A: 14,47 %", "14.47%"],
        [B, "Example fund B: 0,00 %", "0%"],
        [C, "Example fund C: 85,53 %", "85.53%"],
        ["groups.0", "Funds without a group: 14,47 %, value 1 100,00 kr", "14.47%"],
        ["groups.1", "Bonds: 85,53 %, value 6 500,00 kr", "85.53%"],
      ],
    ],
    ["J3", J3, [[A, `Example fund A: ${UNKNOWN.totalZero}`, null]]],
    [
      "J4",
      J4,
      [
        [A, "Example fund A: 100,00 %", "100%"],
        [B, "Example fund B: less than 0,01 %", "0%"],
        [C, "Example fund C: 0,00 %", "0%"],
      ],
    ],
    ["J5", J5, [[A, `Example fund A: ${NO_VALUE}`, null]]],
    [
      "J4 with each fund in a group of its own",
      [
        ...fundDocs("A", bought(1_000_000_000, 1_000_000_000), "Bonds"),
        ...fundDocs("B", bought(100, 100), "Stocks"),
        ...fundDocs("C", bought(100, 0), "Cash"),
      ],
      [
        [A, "Example fund A: 100,00 %", "100%"],
        [B, "Example fund B: less than 0,01 %", "0%"],
        [C, "Example fund C: 0,00 %", "0%"],
        ["groups.0", "Bonds: 100,00 %, value 10 000 000,00 kr", "100%"],
        ["groups.1", "Stocks: less than 0,01 %, value 1,00 kr", "0%"],
        ["groups.2", "Cash: 0,00 %, value 0,00 kr", "0%"],
      ],
    ],
    [
      "a total value of zero, with a group",
      [...fundDocs("A", IO.IO6.entries, "Bonds"), ...fundDocs("B", bought(100, 0))],
      [
        [A, `Example fund A: ${UNKNOWN.totalZero}`, null],
        [B, `Example fund B: ${UNKNOWN.totalZero}`, null],
        ["groups.0", `Bonds: ${UNKNOWN.totalZero}`, null],
        ["groups.1", `Funds without a group: ${UNKNOWN.totalZero}`, null],
      ],
    ],
    [
      "widths with one decimal, no zeros at the end and the smallest share",
      [
        ...fundDocs("A", bought(100, 7_050)),
        ...fundDocs("B", bought(100, 2_949)),
        ...fundDocs("C", bought(100, 1)),
      ],
      [
        [A, "Example fund A: 70,50 %", "70.5%"],
        [B, "Example fund B: 29,49 %", "29.49%"],
        [C, "Example fund C: 0,01 %", "0.01%"],
      ],
    ],
    [
      "widths of whole tens",
      [...fundDocs("A", bought(100, 9_000)), ...fundDocs("B", bought(100, 1_000))],
      [
        [A, "Example fund A: 90,00 %", "90%"],
        [B, "Example fund B: 10,00 %", "10%"],
      ],
    ],
  ] as const)(
    "%s: exactly the stated texts and widths, by fund and then by group",
    async (name, documents, bars) => {
      const { root } = await shown(documents);
      expect(shareBars(root)).toEqual(bars.map(([path, text, width]) => [path, nb(text), width]));
      const byGroup = bars.some(([path]) => path.startsWith("groups."));
      expect(textLines(root).includes("By group"), name).toBe(byGroup);
    },
  );

  it("no element of the page has a style attribute, and only the shares have a drawing", async () => {
    const { root } = await shown(J1);
    for (const element of elements(root)) expect([...element.attrs.keys()]).not.toContain("style");
    expect(elements(root, "svg")).toHaveLength(3);
  });

  it("the bar has the colour --scenario, and its svg the full width without cutting", async () => {
    const { h, s } = await signedIn({ investments: J1 });
    const root = await overviewOf({ h, s }, J1);
    const rules = parseCss((await get(h, "/style.css", s)).body);
    const svg = elements(root, "svg")[0];
    if (svg === undefined) throw new Error(`no bar on ${OVERVIEW}`);
    const bar = only(byClass(svg, "share"), "bar");
    expect(childElements(svg)).toContain(bar);
    const last = (element: HtmlElement, media: string | null, property: string) =>
      declarationsFor(rules, element, media).findLast(([p]) => p === property)?.[1];
    for (const media of [null, "(prefers-color-scheme:dark)"]) {
      expect(last(bar, media, "fill")).toBe("var(--scenario)");
      expect(last(svg, media, "width")).toBe("100%");
      expect(last(svg, media, "overflow")).toBe("visible");
    }
  });
});
