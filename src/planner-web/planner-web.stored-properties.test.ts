// T174 planner-web: the invariants marked T132 that need no store (src/planner-web/SPEC.md § Invariants), and what W139
// says about types, imports and the log. The invariant on writes to the store is in the startup tests. Synthetic values.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { importSpecifiers, moduleSources } from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type HtmlElement, parsePage, textContent } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { caseArb, pct, unwrap } from "../../tests/helpers/planner.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineDocumentB,
  get,
  type HarnessOver,
  kr,
  page,
  SCN,
  seed,
  signedIn,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { baselineDocument } from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BASELINE_ROUTES,
  type FakeStored,
  fakeStored,
  PROBLEM_LINES,
  sourceBlock,
  viewOf,
  viewOfPlan,
  viewV,
  visit,
  withAttribute,
  withItem,
} from "../../tests/helpers/planner-web-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { build } from "../../tests/helpers/stored-baseline.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { worldArb } from "../../tests/helpers/stored-baseline-worlds.js";
import type { Change } from "../planner/index.js";
import type * as plannerBaseline from "../planner-baseline/index.js";
import { parseBaseline } from "./index.js";
import type * as own from "./types.js";

const PROPERTY_TIMEOUT_MS = 30_000;
const GONE: Change = { kind: "remove-debt", debtId: "debt-that-is-gone" };
const LISTS = ["incomes", "debts", "fixedCosts", "categories", "borrowers"] as const;

