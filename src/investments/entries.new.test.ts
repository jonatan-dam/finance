// T138 investments: `createInvestmentDocument` (src/investments/SPEC.md § Entries: Text rule, Entry rules, Limits;
// examples IN1 to IN20; acceptance criteria IV2 and IV3). Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  cast,
  counted,
  dayOf,
  type DraftOf,
  fund,
  idOf,
  LARGEST,
  movement,
  noFund,
  noMovement,
  noOpening,
  opening,
  stored,
  TODAY,
  value,
} from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/reconcile.js";
import type { InvestmentDraft, InvestmentInputError, Investments } from "./index.js";
import { createInvestmentDocument } from "./index.js";

/** A with the group "Stocks", and B without a group. */
const CURRENT: Investments = deepFreeze({
  funds: [counted("A", { group: "Stocks" }), counted("B")],
});

const create = (draft: InvestmentDraft, current = CURRENT, today = TODAY) =>
  createInvestmentDocument(deepFreeze(draft), current, today);

const document = (draft: InvestmentDraft) => ({ ok: true, value: stored(draft) });
const refused = (error: InvestmentInputError) => ({ ok: false, error });
const invalid = (field: Extract<InvestmentInputError, { kind: "invalid-input" }>["field"]) =>
  refused({ kind: "invalid-input", field });

/** The purchase of IN5, with changes that the types need not allow. */
const IN5 = movement("m1", "purchase", "A", "06-30", 50_000);
const purchase = (changes: Readonly<Record<string, unknown>> = {}): InvestmentDraft => ({
  ...IN5,
  movement: cast({ ...IN5.movement, ...changes }),
});
const fundC = (changes: Readonly<Record<string, unknown>>): InvestmentDraft => ({
  kind: "fund",
  fundId: idOf("C"),
  fund: cast({ name: "Example fund C", group: null, ...changes }),
});
const valueA = (amount: unknown, day = "2030-01-31"): InvestmentDraft => ({
  ...value("A", day, 0),
  value: cast(amount),
});
const openingA = (paidIn: unknown, day = "2029-12-31"): InvestmentDraft => ({
  ...opening("A", day, 0),
  opening: cast({ day, paidIn }),
});

describe("IV2 a new entry gives the document to store, with exactly the keys of its type", () => {
  it("IN1 a new fund: white space at both ends of the name is removed", () => {
    expect(create(fund("C", "  Example fund C "))).toStrictEqual(document(fund("C")));
  });

  it("IN2 a fund gets another name and another group", () => {
    const draft = fund("A", "Example fund D", "Bonds");
    expect(create(draft)).toStrictEqual(document(draft));
  });

  it("IN3 a fund may keep its own name", () => {
    expect(create(fund("A"))).toStrictEqual(document(fund("A")));
  });

  it.each([500_000, 0, null])("IN4 an opening with %s paid in", (paidIn) => {
    const draft = opening("A", "2029-12-31", paidIn);
    expect(create(draft)).toStrictEqual(document(draft));
  });

  it("IN5 a purchase on the day of today", () => {
    expect(create(IN5)).toStrictEqual(document(IN5));
  });

  it.each([0, LARGEST])("IN6 a value of %d on the day of today", (amount) => {
    const draft = value("A", "06-30", amount);
    expect(create(draft)).toStrictEqual(document(draft));
  });

  it.each<[string, InvestmentDraft]>([
    ["fund A", noFund("A")],
    ["the opening of A", noOpening("A")],
    ["movement m9, which is not there", noMovement("m9")],
    ["the value of A on 2030-01-31", value("A", "01-31", null)],
  ])("IN7 null withdraws %s", (_name, draft) => {
    expect(create(draft)).toStrictEqual(document(draft));
  });

  it("IN8 an extra key in the draft and in the movement is left out", () => {
    const draft = cast({ ...purchase({ note: "extra" }), note: "extra" });
    expect(create(draft)).toStrictEqual(document(IN5));
  });

  it.each<[string, InvestmentDraft]>([
    ["fund", fund("C")],
    ["fund, withdrawn", noFund("A")],
    ["opening", opening("A", "2029-12-31", 500_000)],
    ["opening, withdrawn", noOpening("A")],
    ["movement, withdrawn", noMovement("m1")],
    ["value", value("A", "01-31", 100_000)],
  ])(
    "extra keys are left out of every kind, a version of the draft included: %s",
    (_name, draft) => {
      const content = Object.fromEntries(
        Object.entries(draft).map(([key, inner]): [string, unknown] => [
          key,
          typeof inner === "object" && inner !== null
            ? { ...(inner as object), note: "extra" }
            : inner,
        ]),
      );
      expect(create(cast({ ...content, note: "extra", version: 2 }))).toStrictEqual(
        document(draft),
      );
    },
  );

  it.each(["sale", "payout"] as const)("a %s is accepted as a purchase is", (type) => {
    const draft = movement("m1", type, "A", "03-10", 40_000);
    expect(create(draft)).toStrictEqual(document(draft));
  });

  it.each([1, LARGEST])("the smallest and the largest amount of a movement: %d", (amount) => {
    expect(create(purchase({ amount }))).toStrictEqual(document(purchase({ amount })));
  });

  it("the largest opening", () => {
    const draft = opening("A", "2029-12-31", LARGEST);
    expect(create(draft)).toStrictEqual(document(draft));
  });

  it.each(["0", "a-", "0123456789abcdef-0123", "a".repeat(64)])("the id %j is accepted", (id) => {
    const fundDraft: InvestmentDraft = { ...fund("C"), fundId: id };
    expect(create(fundDraft)).toStrictEqual(document(fundDraft));
    const movementDraft: InvestmentDraft = { ...IN5, movementId: id };
    expect(create(movementDraft)).toStrictEqual(document(movementDraft));
  });

  it.each(["0000-01-01", "0000-02-29", "1999-12-31", "2000-02-29", "2028-02-29", "2030-04-30"])(
    "the calendar date %s is accepted: there is no lower limit",
    (day) => {
      expect(create(purchase({ day }))).toStrictEqual(document(purchase({ day })));
    },
  );

  it("today itself is accepted at the last date there is", () => {
    const draft = value("A", "9999-12-31", 100_000);
    expect(create(draft, CURRENT, "9999-12-31")).toStrictEqual(document(draft));
  });
});

