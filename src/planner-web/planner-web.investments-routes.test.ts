// T214 planner-web: the routes of the investment pages, and that they and the planner do not depend on each other
// (src/planner-web/SPEC.md § Investments, Investment routes; criteria W116, W117 and W118, example J8). The exports and
// imports of W116 are in planner-web.exports.test.ts. Every fund, day and amount is synthetic.
import { describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { formsTo, parsePage, textLines } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fund, noFund, stored } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fundPath,
  J1,
  linksIn,
  OVERVIEW,
  overviewOf,
} from "../../tests/helpers/planner-web-investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fakeStored, routesNamed, visit } from "../../tests/helpers/planner-web-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineFails,
  expectSecurityHeaders,
  get,
  header,
  type Headers,
  IDLE_MS,
  type LoggedRoute,
  pendingLogin,
  post,
  request,
  SCN,
  seed,
  type Session,
  setUp,
  signedIn,
  tour,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";
import type { LogEvent, RepositoryError } from "./index.js";

const FUND_A = fundPath("fund-a");
/** The two pages and their routes. */
const PAGES = [
  [OVERVIEW, "investments"],
  [FUND_A, "investment-fund"],
] as const;
const ERROR_KINDS = [
  "not-found",
  "already-exists",
  "revision-conflict",
  "storage",
] as const satisfies readonly RepositoryError["kind"][];

describe("W116 the types of § Investments", () => {
  it("PlannerWebDeps requires investmentEntries, and RouteName and LogEvent have exactly the names of the SPEC", () => {
    const errors = typeErrors(
      "src/planner-web/w116-type-check.virtual.ts",
      `import type { IsoDate } from "../core/index.js";
import type { InvestmentEntryRepository, LogEvent, PlannerWebDeps, RouteName } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const a: Equal<
  Pick<PlannerWebDeps, "investmentEntries" | "today">,
  { readonly investmentEntries: InvestmentEntryRepository; readonly today: () => IsoDate }
> = true;
const b: Equal<
  RouteName,
  | "login" | "logout" | "style" | "list" | "create" | "show" | "rename" | "duplicate"
  | "delete-confirm" | "delete" | "change-form" | "change-add" | "change-delete" | "change-move" | "edits"
  | "client-script" | "evaluation" | "preview-edits" | "preview-change"
  | "investments" | "investment-fund"
  | "investment-fund-form" | "investment-fund-add" | "investment-entry-form" | "investment-entry-add"
  | "investment-entry-edit-form" | "investment-entry-edit"
  | "investment-entry-withdraw-form" | "investment-entry-withdraw"
> = true;
const c: Equal<
  LogEvent,
  | "login" | "login-refused" | "logout" | "session-expired" | "host-refused" | "csrf-refused"
  | "baseline-error" | "storage-error" | "internal-error" | "investments-error"
> = true;
export {};`,
    );
    expect(errors).toEqual([]);
  }, 60_000);
});

// ---- W117 ----

/** Sends one request and gives the response; checks the status, the one log entry and the security headers. */
async function expectAnswer(
  { h, s }: { readonly h: Awaited<ReturnType<typeof signedIn>>["h"]; readonly s: Session | null },
  [method, target, headers = {}]: readonly [string, string, Headers?],
  [status, route, event = null]: readonly [number, LoggedRoute, (LogEvent | null)?],
) {
  const name = `${method} ${target}`;
  const before = h.logs.length;
  const response = await h.web.handle(request(method, target, s, headers));
  expect(response.status, name).toBe(status);
  const logged = method === "GET" || method === "POST" ? method : "OTHER";
  expect(h.logs.slice(before), name).toEqual([{ method: logged, route, status, event }]);
  expectSecurityHeaders(response, name);
  expect(header(response, "content-type"), name).toBe("text/html; charset=utf-8");
  return response;
}

