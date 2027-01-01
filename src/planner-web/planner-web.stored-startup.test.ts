// T174 planner-web: `runPlannerWeb` with a synthetic store that the test fills (src/planner-web/SPEC.md § Baseline from
// stored data, Startup and reading, Errors and log; criteria W128, W129, the last sentences of W131 and W132, stderr in
// W139, and the invariant on writes). The setup is example E2 of src/planner-baseline/SPEC.md, in
// tests/helpers/startup-stored.ts. The function `openStore` is wrapped with `vi.mock`, so that a test can see which
// calls the page makes. The current day has a file of its own: planner-web.stored-startup-day.test.ts.
import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { loanDocument } from "../../tests/helpers/baseline-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  elements,
  type HtmlElement,
  parsePage,
  readableText,
  textContent,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { at, kr, NBSP, postRoutes, SCN } from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BASELINE_ROUTES,
  type BaselineRoute,
  sourceRow,
  withAttribute,
} from "../../tests/helpers/planner-web-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { RawResponse } from "../../tests/helpers/raw-http.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  createScenario,
  editBaseline,
  get,
  getPage,
  installStartupGuards,
  post,
  postPreview,
  READY,
  type Running,
  type Setup,
  type Visitor,
} from "../../tests/helpers/startup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addLoanDocument,
  addRateFacts,
  addRecord,
  FACT_RATE,
  fill,
  INVALID_BALANCE,
  lastLogged,
  LOAN,
  lockStore,
  noted,
  type SetupEdits,
  setUpE2,
  sourcesOf,
  storedData,
  visit,
} from "../../tests/helpers/startup-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { rec } from "../../tests/helpers/stored-baseline.js";
import * as store from "../store/index.js";

vi.mock("../store/index.js", async (importOriginal) => {
  const real = await importOriginal<typeof store>();
  return { ...real, openStore: vi.fn(real.openStore) };
});

installStartupGuards();

/** For a run with a real store, a socket and many requests; the page waits up to one second for a lock. */
const PATIENCE_MS = 30_000;

type Open = { readonly run: Running; readonly visitor: Visitor; readonly calls: string[] };

/** Starts the page on the setup and signs in. `calls` gets every call that the page makes on its store. */
async function open(setup: Setup, clock?: { readonly now: number }): Promise<Open> {
  const calls: string[] = [];
  const { openStore } = await vi.importActual<typeof store>("../store/index.js");
  vi.mocked(store.openStore).mockImplementationOnce(async (options) => {
    const opened = await openStore(options);
    return opened.ok ? { ok: true, value: noted(opened.value, calls) } : opened;
  });
  return { ...(await visit(setup, clock)), calls };
}

/** `route` on another scenario than `SCN`; `path` is that of its page. */
const onScenario = ([name, method, target, fields]: BaselineRoute, path: string): BaselineRoute => [
  name,
  method,
  target.replace(at(SCN), path),
  fields,
];

function send(visitor: Visitor, [name, method, target, fields]: BaselineRoute) {
  if (method === "GET") return get(visitor, target);
  const sendIt = name.startsWith("preview-") ? postPreview : post;
  return sendIt(visitor, target, fields);
}

/** The paragraphs that say that a baseline is loaded. */
const loadedLines = (root: HtmlElement): string[] =>
  elements(root)
    .filter(({ tag }) => tag === "p")
    .map((e) => textContent(e).trim())
    .filter((text) => text.startsWith("Baseline loaded"));

/** `data-item` and the Amount cell of each row on the list page, loaded again. */
const amountsOf = async (visitor: Visitor): Promise<unknown[]> =>
  (await sourcesOf(visitor)).rows.map(([key, , amount]) => [key, amount]);

/** The calls that read what a baseline could be made of. */
const baselineCalls = (calls: readonly string[]): string[] =>
  calls.filter((call) => /^(?:imports|loanBalances)\./.test(call));

/** The amounts of E2 by item, with some of them replaced. */
const amounts = (over: Readonly<Record<string, string>> = {}): [string, string][] =>
  Object.entries({
    "incomes.inc-pay": `${kr(3_033_333)} a month`,
    "debts.loan-001": kr(12_000_000),
    "fixedCosts.fc-club": `${kr(20_000)} a month`,
    "fixedCosts.fc-rent": `${kr(1_000_000)} a month`,
    "categories.cat-food": `${kr(400_000)}; ${kr(450_000)}; ${kr(450_000)}`,
    "categories.unsorted": `${kr(0)}; ${kr(0)}; ${kr(70_000)}`,
    "borrowers.b1": `${kr(60_000_000)} a year, other debt ${kr(0)}`,
    ...over,
  });

