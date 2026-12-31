// T174 planner-web: the compare page and the other routes with a baseline from stored data (src/planner-web/SPEC.md
// § Baseline from stored data, What the pages show, Saved scenarios and live updates; criteria W136, W137 and W138).
// View V is in tests/helpers/planner-web-stored.ts. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  control,
  elements,
  formTo,
  type HtmlElement,
  parsePage,
  readableText,
  textContent,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { unwrap } from "../../tests/helpers/planner.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  cells,
  evaluated,
  expectedCells,
  expectSafePage,
  expectSameAsPage,
  type Fields,
  type Harness,
  page,
  post,
  SCN,
  seed,
  type Session,
  signedIn,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { DISCLAIMER, type ResultResponse } from "../../tests/helpers/planner-web-client.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { baselineDocument, headings, only } from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { live, preview } from "../../tests/helpers/planner-web-live.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type FakeStored,
  fakeStored,
  routesNamed,
  sourceBlock,
  viewNotImported,
  viewV,
  visit,
  withAttribute,
  withItem,
} from "../../tests/helpers/planner-web-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, manualCost, pct } from "../../tests/helpers/stored-baseline.js";
import type { Change } from "../planner/index.js";
import type { BaselineMonths, BaselineRest, StoredBaselineView } from "./types.js";

const FIRST = "The baseline is built from stored data and the baseline file.";
const LOOK = `${FIRST} Some of it is old, missing or in doubt. See "Where the baseline comes from" below.`;
const HEADING = "Where the baseline comes from";

type World = { readonly h: Harness; readonly s: Session; readonly stored: FakeStored };

/** A stored scenario on a baseline from stored data; the baseline file is baseline B, whose ids are not in view V. */
async function world(
  view: StoredBaselineView = viewV(),
  over: Parameters<typeof seed>[1] = {},
): Promise<World> {
  const stored = fakeStored(view);
  const { h, s } = await signedIn({ stored: stored.source });
  seed(h, over);
  return { h, s, stored };
}
const compare = ({ h, s }: World): Promise<HtmlElement> => page(h, at(SCN), s);

const noteOf = (root: HtmlElement): HtmlElement =>
  only(withAttribute(root, "data-baseline-note"), "note");

const loanDay = (balanceDay: string): StoredBaselineView =>
  withItem(viewV(), "debts.loan-001", {
    origin: { kind: "loan", balanceDay, rate: { source: "config", annualRate: pct("6") } },
  });
const withMonths = (months: BaselineMonths): StoredBaselineView => ({ ...viewV(), months });
const withRest = (over: Partial<BaselineRest>): StoredBaselineView => {
  const view = viewV();
  if (view.rest === null) throw new Error("test setup: view V has no rest");
  return { ...view, rest: { ...view.rest, ...over } };
};

const SET_LOAN_RATE: Change = { kind: "set-rate", debtId: "loan-001", annualRate: pct("5.25") };

