// T216 planner-web: what each investment form saves, how a day and an amount are read, and a form that is sent twice or
// after a change (src/planner-web/SPEC.md § Investment forms, What each form saves and Saving; criteria W154, W155, W157 and
// W158, examples K2 to K9 and K16 to K22). Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fund,
  movement,
  noFund,
  noMovement,
  noOpening,
  opening,
  stored,
  value,
} from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  answerOf,
  CHANGED,
  expectRefused,
  expectSaved,
  expectSavedAlready,
  expectTextPage,
  FORM_KINDS,
  type FormKind,
  MESSAGES,
  newIdOf,
  open,
  type Opened,
  send,
  STORED,
  TO_FUND_A,
  TO_OVERVIEW,
  VALID,
  type World,
} from "../../tests/helpers/planner-web-forms.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { figures, fundPath, tableOf } from "../../tests/helpers/planner-web-investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { kr, NBSP, page, signedIn } from "../../tests/helpers/planner-web.js";

const NARROW = "\u202f";
const world = (): Promise<World> => signedIn({ investments: STORED });

/** The documents of `VALID` for fund A. `id` is the new id of the form. */
const DOCUMENTS: Readonly<Record<FormKind, (id: string) => readonly unknown[]>> = {
  "new-fund": (id) => [newFund(id, "Example fund C", "Bonds")],
  opening: () => [stored(opening("A", "2029-12-31", 500_000))],
  purchase: (id) => [stored(movement(id, "purchase", "A", "06-30", 50_050))],
  sale: (id) => [stored(movement(id, "sale", "A", "04-30", 20_000))],
  "sale-in-full": (id) => [
    stored(movement(id, "sale", "A", "05-10", 120_000)),
    stored(value("A", "05-10", 0)),
  ],
  payout: (id) => [stored(movement(id, "payout", "A", "04-10", 3_000))],
  value: () => [stored(value("A", "04-30", 120_000))],
};
const newFund = (fundId: string, name: string, group: string | null) => ({
  version: 1,
  kind: "fund",
  fundId,
  fund: { name, group },
});
const documentsOf = (opened: Opened): readonly unknown[] =>
  DOCUMENTS[opened.kind](opened.hidden.fund_id ?? opened.hidden.movement_id ?? "");
const fundOf = ({ hidden }: Opened): string => hidden.fund_id ?? "fund-a";

const addTo = ({ h }: World, ...documents: readonly unknown[]): void => {
  h.investments.documents = [...h.investments.documents, ...documents];
};

/** 409 with the stated page; nothing is added. */
async function expectChanged(
  at: World,
  opened: Opened,
  typed: readonly [string, string],
  link: readonly [string, string] = TO_FUND_A,
  over: Readonly<Record<string, string>> = {},
): Promise<void> {
  const { response, added } = await answerOf(at, () => send(at, opened, typed, over), 409);
  expect(added).toEqual([]);
  expectTextPage(response, "Not saved", CHANGED, link);
}

// ---- W154 ----

