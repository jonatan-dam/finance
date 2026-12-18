// T031 planner-web: the pages (src/planner-web/SPEC.md § Pages; criteria W16, W17 and W18). Expected
// amounts are the planner's own results in the SPEC's display form; nothing is worked out here. Amended by
// T043: differences have a sign, and the deduction and the edits form's overview are in whole kroner.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  control,
  elements,
  formsTo,
  formTo,
  type HtmlElement,
  links,
  parsePage,
  readableText,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineDocumentB,
  cellElements,
  cells,
  CHANGE_KINDS,
  CLIENT_SCRIPT,
  CHANGE_POSTS,
  evaluated,
  expectedCells,
  expectSafePage,
  get,
  type HarnessOver,
  IDLE_MS,
  kr,
  lockedFood,
  NBSP,
  page,
  post,
  scenario,
  SCN,
  SCN_2,
  seed,
  signedIn,
  tour,
  TWO_COSTS,
  wholeKr,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { STATUS_WORDS } from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addFixedCost,
  baselineB,
  changeA,
  changeO,
  debt,
  DEDUCTION_SCOPE,
  LENDING_FACTS,
  MAX_FACTOR,
  m,
  nok,
  plannerData,
  setRate,
  syntheticRules,
  unwrap,
} from "../../tests/helpers/planner.js";
import type { BudgetEdits, Change, LendingCheck, Plan } from "../planner/index.js";

const LOAN = changeA({ id: "new-loan-1" });

describe("W16 no page has a script, an inline style, an event attribute or an outside URL", () => {
  it("over every route and every status", async () => {
    const { steps } = await tour();
    for (const { name, response, expected } of steps) {
      if (response.status === 303) continue;
      // Amended by T039: the only script is CLIENT_SCRIPT, at most once (where, is W49's).
      const rest = response.body.replace(CLIENT_SCRIPT, "");
      expect(rest, name).not.toMatch(/<script|<style|\sstyle=|\son[a-z]+=|javascript:/i);
      expect(response.body, name).not.toMatch(/[a-z][a-z0-9+.-]*:\/\/|["'(]\/\//i);
      if (expected.route === "style" && response.status === 200)
        expect(response.body, name).not.toMatch(/@import|url\(/i);
      else expectSafePage(response.body, name);
    }
  });

  it("every page is a complete English document with the one stylesheet", async () => {
    const { steps } = await tour();
    for (const { name, response, expected } of steps) {
      if (response.status === 303 || (expected.route === "style" && response.status === 200))
        continue;
      const root = parsePage(response.body);
      expect(root.attrs.get("lang"), name).toBe("en");
      const sheets = elements(root, "link").map((l) => [l.attrs.get("rel"), l.attrs.get("href")]);
      expect(sheets, name).toEqual([["stylesheet", "/style.css"]]);
    }
  });

  it("a page has a logout form exactly when the request passed the session check", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const logouts = (body: string): number => formsTo(parsePage(body), "/logout").length;
    for (const target of ["/", at(SCN), at(SCN, "/delete"), at(SCN_2)])
      expect(logouts((await get(h, target, s)).body), target).toBe(1);
    expect(logouts((await post(h, "/scenarios", { name: "x", csrf: "" }, s)).body)).toBe(1);
    expect(logouts((await post(h, "/scenarios", { name: "" }, s)).body)).toBe(1);
    expect(logouts((await get(h, "/")).body)).toBe(0);
    expect(logouts((await get(h, "/", s, { host: "attacker.example" })).body)).toBe(0);
    h.clock.now += IDLE_MS + 1;
    expect(logouts((await get(h, "/", s)).body)).toBe(0);
  });

  it("every POST form carries the session's csrf, and those on a scenario its revision", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: TWO_COSTS }, 6);
    for (const target of [
      "/",
      at(SCN),
      at(SCN, "/delete"),
      at(SCN, "/changes/new?kind=add-loan"),
    ]) {
      const root = await page(h, target, s);
      const posts = elements(root, "form").map((f) => formsTo(root, f.attrs.get("action") ?? ""));
      for (const form of posts.flat()) {
        expect(form.method, form.action).toBe("post");
        expect(control(form, "csrf").value, form.action).toBe(s.csrf);
        if (form.action.startsWith(at(SCN)) && !form.action.endsWith("/duplicate"))
          expect(control(form, "revision").value, form.action).toBe("6");
      }
    }
  });
});