describe("W136 the note and the sources on the compare page", () => {
  /** The note right after the disclaimer, and one closed `details` with the block, before "Rename". */
  function expectNoteAndSources(root: HtmlElement): void {
    const note = noteOf(root);
    expect(note.tag).toBe("p");
    expect(note.attrs.get("class")).toBe("note");
    const around = (note.parent?.children ?? []).filter((c) => typeof c !== "string");
    const before = around[around.indexOf(note) - 1];
    expect(before === undefined ? null : textContent(before)).toBe(DISCLAIMER);

    const { element } = sourceBlock(root);
    const details = element.parent;
    if (details?.tag !== "details") throw new Error("the source block is not in a details");
    expect(details.attrs.has("open")).toBe(false);
    expect(elements(details, "summary").map(textContent)).toEqual(["Sources of the baseline"]);
    const all = elements(root);
    const place = (text: string): number =>
      all.indexOf(
        only(
          headings(root).filter((e) => textContent(e) === text),
          text,
        ),
      );
    expect(place(HEADING)).toBeLessThan(all.indexOf(details));
    expect(all.indexOf(details)).toBeLessThan(place("Rename"));
    // Nothing else stands between its heading and "Rename".
    const names = headings(root)
      .filter((e) => !elements(details).includes(e))
      .map(textContent);
    expect(names[names.indexOf(HEADING) + 1]).toBe("Rename");
  }

  it("with an evaluation, between Interest deduction and Rename (example S1)", async () => {
    const root = await compare(await world());
    expectNoteAndSources(root);
    expect(textContent(noteOf(root))).toBe(FIRST);
    expect(cells(root)).not.toEqual({});
    const names = headings(root).map(textContent);
    expect(names.indexOf("Interest deduction")).toBeGreaterThanOrEqual(0);
    expect(names.indexOf("Interest deduction")).toBeLessThan(names.indexOf(HEADING));
  });

  it("the block is the one of the list page", async () => {
    const w = await world(viewV({ loanAbsent: "no-balance" }));
    const onList = { ...sourceBlock(await page(w.h, "/", w.s)), element: null };
    const onCompare = { ...sourceBlock(await compare(w)), element: null };
    expect(onCompare).toEqual(onList);
  });

  it("with a planner error", async () => {
    const changes: readonly Change[] = [{ kind: "remove-debt", debtId: "debt-999" }];
    const root = await compare(await world(viewV(), { changes }));
    expect(readableText(root)).toContain("unknown-reference");
    expectNoteAndSources(root);
  });

  it.each([
    ["edits", "/edits", { savings: "-1", revision: "1" }],
    ["rename", "/rename", { name: "", revision: "1" }],
  ] as const)("after a refused write (422), %s", async (_name, rest, fields) => {
    const { h, s } = await world();
    const response = await post(h, at(SCN, rest), fields, s);
    expect(response.status).toBe(422);
    expectNoteAndSources(parsePage(response.body));
  });

  it("neither with a baseline error nor for an unreadable scenario, and no other page has them", async () => {
    const w = await world();
    const none = async (what: string, target: string): Promise<void> => {
      const root = await page(w.h, target, w.s);
      for (const name of ["data-baseline-note", "data-baseline-sources"])
        expect(withAttribute(root, name), `${what}: ${name}`).toEqual([]);
      expect(textContent(root), what).not.toContain(HEADING);
    };
    expectNoteAndSources(await compare(w));
    await none("delete-confirm", at(SCN, "/delete"));
    await none("change-form", at(SCN, "/changes/new?kind=add-loan"));
    w.stored.answer = { kind: "amount-out-of-range" };
    await none("baseline error", at(SCN));
    w.stored.answer = viewV();
    w.h.repo.seed(SCN, { version: "synthetic, not readable" });
    await none("unreadable scenario", at(SCN));
  });

  it.each<[string, StoredBaselineView]>([
    ["a balance is old", loanDay("2026-03-25")],
    [
      "the newest month is old",
      withMonths({ kind: "counted", months: ["2025-12", "2026-01", "2026-02"], wanted: 3 }),
    ],
    [
      "there are fewer months than wanted",
      withMonths({ kind: "counted", months: ["2026-02", "2026-03", "2026-04"], wanted: 4 }),
    ],
    ...(["no-account", "not-imported", "no-whole-month"] as const).map(
      (reason): [string, StoredBaselineView] => [
        `there are no months, ${reason}`,
        { ...viewNotImported(), months: { kind: "none", reason }, absent: [] },
      ],
    ),
    ...(["no-balance", "no-rate", "term-ended", "no-schedule"] as const).map(
      (reason): [string, StoredBaselineView] => [
        `a loan is absent, ${reason}`,
        { ...viewV(), absent: [{ list: "debts", id: "loan-002", label: "second loan", reason }] },
      ],
    ),
    ...(["no-months", "only-special-months"] as const).map(
      (reason): [string, StoredBaselineView] => [
        `a rule is absent, ${reason}`,
        { ...viewV(), absent: [{ list: "incomes", id: "inc-2", label: "second pay", reason }] },
      ],
    ),
    ...(["unclear-loan", "loan-without-debt", "ambiguous-transfer"] as const).map(
      (reason): [string, StoredBaselineView] => [
        `something is in doubt, ${reason}`,
        withRest({ doubtful: [{ reason, records: 1, amount: m(-10_000) }] }),
      ],
    ),
    ["example S2", viewV({ loanAbsent: "no-balance" })],
    ["example S6", viewNotImported()],
  ])("the second sentence is there when %s", async (_case, view) => {
    expect(textContent(noteOf(await compare(await world(view))))).toBe(LOOK);
  });

  it.each<[string, StoredBaselineView]>([
    ["a balance is from the first day that is not old", loanDay("2026-03-26")],
    [
      "the newest month is the month of that day",
      withMonths({ kind: "counted", months: ["2026-01", "2026-02", "2026-03"], wanted: 3 }),
    ],
    ["a loan is only paid off", viewV({ loanAbsent: "paid-off" })],
    ["past spending uses fewer months", { ...viewV(), historyMonths: 2 }],
    ["an item has a note", withItem(viewV(), "categories.cat-food", { notes: ["fits-several"] })],
    [
      "a transfer also fits a rule",
      withRest({ transfers: { records: 2, amount: m(-200_000), fitsRule: 1 } }),
    ],
  ])("the second sentence is not there when %s", async (_case, start) => {
    // The payments on a loan that is paid off are in doubt in E3; here the loan is tried alone.
    const view = start.rest === null ? start : { ...start, rest: { ...start.rest, doubtful: [] } };
    expect(textContent(noteOf(await compare(await world(view))))).toBe(FIRST);
  });
});