describe("W154 what each form saves (K2 to K9)", () => {
  it.each([
    ["K2", "  Example fund C ", " Bonds ", "Bonds"],
    ["K3", "Example fund C", "  ", null],
    ["K3 without a group", "Example fund C", "", null],
    ["a name of 100 characters", "a".repeat(100), "g".repeat(100), "g".repeat(100)],
  ])("%s: a new fund", async (_name, name, group, saved) => {
    const at = await world();
    const opened = await open(at, "new-fund");
    const id = newIdOf(opened);
    await expectSaved(at, opened, [name, group], [newFund(id, name.trim(), saved)], id);
  });

  it.each(FORM_KINDS)("K2 and K4 to K9, %s: one call of add with the documents", async (kind) => {
    const at = await world();
    const opened = await open(at, kind);
    await expectSaved(at, opened, VALID[kind], documentsOf(opened), fundOf(opened));
  });

  it.each([
    ["", null],
    [" \u00a0", null],
    ["0", 0],
  ])("K5: an opening with the amount %j", async (typed, paidIn) => {
    const at = await world();
    const opened = await open(at, "opening");
    await expectSaved(
      at,
      opened,
      ["2029-12-31", typed],
      [stored(opening("A", "2029-12-31", paidIn))],
    );
  });

  it("the entry is about the fund in the path, and only the fields of the form are read", async () => {
    const at = await world();
    const opened = await open(at, "payout", "fund-b");
    const over = { fund_id: "fund-a", type: "purchase", kind: "value", name: "x" };
    const { added } = await answerOf(at, () => send(at, opened, VALID.payout, over), 303);
    expect(added).toEqual([[stored(movement(newIdOf(opened), "payout", "B", "04-10", 3_000))]]);
  });

  it("the first value counts when a field is sent twice", async () => {
    const at = await world();
    const opened = await open(at, "value");
    const fields = new URLSearchParams({ csrf: at.s.csrf, ...opened.hidden, day: "2030-04-30" });
    fields.append("amount", "1");
    fields.append("amount", "2");
    const headers = {
      host: "127.0.0.1:8790",
      cookie: at.s.cookie,
      "content-type": "application/x-www-form-urlencoded",
    };
    const body = new TextEncoder().encode(fields.toString());
    const sent = { method: "POST", target: opened.path, headers, body };
    const { added } = await answerOf(at, () => at.h.web.handle(sent), 303);
    expect(added).toEqual([[stored(value("A", "04-30", 100))]]);
  });
});

// ---- W155 ----

describe("W155 amounts in a form", () => {
  const AMOUNTS: readonly (readonly [string, number])[] = [
    ["500", 50_000],
    [" 500 ", 50_000],
    ["500,00", 50_000],
    ["500.0", 50_000],
    ["0500", 50_000],
    ["1 000", 100_000],
    ["1000", 100_000],
    [`1${NBSP}000,00`, 100_000],
    [`1${NARROW}000.00`, 100_000],
    ["12 345 678,90", 1_234_567_890],
    ["0,01", 1],
    ["1 000 000 000", 100_000_000_000],
    ["1000000000,00", 100_000_000_000],
  ];
  it.each(AMOUNTS)("%j is read, for a purchase and a value", async (typed, amount) => {
    const at = await world();
    const purchase = await open(at, "purchase");
    const bought = stored(movement(newIdOf(purchase), "purchase", "A", "06-01", amount));
    await expectSaved(at, purchase, ["2030-06-01", typed], [bought]);
    const worth = stored(value("A", "06-01", amount));
    await expectSaved(at, await open(at, "value"), ["2030-06-01", typed], [worth]);
  });

  it.each([
    "1.000",
    "1,000",
    "1.000,00",
    "1,000.00",
    "12 34",
    "1 0000",
    "1  000",
    "5,",
    ",5",
    "-500",
    "+500",
    "500 kr",
    "5e2",
    "x",
    "",
    "0".repeat(13),
    "0 000 000 000 000",
    "1000 000",
    "1\t000",
    "0x10",
  ])("%j cannot be read, for a purchase and a value", async (typed) => {
    const at = await world();
    for (const kind of ["purchase", "value"] as const)
      await expectRefused(at, await open(at, kind), ["2030-06-01", typed], [MESSAGES.amountUnread]);
  });

  it("0 is refused for a purchase and saved for a value, also as 12 digits", async () => {
    for (const typed of ["0", "0,00", "0".repeat(12)]) {
      const at = await world();
      const purchase = await open(at, "purchase");
      await expectRefused(at, purchase, ["2030-06-01", typed], [MESSAGES.amountOfMovement]);
      const nothing = stored(value("A", "06-01", 0));
      await expectSaved(at, await open(at, "value"), ["2030-06-01", typed], [nothing]);
    }
  });

  it("an amount of an opening that cannot be read is refused, and not taken as unknown", async () => {
    const at = await world();
    const opened = await open(at, "opening");
    await expectRefused(at, opened, ["2029-12-31", "1.000"], [MESSAGES.amountUnread]);
  });
});