describe("IV2 text rule: what a name and a group may be, and how they are stored", () => {
  /** Text as it is entered, and as it is stored. */
  const ACCEPTED: readonly (readonly [string, string, string])[] = [
    ["one letter", "x", "x"],
    ["100 letters", "a".repeat(100), "a".repeat(100)],
    ["100 letters after white space is removed", ` ${"a".repeat(100)}\t`, "a".repeat(100)],
    ["50 characters of two code units", "\u{1F600}".repeat(50), "\u{1F600}".repeat(50)],
    ["a letter and a separate accent become one", "A\u030Angstrom", "\u00C5ngstrom"],
    ["100 code units after NFC", "e\u0301".repeat(100), "\u00E9".repeat(100)],
    ["white space at both ends, also a line break", "\n\u00A0 x y\u2028\r\n", "x y"],
    ["U+FEFF at both ends, which trim removes", "\uFEFFx\uFEFF", "x"],
    ["a space and U+007E inside", "a ~b", "a ~b"],
    ["U+00A0 inside", "a\u00A0b", "a\u00A0b"],
    ["U+200A, U+200C and U+200D inside", "a\u200A\u200C\u200Db", "a\u200A\u200C\u200Db"],
    ["U+2010, U+2027 and U+202F inside", "a\u2010\u2027\u202Fb", "a\u2010\u2027\u202Fb"],
    ["U+2065 and U+206A inside", "a\u2065\u206Ab", "a\u2065\u206Ab"],
  ];

  it.each(ACCEPTED)("accepts %s", (_name, entered, kept) => {
    expect(create(fund("C", entered))).toStrictEqual(document(fund("C", kept)));
    expect(create(fund("C", "Example fund C", entered))).toStrictEqual(
      document(fund("C", "Example fund C", kept)),
    );
  });

  const REFUSED: readonly (readonly [string, string])[] = [
    ["an empty text", ""],
    ["only white space", "   "],
    ["101 letters", "a".repeat(101)],
    ["101 code units in 51 characters", `${"\u{1F600}".repeat(50)}a`],
    ["more than 100 code units after NFC, 100 before", "\u0958".repeat(100)],
    ["a line break inside", "a\nb"],
    ["U+0000", "a\u0000b"],
    ["U+001F", "a\u001Fb"],
    ["U+007F", "a\u007Fb"],
    ["U+0085 at the end, which trim keeps", "a\u0085"],
    ["U+009F", "a\u009Fb"],
    ["the first half of a surrogate pair", "a\uD83D"],
    ["the second half of a surrogate pair", "\uDE00a"],
    ["the two halves in the wrong order", "\uDE00\uD83D"],
    ["U+200B", "a\u200Bb"],
    ["U+200E", "a\u200Eb"],
    ["U+200F", "a\u200Fb"],
    ["U+2028", "a\u2028b"],
    ["U+202A", "a\u202Ab"],
    ["U+202E", "a\u202Eb"],
    ["U+2066", "a\u2066b"],
    ["U+2069", "a\u2069b"],
    ["U+FEFF inside", "a\uFEFFb"],
  ];

  it.each(REFUSED)("IN10, IN11 refuses %s, as a name and as a group", (_name, text) => {
    expect(create(fund("C", text))).toStrictEqual(invalid("name"));
    expect(create(fund("C", "Example fund C", text))).toStrictEqual(invalid("group"));
  });
});

