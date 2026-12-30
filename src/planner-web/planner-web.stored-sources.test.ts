// T174 planner-web: the source block on the list page (src/planner-web/SPEC.md § Baseline from stored data, What the
// pages show; criteria W133, W134 and W135, examples S1 to S7). View V and its changes are in
// tests/helpers/planner-web-stored.ts. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { elements, type HtmlElement, textContent } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { kr, NBSP, page, signedIn } from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fakeStored,
  type SourceBlock,
  sourceBlock,
  sourceRow,
  viewNotImported,
  viewV,
  withItem,
} from "../../tests/helpers/planner-web-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { E2_CLUB, m, manualCategory, pct } from "../../tests/helpers/stored-baseline.js";
import type { BaselineItem, BaselineRest, StoredBaselineView } from "./types.js";

const THREE = "2026-02, 2026-03, 2026-04";
const MONTHS_LINE = `Months used: ${THREE} (3 of 3 wanted).`;
const OLD_MONTH = " The newest month is older than 45 days.";
const DOUBT_NOTE = "Money out in doubt counts as spending. Money in in doubt counts nowhere.";

async function listPage(view: StoredBaselineView): Promise<HtmlElement> {
  const { h, s } = await signedIn({ stored: fakeStored(view).source });
  return page(h, "/", s);
}
const blockOf = async (view: StoredBaselineView): Promise<SourceBlock> =>
  sourceBlock(await listPage(view));

/** The Source, Day or months, and Notes cells of one row. */
const originOf = async (view: StoredBaselineView, key: string): Promise<readonly string[]> =>
  sourceRow(await blockOf(view), key).slice(3);

const restOfV = (over: Partial<BaselineRest>): StoredBaselineView => {
  const view = viewV();
  if (view.rest === null) throw new Error("test setup: view V has no rest");
  return { ...view, rest: { ...view.rest, ...over } };
};

const loan = (
  over: Partial<Extract<BaselineItem["origin"], { kind: "loan" }>>,
): StoredBaselineView =>
  withItem(viewV(), "debts.loan-001", {
    origin: {
      kind: "loan",
      balanceDay: "2026-04-30",
      rate: { source: "config", annualRate: pct("6") },
      ...over,
    },
  });

describe("W133 the list page with view V (example S1)", () => {
  it("has the status and right after it the source block, under its heading", async () => {
    const root = await listPage(viewV());
    const status = "Baseline loaded from stored data and the baseline file";
    const all = elements(root);
    const place = (what: string, found: (e: HtmlElement) => boolean): number => {
      const index = all.findIndex(found);
      expect(index, what).toBeGreaterThanOrEqual(0);
      return index;
    };
    const at = [
      place("status", (e) => e.tag === "p" && textContent(e) === status),
      place(
        "heading",
        (e) => /^h[2-6]$/.test(e.tag) && textContent(e) === "Where the baseline comes from",
      ),
      place("block", (e) => e.attrs.has("data-baseline-sources")),
      place("scenarios", (e) => e.tag === "h2" && textContent(e) === "Scenarios"),
    ];
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(textContent(root)).not.toMatch(/Baseline loaded(?! from stored data)/);
  });

  it("has the months line and exactly the rows, cells and lines of S1, in that order", async () => {
    const block = await blockOf(viewV());
    expect(block.element.tag).toBe("div");
    expect(block.months).toBe(MONTHS_LINE);
    expect(block.columns).toEqual(["Item", "Amount", "Source", "Day or months", "Notes"]);
    const average = "Stored records, average";
    const each = "Stored records, each month";
    const hand = "Entered by hand";
    expect(block.rows).toEqual([
      ["incomes.inc-pay", "Income: pay", `${kr(3_033_333)} a month`, average, THREE, ""],
      [
        "debts.loan-001",
        "Debt: example loan",
        kr(12_000_000),
        `Entered loan balance, rate 6${NBSP}% from the config`,
        "2026-04-30",
        "",
      ],
      ["fixedCosts.fc-club", "Fixed cost: club", `${kr(20_000)} a month`, hand, "no day", ""],
      [
        "fixedCosts.fc-rent",
        "Fixed cost: rent",
        `${kr(1_000_000)} a month`,
        average,
        THREE,
        "no record in the newest month",
      ],
      [
        "categories.cat-food",
        "Category: food",
        `${kr(400_000)}; ${kr(450_000)}; ${kr(450_000)}`,
        each,
        THREE,
        "",
      ],
      [
        "categories.unsorted",
        "Category: Spending without a rule",
        `${kr(0)}; ${kr(0)}; ${kr(70_000)}`,
        each,
        THREE,
        "",
      ],
      [
        "borrowers.b1",
        "Borrower: b1",
        `${kr(60_000_000)} a year, other debt ${kr(0)}`,
        hand,
        "no day",
        "",
      ],
    ]);
    expect(block.lines).toEqual([
      `Money in without a rule or in doubt, not counted as income: 2026-02 ${kr(0)}, 2026-03 ${kr(0)}, 2026-04 ${kr(30_000)}`,
      `Transfers between accounts: 1 record, ${kr(-200_000)}`,
      `Payments on loans: 3 records, ${kr(-750_000)}`,
    ]);
    expect(textContent(block.element)).not.toContain("Not in the baseline");
  });

  it("the table is in a div with the class table-scroll", async () => {
    const { element } = await blockOf(viewV());
    const [table, ...more] = elements(element, "table");
    expect(more).toEqual([]);
    expect(table?.parent?.tag).toBe("div");
    expect(table?.parent?.attrs.get("class")?.split(" ")).toContain("table-scroll");
  });
});

