// T046 planner-web: property tests for the three invariants marked (T046) in src/planner-web/SPEC.md §
// Invariants, and W95 and W96 over generated input. The seed is fixed, so that the checks on how often a
// case came up give the same answer in every run. Every value is invented. Each test makes many pages, so it
// has its own time limit: the default is too short when all test files run in parallel.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { settle } from "../../tests/helpers/fake-dom.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Fields, type Harness, SCN, seed, signedIn } from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { baselineDocument } from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  compareDom,
  comparePageText,
  handled,
  type Live,
  lineInputs,
  liveOfPage,
  liveParts,
  NOT_SAVED,
  preview,
  restOfPage,
  SAVED_AMOUNTS,
  savedPage,
  sentCall,
  startLive,
  stateOf,
  UPDATING,
  update,
  serve,
  type WireLive,
} from "../../tests/helpers/planner-web-live.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { caseArb, changeA } from "../../tests/helpers/planner.js";
import type { BudgetEdits } from "../planner/index.js";

/** Typed texts for a line: mostly empty or an amount, some with øre. */
const textArb = fc.oneof(
  fc.constant(""),
  fc
    .integer({ min: 0, max: 5_000_000 })
    .map((ore) => `${String(Math.trunc(ore / 100))},${String(ore % 100).padStart(2, "0")}`),
  fc.constantFrom("0", "4000", "12600"),
);

const editsStored = (h: Harness): BudgetEdits => {
  const { document } = h.repo.stored(SCN) as { document: { edits: BudgetEdits } };
  return { categories: {}, ...document.edits };
};

// Measured locally on 2026-12-21: slowest test 5.8 s in a full run; limit is at least 4 times that.
const LIVE_PROPERTY_TIMEOUT_MS = 30_000;

describe("(T046) after a live update the live parts equal those of the page after saving", {
  timeout: LIVE_PROPERTY_TIMEOUT_MS,
}, () => {
  it("for any baseline, scenario and typed edits that the planner evaluates", async () => {
    const seen = { saved: 0, unsaved: 0, rows: new Set<string>() };
    await fc.assert(
      fc.asyncProperty(
        caseArb,
        fc.array(textArb, { minLength: 12, maxLength: 12 }),
        fc.boolean(),
        async ({ plan, changes, edits, options }, texts, retype) => {
          const { h, s } = await signedIn({ options, baseline: baselineDocument(plan) });
          seed(h, { changes, edits });
          const html = await comparePageText(h, s);
          const before = await compareDom(h, s);
          const c = startLive(h, s, html);
          await serve(c, 0);
          expect(stateOf(c.doc).marks[0]).toBeNull();

          const names = lineInputs(c.doc).map((e) => e.getAttribute("name") ?? "");
          const typed: Fields = Object.fromEntries(
            names.map((name, i) => [name, retype ? c.input(name).value : (texts[i % 12] ?? "")]),
          );
          const fields = { ...typed, revision: "1" };
          const { body } = await preview(h, s, fields);
          if (body.kind !== "result") return;
          const { saved, ...shown } = (body as unknown as { live: WireLive }).live;
          const unchanged = names.every((name) => c.input(name).value === typed[name]);
          if (!unchanged) await update(c, typed);

          const storedBefore = editsStored(h);
          const after = await savedPage(h, s, fields);
          expect(shown).toEqual(liveOfPage(after));
          expect(liveParts(c.doc)).toEqual(liveParts(after));
          expect(restOfPage(after, "ignore"), "W96").toEqual(restOfPage(before, "ignore"));
          let same = true;
          try {
            expect(editsStored(h)).toEqual(storedBefore);
          } catch {
            same = false;
          }
          expect(saved, "W95").toBe(same);
          if (!unchanged) expect(stateOf(c.doc).marks[0]).toBe(saved ? null : NOT_SAVED);
          seen[saved ? "saved" : "unsaved"] += 1;
          for (const { heading } of shown.bars.slice(-1)) seen.rows.add(heading);
        },
      ),
      { numRuns: 120, seed: 46 },
    );
    expect(seen.saved).toBeGreaterThan(20);
    expect(seen.unsaved).toBeGreaterThan(20);
    expect([...seen.rows]).toEqual(expect.arrayContaining(["Shortfall", "Not allocated"]));
  }, 30_000);
});

