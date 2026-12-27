// T110 planner-web: the warning about unsaved amounts on the compare page (src/planner-web/SPEC.md § Scenario
// page, Live updates, Warning about unsaved amounts; criteria W107 to W115, examples R1 to R10). The client
// runs on a fake DOM made from a page of the handler, with answers of the handler or answers made from them;
// no browser. `leave()` is one leaving: "asks" means `preventDefault()` and `returnValue = true`, "does not
// ask" means neither, and anything in between throws. Every value is invented.
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { moduleSources, stripComments } from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  FakeClock,
  type FakeDocument,
  type FakeElement,
  FakeFetch,
  FakeLeave,
  fire,
  type Leaving,
  settle,
} from "../../tests/helpers/fake-dom.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineDocumentB,
  baselineFails,
  get,
  lockedFood,
  post,
  SCN,
  seed,
  signedIn,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { formBody, NBSP, REFUSED_REASONS } from "../../tests/helpers/planner-web-client.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  comparePageText,
  domOf,
  editsFormOf,
  handled,
  type Live,
  type LiveResult,
  lineInputs,
  NOTHING_SHOWN,
  noNewResults,
  pageShape,
  REASONS,
  SAVED_STATE,
  sentCall,
  serve,
  startLive,
  startOn,
  stateOf,
  typeAll,
  unsavedState,
  update,
  updatingState,
} from "../../tests/helpers/planner-web-live.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { changeA, setRate } from "../../tests/helpers/planner.js";
import type { BudgetEdits } from "../planner/index.js";
import { CLIENT_FILES } from "./client-files.js";

const ASKS: Leaving = "asks";
const DOES_NOT_ASK: Leaving = "does not ask";

const FOOD = "category.cat-food";
const LOAN = changeA({ id: "new-loan-1" });
const T1_STATE = unsavedState(`Not allocated: 0${NBSP}kr`);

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

/** The same with the first answer shown: the page is in the state "saved". */
async function ready(edits: BudgetEdits = {}): Promise<Live> {
  const c = await opened(edits);
  await serve(c, 0);
  expect(stateOf(c.doc)).toEqual(NOTHING_SHOWN);
  return c;
}

/** T1: food 10 000 is typed and its answer is shown. */
async function unsaved(): Promise<Live> {
  const c = await ready();
  await update(c, { [FOOD]: "10000" });
  expect(stateOf(c.doc)).toEqual(T1_STATE);
  return c;
}

const leave = (c: Live): Leaving => c.leaving.leave();

const submitEdits = (c: Live): void => {
  fire(editsFormOf(c.doc), "submit");
};

/** Every form of the page but the edits form. */
const otherForms = (c: Live): FakeElement[] =>
  c.doc.all("form").filter((form) => form !== editsFormOf(c.doc));

const renameForm = (c: Live): FakeElement => c.doc.one(`form[action="${at(SCN, "/rename")}"]`);

/** Answers the request at `index` with what `body` makes of the handler's own result. */
async function answerWith(
  c: Live,
  index: number,
  body: (real: LiveResult) => unknown,
  status = 200,
  type?: string,
): Promise<void> {
  const real = JSON.parse((await handled(c, index)).body) as LiveResult;
  expect(real.kind).toBe("result");
  const answer = body(real);
  sentCall(c, index).answer(
    typeof answer === "string" ? answer : JSON.stringify(answer),
    status,
    type,
  );
  await settle();
}

/** The two places an answer can come: to the untouched page's first request, or after typing. */
const PLACES = [
  ["the first answer, nothing typed", () => opened(), 0],
  [
    "an answer after typing",
    async () => {
      const c = await ready();
      await typeAll(c, { [FOOD]: "20000" });
      return c;
    },
    1,
  ],
] as const;

// ---- W107 ----

