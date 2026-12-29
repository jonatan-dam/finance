// T138 investments: `readInvestments` (src/investments/SPEC.md § Entries: Stored documents; examples IR1 to IR10;
// acceptance criteria IV4 and IV5). Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  counted,
  countedMovement,
  countedOf,
  countedValue,
  fund,
  LARGEST,
  movement,
  noFund,
  noMovement,
  noOpening,
  opening,
  stored,
  value,
} from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/reconcile.js";
import type { InvestmentDraft, InvestmentFund } from "./index.js";
import { readInvestments } from "./index.js";

describe("IV4 the entry that was added last counts, and the result has the stated order", () => {
  const D = "Example fund D";
  const M1 = movement("m1", "purchase", "A", "01-10", 100_000);
  const IR8 = [fund("A"), M1, noFund("A"), value("A", "01-31", 110_000)];

  it.each<[string, readonly InvestmentDraft[], readonly InvestmentFund[]]>([
    ["IR1 no documents", [], []],
    [
      "IR2 funds in the order in which they were added, values by day",
      [fund("B"), fund("A"), value("A", "02-28", 120_000), value("A", "01-31", 110_000)],
      [
        counted("B"),
        counted("A", { values: [countedValue("01-31", 110_000), countedValue("02-28", 120_000)] }),
      ],
    ],
    [
      "IR3 a value that is corrected",
      [fund("A"), value("A", "01-31", 11_000), value("A", "01-31", 110_000)],
      [counted("A", { values: [countedValue("01-31", 110_000)] })],
    ],
    [
      "IR4 a value that is withdrawn",
      [
        fund("A"),
        value("A", "01-31", 110_000),
        value("A", "01-31", null),
        value("A", "02-28", 120_000),
      ],
      [counted("A", { values: [countedValue("02-28", 120_000)] })],
    ],
    [
      "IR5 movements by day, those of one day in the order in which they were added",
      [
        fund("A"),
        movement("m2", "purchase", "A", "03-10", 40_000),
        M1,
        movement("m3", "purchase", "A", "01-10", 100_000),
        movement("m2", "purchase", "A", "03-10", 50_000),
      ],
      [
        counted("A", {
          movements: [
            countedMovement("m1", "purchase", "01-10", 100_000),
            countedMovement("m3", "purchase", "01-10", 100_000),
            countedMovement("m2", "purchase", "03-10", 50_000),
          ],
        }),
      ],
    ],
    [
      "IR6 a movement that is corrected to another fund, and one that is withdrawn",
      [
        fund("A"),
        fund("B"),
        M1,
        movement("m1", "purchase", "B", "01-10", 100_000),
        movement("m2", "sale", "A", "02-10", 5_000),
        noMovement("m2"),
      ],
      [
        counted("A"),
        counted("B", { movements: [countedMovement("m1", "purchase", "01-10", 100_000)] }),
      ],
    ],
    [
      "IR7 an opening that is corrected, also to an earlier day",
      [fund("A"), opening("A", "2029-12-31", 500_000), opening("A", "2029-11-30", null)],
      [counted("A", { opening: { day: "2029-11-30", paidIn: null } })],
    ],
    ["IR8 a fund that is withdrawn, with an entry after it", IR8, []],
    [
      "IR9 a fund that is brought back with its entries, and two funds with one name",
      [...IR8, fund("A", D), fund("B"), fund("B", D)],
      [
        counted("A", {
          name: D,
          movements: [countedMovement("m1", "purchase", "01-10", 100_000)],
          values: [countedValue("01-31", 110_000)],
        }),
        counted("B", { name: D }),
      ],
    ],
    [
      "an opening that is withdrawn",
      [fund("A"), opening("A", "2029-12-31", 500_000), noOpening("A")],
      [counted("A")],
    ],
    [
      "a group that is changed, and one that is removed",
      [
        fund("A", undefined, "Stocks"),
        fund("B", undefined, "Stocks"),
        fund("A", undefined, "Bonds"),
        fund("B"),
      ],
      [counted("A", { group: "Bonds" }), counted("B")],
    ],
    [
      "a fund that is withdrawn and brought back keeps its place",
      [fund("A"), fund("B"), noFund("A"), fund("A")],
      [counted("A"), counted("B")],
    ],
    [
      "a movement keeps its place when null came first, and when it had another fund first",
      [
        fund("A"),
        fund("B"),
        noMovement("m3"),
        movement("m2", "sale", "B", "01-10", 2_000),
        movement("m1", "payout", "A", "01-10", 1_000),
        movement("m2", "sale", "A", "01-10", 2_000),
        movement("m3", "purchase", "A", "01-10", 3_000),
      ],
      [
        counted("A", {
          movements: [
            countedMovement("m3", "purchase", "01-10", 3_000),
            countedMovement("m2", "sale", "01-10", 2_000),
            countedMovement("m1", "payout", "01-10", 1_000),
          ],
        }),
        counted("B"),
      ],
    ],
    [
      "a movement that is corrected to an earlier day moves to that day",
      [
        fund("A"),
        M1,
        movement("m2", "sale", "A", "02-10", 5_000),
        movement("m2", "sale", "A", "2029-12-01", 5_000),
      ],
      [
        counted("A", {
          movements: [
            countedMovement("m2", "sale", "2029-12-01", 5_000),
            countedMovement("m1", "purchase", "01-10", 100_000),
          ],
        }),
      ],
    ],
    [
      "a value of 0 counts and does not withdraw",
      [fund("A"), value("A", "01-31", 110_000), value("A", "01-31", 0)],
      [counted("A", { values: [countedValue("01-31", 0)] })],
    ],
    [
      "the first and the last date there is: no clock is read",
      [fund("A"), value("A", "9999-12-31", 2), value("A", "0000-01-01", 1)],
      [counted("A", { values: [countedValue("0000-01-01", 1), countedValue("9999-12-31", 2)] })],
    ],
  ])("%s", (_name, drafts, funds) => {
    expect(countedOf(drafts)).toStrictEqual({ funds });
  });
});

