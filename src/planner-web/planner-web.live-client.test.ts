// T046 planner-web: the live updates in the client (src/planner-web/SPEC.md § Scenario page, Live updates;
// criteria W97 to W101 and W103, W56 as amended, examples T1, T2 and T6 to T10). The client runs on a fake
// DOM made from a page of the handler, with answers of the handler (tests/helpers/planner-web-live.ts); no
// browser. Every value is invented.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { SVG_NS, settle } from "../../tests/helpers/fake-dom.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineDocumentB,
  baselineFails,
  type Fields,
  lockedFood,
  post,
  SCN,
  seed,
  signedIn,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALLOWED_ATTRIBUTES,
  headerOf,
  NBSP,
  REFUSED_REASONS,
} from "../../tests/helpers/planner-web-client.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  comparePageText,
  editsFormOf,
  fieldMessages,
  handled,
  type Live,
  type LiveResult,
  lineInputs,
  liveParts,
  NOT_SAVED,
  NOTHING_SHOWN,
  noNewResults,
  pageShape,
  REASONS,
  RESULTS_ARE_SAVED,
  restOfPage,
  SAME_AS_SAVED,
  SAVED_AMOUNTS,
  SAVED_STATE,
  savedPage,
  sentCall,
  serve,
  startLive,
  stateOf,
  typeAll,
  UPDATING,
  unsavedState,
  update,
  updatingState,
} from "../../tests/helpers/planner-web-live.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { changeA } from "../../tests/helpers/planner.js";
import type { BudgetEdits } from "../planner/index.js";

const FOOD = "category.cat-food";
const LOAN = changeA({ id: "new-loan-1" });
const kr = (text: string): string => `${text.replaceAll(" ", NBSP)}${NBSP}kr`;
/** The live parts as in T1: nothing is left over. */
const T1_STATE = unsavedState(`Not allocated: ${kr("0")}`);
const T2_STATE = unsavedState(`Shortfall: ${kr("9 000")}`);

/** The client on the compare page of the scenario after X8, with its first request still open. */
async function opened(
  edits: BudgetEdits = {},
  before?: Parameters<typeof startLive>[3],
): Promise<Live> {
  const { h, s } = await signedIn();
  seed(h, { changes: [LOAN], edits }, 2);
  const c = startLive(h, s, await comparePageText(h, s), before);
  await settle();
  return c;
}

/** The same with the first answer shown. */
async function ready(edits: BudgetEdits = {}): Promise<Live> {
  const c = await opened(edits);
  await serve(c, 0);
  return c;
}

/** Shows T1's results, which are not saved. */
async function unsaved(): Promise<Live> {
  const c = await ready();
  await update(c, { [FOOD]: "10000" });
  expect(stateOf(c.doc)).toEqual(T1_STATE);
  expect(liveParts(c.doc)).not.toEqual(c.sent.parts);
  return c;
}

/** The fields the form holds now, as a form post sends them. */
const fieldsOf = (c: Live): Fields => ({
  revision: "2",
  ...Object.fromEntries(lineInputs(c.doc).map((e) => [e.getAttribute("name") ?? "", e.value])),
});

/** The live parts of the page after saving what the form holds now. */
const afterSaving = async (c: Live): Promise<unknown> =>
  liveParts(await savedPage(c.h, c.s, fieldsOf(c)));

// ---- W97 ----