describe("W117 routes (J8)", () => {
  it.each(PAGES)("GET %s gives 200, and a query string has no meaning", async (target, route) => {
    const world = await signedIn({ investments: J1 });
    const { body } = await expectAnswer(world, ["GET", target], [200, route]);
    for (const query of ["?x=1", "?", "?token=no&kind=fund", "?/investments/funds/fund-d"]) {
      const other = await expectAnswer(world, ["GET", `${target}${query}`], [200, route]);
      expect(other.body, query).toBe(body);
    }
  });

  it.each(PAGES)(
    "GET %s without a session gives 401, and nothing of the entries is in the answer",
    async (target, route) => {
      const h = setUp({ investments: J1 });
      const unknown = { cookie: `planner_session=${"A".repeat(43)}`, csrf: "" };
      for (const s of [null, unknown])
        for (const query of ["", "?x=1"]) {
          const { body } = await expectAnswer({ h, s }, ["GET", `${target}${query}`], [401, route]);
          expect(body).not.toMatch(/Example fund|fund-[abc]|Stocks|\bkr\b|20(?:29|30)-|data-/);
        }
      expect(h.investments.calls).toEqual([]);
    },
  );

  it.each(PAGES)(
    "GET %s with an expired session gives 401 and session-expired",
    async (...page) => {
      const [target, route] = page;
      const { h, s } = await signedIn({ investments: J1 });
      h.clock.now += IDLE_MS + 1;
      const answer = [401, route, "session-expired"] as const;
      const { body } = await expectAnswer({ h, s }, ["GET", target], answer);
      expect(body).not.toMatch(/Example fund|fund-[abc]|Stocks|\bkr\b|20(?:29|30)-|data-/);
    },
  );

  it.each(PAGES)(
    "GET %s with an unknown host gives 421 before every other check",
    async (target) => {
      const { h, s } = await signedIn({ investments: J1 });
      const host = { host: "attacker.example" };
      for (const session of [s, null])
        for (const method of ["GET", "POST"])
          await expectAnswer(
            { h, s: session },
            [method, target, host],
            [421, "unmatched", "host-refused"],
          );
    },
  );

  it.each(PAGES)(
    "POST, PUT and HEAD to %s give 405 with Allow: GET, also without a session",
    async (target, route) => {
      const { h, s } = await signedIn({ investments: J1 });
      for (const session of [s, null])
        for (const method of ["POST", "PUT", "HEAD", "DELETE"]) {
          const response = await expectAnswer({ h, s: session }, [method, target], [405, route]);
          expect(header(response, "allow"), method).toBe("GET");
        }
    },
  );

  it.each([
    "/investments/",
    "/investments/fund-a",
    "/investments/funds",
    "/investments/funds/",
    "/investments/funds/Fund-A",
    "/investments/funds/-a",
    "/investments/funds/%66und-a",
    "/investments/funds/fund-a/",
    "/investments/funds/fund_a",
    "/Investments",
    `/investments/funds/${"a".repeat(65)}`,
  ])("GET %s is an unknown path: 404 and unmatched", async (target) => {
    const world = await signedIn({ investments: J1 });
    // The same handler does know the path of fund A.
    await expectAnswer(world, ["GET", FUND_A], [200, "investment-fund"]);
    await expectAnswer(world, ["GET", target], [404, "unmatched"]);
  });

  it("an id of 1 and of 64 characters is a fund's path, whether there is such a fund or not", async () => {
    const world = await signedIn({ investments: J1 });
    const ids = ["0", "a".repeat(64), "9--"];
    for (const id of ids)
      await expectAnswer(world, ["GET", fundPath(id)], [404, "investment-fund"]);
    world.h.investments.documents = ids.map((fundId) =>
      stored({ ...fund("A"), fundId, fund: { name: `Example ${fundId}`, group: null } }),
    );
    for (const id of ids)
      await expectAnswer(world, ["GET", fundPath(id)], [200, "investment-fund"]);
  });

  it("a fund that was never entered and one that was withdrawn give 404 with the route investment-fund", async () => {
    const world = await signedIn({ investments: J1 });
    const unknownPath = await expectAnswer(world, ["GET", "/nowhere"], [404, "unmatched"]);
    const check = async (id: string): Promise<void> => {
      const { body } = await expectAnswer(world, ["GET", fundPath(id)], [404, "investment-fund"]);
      const root = parsePage(body);
      // As for an unknown path, with the logout form.
      for (const line of textLines(parsePage(unknownPath.body)))
        expect(textLines(root), id).toContain(line);
      expect(formsTo(root, "/logout"), id).toHaveLength(1);
      expect(body, id).not.toMatch(/Example fund|data-figure|data-mark/);
    };
    await check("fund-d");
    await expectAnswer(world, ["GET", FUND_A], [200, "investment-fund"]);
    world.h.investments.documents = [...J1, stored(noFund("A"))];
    await check("fund-a");
    await expectAnswer(world, ["GET", fundPath("fund-b")], [200, "investment-fund"]);
  });
});