/** A document as the store gives it: any JSON value. */
type Raw = Readonly<Record<string, unknown>>;

const FUND_A = stored(fund("A"));
const VALID = {
  fund: stored(fund("A", undefined, "Stocks")),
  "fund, null": stored(noFund("A")),
  opening: stored(opening("A", "2029-12-31", 500_000)),
  "opening, null": stored(noOpening("A")),
  movement: stored(movement("m1", "purchase", "A", "01-10", 100_000)),
  "movement, null": stored(noMovement("m1")),
  value: stored(value("A", "01-31", 110_000)),
  "value, null": stored(value("A", "01-31", null)),
} satisfies Record<string, Raw>;
type ValidName = keyof typeof VALID;
const NAMES = Object.keys(VALID) as ValidName[];

const read = (...documents: readonly unknown[]) => readInvestments(deepFreeze(documents));
const STORED_INVALID = { ok: false, error: { kind: "stored-invalid" } };

/** Refused between fund A and a later valid document with the same key, and as the last one. */
function expectInvalid(bad: unknown, valid: Raw = VALID.value): void {
  expect(read(FUND_A, valid, valid), "the list without it").toMatchObject({ ok: true });
  expect(read(FUND_A, bad, valid), "before a valid document").toStrictEqual(STORED_INVALID);
  expect(read(FUND_A, valid, bad), "after a valid document").toStrictEqual(STORED_INVALID);
}

/** The key that holds the content of a kind with an object in it. */
const CONTENT = { fund: "fund", opening: "opening", movement: "movement" } as const;
type ContentName = keyof typeof CONTENT;
const CONTENTS = Object.keys(CONTENT) as ContentName[];
const contentOf = (name: ContentName): Raw => (VALID[name] as Raw)[CONTENT[name]] as Raw;
const withContent = (name: ContentName, changes: Raw): Raw => ({
  ...VALID[name],
  [CONTENT[name]]: { ...contentOf(name), ...changes },
});
const without = (object: Raw, key: string): Raw =>
  Object.fromEntries(Object.entries(object).filter(([name]) => name !== key));