describe("W128 without stored_baseline", { timeout: PATIENCE_MS }, () => {
  it.each<[string, SetupEdits]>([
    ["with a planner_baseline section", { "planner_web.stored_baseline": null }],
    ["without one", { "planner_web.stored_baseline": null, planner_baseline: null }],
  ])(
    "%s, the page uses the file alone and reads no imported record or loan balance",
    async (_name, edits) => {
      const setup = await setUpE2(edits);
      await fill(setup);
      const { visitor, calls } = await open(setup);
      expect(loadedLines(await getPage(visitor, "/"))).toEqual(["Baseline loaded"]);
      let path = "";
      for (const route of BASELINE_ROUTES) {
        path = await createScenario(visitor, "Example");
        const { status, body } = await send(visitor, onScenario(route, path));
        expect(status, route[0]).toBe(["edits", "change-add"].includes(route[0]) ? 303 : 200);
        expect(body, route[0]).not.toContain("data-baseline-sources");
        expect(body, route[0]).not.toContain("data-baseline-note");
      }
      // The rent is only in the store and the club only in the file.
      const form = await get(visitor, `${path}/changes/new?kind=remove-fixed-cost`);
      expect(form.body).toContain("fc-club");
      expect(form.body).not.toContain("fc-rent");
      expect(calls, "the page did use its store").toContain("scenarios.list");
      expect(baselineCalls(calls)).toEqual([]);
    },
  );
});

describe("W129 with stored_baseline {}", { timeout: PATIENCE_MS }, () => {
  it("the list page shows the amounts of the records, the loan balance and the file", async () => {
    const setup = await setUpE2();
    await fill(setup);
    const { visitor } = await open(setup);
    expect(loadedLines(await getPage(visitor, "/"))).toEqual([
      "Baseline loaded from stored data and the baseline file",
    ]);
    expect(await amountsOf(visitor)).toEqual(amounts());
    const block = await sourcesOf(visitor);
    expect(block.months).toBe("Months used: 2026-02, 2026-03, 2026-04 (3 of 3 wanted).");
    expect(sourceRow(block, "debts.loan-001").slice(3)).toEqual([
      `Entered loan balance, rate 6${NBSP}% from the config`,
      "2026-04-30",
      "",
    ]);
  });

  it("the start itself reads no stored data, and each page load reads it all again", async () => {
    const setup = await setUpE2();
    await fill(setup);
    const { visitor, calls } = await open(setup);
    // Signing in loads the list page once, and nothing else has read the data so far.
    const atLogin = baselineCalls(calls);
    calls.length = 0;
    await getPage(visitor, "/");
    expect(baselineCalls(calls).length).toBeGreaterThan(0);
    expect(atLogin).toEqual(baselineCalls(calls));
  });

  it("a record, a loan balance and an amount in the file saved during the run are in the next page load", async () => {
    const setup = await setUpE2();
    await fill(setup);
    const { visitor } = await open(setup);
    expect(await amountsOf(visitor)).toEqual(amounts());

    await addRecord(setup, rec("2026-04-14", -100_000, { name: "EXAMPLE GROCER" }), "r-new");
    const food = {
      "categories.cat-food": `${kr(400_000)}; ${kr(450_000)}; ${kr(550_000)}`,
    };
    expect(await amountsOf(visitor)).toEqual(amounts(food));

    await addLoanDocument(setup, loanDocument(LOAN, "2026-05-05", 11_800_000));
    const loan = { "debts.loan-001": kr(11_800_000) };
    expect(await amountsOf(visitor)).toEqual(amounts({ ...food, ...loan }));

    editBaseline(setup, (doc) => {
      doc.fixed_costs = [{ id: "fc-club", label: "club", monthly_ore: 25_000 }];
    });
    const club = { "fixedCosts.fc-club": `${kr(25_000)} a month` };
    expect(await amountsOf(visitor)).toEqual(amounts({ ...food, ...loan, ...club }));
  });

  it("with a store that has nothing imported the start succeeds, and the page says so", async () => {
    const { run, visitor } = await open(await setUpE2());
    expect(run.err).toContain(READY);
    const { months, rows, lines } = await sourcesOf(visitor);
    expect(months).toBe("No months used: an account on budget has not been imported.");
    expect(rows.map(([key]) => key)).toEqual(["fixedCosts.fc-club", "borrowers.b1"]);
    // Each with the label of its rule, or the nickname of the loan.
    expect([...lines].sort()).toEqual([
      "example loan: no loan balance is entered",
      "food: no months to use",
      "pay: no months to use",
      "rent: no months to use",
    ]);
  });
});