describe("W107 the leave listener", () => {
  it("on a compare page with live updates it is added exactly once, when the client starts", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [LOAN] }, 2);
    const c = startLive(h, s, await comparePageText(h, s));
    expect(c.leaving.listeners, "at once, before any answer").toHaveLength(1);
    await serve(c, 0);
    for (const text of ["10000", "x", ""]) await update(c, { [FOOD]: text });
    submitEdits(c);
    leave(c);
    expect(c.leaving.listeners).toHaveLength(1);
  });

  it("on the change-form page it is never added", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const response = await get(h, at(SCN, "/changes/new?kind=add-loan"), s);
    expect(response.status).toBe(200);
    const { net, leaving } = startOn(domOf(response.body));
    await settle();
    expect(net.calls, "the preview panel runs").toHaveLength(1);
    expect(leaving.listeners).toEqual([]);
  });

  it.each([
    ["a baseline error", [], true],
    ["a planner error", [setRate("debt-999", "5")], false],
  ] as const)(
    "on a compare page without an evaluation it is never added: %s",
    async (_name, changes, fails) => {
      const { h, s } = await signedIn();
      seed(h, { changes });
      if (fails) baselineFails(h, "missing");
      const { net, leaving } = startOn(domOf(await comparePageText(h, s)));
      await settle();
      expect(net.calls).toEqual([]);
      expect(leaving.listeners).toEqual([]);
    },
  );

  it.each([
    ["data-preview is //x.example/a", "data-preview", "//x.example/a"],
    ["data-preview is http://x.example/a", "data-preview", "http://x.example/a"],
    ["data-preview is x", "data-preview", "x"],
    ["the form has no data-baseline", "data-baseline", null],
  ] as const)(
    "where W56 says that no request is sent it is never added: %s",
    async (_name, attribute, value) => {
      const c = await opened({}, (doc) => {
        const { attrs } = editsFormOf(doc);
        if (value === null) attrs.delete(attribute);
        else attrs.set(attribute, value);
      });
      c.type(FOOD, "1");
      c.clock.advanceTo(1_000);
      await settle();
      expect(c.net.calls).toEqual([]);
      expect(c.leaving.listeners).toEqual([]);
    },
  );
});

// ---- W108 ----

describe("W108 a page that nobody typed in", () => {
  it.each([
    ["no edits", {}],
    ["a locked line", lockedFood(1_000_050)],
  ] as const)(
    "R1: does not ask before the first answer, nor after it with `live.saved` true: %s",
    async (_name, edits) => {
      const c = await opened(edits);
      expect(leave(c)).toBe(DOES_NOT_ASK);
      const answer = JSON.parse(await serve(c, 0)) as LiveResult;
      expect(answer.live.saved).toBe(true);
      expect(leave(c)).toBe(DOES_NOT_ASK);
    },
  );
});

// ---- W109 ----

describe("W109 from the first event that changes a field", () => {
  it.each(["input", "change"] as const)(
    "R2: asks before the request is sent, while its answer is awaited and after it (%s event)",
    async (event) => {
      const c = await ready();
      c.type(FOOD, "10000", event);
      expect(c.net.calls, "the request is not sent yet").toHaveLength(1);
      expect(leave(c)).toBe(ASKS);
      c.clock.advanceTo(300);
      await settle();
      expect(c.net.calls, "the request is sent").toHaveLength(2);
      expect(leave(c)).toBe(ASKS);
      await serve(c, 1);
      expect(stateOf(c.doc)).toEqual(T1_STATE);
      expect(leave(c)).toBe(ASKS);
    },
  );

  it("asks after a change before the first answer, also when that answer is ignored with `live.saved` true", async () => {
    const c = await opened();
    c.type(FOOD, "10000");
    expect(leave(c)).toBe(ASKS);
    const { live } = JSON.parse(await serve(c, 0)) as LiveResult;
    expect(live.saved).toBe(true);
    expect(stateOf(c.doc), "the answer is ignored").toEqual(updatingState());
    expect(leave(c)).toBe(ASKS);
  });

  it("asks after a later answer with `live.saved` true that is ignored, before and after the next request", async () => {
    const c = await unsaved();
    await typeAll(c, { [FOOD]: "" });
    const late = await handled(c, 2);
    expect((JSON.parse(late.body) as LiveResult).live.saved).toBe(true);
    c.type(FOOD, "30000");
    c.clock.advanceTo(c.clock.now + 300);
    await settle();
    expect(c.net.calls).toHaveLength(4);
    sentCall(c, 2).answer(late.body, late.status);
    await settle();
    expect(stateOf(c.doc).marks[0], "the answer is ignored").toBe("Updating…");
    expect(leave(c)).toBe(ASKS);
  });

  it("asks after an ignored failure", async () => {
    const c = await ready();
    await typeAll(c, { [FOOD]: "10000" });
    c.type(FOOD, "20000");
    sentCall(c, 1).fail();
    await settle();
    expect(leave(c)).toBe(ASKS);
  });

  it("R3: food typed and emptied again asks before the answer, and not after it", async () => {
    const c = await unsaved();
    c.type(FOOD, "");
    expect(leave(c)).toBe(ASKS);
    c.clock.advanceTo(c.clock.now + 300);
    expect(leave(c)).toBe(ASKS);
    await serve(c, 2);
    expect(stateOf(c.doc)).toEqual(SAVED_STATE);
    expect(leave(c)).toBe(DOES_NOT_ASK);
  });

  it("an event that changes no field leaves the warning as it was: off", async () => {
    const c = await opened();
    c.type(FOOD, "", "change");
    expect(leave(c), "before the first answer").toBe(DOES_NOT_ASK);
    await serve(c, 0);
    c.type(FOOD, "");
    c.type("savings", "", "change");
    expect(leave(c), "after an answer with `live.saved` true").toBe(DOES_NOT_ASK);
  });

  it("an event that changes no field leaves the warning as it was: on", async () => {
    const c = await ready();
    c.type(FOOD, "10000");
    c.type(FOOD, "10000", "change");
    expect(leave(c), "updating").toBe(ASKS);
    c.clock.advanceTo(300);
    await serve(c, 1);
    c.type(FOOD, "10000", "change");
    expect(leave(c), "unsaved").toBe(ASKS);
  });
});