describe("(T132) invariants of the page", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("the source block has one row per item of the plan, in its order, and one line per absent item", async () => {
    const stored = fakeStored();
    const { h, s } = await signedIn({ stored: stored.source });
    const seen = { manual: 0, records: 0, loan: 0, absent: 0, none: 0 };
    await fc.assert(
      fc.asyncProperty(worldArb(), async (input) => {
        const view = viewOf(build(input), input.config);
        stored.answer = view;
        const block = sourceBlock(await page(h, "/", s));
        expect(block.rows.map(([key]) => key)).toEqual(
          LISTS.flatMap((list) => view.plan[list].map(({ id }) => `${list}.${id}`)),
        );
        for (const [i, [key, name, , source = "", days = ""]] of block.rows.entries()) {
          const kind = view.items[i]?.origin.kind;
          if (kind === undefined) throw new Error("a row without an item");
          seen[kind] += 1;
          const labels = LISTS.flatMap((list) =>
            view.plan[list].map((item) => ("label" in item ? item.label : item.id)),
          );
          expect(name?.replace(/^[A-Z][a-z ]+: /, ""), key).toBe(labels[i]);
          if (kind === "manual") expect([source, days], key).toEqual(["Entered by hand", "no day"]);
          if (kind === "records") {
            expect(source, key).toMatch(/^Stored records, (?:average|newest month|each month)$/);
            expect(days, key).toMatch(/^\d{4}-\d{2}(?:, \d{4}-\d{2})*$/);
          }
          if (kind === "loan") {
            expect(source, key).toMatch(/^Entered loan balance, rate /);
            expect(days, key).toMatch(/^\d{4}-\d{2}-\d{2}(?:, older than 45 days)?$/);
          }
        }
        const { rest } = view;
        const restLines = rest === null ? 0 : 3 + rest.doubtful.length;
        expect(block.lines).toHaveLength(view.absent.length + restLines);
        for (const [i, { label }] of view.absent.entries())
          expect(block.lines[i]?.startsWith(`${label}: `), label).toBe(true);
        seen.absent += view.absent.length;
        if (view.months.kind === "none") seen.none += 1;
      }),
      { numRuns: 150, seed: 174 },
    );
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
  });

  it("the money values, checks and fingerprint are the same from the file alone and from stored", async () => {
    const seen = { result: 0, "planner-error": 0 };
    // The generated scenarios are valid. One in five also names an item that no plan has, a planner error.
    const goneArb = fc.oneof(
      { weight: 4, arbitrary: fc.constant<readonly Change[]>([]) },
      { weight: 1, arbitrary: fc.constant<readonly Change[]>([GONE]) },
    );
    const shown = (root: HtmlElement): string[] =>
      ["data-value", "data-summary", "data-live", "data-bar", "data-baseline"].flatMap((name) =>
        withAttribute(root, name).map(
          (e) => `${name}=${e.attrs.get(name) ?? ""} ${textContent(e)}`,
        ),
      );
    await fc.assert(
      fc.asyncProperty(caseArb, goneArb, async ({ plan, changes: valid, edits, options }, gone) => {
        const changes = [...valid, ...gone];
        const answers = async (over: HarnessOver) => {
          const { h, s } = await signedIn({ options, ...over });
          seed(h, { changes, edits });
          const { body } = await get(h, at(SCN, "/evaluation"), s, { "x-csrf-token": s.csrf });
          return {
            page: shown(await page(h, at(SCN), s)),
            evaluation: JSON.parse(body) as { kind: "result" | "planner-error" },
          };
        };
        const file = await answers({ baseline: baselineDocument(plan) });
        // A file cannot hold every field of a plan. The file beside the stored data is another plan.
        const fromFile = unwrap(parseBaseline(baselineDocument(plan)));
        const both = await answers({ stored: fakeStored(viewOfPlan(fromFile)).source });
        expect(both).toEqual(file);
        seen[file.evaluation.kind] += 1;
      }),
      { numRuns: 100, seed: 174 },
    );
    expect(seen.result).toBeGreaterThan(20);
    expect(seen["planner-error"]).toBeGreaterThan(5);
  });

  it("a page shows a baseline only when the file and stored both succeed", async () => {
    const fileArb = fc.constantFrom(
      ...(["ok", "ok", "ok", "missing", "unreadable", "invalid-json", "invalid"] as const),
    );
    const storedArb = fc.oneof(
      fc.constant(viewV()),
      fc.constantFrom(...PROBLEM_LINES.map(([problem]) => problem)),
      fc.constant(new Error("synthetic exception text")),
    );
    const stored = fakeStored();
    const { h, s } = await signedIn({ stored: stored.source });
    seed(h);
    const seen = { both: 0, noFile: 0, noStored: 0, neither: 0 };
    await fc.assert(
      fc.asyncProperty(
        fileArb,
        storedArb,
        fc.constantFrom(...BASELINE_ROUTES.filter(([, method]) => method === "GET")),
        async (file, answer, route) => {
          if (file === "ok") h.baseline.answer = { ok: true, value: baselineDocumentB() };
          else if (file === "invalid") h.baseline.answer = { ok: true, value: { version: 2 } };
          else h.baseline.answer = { ok: false, error: { kind: file } };
          stored.answer = answer;
          const { body } = await visit(h, s, route);
          const good = !(answer instanceof Error) && !("kind" in answer);
          const event = h.logs.at(-1)?.event;
          if (file === "ok" && good) {
            seen.both += 1;
            expect(event).toBeNull();
            return;
          }
          seen[good ? "noFile" : file === "ok" ? "noStored" : "neither"] += 1;
          expect(event).toBe(
            file === "ok" && answer instanceof Error ? "internal-error" : "baseline-error",
          );
          if (route[0] === "evaluation") {
            const { kind } = JSON.parse(body) as { kind: string };
            expect(kind).toBe(event === "internal-error" ? "refused" : "baseline-error");
            return;
          }
          const root = parsePage(body);
          for (const name of ["data-value", "data-summary", "data-live", "data-baseline-sources"])
            expect(withAttribute(root, name), name).toEqual([]);
          expect(textContent(root)).not.toContain("Baseline loaded");
        },
      ),
      { numRuns: 200, seed: 174 },
    );
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(5);
  });
});

