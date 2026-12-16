// T031 planner-web: a broken baseline, planner errors, repairs and unreadable scenarios
// (src/planner-web/SPEC.md § Routes, § Pages; criteria W19, W27, W30 and W31).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  control,
  elements,
  formsTo,
  formTo,
  type HtmlElement,
  links,
  readableText,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineDocumentB,
  baselineFails,
  cellElements,
  CHANGE_KINDS,
  get,
  type Harness,
  type HarnessOver,
  header,
  lockedFood,
  page,
  post,
  postRoutes,
  scenario,
  SCN,
  SCN_2,
  seed,
  signedIn,
  syntheticContext,
  TWO_COSTS,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addFixedCost, errorOf, m, optionsB, unwrap } from "../../tests/helpers/planner.js";
import {
  type Change,
  evaluateScenario,
  type PlannerContext,
  type Scenario,
  serialiseScenario,
} from "../planner/index.js";
import { parseBaseline } from "./index.js";

const MISSING_DEBT: Change = { kind: "remove-debt", debtId: "debt-999" };
const changeLinks = (root: HtmlElement): string[] =>
  links(root).filter((href) => href.includes("/changes/new"));
/** A baseline B document with one value replaced. */
const broken = (path: string, value: Json): JsonObject =>
  setAt(baselineDocumentB() as JsonObject, path, value);
const lastEvent = (h: Harness) => h.logs.at(-1)?.event;

const READ_ERRORS = [
  ["missing", "Baseline file not found"],
  ["unreadable", "Baseline file could not be read"],
  ["invalid-json", "Baseline file is not valid JSON"],
] as const;

describe("W19 a baseline that cannot be used", () => {
  it.each(READ_ERRORS)(
    "%s: the list and show pages answer 200 with the message",
    async (kind, message) => {
      const { h, s } = await signedIn();
      seed(h, { name: "Still listed", changes: TWO_COSTS });
      baselineFails(h, kind);
      const list = await page(h, "/", s);
      expect(readableText(list)).toContain(message);
      expect(readableText(list)).toContain("Still listed");
      expect(readableText(list)).not.toContain("Baseline loaded");
      expect(formsTo(list, "/scenarios")).toHaveLength(1);
      expect(h.logs.at(-1)).toMatchObject({ route: "list", status: 200, event: "baseline-error" });

      const show = await page(h, at(SCN), s);
      expect(readableText(show)).toContain(message);
      expect(cellElements(show)).toEqual([]);
      expect(h.logs.at(-1)).toMatchObject({ route: "show", status: 200, event: "baseline-error" });
    },
  );

  it("parseBaseline issues are listed as <path>: <message> on both pages", async () => {
    const baseline = broken("version", 2);
    setAt(baseline, "debts[0].term.months", 0);
    const issues = errorOf(parseBaseline(baseline));
    expect(issues.map((i) => i.path).sort()).toEqual(["debts[0].term.months", "version"]);
    const { h, s } = await signedIn({ baseline });
    seed(h);
    for (const target of ["/", at(SCN)]) {
      const root = await page(h, target, s);
      for (const { path, message } of issues)
        expect(readableText(root)).toContain(`${path}: ${message}`);
      expect(cellElements(root)).toEqual([]);
      expect(lastEvent(h)).toBe("baseline-error");
    }
  });

  it("the show page still has the changes and the forms that work, but no change links and no edits form", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: TWO_COSTS });
    baselineFails(h, "missing");
    const root = await page(h, at(SCN), s);
    expect(readableText(root)).toContain("first cost");
    for (const rest of [
      "/rename",
      "/duplicate",
      "/changes/0/delete",
      "/changes/1/delete",
      "/changes/0/move",
      "/changes/1/move",
    ])
      expect(formsTo(root, at(SCN, rest)), rest).not.toEqual([]);
    expect(links(root)).toContain(at(SCN, "/delete"));
    expect(changeLinks(root)).toEqual([]);
    expect(formsTo(root, at(SCN, "/edits"))).toEqual([]);
  });

  it("the baseline is read again for each page, so a repaired file works at once", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const { answer } = h.baseline;
    baselineFails(h, "invalid-json");
    expect(cellElements(await page(h, at(SCN), s))).toEqual([]);
    h.baseline.answer = answer;
    expect(cellElements(await page(h, at(SCN), s))).not.toEqual([]);
    expect(lastEvent(h)).toBeNull();
  });
});