describe("IV5 one stored document that is not valid gives stored-invalid for the whole list", () => {
  it.each([null, [], "x", undefined, 5, true])("IR10 not an object: %j", (bad) => {
    expectInvalid(bad);
  });

  it("IR10 an array with the keys of a document", () => {
    expectInvalid(Object.assign([], VALID.value));
  });

  it.each([2, 0, "1", null, true])("IR10 the version %j", (version) => {
    for (const name of NAMES) expectInvalid({ ...VALID[name], version }, VALID[name]);
  });

  it.each(["note", "", "Fund", null, 5])("IR10 the kind %j", (kind) => {
    for (const name of NAMES) expectInvalid({ ...VALID[name], kind }, VALID[name]);
  });

  it.each(NAMES)("IR10 an extra key, or any key missing: %s", (name) => {
    const valid: Raw = VALID[name];
    expectInvalid({ ...valid, note: "extra" }, valid);
    expect(Object.keys(valid).length).toBeGreaterThan(3);
    for (const key of Object.keys(valid)) expectInvalid(without(valid, key), valid);
  });

  it.each(CONTENTS)("IR10 an extra key, or any key missing, inside %s", (name) => {
    expectInvalid(withContent(name, { note: "extra" }), VALID[name]);
    const content = contentOf(name);
    expect(Object.keys(content).length).toBeGreaterThan(1);
    for (const key of Object.keys(content))
      expectInvalid({ ...VALID[name], [CONTENT[name]]: without(content, key) }, VALID[name]);
  });

  it.each(CONTENTS)("IR10 %s is neither null nor an object", (name) => {
    for (const content of [undefined, [], "x", 5, true])
      expectInvalid({ ...VALID[name], [CONTENT[name]]: content }, VALID[name]);
  });

  it.each([" Example fund A", "Example fund A ", "", "a".repeat(101), "a\nb", "a\u202Eb", 5, null])(
    "IR10 the name %j",
    (name) => {
      expectInvalid(withContent("fund", { name }), VALID.fund);
    },
  );

  it.each([" Stocks", "Stocks\t", "", "a".repeat(101), "a\nb", 5, undefined])(
    "IR10 the group %j",
    (group) => {
      expectInvalid(withContent("fund", { group }), VALID.fund);
    },
  );

  it.each(["Fund A", "", "a".repeat(65), 5, null])("IR10 the id %j", (id) => {
    for (const name of NAMES) {
      const key = name.startsWith("movement") ? "movementId" : "fundId";
      expectInvalid({ ...VALID[name], [key]: id }, VALID[name]);
    }
    expectInvalid(withContent("movement", { fundId: id }), VALID.movement);
  });

  it("IR10 an id that is not a text, also when a fund was added with it", () => {
    const list = (id: unknown) => [
      { ...FUND_A, fundId: id },
      { ...VALID.value, fundId: id },
    ];
    expect(read(...list("5"))).toMatchObject({ ok: true });
    for (const id of [5, ["5"]]) expect(read(...list(id))).toStrictEqual(STORED_INVALID);
  });

  it.each(["2030-02-30", "2030-1-31", "", "2029-02-29", "2030-01-31T00:00:00Z", 20_300_131, null])(
    "IR10 the day %j",
    (day) => {
      expectInvalid(withContent("opening", { day }), VALID.opening);
      expectInvalid(withContent("movement", { day }), VALID.movement);
      expectInvalid({ ...VALID.value, day }, VALID.value);
      expectInvalid({ ...VALID["value, null"], day }, VALID["value, null"]);
    },
  );

  it.each(["fee", "", "Sale", null])("IR10 the type %j", (type) => {
    expectInvalid(withContent("movement", { type }), VALID.movement);
  });

  it.each([0, null])("IR10 a movement of %j", (amount) => {
    expectInvalid(withContent("movement", { amount }), VALID.movement);
  });

  it.each([-1, -0, 0.5, "100000", LARGEST + 1])("IR10 the amount %j", (amount) => {
    expectInvalid(withContent("movement", { amount }), VALID.movement);
    expectInvalid(withContent("opening", { paidIn: amount }), VALID.opening);
    expectInvalid({ ...VALID.value, value: amount }, VALID.value);
  });

  it.each<[string, InvestmentDraft]>([
    ["an opening", opening("C", "2029-12-31", 500_000)],
    ["null for an opening", noOpening("C")],
    ["a movement", movement("m1", "purchase", "C", "01-10", 100_000)],
    ["a value", value("C", "01-31", 110_000)],
    ["null for a value", value("C", "01-31", null)],
    ["null for the fund", noFund("C")],
  ])("IR10 %s of a fund that is not in the list, or is only later in it", (_name, draft) => {
    const [fundC, bad] = [stored(fund("C")), stored(draft)];
    expect(read(FUND_A, fundC, bad), "after the fund").toMatchObject({ ok: true });
    expect(read(FUND_A, bad)).toStrictEqual(STORED_INVALID);
    expect(read(FUND_A, bad, fundC)).toStrictEqual(STORED_INVALID);
    expect(read(FUND_A, bad, fundC, bad)).toStrictEqual(STORED_INVALID);
  });

  it("a document that is not valid counts too when its fund is withdrawn", () => {
    const bad = { ...VALID.value, value: -1 };
    expect(read(FUND_A, VALID.value, stored(noFund("A")))).toStrictEqual({
      ok: true,
      value: { funds: [] },
    });
    expect(read(FUND_A, bad, stored(noFund("A")))).toStrictEqual(STORED_INVALID);
  });
});

describe("IV5 what is valid at the ends of the rules is not refused", () => {
  it("null for a movement that was never there, before any fund", () => {
    expect(countedOf([noMovement("m1")])).toStrictEqual({ funds: [] });
  });

  it("the smallest and the largest amounts, the longest texts and the longest id", () => {
    const [id, text] = ["a".repeat(64), "b".repeat(100)];
    const documents = [
      { version: 1, kind: "fund", fundId: id, fund: { name: text, group: text } },
      { version: 1, kind: "opening", fundId: id, opening: { day: "2029-12-31", paidIn: LARGEST } },
      stored(movement("m1", "purchase", "A", "01-10", 1)),
      stored(movement("m2", "sale", "A", "01-11", LARGEST)),
      { version: 1, kind: "value", fundId: id, day: "2030-01-31", value: LARGEST },
    ];
    expect(read(FUND_A, ...documents)).toStrictEqual({
      ok: true,
      value: {
        funds: [
          counted("A", {
            movements: [
              countedMovement("m1", "purchase", "01-10", 1),
              countedMovement("m2", "sale", "01-11", LARGEST),
            ],
          }),
          {
            ...counted("A"),
            fundId: id,
            name: text,
            group: text,
            opening: { day: "2029-12-31", paidIn: LARGEST },
            values: [countedValue("01-31", LARGEST)],
          },
        ],
      },
    });
  });

  it("the Unicode form of a stored text is not checked, and the text is not changed", () => {
    const text = "A\u030Angstrom";
    expect(countedOf([fund("A", text, text)])).toStrictEqual({
      funds: [counted("A", { name: text, group: text })],
    });
  });
});