describe("IV3 an entry is refused with the stated error, and with no other key", () => {
  it.each<[string, InvestmentDraft]>([
    ['fund "Fund A"', { ...fund("C"), fundId: "Fund A" }],
    ["an empty id", { ...fund("C"), fundId: "" }],
    ["65 letters", { ...fund("C"), fundId: "a".repeat(65) }],
    ['a movement of "Fund A"', purchase({ fundId: "Fund A" })],
    ['null for the movement "M1"', noMovement("M1")],
    ["a hyphen at the start", { ...fund("C"), fundId: "-a" }],
    ["a line break at the end", { ...fund("C"), fundId: "a\n" }],
    ["a letter outside a to z", { ...fund("C"), fundId: "f\u00F8nd" }],
    ["a number", { ...fund("C"), fundId: cast(5) }],
    ["no id", cast({ kind: "fund", fund: null })],
    ["null for a fund", { ...noFund("A"), fundId: "Fund A" }],
    ["an opening", { ...opening("A", "2029-12-31", 0), fundId: "Fund A" }],
    ["null for an opening", { ...noOpening("A"), fundId: "Fund A" }],
    ["a value", { ...value("A", "01-31", 0), fundId: "Fund A" }],
    ["a movement with content", { ...IN5, movementId: "M1" }],
  ])("IN9 invalid-input id: %s", (_name, draft) => {
    expect(create(draft)).toStrictEqual(invalid("id"));
  });

  it.each([undefined, null, 5])("IN10 invalid-input name: %s is no text", (name) => {
    expect(create(fundC({ name }))).toStrictEqual(invalid("name"));
  });

  it.each([undefined, 5])("IN11 invalid-input group: %s is neither null nor a text", (group) => {
    expect(create(fundC({ group }))).toStrictEqual(invalid("group"));
  });

  it.each(["fee", "Purchase", "", undefined])("IN12 invalid-input type: %j", (type) => {
    expect(create(purchase({ type }))).toStrictEqual(invalid("type"));
  });

  it.each([0, -0, -1, 0.5, "50000", undefined, null, Number.NaN, LARGEST + 1])(
    "IN13 invalid-input amount of a movement: %j",
    (amount) => {
      expect(create(purchase({ amount }))).toStrictEqual(invalid("amount"));
    },
  );

  it.each([-1, -0, 0.5, "100", undefined, LARGEST + 1])(
    "IN14 invalid-input amount of a value and of an opening: %j",
    (amount) => {
      expect(create(valueA(amount))).toStrictEqual(invalid("amount"));
      expect(create(openingA(amount))).toStrictEqual(invalid("amount"));
    },
  );

  it.each([
    "2030-02-30",
    "2030-1-31",
    "",
    "2029-02-29",
    "1900-02-29",
    "2030-04-31",
    "2030-01-00",
    "2030-01-32",
    "2030-00-10",
    "2029-13-01",
    "2030-01-31T00:00:00Z",
    " 2030-01-31",
    "2030-01-31\n",
    "20300131",
    "02030-01-31",
    "-2030-01-31",
    undefined,
    20_300_131,
  ])("IN15 invalid-input day of a movement, an opening and a value: %j", (day) => {
    expect(create(purchase({ day }))).toStrictEqual(invalid("day"));
    expect(
      create({ ...opening("A", "2029-12-31", 0), opening: cast({ day, paidIn: 500_000 }) }),
    ).toStrictEqual(invalid("day"));
    expect(create({ ...value("A", "01-31", 0), day: cast(day) })).toStrictEqual(invalid("day"));
    expect(create({ ...value("A", "01-31", null), day: cast(day) })).toStrictEqual(invalid("day"));
  });

  it.each<[string, InvestmentDraft]>([
    ["a purchase", purchase({ day: "2030-07-01" })],
    ["an opening", opening("A", "07-01", 500_000)],
    ["an opening that is not known", opening("A", "07-01", null)],
    ["a value", value("A", "07-01", 100_000)],
    ["null for a value", value("A", "07-01", null)],
  ])("IN16 day-in-future on the day after today: %s", (_name, draft) => {
    expect(create(draft)).toStrictEqual(refused({ kind: "day-in-future" }));
  });

  it.each<[string, InvestmentDraft]>([
    ["an opening", opening("C", "2029-12-31", 500_000)],
    ["null for an opening", noOpening("C")],
    ["a movement", movement("m1", "purchase", "C", "01-10", 100_000)],
    ["a value", value("C", "01-31", 100_000)],
    ["null for a value", value("C", "01-31", null)],
    ["null for the fund", noFund("C")],
  ])("IN17 unknown-fund: %s of a fund that does not count", (_name, draft) => {
    expect(create(draft)).toStrictEqual(refused({ kind: "unknown-fund" }));
  });

  it.each<[string, InvestmentDraft]>([
    ["of a new fund", fund("C", "Example fund B")],
    ["of a fund that gets another name", fund("A", " Example fund B")],
  ])("IN18 name-taken: the name %s", (_name, draft) => {
    expect(create(draft)).toStrictEqual(refused({ kind: "name-taken" }));
  });

  it("IN18 name-taken: compared after NFC, and capital and small letters differ", () => {
    const current = { funds: [counted("B", { name: "\u00C5ngstrom" })] };
    expect(create(fund("C", "A\u030Angstrom"), current)).toStrictEqual(
      refused({ kind: "name-taken" }),
    );
    const other = fund("C", "\u00E5ngstrom");
    expect(create(other, current)).toStrictEqual(document(other));
  });

  it("IN18 name-taken: also for a fund that keeps a name that two funds have", () => {
    const twice = { funds: [counted("A", { name: "x" }), counted("B", { name: "x" })] };
    for (const letter of ["A", "B"] as const)
      expect(create(fund(letter, "x"), twice), letter).toStrictEqual(
        refused({ kind: "name-taken" }),
      );
  });

  it("a group with the name of a fund, or of another group, is not taken", () => {
    for (const group of ["Stocks", "Example fund B"]) {
      const draft = fund("C", "Example fund C", group);
      expect(create(draft), group).toStrictEqual(document(draft));
    }
  });

  it("IN19 the amount is checked before the day", () => {
    expect(create(purchase({ amount: 0, day: "2030-02-30" }))).toStrictEqual(invalid("amount"));
  });

  it("IN20 the day is checked before the fund", () => {
    expect(create(value("C", "07-01", 100_000))).toStrictEqual(refused({ kind: "day-in-future" }));
  });

  // Each draft breaks the named rule and every later one that applies to its kind.
  const day = dayOf("02-30");
  const later = dayOf("07-01");
  const NO_ID: Pick<DraftOf<"value">, "fundId"> = { fundId: "Fund C" };
  it.each<[string, InvestmentDraft, ReturnType<typeof refused>]>([
    ["fund: id", { ...fund("C", "", ""), ...NO_ID }, invalid("id")],
    ["fund: name", fund("C", "", ""), invalid("name")],
    ["fund: group before a name that is taken", fund("C", "Example fund B", ""), invalid("group")],
    [
      "movement: its own id",
      { ...purchase({ type: "fee", amount: 0, day }), movementId: "M1" } as InvestmentDraft,
      invalid("id"),
    ],
    [
      "movement: the id of the fund",
      purchase({ fundId: "Fund C", type: "fee", amount: 0, day }),
      invalid("id"),
    ],
    [
      "movement: type",
      purchase({ fundId: "fund-c", type: "fee", amount: 0, day }),
      invalid("type"),
    ],
    ["movement: amount", purchase({ fundId: "fund-c", amount: 0, day }), invalid("amount")],
    ["movement: day", purchase({ fundId: "fund-c", day: "2030-07-32" }), invalid("day")],
    [
      "movement: a day after today",
      purchase({ fundId: "fund-c", day: later }),
      refused({ kind: "day-in-future" }),
    ],
    ["opening: id", { ...openingA(-1, day), ...NO_ID }, invalid("id")],
    ["opening: amount", openingA(-1, day), invalid("amount")],
    ["opening: a day after today", opening("C", later, 0), refused({ kind: "day-in-future" })],
    ["value: id", { ...valueA(-1, day), ...NO_ID }, invalid("id")],
    ["value: amount", valueA(-1, day), invalid("amount")],
  ])("the first failure in the order of the table is returned: %s", (_name, draft, expected) => {
    expect(create(draft)).toStrictEqual(expected);
  });
});
