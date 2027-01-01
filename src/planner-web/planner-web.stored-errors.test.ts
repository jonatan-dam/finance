// T174 planner-web: when the stored part of the baseline is called, and what a page says when it fails
// (src/planner-web/SPEC.md § Baseline from stored data, Startup and reading, Errors and log; criteria W131 and W132,
// example S9). The parts with a real store are in the startup tests. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { parsePage, readableText, textContent } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { unwrap } from "../../tests/helpers/planner.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineDocumentB,
  baselineFails,
  cells,
  type Harness,
  page,
  post,
  postRoutes,
  SCN,
  seed,
  type Session,
  signedIn,
  TWO_COSTS,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BASELINE_ROUTES,
  type FakeStored,
  fakeStored,
  PROBLEM_LINES,
  routesNamed,
  sourceBlock,
  viewV,
  visit,
  withAttribute,
} from "../../tests/helpers/planner-web-stored.js";
import { parseBaseline } from "./index.js";

const LOADED = "Baseline loaded from stored data and the baseline file";
const [LIST] = routesNamed("list") as [(typeof BASELINE_ROUTES)[number]];
const WRITES = routesNamed("edits", "change-add");
const REPAIRS = ["create", "rename", "duplicate", "delete", "change-delete", "change-move"];

type World = { readonly h: Harness; readonly s: Session; readonly stored: FakeStored };

/** A live session and a stored scenario; the calls that the login made are not counted. */
async function world(over: Parameters<typeof seed>[1] = {}): Promise<World> {
  const stored = fakeStored();
  const { h, s } = await signedIn({ stored: stored.source });
  seed(h, over);
  stored.calls.length = 0;
  h.baseline.reads = 0;
  return { h, s, stored };
}

const eventOf = ({ h }: World) => h.logs.at(-1)?.event;
/** How often the file was read and `stored` was called. */
const callsOf = ({ h, stored }: World): number[] => [h.baseline.reads, stored.calls.length];

describe("W131 a request that needs the baseline reads the file and then calls stored", () => {
  it.each(BASELINE_ROUTES)(
    "%s: each once, with exactly the plan of parseBaseline",
    async (...route) => {
      const readsBefore: number[] = [];
      const fake = fakeStored();
      const { h, s } = await signedIn({
        stored: (manual) => {
          readsBefore.push(h.baseline.reads);
          return fake.source(manual);
        },
      });
      seed(h);
      readsBefore.length = 0;
      fake.calls.length = 0;
      h.baseline.reads = 0;
      expect((await visit(h, s, route)).status).toBeLessThan(400);
      expect(readsBefore, "one call, after the file is read").toEqual([1]);
      expect(h.baseline.reads).toBe(1);
      expect(fake.calls).toEqual([unwrap(parseBaseline(baselineDocumentB()))]);
    },
  );

  it("nothing is kept: the next request reads both again and shows the changed file and view", async () => {
    const w = await world();
    await page(w.h, "/", w.s);
    const document = baselineDocumentB() as { fixed_costs: { monthly_ore: number }[] };
    for (const cost of document.fixed_costs) cost.monthly_ore = 1_100_000;
    w.h.baseline.answer = { ok: true, value: document };
    w.stored.answer = viewV({ loanAbsent: "no-balance" });
    const block = sourceBlock(await page(w.h, "/", w.s));
    expect(block.lines[0]).toBe("example loan: no loan balance is entered");
    expect(callsOf(w)).toEqual([2, 2]);
    expect(w.stored.calls.map((plan) => plan.fixedCosts.map(({ monthly }) => monthly))).toEqual([
      [1_000_000, 200_000],
      [1_100_000, 1_100_000],
    ]);
  });

  it.each(["missing", "unreadable", "invalid-json", "not valid"] as const)(
    "with a file that is %s, stored is not called and nothing of a view is shown",
    async (kind) => {
      const w = await world();
      // With a good file the same handler does call stored.
      await visit(w.h, w.s, LIST);
      expect(callsOf(w)).toEqual([1, 1]);
      if (kind === "not valid") w.h.baseline.answer = { ok: true, value: { version: 2 } };
      else baselineFails(w.h, kind);
      for (const [i, route] of BASELINE_ROUTES.entries()) {
        const { body } = await visit(w.h, w.s, route);
        expect(callsOf(w), route[0]).toEqual([i + 2, 1]);
        expect(eventOf(w), route[0]).toBe("baseline-error");
        expect(body, route[0]).not.toContain("data-baseline-");
        expect(body, route[0]).not.toContain(LOADED);
      }
      expect(w.h.repo.writes).toEqual([]);
    },
  );

  it.each([
    ["a view", viewV()],
    ["a problem", { kind: "storage", part: "records", id: "acc-001" }],
    ["an exception", new Error("synthetic exception text")],
  ] as const)(
    "the repairs succeed without a call to either, when stored would give %s",
    async (_what, answer) => {
      const repairs = postRoutes(SCN).filter(([route]) => REPAIRS.includes(route));
      expect(repairs).toHaveLength(REPAIRS.length);
      for (const [route, target, fields] of repairs) {
        const w = await world({ changes: TWO_COSTS });
        await visit(w.h, w.s, LIST);
        expect(callsOf(w), "the list calls both").toEqual([1, 1]);
        w.stored.answer = answer;
        expect((await post(w.h, target, fields, w.s)).status, route).toBe(303);
        expect(w.h.repo.writes, route).toHaveLength(1);
        expect(callsOf(w), route).toEqual([1, 1]);
        expect(eventOf(w), route).toBeNull();
      }
    },
  );
});