describe("W132 with a real store", { timeout: PATIENCE_MS }, () => {
  it("a stored loan balance that is not valid gives the stored-invalid line, and the start succeeds", async () => {
    const setup = await setUpE2();
    await fill(setup, { balances: [] });
    await addLoanDocument(setup, INVALID_BALANCE);
    const { run, visitor } = await open(setup);
    const root = await getPage(visitor, "/");
    expect(readableText(root)).toContain("Stored data is not valid (loan balances of loan-001)");
    expect(loadedLines(root)).toEqual([]);
    expect(withAttribute(root, "data-baseline-sources")).toEqual([]);
    expect(lastLogged(run)).toMatchObject({ route: "list", status: 200, event: "baseline-error" });
  });

  it("while another connection holds an exclusive lock the list page is 500 with storage-error, and the next load after it works", async () => {
    const setup = await setUpE2();
    await fill(setup);
    const { run, visitor, calls } = await open(setup);
    calls.length = 0;
    const unlock = lockStore(setup);
    let locked: RawResponse;
    try {
      locked = await get(visitor, "/");
    } finally {
      unlock();
    }
    expect(locked.status).toBe(500);
    expect(readableText(parsePage(locked.body))).toContain("The scenarios are not available.");
    expect(lastLogged(run)).toMatchObject({ route: "list", status: 500, event: "storage-error" });
    expect(calls, "nothing for the baseline is read").toEqual(["scenarios.list"]);

    expect(await amountsOf(visitor)).toEqual(amounts());
    expect(lastLogged(run)).toMatchObject({ route: "list", status: 200, event: null });
  });
});

describe("W139 stderr", { timeout: PATIENCE_MS }, () => {
  it("has no label, id, day, amount or fact id of the baseline, also with an exception and a baseline error", async () => {
    const setup = await setUpE2({
      "loans[0].nickname": "viewmarker loan",
      "loans[0].rate": FACT_RATE,
      "planner_baseline.incomes[0].label": "viewmarker pay",
      "planner_baseline.categories[0].id": "viewmarker-food",
    });
    addRateFacts(setup, "2026-06-30", "2026-07-01");
    await fill(setup);
    // The last instant of 9999 in Oslo, the time zone of the setup. One millisecond later there is no day.
    const clock = { now: Date.UTC(10_000, 0, 1) - 3_600_001 };
    const { run, visitor } = await open(setup, clock);
    const path = await createScenario(visitor, "Example");
    const visitAll = async (): Promise<void> => {
      for (const route of BASELINE_ROUTES) await send(visitor, onScenario(route, path));
    };
    const { body } = await get(visitor, "/");
    for (const shown of [
      ...["viewmarker loan", "viewmarker pay", "categories.viewmarker-food"],
      ...["synthetic.rate.p2", "2026-04-30", kr(12_000_000)],
    ])
      expect(body, "the page shows it").toContain(shown);
    await visitAll();

    clock.now += 1;
    expect((await get(visitor, "/")).status).toBe(500);
    expect(lastLogged(run)).toMatchObject({ event: "internal-error" });
    await visitAll();

    // A booked record without a booking day, which an import never stores.
    clock.now -= 1;
    const noDay = { ...rec("2026-04-14", -123_400), bookingDate: null };
    await addRecord(setup, noDay, "viewmarker-record");
    expect((await get(visitor, "/")).body).toContain(
      "Stored data is not valid (records of acc-001)",
    );
    expect(lastLogged(run)).toMatchObject({ event: "baseline-error" });
    await visitAll();

    const lines = run.err.filter((line) => line !== READY);
    expect(lines.length).toBeGreaterThan(3 * BASELINE_ROUTES.length);
    for (const line of lines) {
      const keys = Object.keys(JSON.parse(line) as object);
      expect(keys).toEqual(["method", "route", "status", "event"]);
      // The last two parts are an amount in øre and one as the page writes it.
      expect(line).not.toMatch(
        /viewmarker|synthetic\.rate|loan-001|acc-00|inc-pay|\d{4}-\d{2}|\d{4,}|\d\s\d{3}/,
      );
    }
  });
});