describe("W19 planner errors are shown with their kind and everything they carry", () => {
  const gross = (over: JsonObject): JsonObject =>
    broken("incomes[0]", { id: "inc-001", label: "job", gross_monthly_ore: 5_000_000, ...over });
  const tableCard = gross({ card: { method: "table", table_number: "7777" } });
  const percentCard = gross({ card: { method: "percent", percent: "30" } });
  const tooLow = broken("debts[0]", {
    id: "debt-001",
    label: "loan",
    balance_ore: 12_000_000,
    rate: "5",
    amortisation: "annuity",
    term: { kind: "payment", payment_ore: 100 },
    fee_per_payment_ore: 0,
  });
  const CASES: [string, HarnessOver, Partial<Scenario>][] = [
    ["unknown-reference", {}, { changes: [...TWO_COSTS, MISSING_DEBT] }],
    ["duplicate-id", { baseline: broken("categories[1].id", "cat-food") }, {}],
    ["invalid-plan", { baseline: broken("categories[1].past_monthly_ore", []) }, {}],
    [
      "no-withholding-rules",
      { baseline: percentCard, context: { ...syntheticContext(), withholdingRules: null } },
      {},
    ],
    ["withholding", { baseline: tableCard }, {}],
    ["loan", { baseline: tooLow }, {}],
    ["invalid-edit", {}, { edits: { categories: { "cat-gone": m(1) } } }],
    ["invalid-options", { options: optionsB({ pastMonths: 0 }) }, {}],
  ];
  /** Every string and number in an error, nested ones included. */
  const leaves = (value: unknown): string[] =>
    typeof value === "object" && value !== null
      ? Object.values(value).flatMap(leaves)
      : [String(value)];

  it.each(CASES)("%s", async (kind, over, changes) => {
    const { h, s } = await signedIn(over);
    const value = seed(h, changes);
    const plan = unwrap(parseBaseline(over.baseline ?? baselineDocumentB()));
    const error = errorOf(evaluateScenario(h.context, plan, value, h.options));
    expect(error.kind, "test setup").toBe(kind);
    const root = await page(h, at(SCN), s);
    for (const leaf of leaves(error)) expect(readableText(root)).toContain(leaf);
    expect(cellElements(root)).toEqual([]);
    expect(h.logs.at(-1)).toEqual({ method: "GET", route: "show", status: 200, event: null });
  });

  it("the edits form is there without amounts and averages; change links are left out when applyChanges fails", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [MISSING_DEBT], edits: lockedFood(1_000_000) });
    const root = await page(h, at(SCN), s);
    const form = formTo(root, at(SCN, "/edits"));
    expect(control(form, "category.cat-food").value).not.toBe("");
    expect(readableText(form.element)).not.toMatch(/\d,\d{2}/);
    expect(changeLinks(root)).toEqual([]);
    expect(formsTo(root, at(SCN, "/changes/0/delete"))).toHaveLength(1);
  });

  it("change links stay when only the evaluation fails", async () => {
    const context = { ...syntheticContext(), withholdingRules: null };
    const { h, s } = await signedIn({ baseline: percentCard, context });
    seed(h);
    expect(changeLinks(await page(h, at(SCN), s))).toHaveLength(CHANGE_KINDS.length);
  });
});