describe("W134 the texts of the examples S2 to S6", () => {
  it("S2: a loan without a balance is named, and its payments are in doubt", async () => {
    const block = await blockOf(viewV({ loanAbsent: "no-balance" }));
    expect(block.rows.map(([key]) => key)).not.toContain("debts.loan-001");
    expect(block.lines[0]).toBe("example loan: no loan balance is entered");
    expect(block.lines.at(-1)).toBe(
      `In doubt, payments on a loan that is not in the baseline: 3 records, ${kr(-750_000)}`,
    );
    expect(textContent(block.element)).toContain("Not in the baseline");
    expect(block.after.at(-1)).toBe(DOUBT_NOTE);
  });

  it("S3: an item by hand in place of a rule shows what the stored records of the rule add up to", async () => {
    const rent = { id: "fc-rent", label: "rent", monthly: m(1_100_000) };
    const block = await blockOf(viewV({ manual: { fixedCosts: [E2_CLUB, rent] } }));
    expect(sourceRow(block, "fixedCosts.fc-rent")).toEqual([
      "fixedCosts.fc-rent",
      "Fixed cost: rent",
      `${kr(1_100_000)} a month`,
      "Entered by hand",
      "no day",
      `stored records of the rule with this id: 2026-02 ${kr(1_000_000)}, 2026-03 ${kr(2_000_000)}, 2026-04 ${kr(0)}`,
    ]);
  });

  it("S4: a category by hand with fewer months shortens the past spending, and each category has a month per amount", async () => {
    const own = manualCategory("cat-own", [100_000, 90_000]);
    const block = await blockOf(viewV({ manual: { categories: [own] } }));
    expect(block.months).toBe(
      `${MONTHS_LINE} Past spending uses only the newest 2, because a category entered by hand has no more.`,
    );
    const [, , amounts, , months] = sourceRow(block, "categories.cat-food");
    expect([amounts, months]).toEqual([`${kr(450_000)}; ${kr(450_000)}`, "2026-03, 2026-04"]);
    // An average still names all its months.
    expect(sourceRow(block, "incomes.inc-pay")[4]).toBe(THREE);
  });

  it.each(["V", "L", "U", "?"] as const)(
    "S5: a rate from a fact shows the fact and its label %s unchanged",
    async (label) => {
      const view = loan({
        rate: { source: "fact", annualRate: pct("5.25"), factId: "synthetic.rate", label },
      });
      expect(await originOf(view, "debts.loan-001")).toEqual([
        `Entered loan balance, rate 5,25${NBSP}% from synthetic.rate [${label}]`,
        "2026-04-30",
        "",
      ]);
    },
  );

  it("S6: without an import only the entries by hand and the loan are items, and every rule is named", async () => {
    const block = await blockOf(viewNotImported());
    expect(block.months).toBe("No months used: an account on budget has not been imported.");
    expect(block.rows.map(([key]) => key)).toEqual([
      "debts.loan-001",
      "fixedCosts.fc-club",
      "borrowers.b1",
    ]);
    expect(block.lines).toEqual([
      "pay: no months to use",
      "rent: no months to use",
      "food: no months to use",
    ]);
    expect(block.after).not.toContain(DOUBT_NOTE);
  });
});