type Action =
  | { readonly do: "type"; readonly name: string; readonly text: string }
  | { readonly do: "wait"; readonly ms: number }
  | { readonly do: "answer"; readonly which: number; readonly how: "handler" | "fail" | "no-json" };

const NAMES = ["savings", "category.cat-food", "category.cat-transport"] as const;
const TEXTS = ["", "10000", "30000", "x", "90071992547409,91"] as const;

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.record({
    do: fc.constant("type" as const),
    name: fc.constantFrom(...NAMES),
    text: fc.constantFrom(...TEXTS),
  }),
  fc.record({ do: fc.constant("wait" as const), ms: fc.constantFrom(100, 299, 300, 500) }),
  fc.record({
    do: fc.constant("answer" as const),
    which: fc.nat({ max: 5 }),
    how: fc.constantFrom(
      "handler" as const,
      "handler" as const,
      "fail" as const,
      "no-json" as const,
    ),
  }),
);

const keyOf = (c: Live): string => JSON.stringify(lineInputs(c.doc).map((e) => e.value));

describe("(T046) any sequence of changes, answers and failures, in any order", {
  timeout: LIVE_PROPERTY_TIMEOUT_MS,
}, () => {
  it("unsaved results always have a mark, the parts are never mixed, and the server's results come back", async () => {
    const seen = new Map<string | null, number>();
    /** The live parts of the page after saving, by the typed texts. */
    const pages = new Map<string, unknown>();
    const afterSaving = async (c: Live): Promise<unknown> => {
      const key = keyOf(c);
      if (!pages.has(key)) {
        const { h, s } = await signedIn();
        seed(h, { changes: [changeA({ id: "new-loan-1" })] });
        const fields: Record<string, string> = { revision: "1" };
        for (const e of lineInputs(c.doc)) fields[e.getAttribute("name") ?? ""] = e.value;
        const saved = await savedPage(h, s, fields);
        pages.set(key, liveParts(saved));
      }
      return pages.get(key);
    };

    await fc.assert(
      fc.asyncProperty(fc.array(actionArb, { minLength: 3, maxLength: 25 }), async (actions) => {
        const { h, s } = await signedIn();
        seed(h, { changes: [changeA({ id: "new-loan-1" })] });
        const c = startLive(h, s, await comparePageText(h, s));
        await settle();
        const open = [0];
        let sent = 1;
        let shownBefore: unknown = c.sent.parts;

        const check = async (): Promise<void> => {
          const { marks } = stateOf(c.doc);
          const [mark = null] = marks;
          expect(new Set(marks).size, "every mark says the same").toBe(1);
          seen.set(mark, (seen.get(mark) ?? 0) + 1);
          const parts = liveParts(c.doc);
          if (mark === NOT_SAVED) expect(parts).toEqual(await afterSaving(c));
          else if (mark === UPDATING) expect(parts, "as they were").toEqual(shownBefore);
          else {
            expect([null, SAVED_AMOUNTS]).toContain(mark);
            expect(parts).toEqual(c.sent.parts);
          }
          shownBefore = parts;
        };
        const answer = async (index: number, how: "handler" | "fail" | "no-json") => {
          const call = sentCall(c, index);
          if (how === "fail") call.fail();
          else if (how === "no-json") call.answer("<p>no</p>", 502, "text/html");
          else {
            const { status, body } = await handled(c, index);
            call.answer(body, status);
          }
          await settle();
        };
        const noteSent = (): void => {
          for (; sent < c.net.calls.length; sent += 1) open.push(sent);
        };

        await check();
        for (const action of actions) {
          if (action.do === "type") c.type(action.name, action.text);
          else if (action.do === "wait") c.clock.advanceTo(c.clock.now + action.ms);
          else {
            const [index] = open.splice(action.which % Math.max(1, open.length), 1);
            if (index !== undefined) await answer(index, action.how);
          }
          await settle();
          noteSent();
          await check();
        }
        c.clock.advanceTo(c.clock.now + 300);
        await settle();
        noteSent();
        for (const index of open) await answer(index, "handler");
        await check();
        expect(stateOf(c.doc).marks[0], "the last answer is shown").not.toBe(UPDATING);
      }),
      { numRuns: 150, seed: 46 },
    );
    for (const mark of [null, UPDATING, NOT_SAVED, SAVED_AMOUNTS])
      expect(seen.get(mark) ?? 0, String(mark)).toBeGreaterThan(50);
  }, 30_000);
});