describe("W17 text is shown only escaped", () => {
  const RAW = `zq<b x="1">&'zq`;
  const ESCAPED =
    /zq&lt;b x=(?:&quot;|&#34;|&#x22;)1(?:&quot;|&#34;|&#x22;)&gt;&amp;(?:&#39;|&#x27;|&apos;)zq/g;
  /** Every place that holds the text has it as entities, and there is at least one. */
  const expectEscaped = (body: string): void => {
    expect(body).toMatch(new RegExp(ESCAPED.source));
    expectNotRaw(body);
  };
  /** The same for a page that need not show the text at all. */
  const expectNotRaw = (body: string): void => {
    expect(body.replace(ESCAPED, "")).not.toContain("zq");
    expectSafePage(body);
  };

  it("a scenario name, on the list, compare and confirmation pages", async () => {
    const { h, s } = await signedIn();
    seed(h, { name: RAW });
    for (const target of ["/", at(SCN)]) expectEscaped((await get(h, target, s)).body);
    expectNotRaw((await get(h, at(SCN, "/delete"), s)).body);
  });

  it.each(["incomes[0]", "debts[0]", "categories[0]"])(
    "a baseline label at %s, on the compare page",
    async (item) => {
      const baseline = setAt(baselineDocumentB() as JsonObject, `${item}.label`, RAW);
      const { h, s } = await signedIn({ baseline });
      seed(h);
      expectEscaped((await get(h, at(SCN), s)).body);
    },
  );

  it("the label of a change, on the compare page and as a choice in a change form", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [changeA({ label: RAW })] });
    expectEscaped((await get(h, at(SCN), s)).body);
    expectNotRaw((await get(h, at(SCN, "/changes/new?kind=remove-debt"), s)).body);
  });

  it("the label of a fixed cost, on the compare page and in the change forms", async () => {
    const baseline = setAt(baselineDocumentB() as JsonObject, "fixed_costs[0].label", RAW);
    const { h, s } = await signedIn({ baseline });
    seed(h, { changes: [{ kind: "set-fixed-cost", fixedCostId: "fc-housing", monthly: m(1) }] });
    for (const rest of [
      "",
      "/changes/new?kind=set-fixed-cost",
      "/changes/new?kind=remove-fixed-cost",
    ])
      expectNotRaw((await get(h, at(SCN, rest), s)).body);
  });

  it("a typed field that comes back with an error", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const loan = { kind: "add-loan", revision: "1", ...CHANGE_POSTS["add-loan"].fields };
    for (const [target, fields] of [
      [at(SCN, "/changes"), { ...loan, rate: RAW }],
      [at(SCN, "/changes"), { ...loan, label: RAW, principal: "" }],
      [at(SCN, "/edits"), { savings: RAW, revision: "1" }],
      ["/scenarios", { name: RAW.repeat(10) }],
    ] as const) {
      const response = await post(h, target, fields, s);
      expect(response.status).toBe(422);
      expectEscaped(response.body);
    }
  });

  it("the text in an unreadable scenario", async () => {
    const { h, s } = await signedIn();
    h.repo.seed(SCN, { name: RAW });
    for (const target of ["/", at(SCN)]) expectNotRaw((await get(h, target, s)).body);
  });
});

describe("the list page", () => {
  it("shows the baseline status, the create form and a link to each scenario", async () => {
    const { h, s } = await signedIn();
    seed(h, { name: "First" });
    const root = await page(h, "/", s);
    expect(readableText(root)).toContain("Baseline loaded");
    expect(readableText(root)).toContain("First");
    expect(links(root)).toContain(at(SCN));
    expect(control(formTo(root, "/scenarios"), "name").value).toBe("");
  });

  it("sorts by name and then id, by UTF-16 code units, with unreadable scenarios last by id", async () => {
    const { h, s } = await signedIn();
    const id = (n: number): string => `scn-${String(n).padStart(16, "0")}`;
    h.repo.seed(id(2), { broken: true });
    h.repo.seed(id(1), { broken: true });
    // U+1F600 is stored as D83D DE00, so it sorts before U+FF5E by code unit but after it by code point.
    const order = ["B", "a", "a", "b", "é", "\u{1f600}", "～"];
    const ids = [9, 5, 6, 8, 4, 7, 3].map(id);
    order.forEach((name, i) => seed(h, { id: ids[i] ?? "", name }));
    const shown = links(await page(h, "/", s)).flatMap(
      (href) => /^\/scenarios\/(scn-[0-9a-f]{16})(?:\/|$)/.exec(href)?.[1] ?? [],
    );
    expect([...new Set(shown)]).toEqual([...ids, id(1), id(2)]);
  });
});