describe("W97 when it starts", () => {
  it("sends exactly one POST with the form's fields and the options of W57, and no GET", async () => {
    const c = await opened();
    expect(c.net.calls).toHaveLength(1);
    const { path, init } = sentCall(c, 0);
    expect(path).toBe(at(SCN, "/preview/edits"));
    expect(init).toMatchObject({
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    });
    expect([...new URLSearchParams(init.body)]).toEqual([
      ["csrf", c.s.csrf],
      ["revision", "2"],
      ["savings", ""],
      [FOOD, ""],
      ["category.cat-transport", ""],
      ["category.cat-other", ""],
    ]);
    const headers = init.headers === undefined ? {} : { headers: init.headers };
    expect(headerOf(headers, "x-csrf-token")).toBe(c.s.csrf);
    expect(headerOf(headers, "content-type")).toMatch(/^application\/x-www-form-urlencoded(;|$)/);
    c.clock.advanceTo(10_000);
    await settle();
    expect(c.net.calls).toHaveLength(1);
  });

  it.each([
    ["no edits", {}],
    ["a locked line", lockedFood(1_000_050)],
  ] as const)(
    "changes nothing before the answer, and nothing after an answer `saved`: %s",
    async (_name, edits) => {
      const c = await opened(edits);
      expect(pageShape(c.doc)).toEqual(c.sent.page);
      const answer = JSON.parse(await serve(c, 0)) as LiveResult;
      expect(answer.live.saved).toBe(true);
      expect(pageShape(c.doc)).toEqual(c.sent.page);
      expect(stateOf(c.doc)).toEqual(NOTHING_SHOWN);
    },
  );

  it("text the browser left in the form is shown as not saved after the first answer", async () => {
    const c = await opened({}, (doc) => {
      for (const input of lineInputs(doc))
        if (input.getAttribute("name") === FOOD) input.value = "30000";
    });
    expect(stateOf(c.doc)).toEqual(NOTHING_SHOWN);
    await serve(c, 0);
    expect(stateOf(c.doc)).toEqual(T2_STATE);
    expect(liveParts(c.doc)).toEqual(await afterSaving(c));
  });

  it("text that a refused write left in the form gets its message", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [LOAN] }, 2);
    const refused = await post(h, at(SCN, "/edits"), { revision: "2", savings: "x" }, s);
    expect(refused.status).toBe(422);
    const c = startLive(h, s, refused.body);
    await serve(c, 0);
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.fields));
    expect(fieldMessages(c.doc).map(([name]) => name)).toEqual(["savings"]);
  });

  it.each(["//x.example/a", "http://x.example/a", "x"])(
    "W56 a data-preview value %s that is not a path of its own gives no request",
    async (path) => {
      const c = await opened({}, (doc) => editsFormOf(doc).attrs.set("data-preview", path));
      c.type(FOOD, "1");
      c.clock.advanceTo(1_000);
      await settle();
      expect(c.net.calls).toEqual([]);
    },
  );

  it("W56 a form without data-baseline gives no request", async () => {
    const c = await opened({}, (doc) => editsFormOf(doc).attrs.delete("data-baseline"));
    c.type(FOOD, "1");
    c.clock.advanceTo(1_000);
    await settle();
    expect(c.net.calls).toEqual([]);
  });
});

// ---- W98 ----

