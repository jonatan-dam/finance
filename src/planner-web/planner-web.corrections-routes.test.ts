// T218 planner-web: the routes that correct and withdraw investment entries (src/planner-web/SPEC.md § Correcting and
// withdrawing investments, Correction routes; criterion W162, examples L1 to L3). The names of `RouteName` are in
// planner-web.investments-routes.test.ts, and the exports of index.ts in planner-web.exports.test.ts. Every fund, day and
// amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { formsTo, parsePage, textLines } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { movement, noFund, noMovement, stored } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACTIONS,
  addTo,
  ENTRIES,
  type EntryPath,
  openForm,
  pathOf,
  PURCHASE_A,
  worldWith,
} from "../../tests/helpers/planner-web-corrections.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { STORED } from "../../tests/helpers/planner-web-forms.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  encodeFields,
  expectSecurityHeaders,
  FORM_TYPE,
  get,
  getRequest,
  type Harness,
  header,
  type LoggedRoute,
  MAX_BODY_BYTES,
  postRequest,
  request,
  setUp,
} from "../../tests/helpers/planner-web.js";
import type { LogEvent, WebRequest } from "./index.js";

const ROUTES = {
  correct: ["investment-entry-edit-form", "investment-entry-edit"],
  withdraw: ["investment-entry-withdraw-form", "investment-entry-withdraw"],
} as const;

/** The six paths of L1 with the routes of their GET and POST. */
const PATHS = ENTRIES.flatMap((entry) =>
  ACTIONS.map((action) => [pathOf(entry, action), ...ROUTES[action], entry, action] as const),
);

/** Sends one request; checks the status, the one log entry, the security headers and that `add` was not called. */
async function expectAnswer(
  h: Harness,
  sent: WebRequest,
  [status, route, event = null]: readonly [number, LoggedRoute, (LogEvent | null)?],
) {
  const name = `${sent.method} ${sent.target}`;
  const before = h.logs.length;
  const response = await h.web.handle(sent);
  expect(response.status, name).toBe(status);
  const method = sent.method === "GET" || sent.method === "POST" ? sent.method : "OTHER";
  expect(h.logs.slice(before), name).toEqual([{ method, route, status, event }]);
  expectSecurityHeaders(response, name);
  expect(header(response, "content-type"), name).toBe("text/html; charset=utf-8");
  expect(h.investments.calls, name).not.toContain("add");
  return response;
}

/** A name, an id, a group, a day or an amount of the entries. */
const ENTRY_TEXT = /Example fund|fund-[abc]|[ab]-m1|Stocks|\bkr\b|20(?:29|30)-/;

describe("W162 routes that are known (L1)", () => {
  it.each(PATHS)("GET %s gives 200, and a query string has no meaning", async (path, route) => {
    const { h, s } = await worldWith();
    const { body } = await expectAnswer(h, getRequest(path, s), [200, route]);
    expect(formsTo(parsePage(body), path)).toHaveLength(1);
    for (const query of ["?x=1", "?fund=fund-b&day=2030-03-31"])
      expect((await expectAnswer(h, getRequest(`${path}${query}`, s), [200, route])).body).toBe(
        body,
      );
  });

  it.each(PATHS)(
    "GET and POST %s without a session give 401 without anything of the entries",
    async (path, form, save) => {
      const h = setUp({ investments: STORED });
      const unknown = { cookie: `planner_session=${"A".repeat(43)}`, csrf: "" };
      const fields = { revision: "8", fund: "fund-a", day: "2030-01-31", amount: "950" };
      for (const s of [null, unknown]) {
        const got = await expectAnswer(h, getRequest(path, s), [401, form]);
        const posted = await expectAnswer(h, postRequest(path, fields, s), [401, save]);
        for (const { body } of [got, posted]) expect(body).not.toMatch(ENTRY_TEXT);
      }
      expect(h.investments.calls).toEqual([]);
    },
  );

  it.each(PATHS)("GET and POST %s with an unknown host give 421", async (path) => {
    const { h, s } = await worldWith();
    // The same handler does know the path.
    expect((await get(h, path, s)).status).toBe(200);
    h.investments.calls.length = 0;
    const host = { host: "attacker.example" };
    for (const sent of [getRequest(path, s, host), postRequest(path, {}, s, host)])
      await expectAnswer(h, sent, [421, "unmatched", "host-refused"]);
    expect(h.investments.calls).toEqual([]);
  });

  it.each(PATHS)(
    "PUT, HEAD and DELETE to %s give 405 with Allow: GET, POST and the GET route, also without a session",
    async (path, form) => {
      const { h, s } = await worldWith();
      for (const session of [s, null])
        for (const method of ["PUT", "HEAD", "DELETE"]) {
          const response = await expectAnswer(h, request(method, path, session), [405, form]);
          expect(header(response, "allow"), method).toBe("GET, POST");
        }
      expect(h.investments.calls).toEqual([]);
    },
  );

  it.each(PATHS)(
    "POST %s with another content type, a body that is too large, or a form from elsewhere is refused",
    async (path, _form, save, entry, action) => {
      const world = await worldWith();
      const { h, s } = world;
      const opened = await openForm(world, entry, action);
      const fields = { ...opened.fields, ...(action === "correct" ? { amount: "950" } : {}) };
      const good = postRequest(path, fields, s);
      h.investments.calls.length = 0;

      const json = { ...good.headers, "content-type": "application/json" };
      await expectAnswer(h, { ...good, headers: json }, [415, save]);
      const large = new Uint8Array(MAX_BODY_BYTES + 1).fill(97);
      await expectAnswer(h, { ...good, body: large }, [413, save]);
      for (const refused of [
        request("POST", path, s, { "content-type": FORM_TYPE }, encodeFields(fields)),
        postRequest(path, { ...fields, csrf: "wrong" }, s),
        postRequest(path, fields, s, { origin: "null" }),
        postRequest(path, fields, s, { "sec-fetch-site": "cross-site" }),
      ])
        await expectAnswer(h, refused, [403, save, "csrf-refused"]);
      expect(h.investments.calls).toEqual([]);

      // The same form is saved when nothing is wrong with the request.
      expect((await h.web.handle(good)).status).toBe(303);
      expect(h.investments.calls).toEqual(["list", "add"]);
    },
  );

  it("a fund and a movement with an id of 64 characters have these paths, and one of 65 has not", async () => {
    const id = "m".repeat(64);
    const world = await worldWith(stored(movement(id, "payout", "A", "02-01", 100)));
    const { h, s } = world;
    for (const action of ACTIONS) {
      const [form] = ROUTES[action];
      const path = pathOf(["fund-a", `movements/${id}`], action);
      await expectAnswer(h, getRequest(path, s), [200, form]);
      const longer = pathOf(["fund-a", `movements/${id}m`], action);
      await expectAnswer(h, getRequest(longer, s), [404, "unmatched"]);
      const noFundYet = pathOf(["f".repeat(64), "opening"], action);
      await expectAnswer(h, getRequest(noFundYet, s), [404, form]);
      const longFund = pathOf(["f".repeat(65), "opening"], action);
      await expectAnswer(h, getRequest(longFund, s), [404, "unmatched"]);
    }
  });
});