describe("W134 every kind has its text", () => {
  it.each([
    ["no-account", "No months used: no account is on budget."],
    ["not-imported", "No months used: an account on budget has not been imported."],
    ["no-whole-month", "No months used: no whole month has been imported."],
  ] as const)("no months, %s", async (reason, text) => {
    const view: StoredBaselineView = { ...viewNotImported(), months: { kind: "none", reason } };
    expect((await blockOf(view)).months).toBe(text);
  });

  it("fewer months than wanted", async () => {
    const view = viewV();
    if (view.months.kind !== "counted") throw new Error("test setup: view V has no months");
    const short = { ...view, months: { ...view.months, wanted: 12 } };
    expect((await blockOf(short)).months).toBe(`Months used: ${THREE} (3 of 12 wanted).`);
  });

  it("an amount from the newest month shows that month only", async () => {
    const stored = { months: ["2026-04"], totals: [m(3_100_000)], records: 1 };
    const view = withItem(viewV(), "incomes.inc-pay", {
      origin: { kind: "records", stored, monthly: "newest" },
    });
    expect(await originOf(view, "incomes.inc-pay")).toEqual([
      "Stored records, newest month",
      "2026-04",
      "",
    ]);
  });

  it("a gross income is a month before tax", async () => {
    const view = viewV();
    const [pay, ...others] = view.plan.incomes;
    if (pay === undefined) throw new Error("test setup: view V has no income");
    const gross = {
      id: pay.id,
      label: pay.label,
      amount: {
        kind: "gross",
        monthly: m(5_000_000),
        card: { method: "percent", percent: pct("30") },
      },
    } as const;
    const block = await blockOf({
      ...view,
      plan: { ...view.plan, incomes: [gross, ...others] },
    });
    expect(sourceRow(block, "incomes.inc-pay")[2]).toBe(`${kr(5_000_000)} a month before tax`);
  });

  it.each([
    ["no-records", "no record fits the rule"],
    ["none-in-newest-month", "no record in the newest month"],
    ["raised-to-zero", "a month where more came back than was paid counts as 0"],
    ["fits-several", "some records also fit another rule"],
  ] as const)("note %s", async (note, text) => {
    const view = withItem(viewV(), "categories.cat-food", { notes: [note] });
    expect((await originOf(view, "categories.cat-food"))[2]).toBe(text);
  });

  it("several notes are joined by a semicolon", async () => {
    const notes = ["none-in-newest-month", "raised-to-zero", "fits-several"] as const;
    const view = withItem(viewV(), "categories.cat-food", { notes });
    expect((await originOf(view, "categories.cat-food"))[2]).toBe(
      "no record in the newest month; a month where more came back than was paid counts as 0; some records also fit another rule",
    );
  });

  it.each([
    ["no-balance", "no loan balance is entered"],
    ["paid-off", "paid off"],
    ["no-rate", "no rate is known for today"],
    ["term-ended", "the term has ended"],
    ["no-schedule", "the balance, rate and payment give no payment plan"],
  ] as const)("a loan that is absent, %s", async (reason, text) => {
    const item = { list: "debts", id: "loan-002", label: "second loan", reason } as const;
    expect((await blockOf({ ...viewV(), absent: [item] })).lines[0]).toBe(`second loan: ${text}`);
  });

  it.each([
    ["no-months", "no months to use"],
    ["only-special-months", "only holiday-pay and half-tax months"],
  ] as const)("a rule that is absent, %s", async (reason, text) => {
    const item = { list: "incomes", id: "inc-2", label: "second pay", reason } as const;
    expect((await blockOf({ ...viewV(), absent: [item] })).lines[0]).toBe(`second pay: ${text}`);
  });

  it("the reasons in doubt, in their order, with one record and with more, and then the paragraph", async () => {
    const block = await blockOf(
      restOfV({
        doubtful: [
          { reason: "unclear-loan", records: 1, amount: m(-10_000) },
          { reason: "loan-without-debt", records: 2, amount: m(-20_000) },
          { reason: "ambiguous-transfer", records: 0, amount: m(0) },
        ],
      }),
    );
    expect(block.lines.slice(3)).toEqual([
      `In doubt, may be loan payments: 1 record, ${kr(-10_000)}`,
      `In doubt, payments on a loan that is not in the baseline: 2 records, ${kr(-20_000)}`,
      `In doubt, may be transfers: 0 records, ${kr(0)}`,
    ]);
    expect(block.after.at(-1)).toBe(DOUBT_NOTE);
  });

  it("the paragraph about doubt is there only with something in doubt", async () => {
    expect((await blockOf(viewV())).after).not.toContain(DOUBT_NOTE);
  });

  it.each([
    [0, ""],
    [1, "; 1 of them also fit a rule"],
    [4, "; 4 of them also fit a rule"],
  ])("transfers of which %i also fit a rule", async (fitsRule, text) => {
    const transfers = { records: 5, amount: m(-123_456), fitsRule };
    expect((await blockOf(restOfV({ transfers }))).lines[1]).toBe(
      `Transfers between accounts: 5 records, ${kr(-123_456)}${text}`,
    );
  });
});