describe("W98 updating", () => {
  it("shows Updating… at the first change, and keeps the results, bar text and message until the answer", async () => {
    const c = await ready();
    c.type(FOOD, "10000");
    expect(stateOf(c.doc)).toEqual(updatingState());
    expect(liveParts(c.doc)).toEqual(c.sent.parts);
    c.clock.advanceTo(300);
    await serve(c, 1);
    const shown = liveParts(c.doc);
    c.type(FOOD, "30000");
    expect(stateOf(c.doc)).toEqual(updatingState(T1_STATE.bar ?? "", T1_STATE.message));
    expect(liveParts(c.doc)).toEqual(shown);
  });

  it("T7: one POST 300 ms after the last change, and the late first answer is ignored", async () => {
    const c = await ready();
    c.clock.advanceTo(1_000);
    c.type(FOOD, "1");
    expect(stateOf(c.doc)).toEqual(updatingState());
    c.clock.advanceTo(1_100);
    c.type(FOOD, "10");
    c.clock.advanceTo(1_200);
    c.type(FOOD, "10000");
    c.clock.advanceTo(1_250);
    c.type(FOOD, "10000", "change");
    c.clock.advanceTo(1_600);
    await settle();
    c.type(FOOD, "30000");
    c.clock.advanceTo(1_650);
    await serve(c, 1);
    expect(stateOf(c.doc)).toEqual(updatingState());
    expect(liveParts(c.doc)).toEqual(c.sent.parts);
    c.clock.advanceTo(5_000);
    await settle();
    expect(c.net.calls.map((call) => call.at)).toEqual([0, 1_500, 1_900]);
    expect(new URLSearchParams(sentCall(c, 2).init.body).get(FOOD)).toBe("30000");
    expect(stateOf(c.doc)).toEqual(updatingState());
    await serve(c, 2);
    expect(stateOf(c.doc)).toEqual(T2_STATE);
  });

  it("an event that changes no field sends nothing and shows nothing", async () => {
    const c = await ready();
    c.type(FOOD, "", "change");
    c.type("savings", "");
    expect(pageShape(c.doc)).toEqual(c.sent.page);
    c.clock.advanceTo(1_000);
    await settle();
    expect(c.net.calls).toHaveLength(1);

    await update(c, { [FOOD]: "10000" });
    const shown = pageShape(c.doc);
    c.type(FOOD, "10000", "change");
    expect(pageShape(c.doc)).toEqual(shown);
    c.clock.advanceTo(5_000);
    await settle();
    expect(c.net.calls).toHaveLength(2);
  });

  it("a change event with a new value counts, as an input event does", async () => {
    const c = await ready();
    c.type(FOOD, "10000", "change");
    expect(stateOf(c.doc)).toEqual(updatingState());
    c.clock.advanceTo(300);
    await serve(c, 1);
    expect(stateOf(c.doc)).toEqual(T1_STATE);
  });

  it("the first answer is ignored when a field changed before it came", async () => {
    const c = await opened();
    c.type(FOOD, "30000");
    await serve(c, 0);
    expect(stateOf(c.doc)).toEqual(updatingState());
    c.clock.advanceTo(300);
    await serve(c, 1);
    expect(stateOf(c.doc)).toEqual(T2_STATE);
  });

  it("answers in reverse order: only the latest request's answer is shown", async () => {
    const c = await ready();
    await typeAll(c, { [FOOD]: "10000" });
    await typeAll(c, { [FOOD]: "30000" });
    await serve(c, 2);
    const shown = pageShape(c.doc);
    expect(stateOf(c.doc)).toEqual(T2_STATE);
    await serve(c, 1);
    expect(pageShape(c.doc)).toEqual(shown);
  });

  it("a late failure is ignored too", async () => {
    const c = await ready();
    await typeAll(c, { [FOOD]: "10000" });
    c.type(FOOD, "30000");
    sentCall(c, 1).fail();
    await settle();
    expect(stateOf(c.doc)).toEqual(updatingState());
  });
});

// ---- W99 ----

describe("W99 after an unsaved answer the live parts equal those of the page after saving", () => {
  const ALL_LOCKED: Fields = {
    savings: "4000",
    [FOOD]: "12000",
    "category.cat-transport": "4000",
    "category.cat-other": "4000",
  };
  it.each([
    ["T1: food 10 000", {}, { [FOOD]: "10000" }, T1_STATE],
    ["T2: a row Shortfall comes", {}, { [FOOD]: "30000" }, T2_STATE],
    [
      "T3: a row Not allocated comes",
      {},
      ALL_LOCKED,
      unsavedState(`Not allocated: ${kr("1 000")}`),
    ],
    ["T5: a locked line is emptied", lockedFood(1_000_050), { [FOOD]: "" }, T1_STATE],
    ["a row Shortfall goes", lockedFood(3_000_000), { [FOOD]: "" }, T1_STATE],
    ["T6: the suggestion typed as an amount", {}, { [FOOD]: "12600" }, T1_STATE],
  ] as const)("%s", async (_name, edits, fields, state) => {
    const c = await ready(edits);
    await update(c, fields);
    expect(stateOf(c.doc)).toEqual(state);
    expect(liveParts(c.doc)).toEqual(await afterSaving(c));
  });

  it("after several updates in a row, rows that came are gone again", async () => {
    const c = await ready();
    await update(c, { [FOOD]: "30000" });
    await update(c, ALL_LOCKED);
    await update(c, { savings: "", [FOOD]: "10000", "category.cat-other": "" });
    expect(liveParts(c.doc)).toEqual(await afterSaving(c));
  });

  it("the bars it draws are SVG elements", async () => {
    const c = await ready();
    await update(c, { [FOOD]: "30000" });
    const drawn = c.doc.one('[data-live="bars"]').querySelectorAll("svg, line, rect");
    expect(drawn.length).toBeGreaterThan(20);
    expect(new Set(drawn.map((e) => e.namespace))).toEqual(new Set([SVG_NS]));
  });

  it("text from the baseline is text, never markup", async () => {
    const { h, s } = await signedIn();
    const B = baselineDocumentB() as { categories: object[] };
    const categories = B.categories.map((x, i) => (i === 0 ? { ...x, label: "<b>food</b>" } : x));
    h.baseline.answer = { ok: true, value: { ...B, categories } };
    seed(h, { changes: [LOAN] }, 2);
    const c = startLive(h, s, await comparePageText(h, s));
    await serve(c, 0);
    await update(c, { [FOOD]: "10000" });
    expect(c.doc.one('[data-live="bars"]').texts()).toContain("<b>food</b>");
    expect(liveParts(c.doc)).toEqual(await afterSaving(c));
  });
});