describe("W155 days in a form", () => {
  it.each(["2030-06-30", " 2028-02-29 ", "1900-01-01", "2000-02-29", "2030-04-30", "2029-12-31"])(
    "%j is saved with that day",
    async (typed) => {
      const at = await world();
      const opened = await open(at, "purchase");
      const bought = stored(movement(newIdOf(opened), "purchase", "A", typed.trim(), 50_000));
      await expectSaved(at, opened, [typed, "500"], [bought]);
    },
  );

  it.each([
    "2030-02-30",
    "30.06.2030",
    "2030-6-30",
    "0030-06-30",
    "1899-12-31",
    "",
    "1900-02-29",
    "2029-02-29",
    "2030-04-31",
    "2030-01-00",
    "2030-01-32",
    "2030-00-10",
    "2030-13-01",
    "20300630",
    "2030-06-30T00:00",
    "+2030-06-30",
    "x",
  ])("%j cannot be read", async (typed) => {
    const at = await world();
    await expectRefused(at, await open(at, "purchase"), [typed, "500"], [MESSAGES.day]);
  });
});

// ---- W157 ----

describe("W157 a sale in full", () => {
  it("K9: both documents are saved with one call of add, and the fund page has the value 0 of that day", async () => {
    const at = await world();
    const opened = await open(at, "sale-in-full");
    await expectSaved(at, opened, VALID["sale-in-full"], documentsOf(opened));
    const root = await page(at.h, fundPath("fund-a"), at.s);
    expect(figures(root)).toMatchObject({
      "fund.value": kr(0),
      "fund.day": "2030-05-10",
      "fund.received": kr(120_000),
    });
    expect(tableOf(root, "Values").rows.at(-1)?.slice(0, 3)).toEqual([
      "2030-05-10",
      kr(0),
      "Newest",
    ]);
    expect(tableOf(root, "Movements").rows.at(-1)?.slice(0, 3)).toEqual([
      "2030-05-10",
      "Sale",
      kr(120_000),
    ]);
  });

  it("K16: with another value than 0 for the day nothing is saved", async () => {
    const at = await world();
    const opened = await open(at, "sale-in-full");
    await expectRefused(at, opened, ["2030-01-31", "1 200"], [MESSAGES.dayTaken]);
  });

  it("with 0 for the day both documents are saved", async () => {
    const at = await world();
    addTo(at, stored(value("A", "05-10", 0)));
    const opened = await open(at, "sale-in-full");
    await expectSaved(at, opened, VALID["sale-in-full"], documentsOf(opened));
  });
});

// ---- W158 ----

describe("W158 the same form twice", () => {
  it.each(FORM_KINDS)("K18: %s sent twice is saved once, with the same location", async (kind) => {
    const at = await world();
    const opened = await open(at, kind);
    await expectSaved(at, opened, VALID[kind], documentsOf(opened), fundOf(opened));
    await expectSavedAlready(at, opened, VALID[kind], fundOf(opened));
  });

  it("K18: K6 twice, with K7 saved between", async () => {
    const at = await world();
    const [purchase, payout] = [await open(at, "purchase"), await open(at, "payout")];
    await expectSaved(at, purchase, VALID.purchase, documentsOf(purchase));
    await expectSaved(at, payout, VALID.payout, documentsOf(payout));
    await expectSavedAlready(at, purchase, VALID.purchase);
  });

  it("an opening and a value that count already are not added again by a new form", async () => {
    const at = await world();
    await expectSavedAlready(
      at,
      await open(at, "opening", "fund-b"),
      ["2029-12-31", "5 000"],
      "fund-b",
    );
    await expectSavedAlready(at, await open(at, "value"), ["2030-01-31", "900"]);
  });
});