describe("W139 types, imports and the log", () => {
  it("the types declared again are mutually assignable with those of src/planner-baseline (checked by the type checker)", () => {
    type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
    type StoredProblem = plannerBaseline.BaselineDataError | plannerBaseline.BaselineBuildError;
    const same: [
      Same<own.Month, plannerBaseline.Month>,
      Same<own.BaselineList, plannerBaseline.BaselineList>,
      Same<own.NoDebtReason, plannerBaseline.NoDebtReason>,
      Same<own.RecordSum, plannerBaseline.RecordSum>,
      Same<own.RecordTotals, plannerBaseline.RecordTotals>,
      Same<own.BaselineMonths, plannerBaseline.BaselineMonths>,
      Same<own.BaselineNote, plannerBaseline.BaselineNote>,
      Same<own.BaselineItem, plannerBaseline.BaselineItem>,
      Same<own.AbsentItem, plannerBaseline.AbsentItem>,
      Same<own.BaselineRest, plannerBaseline.BaselineRest>,
      Same<own.StoredBaselineProblem, StoredProblem>,
    ] = [true, true, true, true, true, true, true, true, true, true, true];
    expect(same).not.toContain(false);
  });

  it("only run.ts imports src/planner-baseline, through its index file, and only run.ts imports day.ts", () => {
    const users = (wanted: RegExp): string[] =>
      moduleSources("planner-web").flatMap(({ file, text }) =>
        importSpecifiers(text)
          .filter((spec) => wanted.test(spec))
          .map((spec) => `${file} ${spec}`),
      );
    expect([...new Set(users(/planner-baseline/))]).toEqual([
      "src/planner-web/run.ts ../planner-baseline/index.js",
    ]);
    expect([...new Set(users(/(?:^|\/)day(?:\.[jt]s)?$/))]).toEqual([
      "src/planner-web/run.ts ./day.js",
    ]);
  });

  it("no label, id, day, amount or fact id of a view is in a log entry", async () => {
    const marker = "viewmarker";
    const base = viewV({ loanAbsent: "no-balance" });
    const withAbsent: own.StoredBaselineView = {
      ...base,
      plan: {
        ...base.plan,
        borrowers: base.plan.borrowers.map((b) => ({ ...b, id: `${marker}-id` })),
        fixedCosts: base.plan.fixedCosts.map((c) => ({ ...c, label: `${marker} label` })),
      },
      items: base.items.map((i) => (i.list === "borrowers" ? { ...i, id: `${marker}-id` } : i)),
      absent: base.absent.map((a) => ({ ...a, label: `${marker} absent` })),
    };
    const factId = `${marker}.rate`;
    const withFactRate = withItem(viewV(), "debts.loan-001", {
      origin: {
        kind: "loan",
        balanceDay: "2026-04-30",
        rate: { source: "fact", annualRate: pct("5.25"), factId, label: "U" },
      },
    });
    const stored = fakeStored();
    const { h, s } = await signedIn({ stored: stored.source });
    seed(h);
    // Each answer with what the list page must show of it: only then could the log repeat it.
    const answers: readonly (readonly [FakeStored["answer"], readonly string[]])[] = [
      [withAbsent, [`${marker} label`, `${marker} absent`, `borrowers.${marker}-id`]],
      [withFactRate, [factId, "debts.loan-001", "2026-04-30", kr(12_000_000)]],
      [{ kind: "stored-invalid", part: "records", id: `${marker}-id` }, [`${marker}-id`]],
      [new Error(`${marker} exception`), []],
    ];
    for (const [answer, shown] of answers) {
      stored.answer = answer;
      const { body } = await get(h, "/", s);
      for (const part of shown) expect(body, "the page shows it").toContain(part);
      for (const route of BASELINE_ROUTES) await visit(h, s, route);
    }
    expect(h.logs.length).toBeGreaterThan(answers.length * BASELINE_ROUTES.length);
    for (const entry of h.logs) {
      expect(Object.keys(entry).sort()).toEqual(["event", "method", "route", "status"]);
      // The last two parts are an amount in øre and one as the page writes it.
      expect(JSON.stringify(entry)).not.toMatch(
        /viewmarker|loan-001|inc-pay|cat-food|\d{4}-\d{2}|\d{4,}|\d\s\d{3}/,
      );
    }
  });
});
