// T031 planner-web: the baseline document, version 1 (src/planner-web/SPEC.md § Baseline document;
// criterion W21). The documents are fixtures/planner-web/baseline-example.json (the SPEC's example) and
// baseline-b.json (the planner's baseline B).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  getAt,
  type Json,
  type JsonObject,
  leafPaths,
  objectPaths,
  readJson,
  setAt,
} from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { baselineB, debt, errorOf, m, pct, unwrap } from "../../tests/helpers/planner.js";
import type { Plan } from "../planner/index.js";
import { type BaselineIssue, parseBaseline } from "./index.js";

const example = (): JsonObject =>
  readJson("fixtures/planner-web/baseline-example.json") as JsonObject;
const issues = (doc: Json): readonly BaselineIssue[] => errorOf(parseBaseline(doc));
const paths = (doc: Json): string[] => issues(doc).map((i) => i.path);
/** The example with one value replaced. */
const withValue = (path: string, value: Json): JsonObject => setAt(example(), path, value);

describe("W21 a valid baseline document", () => {
  it("the SPEC's example parses to the matching Plan", () => {
    const base = { annualRate: pct("0"), propertyValue: null, otherSecuredDebt: m(0) };
    const plan: Plan = {
      incomes: [
        { id: "inc-001", label: "salary", amount: { kind: "net", monthly: m(4_000_000) } },
        {
          id: "inc-002",
          label: "side job",
          amount: {
            kind: "gross",
            monthly: m(500_000),
            card: { method: "percent", percent: pct("30") },
          },
        },
      ],
      debts: [
        debt({ ...base, label: "loan" }),
        {
          ...base,
          id: "debt-002",
          label: "other loan",
          balance: m(3_000_000),
          amortisation: "annuity",
          term: { kind: "payment", payment: m(100_000) },
          feePerPayment: m(0),
          creditLimit: null,
        },
        {
          ...base,
          id: "debt-003",
          label: "credit line",
          balance: m(0),
          amortisation: "serial",
          term: { kind: "months", months: 100 },
          feePerPayment: m(0),
          creditLimit: m(3_000_000),
        },
      ],
      fixedCosts: [
        { id: "fc-housing", label: "housing", monthly: m(1_000_000) },
        { id: "fc-insurance", label: "insurance", monthly: m(200_000) },
      ],
      categories: [
        {
          id: "cat-food",
          label: "food",
          pastMonthly: [m(600_000), m(600_000), m(600_000), m(600_000)],
        },
      ],
      borrowers: [{ id: "b1", grossYearlyIncome: m(60_000_000), otherDebt: m(0) }],
    };
    expect(parseBaseline(example())).toEqual({ ok: true, value: plan });
  });

  it("the baseline B fixture parses to the planner's baseline B", () => {
    expect(parseBaseline(readJson("fixtures/planner-web/baseline-b.json"))).toEqual({
      ok: true,
      value: baselineB(),
    });
  });

  it("_synthetic is optional", () => {
    expect(unwrap(parseBaseline(deleteAt(example(), "_synthetic"))).incomes).toHaveLength(2);
  });

  it("all five lists may be empty", () => {
    const doc = {
      version: 1,
      incomes: [],
      debts: [],
      fixed_costs: [],
      categories: [],
      borrowers: [],
    };
    expect(unwrap(parseBaseline(doc))).toEqual({
      incomes: [],
      debts: [],
      fixedCosts: [],
      categories: [],
      borrowers: [],
    });
  });

  it("a table card keeps its table number", () => {
    const doc = withValue("incomes[1].card", { method: "table", table_number: "9001" });
    expect(unwrap(parseBaseline(doc)).incomes[1]?.amount).toMatchObject({
      card: { method: "table", tableNumber: "9001" },
    });
  });

  it("labels count as given, not trimmed: 100 code units pass, a space passes", () => {
    for (const label of ["x".repeat(100), " "])
      expect(unwrap(parseBaseline(withValue("debts[0].label", label))).debts[0]?.label).toBe(label);
  });

  it.each([
    ["duplicate ids", withValue("debts[1].id", "debt-001")],
    ["a payment term on a serial loan", withValue("debts[1].amortisation", "serial")],
    ["a credit limit with a payment term", withValue("debts[1].credit_limit_ore", 100)],
    [
      "histories of different length",
      withValue("categories[1]", { id: "cat-b", label: "b", past_monthly_ore: [] }),
    ],
  ])("rules over more than one field are left to the planner: %s", (_name, doc) => {
    expect(parseBaseline(doc).ok).toBe(true);
  });
});