describe("W137 every route uses the plan of the view, not that of the file", () => {
  it("the compare page and the evaluation have the values of the view's plan", async () => {
    const w = await world(viewV(), { changes: [SET_LOAN_RATE] });
    const root = await compare(w);
    const scenario = { id: SCN, name: "Example", changes: [SET_LOAN_RATE], edits: {} };
    const expected = expectedCells(unwrap(evaluated(w.h, scenario, viewV().plan)));
    expect(cells(root)).toEqual(expected);
    const [route] = routesNamed("evaluation");
    if (route === undefined) throw new Error("test setup: no route");
    const body = JSON.parse((await visit(w.h, w.s, route)).body) as ResultResponse;
    expectSameAsPage(body, root);
  });

  it("the change forms offer the items of the view", async () => {
    const w = await world();
    for (const [kind, target] of [
      ["set-rate", ["loan-001"]],
      ["remove-debt", ["loan-001"]],
      ["remove-income", ["inc-pay"]],
      ["set-fixed-cost", ["fc-club", "fc-rent"]],
      ["remove-fixed-cost", ["fc-club", "fc-rent"]],
      ["remove-borrower", ["b1"]],
    ] as const) {
      const root = await page(w.h, at(SCN, `/changes/new?kind=${kind}`), w.s);
      const { choices } = control(formTo(root, at(SCN, "/changes")), "target");
      const offered = choices?.filter((c) => c !== "");
      expect(offered, kind).toEqual(target);
    }
  });

  it("change-add accepts an item of the view, refuses one that only the file has, and gives an id that is free in the view", async () => {
    const view = viewV({ manual: { fixedCosts: [manualCost("new-cost-1", 10_000)] } });
    const { h, s } = await world(view);
    const add = async (fields: Fields): Promise<number> =>
      (await post(h, at(SCN, "/changes"), fields, s)).status;
    expect(await add({ kind: "remove-debt", target: "debt-001", revision: "1" })).toBe(422);
    expect(h.repo.writes).toEqual([]);
    expect(await add({ kind: "remove-debt", target: "loan-001", revision: "1" })).toBe(303);
    const cost = { kind: "add-fixed-cost", label: "new cost", monthly: "300", revision: "2" };
    expect(await add(cost)).toBe(303);
    const { changes } = h.repo.stored(SCN).document as { changes: Record<string, unknown>[] };
    expect(changes.map((c) => c.debt_id ?? c.id)).toEqual(["loan-001", "new-cost-2"]);
  });

  it("edits and their preview read the categories of the view", async () => {
    const w = await world();
    const fields = { savings: "", "category.cat-food": "4 000", revision: "1" };
    const { status, body } = await preview(w.h, w.s, fields);
    expect(status).toBe(200);
    if (body.kind !== "result") throw new Error(`expected a result, got ${body.kind}`);
    expect((await post(w.h, at(SCN, "/edits"), fields, w.s)).status).toBe(303);
    const { edits } = w.h.repo.stored(SCN).document as { edits: { categories: unknown } };
    expect(edits.categories).toEqual({ "cat-food": 400_000 });
    expectSameAsPage(body, await compare(w));
  });

  it("the preview of a change works on the items of the view", async () => {
    const w = await world();
    const send = async (target: string) => {
      const fields = { kind: "remove-debt", target, revision: "1" };
      const token = { "x-csrf-token": w.s.csrf };
      const response = await post(w.h, at(SCN, "/preview/changes"), fields, w.s, token);
      return { status: response.status, body: JSON.parse(response.body) as { kind: string } };
    };
    expect(await send("debt-001")).toMatchObject({ status: 422, body: { kind: "field-errors" } });
    expect(await send("loan-001")).toMatchObject({ status: 200, body: { kind: "result" } });
  });

  it("every label and id in the block is escaped", async () => {
    const evil = (tag: string): string => `<b ${tag}="x">&amp;'${tag}'</b>`;
    const base = viewV({ manual: { fixedCosts: [manualCost("fc-club", 20_000)] } });
    const [club, ...costs] = base.plan.fixedCosts;
    const [b1] = base.plan.borrowers;
    if (club === undefined || b1 === undefined) throw new Error("test setup: view V has no items");
    const view: StoredBaselineView = {
      ...base,
      plan: {
        ...base.plan,
        fixedCosts: [{ ...club, id: evil("cost-id"), label: evil("cost") }, ...costs],
        borrowers: [{ ...b1, id: evil("borrower") }],
      },
      items: withItem(base, "debts.loan-001", {
        origin: {
          kind: "loan",
          balanceDay: "2026-04-30",
          rate: { source: "fact", annualRate: pct("5"), factId: evil("fact"), label: "U" },
        },
      }).items.map((item) =>
        item.id === "fc-club"
          ? { ...item, id: evil("cost-id") }
          : item.list === "borrowers"
            ? { ...item, id: evil("borrower") }
            : item,
      ),
      absent: [{ list: "debts", id: "loan-002", label: evil("absent"), reason: "no-balance" }],
    };
    const w = await world(view);
    for (const target of ["/", at(SCN)]) {
      const { body } = await w.h.web.handle({
        method: "GET",
        target,
        headers: { host: "127.0.0.1:8790", cookie: w.s.cookie },
        body: new Uint8Array(),
      });
      expectSafePage(body, target);
      for (const tag of ["cost-id", "cost", "borrower", "fact", "absent"])
        expect(body, `${target}: ${tag}`).not.toContain(`<b ${tag}`);
      const block = sourceBlock(parsePage(body));
      const text = block.rows.flat().join("\n");
      expect(text).toContain(`fixedCosts.${evil("cost-id")}`);
      expect(text).toContain(`Fixed cost: ${evil("cost")}`);
      expect(text).toContain(`Borrower: ${evil("borrower")}`);
      expect(text).toContain(`from ${evil("fact")} [U]`);
      expect(block.lines[0]).toBe(`${evil("absent")}: no loan balance is entered`);
    }
  });

  it("the data-value, data-summary and data-live elements are those of a page with the same plan from a file", async () => {
    const own = await world();
    const file = await signedIn({ baseline: baselineDocument(viewV().plan) });
    seed(file.h);
    const marked = (root: HtmlElement): string[] =>
      ["data-value", "data-summary", "data-live"].flatMap((name) =>
        withAttribute(root, name).map(
          (e) => `${name} ${e.attrs.get(name) ?? ""} ${textContent(e)}`,
        ),
      );
    const root = await compare(own);
    const expected = marked(await page(file.h, at(SCN), file.s));
    expect(expected.length).toBeGreaterThan(0);
    expect(marked(root)).toEqual(expected);
    expect(marked(sourceBlock(root).element)).toEqual([]);
    expect(marked(noteOf(root))).toEqual([]);
  });
});