describe("W27 repairs work with a broken baseline and with a planner error in the changes", () => {
  const REPAIRS = ["create", "rename", "duplicate", "delete", "change-delete", "change-move"];
  const changes = [MISSING_DEBT, ...TWO_COSTS];
  const repairs = postRoutes(SCN).filter(([route]) => REPAIRS.includes(route));
  const STATES: [string, (h: Harness) => void][] = [
    ...READ_ERRORS.map(([kind]): [string, (h: Harness) => void] => [
      `baseline ${kind}`,
      (h) => {
        baselineFails(h, kind);
      },
    ]),
    [
      "baseline not valid",
      (h) => {
        h.baseline.answer = { ok: true, value: { version: 2 } };
      },
    ],
    [
      "planner error only",
      () => {
        // The first change names a debt that is not there.
      },
    ],
  ];

  it.each(STATES)(
    "%s: create, rename, duplicate, delete, change-delete and change-move succeed without reading the baseline",
    async (_name, breakIt) => {
      expect(repairs).toHaveLength(REPAIRS.length);
      for (const [route, target, fields] of repairs) {
        const { h, s } = await signedIn();
        seed(h, { changes });
        breakIt(h);
        const { reads } = h.baseline;
        expect((await post(h, target, fields, s)).status, route).toBe(303);
        expect(h.repo.writes, route).toHaveLength(1);
        expect(h.baseline.reads, route).toBe(reads);
        expect(lastEvent(h), route).toBeNull();
      }
    },
  );

  it.each(STATES)(
    "%s: change-add gives 422 and change-form 200 without a form",
    async (name, breakIt) => {
      const { h, s } = await signedIn();
      seed(h, { changes });
      breakIt(h);
      const event = name === "planner error only" ? null : "baseline-error";
      const fields = { kind: "remove-debt", target: "debt-001", revision: "1" };
      expect((await post(h, at(SCN, "/changes"), fields, s)).status).toBe(422);
      expect(lastEvent(h)).toBe(event);
      expect(h.repo.writes).toEqual([]);
      for (const kind of CHANGE_KINDS) {
        const root = await page(h, at(SCN, `/changes/new?kind=${kind}`), s);
        expect(formsTo(root, at(SCN, "/changes")), kind).toEqual([]);
        expect(lastEvent(h)).toBe(event);
        if (event === null) expect(readableText(root)).toContain("unknown-reference");
      }
    },
  );

  it("edits gives 422 with the baseline missing, and succeeds with only the planner error", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes });
    const { answer } = h.baseline;
    for (const [kind, message] of READ_ERRORS) {
      baselineFails(h, kind);
      const refused = await post(h, at(SCN, "/edits"), { savings: "1", revision: "1" }, s);
      expect(refused.status).toBe(422);
      expect(refused.body).toContain(message);
      expect(lastEvent(h)).toBe("baseline-error");
    }
    expect(h.repo.writes).toEqual([]);
    h.baseline.answer = answer;
    const saved = await post(h, at(SCN, "/edits"), { savings: "1", revision: "1" }, s);
    expect(saved.status).toBe(303);
    expect(h.repo.stored(SCN).document).toMatchObject({ edits: { savings_ore: 100 } });
  });
});