// ---- W100 ----

/** Shows T1, types another amount, and answers that request with `body`. */
async function afterAnswer(
  body: (real: LiveResult) => unknown,
  status = 200,
  type?: string,
): Promise<Live> {
  const c = await unsaved();
  await typeAll(c, { [FOOD]: "20000" });
  const real = JSON.parse((await handled(c, 2)).body) as LiveResult;
  const answer = body(real);
  sentCall(c, 2).answer(typeof answer === "string" ? answer : JSON.stringify(answer), status, type);
  await settle();
  return c;
}

/** The server's own results are back, next to what the user typed. */
function expectServersOwn(c: Live): void {
  expect(liveParts(c.doc)).toEqual(c.sent.parts);
  expect(restOfPage(c.doc)).toEqual(c.sent.rest);
}

describe("W100 the server's own results come back", () => {
  it("T6: after the stored amounts are typed again", async () => {
    const c = await unsaved();
    await update(c, { [FOOD]: "" });
    expect(stateOf(c.doc)).toEqual(SAVED_STATE);
    expectServersOwn(c);
  });

  it("T4: after a stored amount is typed in another form", async () => {
    const c = await ready(lockedFood(1_000_050));
    await update(c, { [FOOD]: "1" });
    await update(c, { [FOOD]: "10000.5" });
    expect(stateOf(c.doc)).toEqual(SAVED_STATE);
    expectServersOwn(c);
  });

  it("T8: after field errors, with each message after its input until the next answer", async () => {
    const c = await unsaved();
    const body = await update(c, { [FOOD]: "x", savings: "-" });
    const { errors } = JSON.parse(body) as { errors: { field: string; message: string }[] };
    expect(errors).toHaveLength(2);
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.fields));
    expectServersOwn(c);
    const messages = ["savings", FOOD].map((name) => [
      name,
      errors.find(({ field }) => field === name)?.message,
    ]);
    expect(fieldMessages(c.doc)).toEqual(messages);
    expect(c.doc.all(".field-error").map((e) => e.localName)).toEqual(["span", "span"]);

    c.type(FOOD, "");
    expect(fieldMessages(c.doc)).toEqual(messages);
    c.clock.advanceTo(c.clock.now + 300);
    await serve(c, 3);
    expect(fieldMessages(c.doc).map(([name]) => name)).toEqual(["savings"]);
    await update(c, { savings: "", [FOOD]: "10000" });
    expect(fieldMessages(c.doc)).toEqual([]);
    expect(stateOf(c.doc)).toEqual(T1_STATE);
  });

  it("T9: after a planner error, with its lines", async () => {
    const c = await unsaved();
    await update(c, { savings: "90071992547409,91", [FOOD]: "90071992547409,91" });
    expect(stateOf(c.doc)).toEqual(
      noNewResults(`${REASONS.planner}Amounts are too large to calculate`),
    );
    expectServersOwn(c);
  });

  it("after a planner error with two lines, joined by a semicolon", async () => {
    const lines = ["First line", "second line"];
    const c = await afterAnswer(() => ({ kind: "planner-error", revision: 2, lines }));
    expect(stateOf(c.doc)).toEqual(noNewResults(`${REASONS.planner}First line; second line`));
    expectServersOwn(c);
  });

  it("T10: after an answer from another baseline", async () => {
    const c = await unsaved();
    const B = baselineDocumentB() as { fixed_costs: object[] };
    const fixed_costs = B.fixed_costs.map((x) => ({ ...x, monthly_ore: 1_100_000 }));
    c.h.baseline.answer = { ok: true, value: { ...B, fixed_costs } };
    await update(c, { [FOOD]: "20000" });
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.baselineChanged));
    expectServersOwn(c);
  });

  it("another baseline counts before `saved`", async () => {
    const c = await afterAnswer((real) => ({
      ...real,
      live: { ...real.live, saved: true, baseline: "0".repeat(64) },
    }));
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.baselineChanged));
    expectServersOwn(c);
  });

  it("after a baseline error", async () => {
    const c = await unsaved();
    baselineFails(c.h, "missing");
    await update(c, { [FOOD]: "20000" });
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.baselineError));
    expectServersOwn(c);
  });

  it("after the scenario was changed elsewhere", async () => {
    const c = await unsaved();
    const renamed = await post(c.h, at(SCN, "/rename"), { revision: "2", name: "Other" }, c.s);
    expect(renamed.status).toBe(303);
    await update(c, { [FOOD]: "20000" });
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.conflict));
    expectServersOwn(c);
  });

  it.each(REFUSED_REASONS)("after `refused` %s", async (reason) => {
    const c = await afterAnswer(() => ({ kind: "refused", reason }), 403);
    const texts: Partial<Record<string, string>> = REASONS;
    const own = reason === "conflict" || reason === "session" ? texts[reason] : undefined;
    expect(stateOf(c.doc)).toEqual(noNewResults(own ?? REASONS.other));
    expectServersOwn(c);
  });

  it("after a failed request, and the next change tries again", async () => {
    const c = await unsaved();
    await typeAll(c, { [FOOD]: "20000" });
    sentCall(c, 2).fail();
    await settle();
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.other));
    expectServersOwn(c);
    await update(c, { [FOOD]: "10000" });
    expect(stateOf(c.doc)).toEqual(T1_STATE);
    expect(liveParts(c.doc)).toEqual(await afterSaving(c));
  });

  const UNUSABLE: readonly (readonly [string, (real: LiveResult) => unknown])[] = [
    ["text that is not JSON", () => "<p>no</p>"],
    ["JSON that is no answer", () => ({ kind: "other" })],
    ["a result without live", (real) => ({ ...real, live: undefined })],
    ["live is null", (real) => ({ ...real, live: null })],
    [
      "live without its parts",
      ({ live, ...rest }) => ({ ...rest, live: { baseline: live.baseline, saved: false } }),
    ],
    [
      "a line the page does not have",
      ({ live, ...rest }) => ({
        ...rest,
        live: {
          ...live,
          lines: [...live.lines, { name: "category.cat-new", text: "1", edited: false }],
        },
      }),
    ],
    [
      "a table cell the page does not have",
      ({ live, ...rest }) => ({
        ...rest,
        live: {
          ...live,
          table: [
            ...live.table,
            { path: "difference.categories.cat-new.amount", text: "1", edited: false },
          ],
        },
      }),
    ],
  ];
  it.each(UNUSABLE)("after an answer that does not fit, never in part: %s", async (_name, body) => {
    const c = await afterAnswer(body);
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.other));
    expectServersOwn(c);
  });

  it("after an answer with another content type", async () => {
    const c = await afterAnswer((real) => real, 200, "text/html; charset=utf-8");
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.other));
    expectServersOwn(c);
  });

  it("the first answer gives no new results: the page says so", async () => {
    const c = await opened();
    sentCall(c, 0).fail();
    await settle();
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.other));
    expectServersOwn(c);
  });
});