// ---- W118 ----

describe("W118 the entries are read by the two investment pages only", () => {
  // Amended by T216 and T218: a request that reaches a form route calls list once too, and a POST that saves calls add.
  it("over every route: add is called only by a form that saves, and list once for each request that reaches an investment page or form", async () => {
    const { steps } = await tour();
    const reached = { pages: 0, forms: 0, saved: 0 };
    for (const { name, expected, entryCalls } of steps) {
      const { route, status } = expected;
      const isPage = route === "investments" || route === "investment-fund";
      const isForm =
        /^investment-(?:(?:fund|entry)-(?:form|add)|entry-(?:edit|withdraw)(?:-form)?)$/.test(
          route,
        );
      const reaches = (isPage || isForm) && ![401, 405].includes(status);
      const saves = ["new fund", "entry", "edit", "withdraw"].includes(name);
      if (reaches) reached[isPage ? "pages" : "forms"] += 1;
      if (saves) reached.saved += 1;
      expect(entryCalls, name).toEqual([...(reaches ? ["list"] : []), ...(saves ? ["add"] : [])]);
    }
    expect(reached).toEqual({ pages: 8, forms: 15, saved: 4 });

    // The routes that the tour leaves out.
    const { h: other, s } = await signedIn({ investments: J1 });
    seed(other);
    for (const route of routesNamed("evaluation", "preview-edits", "preview-change"))
      expect((await visit(other, s, route)).status, route[0]).toBe(200);
    expect((await get(other, "/client/planner.js", s)).status).toBe(200);
    expect(other.investments.calls).toEqual([]);
  });

  it.each([...ERROR_KINDS.map((kind) => ({ kind })), new Error("synthetic exception text")])(
    "with a list that fails (%o), the list page and the compare page are as before",
    async (failure) => {
      const { h, s } = await signedIn({ investments: J1 });
      seed(h);
      const before = [await get(h, "/", s), await get(h, at(SCN), s)];
      h.investments.failure = failure;
      expect([await get(h, "/", s), await get(h, at(SCN), s)]).toEqual(before);
      expect(before.map(({ status }) => status)).toEqual([200, 200]);
      expect((await get(h, OVERVIEW, s)).status, "the failure is seen by its own page").toBe(500);
    },
  );
});