// ---- W110 ----

/** Results with a valid `live`: one that fits the page, and the two that give no new results. */
const VALID_LIVE: readonly (readonly [
  string,
  (live: LiveResult["live"]) => LiveResult["live"],
  string | null,
])[] = [
  ["that fits the page", (live) => live, null],
  [
    "of another baseline",
    (live) => ({ ...live, baseline: "0".repeat(64) }),
    REASONS.baselineChanged,
  ],
  [
    "with a line the page does not have",
    (live) => ({
      ...live,
      lines: [...live.lines, { name: "category.cat-new", text: "1", edited: false }],
    }),
    REASONS.other,
  ],
  [
    "with a table cell the page does not have",
    (live) => ({
      ...live,
      table: [
        ...live.table,
        { path: "difference.categories.cat-new.amount", text: "1", edited: false },
      ],
    }),
    REASONS.other,
  ],
];

describe.each(PLACES)("W110 after a shown result, %s", (_place, start, index) => {
  it.each(VALID_LIVE)(
    "`live.saved` true does not ask, `live.saved` false asks: a `live` %s",
    async (_name, change, reason) => {
      for (const saved of [true, false]) {
        const c = await start();
        await answerWith(c, index, (real) => ({ ...real, live: { ...change(real.live), saved } }));
        const { marks } = stateOf(c.doc);
        if (reason !== null) expect(stateOf(c.doc)).toEqual(noNewResults(reason));
        else expect(marks[0]).toBe(saved ? null : "Not saved yet");
        expect(leave(c), `saved ${String(saved)}`).toBe(saved ? DOES_NOT_ASK : ASKS);
      }
    },
  );
});

describe("W110 with the handler's own answers", () => {
  it("R4: a stored amount typed in another way does not ask", async () => {
    const c = await ready(lockedFood(1_000_050));
    await update(c, { [FOOD]: "1" });
    expect(leave(c)).toBe(ASKS);
    await update(c, { [FOOD]: "10000.5" });
    expect(leave(c)).toBe(DOES_NOT_ASK);
  });

  it("R10: after the baseline changed it asks while food differs, and not when food is emptied again", async () => {
    const c = await unsaved();
    const B = baselineDocumentB() as { fixed_costs: object[] };
    const fixed_costs = B.fixed_costs.map((x) => ({ ...x, monthly_ore: 1_100_000 }));
    c.h.baseline.answer = { ok: true, value: { ...B, fixed_costs } };
    await update(c, { [FOOD]: "20000" });
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.baselineChanged));
    expect(leave(c)).toBe(ASKS);
    const { live } = JSON.parse(await update(c, { [FOOD]: "" })) as LiveResult;
    expect(live.saved).toBe(true);
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.baselineChanged));
    expect(leave(c)).toBe(DOES_NOT_ASK);
  });
});

// ---- W111 ----