describe("W138 a saved scenario when the stored data changes", () => {
  const revision = "1";

  it("a changed item that is gone gives unknown-reference with the source block, and the scenario works again when the item is back", async () => {
    const w = await world(viewV(), { changes: [SET_LOAN_RATE] });
    const before = [w.h.repo.stored(SCN), cells(await compare(w))];
    w.stored.answer = viewV({ loanAbsent: "no-balance" });
    const root = await compare(w);
    expect(readableText(root)).toContain("unknown-reference");
    expect(cells(root)).toEqual({});
    expect(sourceBlock(root).lines[0]).toBe("example loan: no loan balance is entered");
    w.stored.answer = viewV();
    expect([w.h.repo.stored(SCN), cells(await compare(w))]).toEqual(before);
    expect(w.h.repo.writes).toEqual([]);
  });

  it("removing the change repairs it", async () => {
    const w = await world(viewV({ loanAbsent: "no-balance" }), { changes: [SET_LOAN_RATE] });
    expect(readableText(await compare(w))).toContain("unknown-reference");
    expect((await post(w.h, at(SCN, "/changes/0/delete"), { revision }, w.s)).status).toBe(303);
    const root = await compare(w);
    expect(readableText(root)).not.toContain("unknown-reference");
    expect(cells(root)).not.toEqual({});
  });

  it("a locked category that is gone gives invalid-edit with the source block, and saving the edits repairs it", async () => {
    const edits = { categories: { "cat-food": m(400_000) } };
    const w = await world(viewV(), { edits });
    expect(cells(await compare(w))).not.toEqual({});
    const before = w.h.repo.stored(SCN);
    w.stored.answer = viewNotImported();
    const root = await compare(w);
    expect(readableText(root)).toContain("invalid-edit");
    expect(cells(root)).toEqual({});
    expect(sourceBlock(root).lines).toContain("food: no months to use");
    expect(w.h.repo.stored(SCN)).toEqual(before);

    expect((await post(w.h, at(SCN, "/edits"), { savings: "", revision }, w.s)).status).toBe(303);
    expect(JSON.stringify(w.h.repo.stored(SCN).document)).not.toContain("cat-food");
    const repaired = await compare(w);
    expect(readableText(repaired)).not.toContain("invalid-edit");
    expect(cells(repaired)).not.toEqual({});
  });

  it("a changed amount is used at once, without a message", async () => {
    const w = await world(viewV(), { changes: [SET_LOAN_RATE] });
    const old = cells(await compare(w));
    const view = viewV({ manual: { fixedCosts: [manualCost("fc-club", 90_000)] } });
    w.stored.answer = view;
    const scenario = { id: SCN, name: "Example", changes: [SET_LOAN_RATE], edits: {} };
    const now = cells(await compare(w));
    expect(now).toEqual(expectedCells(unwrap(evaluated(w.h, scenario, view.plan))));
    expect(now["baseline.fixedCostsTotal"]).not.toBe(old["baseline.fixedCostsTotal"]);
  });

  it("live.baseline differs from the page's data-baseline after a change of the plan, not of only the origins", async () => {
    const w = await world();
    const [form, ...more] = withAttribute(await compare(w), "data-baseline");
    if (form === undefined || more.length > 0) throw new Error("expected one data-baseline");
    const onPage = form.attrs.get("data-baseline");
    const liveBaseline = async (view: StoredBaselineView): Promise<string> => {
      w.stored.answer = view;
      return (await live(w.h, w.s, { savings: "6 000", revision })).baseline;
    };
    expect(await liveBaseline(viewV())).toBe(onPage);
    expect(await liveBaseline(loanDay("2026-03-25"))).toBe(onPage);
    const other = viewV({ manual: { fixedCosts: [manualCost("fc-club", 90_000)] } });
    expect(await liveBaseline(other)).not.toBe(onPage);
  });
});
