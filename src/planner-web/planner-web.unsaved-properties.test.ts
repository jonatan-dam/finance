// T110 planner-web: property tests for the two invariants marked (T110) in src/planner-web/SPEC.md §
// Invariants. The seed is fixed, so that the checks on how often a case came up give the same answer in every
// run. Every value is invented. Each test makes many pages, so it has its own time limit: the default is too
// short when all test files run in parallel.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fire, type Leaving, settle } from "../../tests/helpers/fake-dom.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Harness,
  lockedFood,
  type Session,
  seed,
  signedIn,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  comparePageText,
  editsFormOf,
  handled,
  type Live,
  type LiveResult,
  lineInputs,
  pageShape,
  sentCall,
  startLive,
} from "../../tests/helpers/planner-web-live.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { changeA } from "../../tests/helpers/planner.js";
import type { BudgetEdits } from "../planner/index.js";

const UNSAVED_PROPERTY_TIMEOUT_MS = 30_000;

/** How a request is answered: by the handler, by its result with one thing changed, or not usefully. */
type How = "handler" | "other-baseline" | "does-not-fit" | "no-live" | "no-json" | "fail";
type Action =
  | { readonly do: "type"; readonly name: string; readonly text: string }
  | { readonly do: "same"; readonly name: string }
  | { readonly do: "wait"; readonly ms: number }
  | { readonly do: "answer"; readonly which: number; readonly how: How }
  | { readonly do: "submit-edits" }
  | { readonly do: "submit-other"; readonly which: number }
  | { readonly do: "leave" };

const FOOD = "category.cat-food";
const NAMES = ["savings", FOOD, "category.cat-transport"] as const;
const TEXTS = ["", "10000", "30000", "x", "90071992547409,91"] as const;
const HOWS: readonly How[] = [
  "handler",
  "handler",
  "handler",
  "other-baseline",
  "does-not-fit",
  "no-live",
  "no-json",
  "fail",
];

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      do: fc.constant("type" as const),
      name: fc.constantFrom(...NAMES),
      text: fc.constantFrom(...TEXTS),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ do: fc.constant("same" as const), name: fc.constantFrom(...NAMES) }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      do: fc.constant("wait" as const),
      ms: fc.constantFrom(100, 299, 300, 500),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      do: fc.constant("answer" as const),
      which: fc.nat({ max: 5 }),
      how: fc.constantFrom(...HOWS),
    }),
  },
  { weight: 2, arbitrary: fc.record({ do: fc.constant("submit-edits" as const) }) },
  {
    weight: 1,
    arbitrary: fc.record({ do: fc.constant("submit-other" as const), which: fc.nat({ max: 9 }) }),
  },
  { weight: 4, arbitrary: fc.record({ do: fc.constant("leave" as const) }) },
);

/** What the page starts from: the stored edits, and the text a browser may have left in the food field. */
const startArb = fc.record({
  edits: fc.constantFrom<BudgetEdits>({}, lockedFood(1_000_000)),
  left: fc.constantFrom(null, null, "30000"),
});
type Start = { readonly edits: BudgetEdits; readonly left: string | null };

/** The body, status and content type of an answer; null for a failed request. */
async function answerFor(
  c: Live,
  index: number,
  how: How,
): Promise<readonly [body: string, status: number, type?: string] | null> {
  if (how === "fail") return null;
  if (how === "no-json") return ["<p>no</p>", 502, "text/html"];
  const { status, body } = await handled(c, index);
  const answer = JSON.parse(body) as LiveResult | { readonly kind: "other" };
  if (how === "handler" || answer.kind !== "result") return [body, status];
  const { live } = answer;
  if (how === "no-live") return [JSON.stringify({ ...answer, live: undefined }), status];
  const line = { name: "category.cat-new", text: "1", edited: false };
  const changed =
    how === "other-baseline"
      ? { ...live, baseline: "0".repeat(64) }
      : { ...live, lines: [...live.lines, line] };
  return [JSON.stringify({ ...answer, live: changed }), status];
}

/** Whether an answer says that the amounts are saved. */
function saysSaved(answer: Awaited<ReturnType<typeof answerFor>>): boolean {
  if (answer === null || answer[2] !== undefined) return false;
  const body = JSON.parse(answer[0]) as Partial<LiveResult>;
  return body.kind === "result" && body.live?.saved === true;
}

type Case = "untouched" | "submitted" | "saved" | "updating" | "not said to be saved";
type Run = {
  /** The page and the requests sent, after each action that is not a leaving. */
  readonly trace: readonly unknown[];
  /** Each leaving: what the invariant expects, why, and what the client did. */
  readonly leavings: readonly {
    readonly why: Case;
    readonly expected: Leaving;
    readonly was: Leaving;
  }[];
};