describe("(T132) invariant: no request writes a baseline, a record, a loan balance or an imported day", {
  timeout: PATIENCE_MS,
}, () => {
  /** All that the page may call on its store. Only the scenarios have a method here that writes. */
  const MAY_CALL = [
    ...["imports.state", "imports.records", "imports.balances", "loanBalances.list"],
    ...["scenarios.list", "scenarios.get"],
    ...["scenarios.create", "scenarios.update", "scenarios.remove"],
  ];
  /** The routes that write a scenario; W131 names those that need no baseline. */
  const REPAIRS = ["create", "rename", "duplicate", "delete", "change-delete", "change-move"];
  const NEED_BASELINE = ["edits", "change-add"];
  /** Those of them that give the scenario its next revision. */
  const UPDATES = ["rename", "change-delete", "change-move", ...NEED_BASELINE];

  /** Every route that reads or writes a scenario or the baseline, on the scenario `SCN`. */
  const ROUTES: readonly BaselineRoute[] = [
    ...BASELINE_ROUTES,
    ["delete-confirm", "GET", at(SCN, "/delete"), {}],
    ...postRoutes(SCN)
      .filter(([name]) => REPAIRS.includes(name))
      .map(
        ([name, target, fields]): BaselineRoute => [
          name as BaselineRoute[0],
          "POST",
          target,
          fields,
        ],
      ),
  ];

  /** Requests that are right and requests with an old, a later or no revision, or a wrong CSRF token. */
  const requestArb = fc.record({
    route: fc.constantFrom(...ROUTES),
    revision: fc.constantFrom("same", "same", "same", "older", "later", "none"),
    goodToken: fc.constantFrom(true, true, true, true, false),
  });

  it.each<[string, (setup: Setup) => Promise<void>, string | null]>([
    ["a filled store", (setup) => fill(setup), null],
    [
      "a loan balance that is not valid",
      async (setup) => {
        await fill(setup, { balances: [] });
        await addLoanDocument(setup, INVALID_BALANCE);
      },
      "baseline-error",
    ],
  ])("property: with %s", async (_name, prepare, event) => {
    const setup = await setUpE2();
    await prepare(setup);
    const { run, visitor, calls } = await open(setup);
    expect(lastLogged(run)).toMatchObject({ route: "list", event });
    const kept = async (): Promise<unknown[]> => [
      await storedData(setup),
      readFileSync(setup.baselinePath, "utf8"),
    ];
    const before = await kept();
    const seen = new Map<string, Set<number>>();

    await fc.assert(
      fc.asyncProperty(fc.array(requestArb, { minLength: 4, maxLength: 12 }), async (requests) => {
        const path = await createScenario(visitor, "Example");
        let current = 1;
        // With a baseline the scenario starts with two changes, so that one can be deleted or moved.
        for (const label of event === null ? ["first", "second"] : []) {
          const cost = { kind: "add-fixed-cost", label, monthly: "300", revision: String(current) };
          expect((await post(visitor, `${path}/changes`, cost)).status).toBe(303);
          current += 1;
        }
        for (const { route, revision, goodToken } of requests) {
          const [name, method, target, fields] = onScenario(route, path);
          const sent = { same: current, older: current - 1, later: current + 1, none: "" }[
            revision
          ];
          const { status } = await send(
            { ...visitor, csrf: goodToken ? visitor.csrf : "not-the-token" },
            [
              name,
              method,
              target,
              "revision" in fields ? { ...fields, revision: String(sent) } : fields,
            ],
          );
          if (status === 303 && UPDATES.includes(name)) current += 1;
          seen.set(name, (seen.get(name) ?? new Set()).add(status));
        }
        expect(await kept()).toEqual(before);
      }),
      { seed: 174, numRuns: 60 },
    );

    expect([...new Set(calls)].filter((call) => !MAY_CALL.includes(call))).toEqual([]);
    expect(calls).toContain("loanBalances.list");
    // Every route was tried, and each one that writes was refused at least once and, where it can, succeeded.
    for (const [name] of ROUTES) expect(seen.has(name), name).toBe(true);
    // Without a baseline no change can be added, so there is none to delete or to move.
    const works = event === null ? [...REPAIRS, ...NEED_BASELINE] : REPAIRS.slice(0, 4);
    for (const name of works) expect([...(seen.get(name) ?? [])], name).toContain(303);
    for (const name of [...REPAIRS, ...NEED_BASELINE])
      expect(Math.max(...(seen.get(name) ?? [])), name).toBeGreaterThanOrEqual(400);
  });
});