type Unhelpful = {
  readonly body: (real: LiveResult) => unknown;
  readonly status?: number;
  readonly type?: string;
  readonly reason: string;
};
const refusedText = (reason: string): string => {
  if (reason === "conflict") return REASONS.conflict;
  return reason === "session" ? REASONS.session : REASONS.other;
};
const UNHELPFUL: readonly (readonly [string, Unhelpful])[] = [
  [
    "`field-errors`",
    {
      body: () => ({ kind: "field-errors", errors: [{ field: FOOD, message: "Example rule." }] }),
      status: 422,
      reason: REASONS.fields,
    },
  ],
  [
    "`planner-error`",
    {
      body: () => ({ kind: "planner-error", revision: 2, lines: ["Example line"] }),
      reason: `${REASONS.planner}Example line`,
    },
  ],
  [
    "`baseline-error`",
    {
      body: () => ({ kind: "baseline-error", lines: ["Example line"] }),
      reason: REASONS.baselineError,
    },
  ],
  ...REFUSED_REASONS.map(
    (reason) =>
      [
        `\`refused\` ${reason}`,
        { body: () => ({ kind: "refused", reason }), status: 403, reason: refusedText(reason) },
      ] as const,
  ),
  ["text that is not JSON", { body: () => "<p>no</p>", reason: REASONS.other }],
  [
    "a saved result with another content type",
    {
      body: (real) => ({ ...real, live: { ...real.live, saved: true } }),
      type: "text/html; charset=utf-8",
      reason: REASONS.other,
    },
  ],
  ["JSON that is no answer", { body: () => ({ kind: "other" }), reason: REASONS.other }],
  [
    "a `result` without `live`",
    { body: (real) => ({ ...real, live: undefined }), reason: REASONS.other },
  ],
  [
    "a `result` with only `baseline` and `saved` true in `live`",
    {
      body: (real) => ({ ...real, live: { baseline: real.live.baseline, saved: true } }),
      reason: REASONS.other,
    },
  ],
  [
    "a `result` with the text `true` as `live.saved`",
    {
      body: (real) => ({ ...real, live: { ...real.live, saved: "true" } }),
      reason: REASONS.other,
    },
  ],
];

describe.each(PLACES)(
  "W111 an answer that does not say the amounts are saved asks, %s",
  (_place, start, index) => {
    it.each(UNHELPFUL)("%s", async (_name, { body, status, type, reason }) => {
      const c = await start();
      await answerWith(c, index, body, status, type);
      expect(stateOf(c.doc), "the answer is shown").toEqual(noNewResults(reason));
      expect(leave(c)).toBe(ASKS);
    });

    it("a failed request", async () => {
      const c = await start();
      sentCall(c, index).fail();
      await settle();
      expect(stateOf(c.doc), "the failure is shown").toEqual(noNewResults(REASONS.other));
      expect(leave(c)).toBe(ASKS);
    });
  },
);

describe("W111 with the handler's own answers", () => {
  it("R5: food `x` asks, with the message of T8", async () => {
    const c = await ready();
    await update(c, { [FOOD]: "x" });
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.fields));
    expect(leave(c)).toBe(ASKS);
  });

  it("amounts that are too large to calculate ask", async () => {
    const c = await ready();
    await update(c, { savings: "90071992547409,91", [FOOD]: "90071992547409,91" });
    expect(stateOf(c.doc).message).toContain("Amounts are too large to calculate");
    expect(leave(c)).toBe(ASKS);
  });
});

// ---- W112 ----

describe("W112 text left in the form, without any event in the form", () => {
  it("R9: the page of a refused edits post does not ask before the first answer, and asks after it", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [LOAN] }, 2);
    const refused = await post(h, at(SCN, "/edits"), { revision: "2", savings: "x" }, s);
    expect(refused.status).toBe(422);
    const c = startLive(h, s, refused.body);
    expect(leave(c)).toBe(DOES_NOT_ASK);
    await serve(c, 0);
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.fields));
    expect(leave(c)).toBe(ASKS);
  });

  it("the page of a refused edits post with a valid amount next to the refused one asks too, once the first is fixed", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [LOAN] }, 2);
    const fields = { revision: "2", savings: "x", [FOOD]: "10000" };
    const refused = await post(h, at(SCN, "/edits"), fields, s);
    expect(refused.status).toBe(422);
    const c = startLive(h, s, refused.body);
    await serve(c, 0);
    expect(leave(c)).toBe(ASKS);
    await update(c, { savings: "" });
    expect(stateOf(c.doc), "food is still not saved").toEqual(T1_STATE);
    expect(leave(c)).toBe(ASKS);
  });

  it.each(["30000", "x"])(
    "text %s that the browser left asks after the first answer",
    async (text) => {
      const c = await opened({}, (doc) => {
        for (const input of lineInputs(doc))
          if (input.getAttribute("name") === FOOD) input.value = text;
      });
      await serve(c, 0);
      expect(leave(c)).toBe(ASKS);
    },
  );
});