describe("W158 an entry that changed after the form was opened", () => {
  it("K19: K6, then the same form with another amount, day or kind of movement", async () => {
    const at = await world();
    const opened = await open(at, "purchase");
    await expectSaved(at, opened, VALID.purchase, documentsOf(opened));
    await expectChanged(at, opened, ["2030-06-30", "600"]);
    await expectChanged(at, opened, ["2030-06-29", "500,50"]);
    const asSale = { ...opened, path: opened.path.replace("purchase", "sale") };
    await expectChanged(at, asSale, VALID.purchase);
    const ofB = { ...opened, path: opened.path.replace("fund-a", "fund-b") };
    await expectChanged(at, ofB, VALID.purchase, [fundPath("fund-b"), "Back to the fund"]);
  });

  it("K20: K6, then the movement is withdrawn in the store: the same form does not bring it back", async () => {
    const at = await world();
    const opened = await open(at, "purchase");
    await expectSaved(at, opened, VALID.purchase, documentsOf(opened));
    addTo(at, stored(noMovement(newIdOf(opened))));
    await expectChanged(at, opened, VALID.purchase);
  });

  it("a new id that is stored already is refused, also when the form was opened after that", async () => {
    const at = await world();
    const opened = await open(at, "purchase");
    await expectSaved(at, opened, VALID.purchase, documentsOf(opened));
    await expectChanged(at, opened, ["2030-06-30", "600"], TO_FUND_A, { revision: "9" });
  });

  it("K21: a value that got another amount since gives 409, and one that got the same amount 303", async () => {
    for (const [amount, same] of [
      [130_000, false],
      [120_000, true],
    ] as const) {
      const at = await world();
      const opened = await open(at, "value");
      addTo(at, stored(value("A", "04-30", amount)));
      if (same) await expectSavedAlready(at, opened, VALID.value);
      else await expectChanged(at, opened, VALID.value);
    }
  });

  it("an opening, a value and the value of a sale in full that were added and withdrawn since give 409", async () => {
    const at = await world();
    const opened = {
      opening: await open(at, "opening"),
      value: await open(at, "value"),
      full: await open(at, "sale-in-full"),
    };
    addTo(
      at,
      stored(opening("A", "2029-12-30", 1)),
      stored(noOpening("A")),
      stored(value("A", "04-30", 1)),
      stored(value("A", "04-30", null)),
      stored(value("A", "05-10", null)),
    );
    await expectChanged(at, opened.opening, VALID.opening);
    await expectChanged(at, opened.value, VALID.value);
    await expectChanged(at, opened.full, VALID["sale-in-full"]);
    // A form that is opened now knows about them.
    const again = await open(at, "opening");
    await expectSaved(at, again, VALID.opening, documentsOf(again));
  });

  it("a new fund that was saved with another name, or withdrawn since, gives 409 with the link to all investments", async () => {
    const at = await world();
    const opened = await open(at, "new-fund");
    await expectSaved(at, opened, VALID["new-fund"], documentsOf(opened), fundOf(opened));
    await expectChanged(at, opened, ["Example fund D", "Bonds"], TO_OVERVIEW);
    addTo(at, { ...stored(noFund("A")), fundId: fundOf(opened) });
    await expectChanged(at, opened, VALID["new-fund"], TO_OVERVIEW);
  });

  it("K22: entries with other keys since do not matter", async () => {
    const at = await world();
    const opened = await open(at, "purchase");
    addTo(at, stored(value("B", "06-30", 1)), stored(fund("A", "Example new name", "Stocks")));
    await expectSaved(at, opened, VALID.purchase, documentsOf(opened));
  });

  it("the key of a value is its fund and its day, and that of an opening its fund", async () => {
    const at = await world();
    const [worth, start] = [await open(at, "value"), await open(at, "opening")];
    addTo(
      at,
      stored(value("B", "04-30", 1)),
      stored(value("A", "04-29", 1)),
      stored(noOpening("B")),
    );
    await expectSaved(at, worth, VALID.value, documentsOf(worth));
    await expectSaved(at, start, VALID.opening, documentsOf(start));
  });
});