describe("W118 the investment pages do not read the planner's data", () => {
  /** Both pages, as they are with a good baseline and good scenarios, and a check that they still are. */
  async function world() {
    const fake = fakeStored();
    const { h, s } = await signedIn({ investments: J1, stored: fake.source });
    seed(h);
    const read = () => Promise.all(PAGES.map(([target]) => get(h, target, s)));
    const before = await read();
    expect(before.map(({ status }) => status)).toEqual([200, 200]);
    const expectAsBefore = async (): Promise<void> => {
      const logged = h.logs.length;
      expect(await read()).toEqual(before);
      expect(h.logs.slice(logged).map(({ event }) => event)).toEqual([null, null]);
    };
    return { h, s, fake, expectAsBefore };
  }

  it.each(["missing", "unreadable", "invalid-json", "not valid", "exception"] as const)(
    "with a baseline that is %s, both are as before and log no baseline-error",
    async (kind) => {
      const { h, s, expectAsBefore } = await world();
      if (kind === "not valid") h.baseline.answer = { ok: true, value: { version: 2 } };
      else if (kind === "exception") h.baseline.answer = new Error("synthetic exception text");
      else baselineFails(h, kind);
      await get(h, "/", s);
      expect(h.logs.at(-1)?.event, "the list page does see it").toBe(
        kind === "exception" ? "internal-error" : "baseline-error",
      );
      await expectAsBefore();
    },
  );

  it.each([
    ["an error", { kind: "storage", part: "records", id: "acc-001" }],
    ["an exception", new Error("synthetic exception text")],
  ] as const)("with a stored that gives %s, both are as before", async (_what, answer) => {
    const { h, s, fake, expectAsBefore } = await world();
    fake.answer = answer;
    await get(h, "/", s);
    expect(h.logs.at(-1)?.event, "the list page does see it").toMatch(/-error$/);
    await expectAsBefore();
  });

  it.each([{ kind: "storage" } as const, new Error("synthetic exception text")])(
    "with scenarios that fail (%o), both are as before",
    async (failure) => {
      const { h, s, expectAsBefore } = await world();
      for (const operation of ["list", "get", "create", "update", "remove"] as const)
        h.repo.failures[operation] = failure;
      expect((await get(h, "/", s)).status, "the list page does see it").toBe(500);
      await expectAsBefore();
    },
  );

  it("neither page calls baseline, stored or scenarios", async () => {
    const { h, s, fake } = await world();
    const reads = [vi.spyOn(h.repo, "list"), vi.spyOn(h.repo, "get")];
    h.baseline.reads = 0;
    fake.calls.length = 0;
    for (const documents of [J1, [], [{ version: 2 }]]) {
      h.investments.documents = documents;
      for (const [target] of PAGES) await get(h, target, s);
    }
    await get(h, fundPath("fund-d"), s);
    expect(h.investments.calls.filter((call) => call === "list").length).toBeGreaterThanOrEqual(7);
    expect(h.baseline.reads).toBe(0);
    expect(fake.calls).toEqual([]);
    for (const read of reads) expect(read).not.toHaveBeenCalled();
    expect(h.repo.writes).toEqual([]);
    // The list page calls each of them, so the counters work.
    await get(h, "/", s);
    expect([h.baseline.reads, fake.calls.length, reads[0]?.mock.calls.length]).toEqual([1, 1, 1]);
  });

  it("nothing is kept: a document added between two requests is on the second page", async () => {
    const world = await signedIn({ investments: J1 });
    const names = async () =>
      linksIn(await overviewOf(world, world.h.investments.documents))
        .filter(([href]) => href.startsWith("/investments/"))
        .map(([, text]) => text);
    const three = ["Example fund A", "Example fund B", "Example fund C"];
    // Amended by T216: the link to the form of a new fund comes after the funds.
    expect(await names()).toEqual([...three, "Add a fund"]);
    expect((await get(world.h, fundPath("fund-d"), world.s)).status).toBe(404);
    await world.h.investments.add([stored(fund("D"))]);
    expect(await names()).toEqual([...three, "Example fund D", "Add a fund"]);
    expect((await get(world.h, fundPath("fund-d"), world.s)).status).toBe(200);
  });
});

describe("T141 invariant: no request but a POST to a form route causes a call of add", () => {
  it("whatever its method, path, query and body, with and without a session", async () => {
    const { h, s } = await signedIn({ investments: J1 });
    const body = { kind: "fund", fundId: "fund-d", name: "Example fund D", revision: "1" };
    const answers: number[] = [];
    for (const session of [s, null])
      for (const target of [
        OVERVIEW,
        `${OVERVIEW}?add=1`,
        FUND_A,
        `${OVERVIEW}/new`,
        `${OVERVIEW}/funds`,
        `${FUND_A}/delete`,
        "/",
        "/scenarios",
        pendingLogin(h).replace(/token=.*/, "token=no"),
      ]) {
        for (const method of ["GET", "HEAD", "PUT", "PATCH", "DELETE", "ADD"])
          answers.push((await h.web.handle(request(method, target, session))).status);
        answers.push((await post(h, target, body, session)).status);
      }
    expect(h.investments.calls).not.toContain("add");
    expect(h.investments.documents).toEqual(J1);
    for (const status of [200, 401, 404, 405]) expect(answers).toContain(status);
    expect(h.investments.calls).toHaveLength(3);
  });
});