// ---- W113 ----

/** Each state of § Live updates, and the time before the first answer; whether the warning is on in it. */
const STATES: readonly (readonly [string, boolean, () => Promise<Live>])[] = [
  ["before the first answer", false, () => opened()],
  ["saved", false, () => ready()],
  [
    "updating, the request not sent",
    true,
    async () => {
      const c = await ready();
      c.type(FOOD, "10000");
      return c;
    },
  ],
  [
    "updating, the request sent",
    true,
    async () => {
      const c = await ready();
      await typeAll(c, { [FOOD]: "10000" });
      return c;
    },
  ],
  ["unsaved", true, unsaved],
  [
    "no new results",
    true,
    async () => {
      const c = await ready();
      await update(c, { [FOOD]: "x" });
      return c;
    },
  ],
];

describe("W113 submitting the edits form", () => {
  it.each(STATES)(
    "R6: the next leaving does not ask, and the one after it asks when the warning is on: %s",
    async (_name, on, start) => {
      const c = await start();
      submitEdits(c);
      expect(leave(c)).toBe(DOES_NOT_ASK);
      expect(leave(c)).toBe(on ? ASKS : DOES_NOT_ASK);
    },
  );

  it("each submit counts for one leaving, and two submits in a row for one too", async () => {
    const c = await unsaved();
    submitEdits(c);
    expect(leave(c)).toBe(DOES_NOT_ASK);
    submitEdits(c);
    submitEdits(c);
    expect(leave(c)).toBe(DOES_NOT_ASK);
    expect(leave(c)).toBe(ASKS);
  });

  it("a leaving with the warning off uses the submit up", async () => {
    const c = await opened({}, (doc) => {
      for (const input of lineInputs(doc))
        if (input.getAttribute("name") === FOOD) input.value = "10000";
    });
    submitEdits(c);
    expect(leave(c)).toBe(DOES_NOT_ASK);
    await serve(c, 0);
    expect(stateOf(c.doc)).toEqual(T1_STATE);
    expect(leave(c)).toBe(ASKS);
  });

  it("an answer between the submit and the leaving does not end it", async () => {
    const c = await ready();
    await typeAll(c, { [FOOD]: "10000" });
    submitEdits(c);
    await serve(c, 1);
    expect(stateOf(c.doc)).toEqual(T1_STATE);
    expect(leave(c)).toBe(DOES_NOT_ASK);
    expect(leave(c)).toBe(ASKS);
  });

  it("R8: a field change between the submit and the leaving makes that leaving ask", async () => {
    const c = await unsaved();
    submitEdits(c);
    c.type(FOOD, "11000");
    expect(leave(c)).toBe(ASKS);
  });

  it("a field changed and changed back after the submit makes that leaving ask too", async () => {
    const c = await unsaved();
    submitEdits(c);
    c.type(FOOD, "11000");
    c.type(FOOD, "10000");
    expect(leave(c)).toBe(ASKS);
  });

  it("an event that changes no field after the submit does not end it", async () => {
    const c = await unsaved();
    submitEdits(c);
    c.type(FOOD, "10000", "change");
    expect(leave(c)).toBe(DOES_NOT_ASK);
  });

  it("R7: after a submit of the Rename form a leaving asks", async () => {
    const c = await unsaved();
    fire(renameForm(c), "submit");
    expect(leave(c)).toBe(ASKS);
  });

  it("a submit of any other form of the page changes nothing: warning on, off, or the edits form submitted", async () => {
    const on = await unsaved();
    const off = await ready();
    expect(otherForms(on)).toContain(renameForm(on));
    expect(otherForms(on).length).toBeGreaterThan(1);
    for (const form of otherForms(on)) {
      const name = form.getAttribute("action") ?? "";
      fire(form, "submit");
      expect(leave(on), name).toBe(ASKS);
      submitEdits(on);
      fire(form, "submit");
      expect(leave(on), `${name} after the edits form`).toBe(DOES_NOT_ASK);
    }
    for (const form of otherForms(off)) {
      fire(form, "submit");
      expect(leave(off), form.getAttribute("action") ?? "").toBe(DOES_NOT_ASK);
    }
  });
});

// ---- W114 ----