// ---- W101 ----

/** The attributes the live updates may set (§ Client scripts, DOM rules). */
const LIVE_ATTRIBUTES = [
  ...ALLOWED_ATTRIBUTES,
  "aria-hidden",
  "placeholder",
  "data-bar",
  "data-summary",
  "data-edited",
];

describe("W101 what the live updates leave alone", () => {
  const STEPS: readonly Fields[] = [
    { [FOOD]: "10000" },
    { [FOOD]: "30000", savings: "1" },
    { [FOOD]: "x" },
    { [FOOD]: "90071992547409,91", savings: "90071992547409,91" },
    { [FOOD]: "", savings: "" },
  ];

  it("in every state: inputs, typed values, open sections and the rest of the page", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [LOAN] }, 2);
    const c = startLive(h, s, await comparePageText(h, s), (doc) => {
      doc.all("details")[0]?.attrs.set("open", "");
      doc.all("details")[3]?.attrs.set("open", "");
    });
    const inputs = lineInputs(c.doc);
    const details = c.doc.all("details");
    const typed = new Map(inputs.map((e) => [e.getAttribute("name") ?? "", ""]));
    const check = (): void => {
      const now = lineInputs(c.doc);
      expect(now).toHaveLength(inputs.length);
      for (const [i, input] of now.entries()) {
        expect(input === inputs[i], "the same element").toBe(true);
        expect(input.value).toBe(typed.get(input.getAttribute("name") ?? ""));
      }
      expect(c.doc.all("details").every((e, i) => e === details[i])).toBe(true);
      expect(restOfPage(c.doc)).toEqual(c.sent.rest);
    };
    check();
    await serve(c, 0);
    check();
    const states = new Set<string | null>();
    for (const [i, fields] of STEPS.entries()) {
      for (const [name, value] of Object.entries(fields)) typed.set(name, value);
      await typeAll(c, fields);
      states.add(stateOf(c.doc).marks[0] ?? null);
      check();
      await serve(c, i + 1);
      states.add(stateOf(c.doc).marks[0] ?? null);
      check();
    }
    expect(states).toEqual(new Set([UPDATING, NOT_SAVED, SAVED_AMOUNTS, null]));

    const moved = c.doc.record.detached.filter((e) => inputs.some((input) => e.contains(input)));
    expect(moved, "no input ever left its place, so the cursor stays").toEqual([]);
    const { set, removed } = c.doc.record;
    expect(
      [...new Set(set.map(({ name }) => name))].filter((n) => !LIVE_ATTRIBUTES.includes(n)),
    ).toEqual([]);
    expect(
      [...new Set(removed.map(({ name }) => name))].filter((n) => !LIVE_ATTRIBUTES.includes(n)),
    ).toEqual([]);
  });

  it("every text it shows is from the answer or a fixed text", async () => {
    const c = await ready();
    const own = new Set(c.doc.documentElement.texts());
    const strings = (value: unknown): string[] => {
      if (typeof value === "string") return [value];
      return typeof value === "object" && value !== null
        ? Object.values(value).flatMap(strings)
        : [];
    };
    for (const fields of STEPS) {
      const answer = strings(JSON.parse(await update(c, fields)));
      const { bar } = stateOf(c.doc);
      const fixed = [UPDATING, NOT_SAVED, SAVED_AMOUNTS, SAME_AS_SAVED, "edited"];
      // The bar's text and the message are put together from these, as the tests of W99 and W100 check.
      const composed = [
        bar ?? "",
        `${NOT_SAVED}. ${bar ?? ""}`,
        `${RESULTS_ARE_SAVED}${bar ?? ""}`,
      ];
      const allowed = new Set([...own, ...answer, ...fixed, ...composed].map((t) => t.trim()));
      const other = c.doc.documentElement.texts().filter((t) => !allowed.has(t.trim()));
      expect(other).toEqual([]);
    }
  });
});

// ---- W103 ----

describe("W103 the live updates write nothing and leave the change form alone", () => {
  it("no request of the live updates writes", async () => {
    const c = await ready();
    const before = c.h.repo.stored(SCN);
    for (const text of ["10000", "x", "30000", ""]) await update(c, { [FOOD]: text });
    expect(c.net.calls).toHaveLength(5);
    expect(c.h.repo.writes).toEqual([]);
    expect(c.h.repo.stored(SCN)).toEqual(before);
  });
});