describe("W132 a problem of stored is a baseline error", () => {
  it.each(PROBLEM_LINES)("%o on the list, compare and change-form pages", async (problem, line) => {
    const w = await world();
    w.stored.answer = problem;
    for (const route of routesNamed("list", "show", "change-form")) {
      const response = await visit(w.h, w.s, route);
      const root = parsePage(response.body);
      expect(response.status, route[0]).toBe(200);
      expect(eventOf(w), route[0]).toBe("baseline-error");
      expect(readableText(root), route[0]).toContain(line);
      expect(cells(root), route[0]).toEqual({});
      for (const name of ["data-baseline-sources", "data-baseline-note"])
        expect(withAttribute(root, name), `${route[0]}: ${name}`).toEqual([]);
      expect(textContent(root), route[0]).not.toContain("Baseline loaded");
    }
  });

  it.each(PROBLEM_LINES)(
    "%o refuses edits and change-add with 422, and nothing is written",
    async (problem, line) => {
      const w = await world();
      w.stored.answer = problem;
      const before = w.h.repo.stored(SCN);
      for (const route of WRITES) {
        const response = await visit(w.h, w.s, route);
        const root = parsePage(response.body);
        expect(response.status, route[0]).toBe(422);
        expect(eventOf(w), route[0]).toBe("baseline-error");
        expect(readableText(root), route[0]).toContain(line);
        expect(cells(root), route[0]).toEqual({});
      }
      expect(w.h.repo.writes).toEqual([]);
      expect(w.h.repo.stored(SCN)).toEqual(before);
    },
  );

  it.each(PROBLEM_LINES)(
    "%o is baseline-error with that line in the JSON routes",
    async (problem, line) => {
      const w = await world();
      w.stored.answer = problem;
      const statuses: number[] = [];
      for (const route of routesNamed("evaluation", "preview-edits", "preview-change")) {
        const response = await visit(w.h, w.s, route);
        statuses.push(response.status);
        expect(JSON.parse(response.body), route[0]).toEqual({
          kind: "baseline-error",
          lines: [line],
        });
        expect(eventOf(w), route[0]).toBe("baseline-error");
      }
      expect(statuses).toEqual([200, 422, 422]);
    },
  );

  it("the id of a problem is escaped", async () => {
    const w = await world();
    const id = `<i>&"'`;
    w.stored.answer = { kind: "manual-history-empty", id };
    for (const route of routesNamed("list", "show")) {
      const { body } = await visit(w.h, w.s, route);
      expect(body, route[0]).not.toContain("<i>");
      expect(readableText(parsePage(body)), route[0]).toContain(
        `Baseline file: the category ${id} has no past months`,
      );
    }
  });

  it("an exception from stored is 500 with internal-error on every route, and nothing is written", async () => {
    const w = await world();
    w.stored.answer = new Error("synthetic exception text");
    for (const route of BASELINE_ROUTES) {
      const response = await visit(w.h, w.s, route);
      expect(response.status, route[0]).toBe(500);
      expect(response.body, route[0]).not.toContain("synthetic exception text");
      expect(eventOf(w), route[0]).toBe("internal-error");
    }
    expect(w.h.repo.writes).toEqual([]);
  });

  it("a storage error of the scenario repository is 500 with storage-error, before the file and stored", async () => {
    const w = await world();
    await visit(w.h, w.s, LIST);
    expect(callsOf(w), "the list calls both when the scenarios can be read").toEqual([1, 1]);
    for (const op of ["list", "get"] as const) w.h.repo.failures[op] = { kind: "storage" };
    for (const route of BASELINE_ROUTES) {
      expect((await visit(w.h, w.s, route)).status, route[0]).toBe(500);
      expect(eventOf(w), route[0]).toBe("storage-error");
      expect(callsOf(w), route[0]).toEqual([1, 1]);
    }
  });

  it("a storage error of the write comes after both reads: 500 with storage-error, and nothing is written", async () => {
    const w = await world();
    w.h.repo.failures.update = { kind: "storage" };
    const before = w.h.repo.stored(SCN);
    for (const [i, route] of WRITES.entries()) {
      expect((await visit(w.h, w.s, route)).status, route[0]).toBe(500);
      expect(eventOf(w), route[0]).toBe("storage-error");
      expect(callsOf(w), route[0]).toEqual([i + 1, i + 1]);
    }
    expect(w.h.repo.stored(SCN)).toEqual(before);
  });
});

describe("W132 a store that cannot be read (example S9)", () => {
  it("the scenarios, then the stored records, then neither", async () => {
    const w = await world({ name: "Still listed" });
    const list = async (status: number): Promise<string> => {
      const response = await visit(w.h, w.s, LIST);
      expect(response.status).toBe(status);
      return readableText(parsePage(response.body));
    };

    w.h.repo.failures.list = { kind: "storage" };
    expect(await list(500)).toContain("The scenarios are not available.");
    expect([eventOf(w), ...callsOf(w)]).toEqual(["storage-error", 0, 0]);

    delete w.h.repo.failures.list;
    w.stored.answer = { kind: "storage", part: "records", id: "acc-001" };
    const problem = await list(200);
    expect(problem).toContain(
      "Stored data could not be read (records of acc-001). Reload the page to try again.",
    );
    expect(problem).toContain("Still listed");
    expect([eventOf(w), ...callsOf(w)]).toEqual(["baseline-error", 1, 1]);

    w.stored.answer = viewV();
    expect(await list(200)).toContain(LOADED);
    expect([eventOf(w), ...callsOf(w)]).toEqual([null, 2, 2]);
    expect(at(SCN)).toContain(w.h.repo.stored(SCN).id);
  });
});