describe("W30 amounts too large, and other exceptions", () => {
  const HUGE = [addFixedCost(m(MAX), "new-cost-1"), addFixedCost(m(MAX), "new-cost-2")];

  it("a RangeError from the planner is shown as a planner error, with the buttons to delete the changes", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: HUGE });
    const root = await page(h, at(SCN), s);
    expect(readableText(root)).toContain("Amounts are too large to calculate");
    expect(cellElements(root)).toEqual([]);
    expect(h.logs.at(-1)).toEqual({ method: "GET", route: "show", status: 200, event: null });
    for (const n of ["0", "1"])
      expect(formsTo(root, at(SCN, `/changes/${n}/delete`))).toHaveLength(1);
    // One such cost plus the baseline's own fixed costs is still too large, so both have to go.
    for (const revision of ["1", "2"]) {
      const removed = await post(h, at(SCN, "/changes/0/delete"), { revision }, s);
      expect(removed.status).toBe(303);
    }
    expect(cellElements(await page(h, at(SCN), s))).not.toEqual([]);
  });

  const expectInternalError = async (h: Harness, target: string, s: Parameters<typeof get>[2]) => {
    const response = await get(h, target, s);
    expect(response.status).toBe(500);
    expect(response.body).not.toMatch(/synthetic exception|RangeError|TypeError|\bat .*:\d+:\d+/);
    expect(h.logs.at(-1)).toMatchObject({ status: 500, event: "internal-error" });
  };

  it("any other exception from the planner gives 500 and internal-error", async () => {
    const state = { armed: false };
    const { data, withholdingRules } = syntheticContext();
    const context: PlannerContext = {
      withholdingRules,
      get data() {
        if (state.armed) throw new TypeError("synthetic exception");
        return data;
      },
    };
    const { h, s } = await signedIn({ context });
    seed(h);
    state.armed = true;
    await expectInternalError(h, at(SCN), s);
  });

  it("a RangeError or another exception from a port gives 500, and the server goes on", async () => {
    for (const error of [new RangeError("synthetic exception"), new Error("synthetic exception")]) {
      const { h, s } = await signedIn();
      seed(h);
      h.repo.failures.get = error;
      h.repo.failures.list = error;
      await expectInternalError(h, at(SCN), s);
      await expectInternalError(h, "/", s);
      delete h.repo.failures.get;
      delete h.repo.failures.list;
      const { answer } = h.baseline;
      h.baseline.answer = error;
      await expectInternalError(h, at(SCN), s);
      h.baseline.answer = answer;
      expect((await get(h, at(SCN), s)).status).toBe(200);
    }
  });
});

describe("W31 unreadable scenarios", () => {
  const otherId = serialiseScenario(scenario({ id: SCN_2, name: "Other id", changes: TWO_COSTS }));
  const DOCUMENTS: [string, unknown][] = [
    ["a rejected document", { version: 1, id: SCN, name: "", changes: [], edits: {} }],
    ["a document that is not an object", null],
    ["a document with another id", otherId],
  ];

  it.each(DOCUMENTS)(
    "%s is listed as unreadable with its id and a delete link",
    async (_name, document) => {
      const { h, s } = await signedIn();
      h.repo.seed(SCN, document);
      const root = await page(h, "/", s);
      expect(readableText(root)).toContain("Unreadable scenario");
      expect(readableText(root)).toContain(SCN);
      expect(readableText(root)).not.toContain("Other id");
      expect(links(root)).toContain(at(SCN, "/delete"));
      expect(lastEvent(h)).toBeNull();
    },
  );

  it.each(DOCUMENTS)(
    "%s: show and change-form answer 200 with the text and a delete link",
    async (_name, document) => {
      const { h, s } = await signedIn();
      h.repo.seed(SCN, document);
      for (const target of [at(SCN), at(SCN, "/changes/new?kind=add-loan")]) {
        const root = await page(h, target, s);
        expect(readableText(root)).toContain("Unreadable scenario");
        expect(links(root)).toContain(at(SCN, "/delete"));
        expect(cellElements(root)).toEqual([]);
        const actions = elements(root, "form").map((f) => f.attrs.get("action"));
        expect(actions).toEqual(["/logout"]);
      }
    },
  );

  it.each(DOCUMENTS)("%s can be deleted through its confirmation page", async (_name, document) => {
    const { h, s } = await signedIn();
    h.repo.seed(SCN, document, 3);
    const form = formTo(await page(h, at(SCN, "/delete"), s), at(SCN, "/delete"));
    const { value: revision } = control(form, "revision");
    expect(revision).toBe("3");
    const response = await post(h, at(SCN, "/delete"), { revision }, s);
    expect(response.status).toBe(303);
    expect(header(response, "location")).toBe("/");
    expect(h.repo.all()).toEqual([]);
  });

  it.each(DOCUMENTS)(
    "%s: every other write gives 422 and writes nothing",
    async (_name, document) => {
      const { h, s } = await signedIn();
      h.repo.seed(SCN, document);
      for (const [route, target, fields] of postRoutes(SCN)) {
        if (route === "create" || route === "delete") continue;
        expect((await post(h, target, fields, s)).status, route).toBe(422);
      }
      expect(h.repo.writes).toEqual([]);
    },
  );
});