describe("W162 an entry that is not there (L2)", () => {
  /** GET of both pages of the entry: 404 as for an unknown path, with the logout form, and nothing of the entries. */
  async function expectNotThere(
    world: Awaited<ReturnType<typeof worldWith>>,
    entry: EntryPath,
  ): Promise<void> {
    const { h, s } = world;
    const unknownPath = textLines(parsePage((await get(h, "/nowhere", s)).body));
    for (const action of ACTIONS) {
      const path = pathOf(entry, action);
      const { body } = await expectAnswer(h, getRequest(path, s), [404, ROUTES[action][0]]);
      const root = parsePage(body);
      for (const line of unknownPath) expect(textLines(root)).toContain(line);
      expect(formsTo(root, "/logout")).toHaveLength(1);
      expect(formsTo(root, path)).toEqual([]);
      expect(body).not.toMatch(ENTRY_TEXT);
    }
  }

  it.each<EntryPath>([
    ["fund-a", "opening"],
    ["fund-a", "movements/b-m1"],
    ["fund-a", "movements/m9"],
    ["fund-a", "values/2030-01-30"],
    ["fund-a", "values/2030-02-30"],
    ["fund-b", "values/2030-01-31"],
    ["fund-d", "movements/a-m1"],
  ])("GET for %s of %s, and of its withdrawal: 404 with the route", async (...entry) => {
    await expectNotThere(await worldWith(), entry);
  });

  it("GET for an entry of a fund that was withdrawn, of a movement that was withdrawn and of one that belongs to another fund now", async () => {
    await expectNotThere(await worldWith(stored(noFund("A"))), PURCHASE_A);
    await expectNotThere(await worldWith(stored(noMovement("a-m1"))), PURCHASE_A);
    const world = await worldWith(stored(movement("a-m1", "purchase", "B", "01-10", 100_000)));
    await expectNotThere(world, PURCHASE_A);
    const { h, s } = world;
    const atB = pathOf(["fund-b", "movements/a-m1"]);
    await expectAnswer(h, getRequest(atB, s), [200, "investment-entry-edit-form"]);
  });

  it("POST for a fund that does not count and for an entry that was never stored: 404 with the route of the POST", async () => {
    const world = await worldWith();
    const { h, s } = world;
    for (const action of ACTIONS) {
      const { fields } = await openForm(world, PURCHASE_A, action);
      for (const entry of [
        ["fund-d", "movements/a-m1"],
        ["fund-a", "movements/m9"],
        ["fund-a", "opening"],
        ["fund-a", "values/2030-02-30"],
      ] as const) {
        const sent = postRequest(pathOf(entry, action), fields, s);
        await expectAnswer(h, sent, [404, ROUTES[action][1]]);
      }
    }
    addTo(world, stored(noFund("A")));
    for (const action of ACTIONS) {
      const sent = postRequest(pathOf(PURCHASE_A, action), { revision: "8" }, s);
      await expectAnswer(h, sent, [404, ROUTES[action][1]]);
    }
  });
});

describe("W162 paths of another shape (L3)", () => {
  it.each([
    "values/2030-1-31",
    "values/",
    "values/20300131",
    "values/2030-01-31x",
    "movements/",
    "movements/M1",
    "movements/-m",
    "movements/a-m1/",
    "movements/a-m1/edit",
    "movements/a-m1/withdraw/",
    "opening/",
    "Opening",
    "openings",
  ])("GET and POST of %s: an unknown path, 404 and unmatched", async (entry) => {
    const { h, s } = await worldWith();
    // The same handler does know the path of an entry.
    await expectAnswer(h, getRequest(pathOf(PURCHASE_A), s), [200, "investment-entry-edit-form"]);
    const path = pathOf(["fund-a", entry]);
    for (const sent of [getRequest(path, s), postRequest(path, {}, s)])
      await expectAnswer(h, sent, [404, "unmatched"]);
  });
});