describe("W18 the compare page shows every money value of the evaluation", () => {
  const CARD_DEBT = debt({
    id: "debt-card",
    label: "card",
    balance: m(0),
    creditLimit: nok(30_000),
  });
  const CARD_DOCUMENT = setAt(baselineDocumentB() as JsonObject, "debts[1]", {
    id: "debt-card",
    label: "card",
    balance_ore: 0,
    rate: "0",
    amortisation: "serial",
    term: { kind: "months", months: 120 },
    fee_per_payment_ore: 0,
    credit_limit_ore: 3_000_000,
  });
  const TABLE_INCOME: Change = {
    kind: "add-income",
    id: "new-income-1",
    label: "new job",
    grossMonthly: nok(50_000),
    card: { method: "table", tableNumber: "9001" },
  };
  const unknownLending = { data: plannerData({ unknown: LENDING_FACTS }), withholdingRules: null };
  type Case = {
    changes: readonly Change[];
    edits?: BudgetEdits;
    over?: HarnessOver;
    plan?: Plan;
  };
  const CASES: [string, Case][] = [
    ["no changes", { changes: [] }],
    ["an added loan", { changes: [LOAN] }],
    [
      "an added loan with edits",
      { changes: [LOAN], edits: { savings: nok(6_000), ...lockedFood(1_000_000) } },
    ],
    ["a shortfall", { changes: [LOAN, addFixedCost(nok(30_000), "new-cost-1")] }],
    [
      "a gross income instead of a net one",
      { changes: [TABLE_INCOME, { kind: "remove-income", incomeId: "inc-001" }] },
    ],
    ["a higher rate, with a deduction", { changes: [setRate("debt-001", "6")] }],
    ["no baseline debt left", { changes: [{ kind: "remove-debt", debtId: "debt-001" }] }],
    ["unknown lending facts", { changes: [LOAN], over: { context: unknownLending } }],
    ["other debt of a borrower", { changes: [LOAN, changeO()] }],
    [
      "a credit line in the baseline",
      {
        changes: [],
        over: { baseline: CARD_DOCUMENT },
        plan: baselineB({ debts: [debt(), CARD_DEBT] }),
      },
    ],
  ];

  it.each(CASES)(
    "%s: the data-value elements are exactly the evaluation's values",
    async (_name, c) => {
      const { h, s } = await signedIn(c.over);
      const value = seed(h, { changes: c.changes, edits: c.edits ?? {} });
      const root = await page(h, at(SCN), s);
      expect(cells(root)).toEqual(expectedCells(unwrap(evaluated(h, value, c.plan))));
    },
  );

  it("the examples of paths in the SPEC", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [LOAN] });
    expect(cells(await page(h, at(SCN), s))).toMatchObject({
      "scenario.budget.categories.cat-food.amount": kr(1_260_000),
      "baseline.debts.debt-001.monthlyCost": kr(100_000),
      "difference.debtCostsTotal": `+${kr(200_000)}`,
      "difference.categories.cat-food.amount": kr(-120_000),
      "scenario.lending.stress-test.actual": kr(1_020_000),
      "scenario.lending.loan-to-value.new-loan-1.limit": kr(60_000_000),
      "interestDeduction.yearly": wholeKr(0),
    });
  });

  it("names the three columns and shows the disclaimer", async () => {
    const { h, s } = await signedIn();
    seed(h, { name: "Compared" });
    const text = readableText(await page(h, at(SCN), s));
    for (const word of [/\bbaseline\b/i, /\bscenario\b/i, /\bdifference\b/i])
      expect(text).toMatch(word);
    expect(text).toContain("Estimates for planning, not financial advice.");
    expect(text).toContain("Compared");
  });

  it("marks exactly the edited budget lines, with the text edited next to the amount", async () => {
    const { h, s } = await signedIn();
    const edits = { savings: nok(6_000), ...lockedFood(1_000_000) };
    seed(h, { changes: [LOAN], edits });
    const root = await page(h, at(SCN), s);
    const marked = elements(root).filter((e) => e.attrs.has("data-edited"));
    expect([...new Set(marked.map((e) => e.attrs.get("data-value")))].sort()).toEqual([
      "scenario.budget.categories.cat-food.amount",
      "scenario.budget.savings.amount",
    ]);
    for (const e of marked) {
      expect(e.attrs.get("data-edited")).toBe("true");
      expect(readableText(e.parent ?? e)).toMatch(/\bedited\b/);
    }
    const open = cellElements(root).find(
      ([path]) => path === "scenario.budget.categories.cat-transport.amount",
    )?.[1];
    expect(open?.parent && readableText(open.parent)).not.toMatch(/\bedited\b/);

    seed(h, { id: SCN_2, changes: [LOAN] });
    const unedited = await page(h, at(SCN_2), s);
    expect(elements(unedited).filter((e) => e.attrs.has("data-edited"))).toEqual([]);
  });
});