describe("W114 a leaving changes nothing", () => {
  it.each(STATES)(
    "two in a row are alike, send nothing and leave the page as it was: %s",
    async (_name, on, start) => {
      const c = await start();
      const page = pageShape(c.doc);
      const values = lineInputs(c.doc).map((e) => e.value);
      const sent = c.net.calls.length;
      const waiting = c.clock.pending;
      const { set, removed, created, detached } = c.doc.record;
      const work = [set.length, removed.length, created.length, detached.length];
      expect(leave(c)).toBe(on ? ASKS : DOES_NOT_ASK);
      expect(leave(c)).toBe(on ? ASKS : DOES_NOT_ASK);
      await settle();
      expect(pageShape(c.doc)).toEqual(page);
      expect(lineInputs(c.doc).map((e) => e.value)).toEqual(values);
      expect([set.length, removed.length, created.length, detached.length]).toEqual(work);
      expect(c.net.calls).toHaveLength(sent);
      expect(c.clock.pending, "no timer is started or stopped").toBe(waiting);
    },
  );

  it("a request that was waiting is sent at its own time, and its answer is shown as usual", async () => {
    const c = await ready();
    c.type(FOOD, "10000");
    c.clock.advanceTo(200);
    expect(leave(c)).toBe(ASKS);
    c.clock.advanceTo(1_000);
    await settle();
    expect(c.net.calls.map((call) => call.at)).toEqual([0, 300]);
    expect(leave(c)).toBe(ASKS);
    await serve(c, 1);
    expect(stateOf(c.doc)).toEqual(T1_STATE);
  });

  it("the first answer is shown as usual after a leaving that did not ask", async () => {
    const c = await opened();
    expect(leave(c)).toBe(DOES_NOT_ASK);
    sentCall(c, 0).fail();
    await settle();
    expect(stateOf(c.doc)).toEqual(noNewResults(REASONS.other));
  });
});

// ---- W115 ----

describe("W115 the browser's beforeunload", () => {
  const ENTRY = "src/planner-web/client/planner.ts";
  const sources = moduleSources("planner-web").filter(({ file }) =>
    file.startsWith("src/planner-web/client/"),
  );

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is in client/planner.ts and in no other client file (comments left out)", () => {
    const using = sources.filter(({ text }) => stripComments(text).includes("beforeunload"));
    expect(using.map(({ file }) => file)).toEqual([ENTRY]);
  });

  it("is in the served planner.js and in no other served file", () => {
    const using = Object.entries(CLIENT_FILES).filter(([, js]) => js.includes("beforeunload"));
    expect(using.map(([name]) => name)).toEqual(["planner.js"]);
  });

  it("`ClientEnv` requires `addLeaveListener`, as in the SPEC", () => {
    const found: string[] = [];
    for (const { file, text } of sources) {
      const walk = (node: ts.Node): void => {
        if (
          ts.isPropertySignature(node) &&
          ts.isIdentifier(node.name) &&
          node.name.text === "addLeaveListener"
        )
          found.push(node.questionToken === undefined ? "required" : "optional");
        ts.forEachChild(node, walk);
      };
      walk(ts.createSourceFile(file, text, ts.ScriptTarget.ES2024));
    }
    expect(found).toEqual(["required"]);
  });

  it("the entry file listens to it once, and to no other event of the window", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [LOAN] }, 2);
    const doc: FakeDocument = domOf(await comparePageText(h, s));
    const clock = new FakeClock();
    const net = new FakeFetch(clock);
    const leaving = new FakeLeave();
    const types: string[] = [];
    vi.stubGlobal("document", doc);
    vi.stubGlobal("fetch", net.fetch);
    vi.stubGlobal("setTimeout", clock.setTimeout);
    vi.stubGlobal("clearTimeout", clock.clearTimeout);
    vi.stubGlobal(
      "FormData",
      class extends URLSearchParams {
        constructor(form: FakeElement) {
          super(formBody(form));
        }
      },
    );
    vi.stubGlobal(
      "addEventListener",
      (type: string, listener: Parameters<FakeLeave["addLeaveListener"]>[0]) => {
        types.push(type);
        leaving.addLeaveListener(listener);
      },
    );
    await import("./client/planner.js");
    expect(types).toEqual(["beforeunload"]);
    expect(net.calls).toHaveLength(1);
    expect(leaving.leave()).toBe(DOES_NOT_ASK);
    const food = doc.one(`input[name="${FOOD}"]`);
    food.value = "10000";
    fire(food, "input");
    expect(leaving.leave()).toBe(ASKS);
  });
});