/** Runs the actions on a new page, and says for each leaving what the invariant expects. */
async function run(
  h: Harness,
  s: Session,
  html: string,
  { left }: Start,
  actions: readonly Action[],
): Promise<Run> {
  const c = startLive(h, s, html, (doc) => {
    for (const input of lineInputs(doc))
      if (left !== null && input.getAttribute("name") === FOOD) input.value = left;
  });
  await settle();
  const trace: unknown[] = [];
  const leavings: Run["leavings"][number][] = [];
  /** How often a field has changed, and that number at the time each request was sent. */
  let changes = 0;
  const changesAtRequest: number[] = [];
  /** The last shown answer. */
  let shown: { readonly saved: boolean; readonly changes: number } | null = null;
  /** The edits form was submitted, with no leaving and no field change since. */
  let submitted = false;
  /** The requests that have no answer yet. */
  const open: number[] = [];
  const noteRequests = (): void => {
    while (changesAtRequest.length < c.net.calls.length) {
      open.push(changesAtRequest.length);
      changesAtRequest.push(changes);
    }
  };
  const expected = (): readonly [Case, Leaving] => {
    if (submitted) return ["submitted", "does not ask"];
    if (changes === 0 && shown === null) return ["untouched", "does not ask"];
    if (shown?.changes !== changes) return ["updating", "asks"];
    return shown.saved ? ["saved", "does not ask"] : ["not said to be saved", "asks"];
  };
  noteRequests();

  for (const action of actions) {
    switch (action.do) {
      case "type":
        if (c.input(action.name).value !== action.text) {
          changes += 1;
          submitted = false;
        }
        c.type(action.name, action.text);
        break;
      case "same":
        c.type(action.name, c.input(action.name).value, "change");
        break;
      case "wait":
        c.clock.advanceTo(c.clock.now + action.ms);
        break;
      case "answer": {
        const [index] = open.splice(action.which % Math.max(1, open.length), 1);
        if (index === undefined) break;
        const answer = await answerFor(c, index, action.how);
        if (answer === null) sentCall(c, index).fail();
        else sentCall(c, index).answer(...answer);
        // Shown only when no field has changed since the request was sent (rule 4 of § Live updates).
        if (changesAtRequest[index] === changes) shown = { saved: saysSaved(answer), changes };
        break;
      }
      case "submit-edits":
        submitted = true;
        fire(editsFormOf(c.doc), "submit");
        break;
      case "submit-other": {
        const others = c.doc.all("form").filter((form) => form !== editsFormOf(c.doc));
        const form = others[action.which % others.length];
        if (form === undefined) throw new Error("the page has no other form");
        fire(form, "submit");
        break;
      }
      case "leave": {
        const [why, leaving] = expected();
        leavings.push({ why, expected: leaving, was: c.leaving.leave() });
        submitted = false;
        break;
      }
    }
    await settle();
    noteRequests();
    if (action.do !== "leave")
      trace.push([pageShape(c.doc), c.net.calls.map(({ path, init, at }) => [path, init, at])]);
  }
  return { trace, leavings };
}

async function started({ edits }: Start): Promise<{ h: Harness; s: Session; html: string }> {
  const { h, s } = await signedIn();
  seed(h, { changes: [changeA({ id: "new-loan-1" })], edits });
  return { h, s, html: await comparePageText(h, s) };
}

describe("(T110) any sequence of changes, answers, failures, submits and leavings, in any order", {
  timeout: UNSAVED_PROPERTY_TIMEOUT_MS,
}, () => {
  it("a leaving does not ask exactly when the amounts are said to be saved, right after a submit, or on an untouched page before any answer", async () => {
    const seen = new Map<Case, number>();
    await fc.assert(
      fc.asyncProperty(
        startArb,
        fc.array(actionArb, { minLength: 3, maxLength: 25 }),
        async (start, actions) => {
          const { h, s, html } = await started(start);
          const { leavings } = await run(h, s, html, start, actions);
          for (const { why, expected, was } of leavings) {
            expect(was, why).toBe(expected);
            seen.set(why, (seen.get(why) ?? 0) + 1);
          }
        },
      ),
      { numRuns: 200, seed: 110 },
    );
    const cases: readonly Case[] = [
      "untouched",
      "submitted",
      "saved",
      "updating",
      "not said to be saved",
    ];
    for (const why of cases) expect(seen.get(why) ?? 0, why).toBeGreaterThan(20);
  });

  it("the same sequence without the leavings gives the same page and the same requests", async () => {
    let left = 0;
    await fc.assert(
      fc.asyncProperty(
        startArb,
        fc.array(actionArb, { minLength: 3, maxLength: 25 }),
        async (start, actions) => {
          const { h, s, html } = await started(start);
          const all = await run(h, s, html, start, actions);
          const without = await run(
            h,
            s,
            html,
            start,
            actions.filter((action) => action.do !== "leave"),
          );
          expect(without.leavings).toEqual([]);
          expect(all.trace).toEqual(without.trace);
          left += all.leavings.length;
        },
      ),
      { numRuns: 100, seed: 110 },
    );
    expect(left).toBeGreaterThan(100);
  });
});