describe("W18 lending checks and the interest deduction", () => {
  const RULE_NAME: Readonly<Record<LendingCheck["rule"], RegExp>> = {
    "stress-test": /stress[- ]test/i,
    "debt-to-income": /debt[- ]to[- ]income/i,
    "loan-to-value": /loan[- ]to[- ]value/i,
  };
  /** Text of the smallest element around the check's limit that also has the rule's name. */
  function checkText(root: HtmlElement, side: string, c: LendingCheck): string {
    const path = `${side}.lending.${c.rule}${c.subject === null ? "" : `.${c.subject}`}.limit`;
    let element: HtmlElement | null = cellElements(root).find(([p]) => p === path)?.[1] ?? null;
    if (element === null) throw new Error(`no element for ${path}`);
    while (element !== null && !RULE_NAME[c.rule].test(readableText(element)))
      element = element.parent;
    if (element === null) throw new Error(`the page does not name the rule ${c.rule}`);
    return readableText(element);
  }

  const CASES: [string, readonly Change[], HarnessOver][] = [
    ["pass", [LOAN], {}],
    ["fail", [LOAN, addFixedCost(nok(20_000), "new-cost-1")], {}],
    ["other-debt", [LOAN, changeO()], {}],
    ["not-applicable", [changeA({ id: "new-loan-1", propertyValue: null })], {}],
    [
      "unknown-fact",
      [LOAN],
      { context: { data: plannerData({ unknown: LENDING_FACTS }), withholdingRules: null } },
    ],
  ];

  it.each(CASES)("status, reason and subject: %s", async (word, changes, over) => {
    const { h, s } = await signedIn(over);
    const value = seed(h, { changes });
    const { lending } = unwrap(evaluated(h, value)).scenario;
    expect(
      lending.flatMap((c) => [c.status, c.reason]),
      "test setup",
    ).toContain(word);
    const root = await page(h, at(SCN), s);
    for (const check of lending) {
      const text = checkText(root, "scenario", check);
      // The word of § Bars and badges, not the planner's own (amended by T045).
      const status = STATUS_WORDS[check.status];
      expect(text, check.rule).toMatch(new RegExp(`(?<![\\w-])${status}(?![\\w-])`));
      if (check.reason !== null) expect(text, check.rule).toContain(check.reason);
      if (check.subject !== null) expect(text, check.rule).toContain(check.subject);
    }
    if (!lending.some((c) => c.reason === "other-debt"))
      expect(readableText(root)).not.toContain("other-debt");
  });

  it("the sources of each check, as <ref> [<label>]", async () => {
    const data = plannerData({ labels: { [MAX_FACTOR]: "L" } });
    const { h, s } = await signedIn({ context: { data, withholdingRules: null } });
    const value = seed(h, { changes: [LOAN] });
    const { lending } = unwrap(evaluated(h, value)).scenario;
    const text = readableText(await page(h, at(SCN), s));
    for (const { ref, label } of lending.flatMap((c) => c.sources))
      expect(text).toContain(`${ref} [${label}]`);
    expect(text).toContain(`${MAX_FACTOR} [L]`);
  });

  it("the deduction estimate with its sources", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [setRate("debt-001", "6")] });
    const root = await page(h, at(SCN), s);
    expect(cells(root)["interestDeduction.yearly"]).toBe(wholeKr(137_400));
    expect(readableText(root)).toContain("data/tax/2030.json#ordinary_income.rate [V]");
    expect(readableText(root)).toContain(`${DEDUCTION_SCOPE} [V]`);
  });

  it("an unknown deduction: the text unknown and its sources, without the data-value element", async () => {
    const data = plannerData({ unknown: [DEDUCTION_SCOPE] });
    const { h, s } = await signedIn({ context: { data, withholdingRules: syntheticRules() } });
    seed(h, { changes: [setRate("debt-001", "6")] });
    const root = await page(h, at(SCN), s);
    expect(cells(root)).not.toHaveProperty(["interestDeduction.yearly"]);
    expect(readableText(root)).toMatch(/\bunknown\b/);
    expect(readableText(root)).toContain(`${DEDUCTION_SCOPE} [?]`);
  });
});