describe("W135 what is old (example S7)", () => {
  it.each([
    ["2026-03-26", "2026-03-26"],
    ["2026-03-25", "2026-03-25, older than 45 days"],
    ["2025-12-31", "2025-12-31, older than 45 days"],
  ])("a loan balance of %s is shown as '%s'", async (balanceDay, text) => {
    expect((await originOf(loan({ balanceDay }), "debts.loan-001"))[1]).toBe(text);
  });

  it.each([
    ["2026-03", ""],
    ["2026-02", OLD_MONTH],
    ["2025-12", OLD_MONTH],
  ])("the newest month %s", async (month, mark) => {
    const months = { kind: "counted", months: [month], wanted: 1 } as const;
    // Without items from records, so that no other month is shown.
    const block = await blockOf({ ...viewNotImported(), months, historyMonths: 1 });
    expect(block.months).toBe(`Months used: ${month} (1 of 1 wanted).${mark}`);
  });

  it("the days in the marks are those of the view", async () => {
    const age = { days: 7, oldBefore: "2026-05-03" };
    const block = await blockOf({ ...viewV(), age });
    expect(block.months).toBe(`${MONTHS_LINE} The newest month is older than 7 days.`);
    expect(sourceRow(block, "debts.loan-001")[4]).toBe("2026-04-30, older than 7 days");
  });

  it("the mark for an old month comes before the sentence about fewer past months", async () => {
    const view = viewV({ manual: { categories: [manualCategory("cat-own", [100_000, 90_000])] } });
    const age = { days: 45, oldBefore: "2026-05-01" };
    expect((await blockOf({ ...view, age })).months).toBe(
      `${MONTHS_LINE}${OLD_MONTH} Past spending uses only the newest 2, because a category entered by hand has no more.`,
    );
  });

  it("an item by hand always says no day, and items from records have no mark of their own", async () => {
    const block = await blockOf({ ...viewV(), age: { days: 1, oldBefore: "2030-01-01" } });
    const days = Object.fromEntries(
      block.rows.map(([key = "", , , , day = ""]): [string, string] => [key, day]),
    );
    expect(days).toEqual({
      "incomes.inc-pay": THREE,
      "debts.loan-001": "2026-04-30, older than 1 days",
      "fixedCosts.fc-club": "no day",
      "fixedCosts.fc-rent": THREE,
      "categories.cat-food": THREE,
      "categories.unsorted": THREE,
      "borrowers.b1": "no day",
    });
  });
});