describe("W21 each problem gives an issue at its path", () => {
  const OPTIONAL = /^(?:_synthetic|debts\[2\]\.credit_limit_ore)$/;
  /** Keys that select the shape of an income: without one, the issue is the income's net-or-gross rule. */
  const NET_OR_GROSS = /^incomes\[\d\]\.(?:net_monthly_ore|gross_monthly_ore|card)$/;
  const keys = objectPaths(example()).flatMap((path) =>
    Object.keys(getAt(example(), path) as JsonObject).map((k) =>
      path === "" ? k : `${path}.${k}`,
    ),
  );
  const required = keys.filter((k) => !OPTIONAL.test(k) && !NET_OR_GROSS.test(k));

  it.each(required)("missing key %s", (path) => {
    expect(paths(deleteAt(example(), path))).toContain(path);
  });

  it.each(objectPaths(example()))("unknown key in the object at %j", (path) => {
    const key = path === "" ? "zz_extra" : `${path}.zz_extra`;
    expect(paths(withValue(key, 1))).toEqual([key]);
  });

  it("a key that is not safe to print is written as <unprintable key>", () => {
    expect(paths({ ...example(), "zq marker\n": 1 })).toEqual(["<unprintable key>"]);
    const doc = example();
    (getAt(doc, "debts[0]") as JsonObject)["<zq>"] = 1;
    expect(paths(doc)).toEqual(["debts[0].<unprintable key>"]);
  });

  it.each([2, 0, "1", null])("version %j", (version) => {
    expect(paths(withValue("version", version))).toEqual(["version"]);
  });

  it.each([false, "true", null])("_synthetic %j", (value) => {
    expect(paths(withValue("_synthetic", value))).toEqual(["_synthetic"]);
  });

  it("both net and gross, neither, and gross without a card: rule net-or-gross at the income", () => {
    const both = withValue("incomes[1].net_monthly_ore", 100);
    const neither = deleteAt(example(), "incomes[0].net_monthly_ore");
    for (const [doc, path] of [
      [both, "incomes[1]"],
      [neither, "incomes[0]"],
    ] as const) {
      const found = issues(doc).find((i) => i.path === path);
      expect(found?.message, path).toContain("net-or-gross");
    }
    const netWithCard = withValue("incomes[0].card", { method: "percent", percent: "30" });
    expect(paths(netWithCard)[0]).toMatch(/^incomes\[0\]/);
    for (const key of ["card", "gross_monthly_ore"])
      expect(paths(deleteAt(example(), `incomes[1].${key}`))[0], key).toMatch(/^incomes\[1\]/);
  });

  const amounts = leafPaths(example()).filter((p) => /_ore(?:\[\d\])?$/.test(p));
  it("the example has amounts of every kind", () => {
    expect(new Set(amounts.map((p) => p.replace(/\[\d\]/g, "[]"))).size).toBe(10);
  });
  it.each(amounts)("a negative, fractional, unsafe or non-number %s", (path) => {
    for (const bad of [-1, 0.5, 2 ** 53, "1", null]) {
      expect(paths(withValue(path, bad)), String(bad)).toEqual([path]);
    }
  });

  it.each<[string, Json]>([
    ["debts[0].term", null],
    ["debts[0].term", "months"],
    ["debts[0].term.months", 0],
    ["debts[0].term.months", -1],
    ["debts[0].term.months", 1.5],
    ["debts[0].term.months", "120"],
    ["debts[0].term.kind", "years"],
    ["debts[0].amortisation", "balloon"],
    ["debts[0].rate", "5,25"],
    ["debts[0].rate", "zq"],
    ["debts[0].rate", ""],
    ["debts[0].rate", 5],
    ["incomes[1].card.percent", "zq"],
    ["incomes[1].card.percent", "100.01"],
    ["incomes[1].card.percent", "-1"],
    ["incomes[1].card.method", "zq"],
    ["incomes[1].card", "percent"],
  ])("a bad %s: %j", (path, value) => {
    expect(paths(withValue(path, value))).toContain(path);
  });

  it("a months term with a payment, and a payment term with months, are refused inside the term", () => {
    const months = withValue("debts[0].term.payment_ore", 100);
    expect(paths(months)).toEqual(["debts[0].term.payment_ore"]);
    const payment = withValue("debts[1].term.months", 12);
    expect(paths(payment)).toEqual(["debts[1].term.months"]);
  });

  const items = ["incomes[0]", "debts[0]", "fixed_costs[0]", "categories[0]", "borrowers[0]"];
  it.each(items)("a bad id in %s", (item) => {
    for (const id of ["", "Upper", "-first", "with space", "x".repeat(65), 1, null])
      expect(paths(withValue(`${item}.id`, id)), String(id)).toEqual([`${item}.id`]);
  });
  it.each(items.slice(0, 4))("an empty or too long label in %s", (item) => {
    for (const label of ["", "x".repeat(101), 1, null])
      expect(paths(withValue(`${item}.label`, label)), String(label)).toEqual([`${item}.label`]);
  });

  it.each(["incomes", "debts", "fixed_costs", "categories", "borrowers"])(
    "%s is not a list, or holds something that is not an object",
    (list) => {
      for (const bad of [{}, null, "x"]) expect(paths(withValue(list, bad))).toEqual([list]);
      for (const bad of [null, 1, []])
        expect(paths(withValue(`${list}[0]`, bad))).toEqual([`${list}[0]`]);
    },
  );

  it.each([null, [], "x", 1])("a document that is not an object: %j", (doc) => {
    expect(paths(doc)).toEqual([""]);
  });

  it("three problems give three issues", () => {
    const doc = withValue("version", 2);
    setAt(doc, "debts[1].term.payment_ore", -1);
    setAt(doc, "categories[0].label", "");
    expect(paths(doc).sort()).toEqual([
      "categories[0].label",
      "debts[1].term.payment_ore",
      "version",
    ]);
  });
});

describe("W21 no message or path contains a value from the document", () => {
  /** 108 code units: too long for a label, which may otherwise be any text. */
  const MARKER = "zqMarker 81726354 ".repeat(6);
  const NUMBER = -81_726_354.5;

  it.each(leafPaths(example()))("a distinctive value at %s", (path) => {
    for (const value of [MARKER, NUMBER, { [MARKER]: MARKER }]) {
      const found = issues(withValue(path, value));
      expect(found.length).toBeGreaterThan(0);
      expect(JSON.stringify(found)).not.toMatch(/zqMarker|81726354/);
      for (const { message } of found) expect(message).not.toBe("");
    }
  });
});