describe("the compare page's changes and forms", () => {
  /** The directions offered for change `n`. */
  const directions = (root: HtmlElement, n: number): string[] =>
    formsTo(root, at(SCN, `/changes/${String(n)}/move`))
      .flatMap((f) => f.controls.filter((c) => c.name === "direction"))
      .flatMap((c) => c.choices ?? [c.value])
      .sort();

  it("lists the changes in order, with rates and amounts in display form", async () => {
    const { h, s } = await signedIn();
    const changes = [
      setRate("debt-001", "6.75"),
      addFixedCost(m(123_456), "new-cost-1"),
      setRate("debt-001", "5.25"),
    ];
    seed(h, { changes });
    const text = readableText(await page(h, at(SCN), s));
    const [first, last] = [text.indexOf(`6,75${NBSP}%`), text.indexOf(`5,25${NBSP}%`)];
    expect(first).toBeGreaterThanOrEqual(0);
    expect(last).toBeGreaterThan(first);
    expect(text.slice(first, last)).toContain(kr(123_456));
    expect(text.slice(first, last)).toContain("new cost");
  });

  it("each change has a delete button; up is left out for the first and down for the last", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [...TWO_COSTS, LOAN] });
    const root = await page(h, at(SCN), s);
    for (const n of [0, 1, 2])
      expect(formsTo(root, at(SCN, `/changes/${String(n)}/delete`))).toHaveLength(1);
    expect(formsTo(root, at(SCN, "/changes/3/delete"))).toEqual([]);
    expect([0, 1, 2].map((n) => directions(root, n))).toEqual([["down"], ["down", "up"], ["up"]]);

    seed(h, { changes: [LOAN] });
    expect(directions(await page(h, at(SCN), s), 0)).toEqual([]);
  });

  it("links to the form of each of the 10 kinds and to the delete confirmation", async () => {
    const { h, s } = await signedIn();
    seed(h, { name: "Linked" });
    const hrefs = links(await page(h, at(SCN), s));
    const kinds = hrefs.filter((href) => href.startsWith(at(SCN, "/changes/new")));
    expect(kinds.sort()).toEqual(
      CHANGE_KINDS.map((kind) => at(SCN, `/changes/new?kind=${kind}`)).sort(),
    );
    expect(hrefs).toContain(at(SCN, "/delete"));
  });

  it("the edits form is filled with the current edits and shows each amount and past average", async () => {
    const { h, s } = await signedIn();
    const value = seed(h, {
      changes: [LOAN],
      edits: { savings: m(612_345), ...lockedFood(1_000_000) },
    });
    const root = await page(h, at(SCN), s);
    const form = formTo(root, at(SCN, "/edits"));
    expect(control(form, "savings").value).toBe(`6${NBSP}123,45`);
    expect(control(form, "category.cat-food").value).toBe(`10${NBSP}000,00`);
    expect(control(form, "category.cat-transport").value).toBe("");
    expect(control(form, "category.cat-other").value).toBe("");
    const shown = readableText(form.element);
    for (const c of unwrap(evaluated(h, value)).scenario.budget.categories) {
      expect(shown, c.id).toContain(c.label);
      expect(shown, c.id).toContain(wholeKr(c.amount));
      expect(shown, c.id).toContain(wholeKr(c.pastAverage ?? m(0)));
    }
  });

  it("the rename and duplicate forms post a name", async () => {
    const { h, s } = await signedIn();
    const { name } = seed(h, scenario({ name: "Current name" }));
    const root = await page(h, at(SCN), s);
    expect(control(formTo(root, at(SCN, "/rename")), "name").choices).toBeNull();
    expect(control(formTo(root, at(SCN, "/duplicate")), "name").choices).toBeNull();
    expect(readableText(root)).toContain(name);
  });
});
