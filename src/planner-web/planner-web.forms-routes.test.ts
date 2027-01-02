// T216 planner-web: the routes of the investment forms, and when the handler asks for the current day (src/planner-web/SPEC.md
// § Investment forms, Form routes; criteria W151 and W152, example K1). The types of W151 are in
// planner-web.investments-routes.test.ts, its exports in planner-web.exports.test.ts, and its start in
// planner-web.forms-startup.test.ts. Every fund, day and amount is synthetic.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { formsTo, parsePage, textLines } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { noFund, stored } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  answerOf,
  expectRefused,
  FORM_KINDS,
  formPath,
  MESSAGES,
  open,
  send,
  STORED,
  VALID,
} from "../../tests/helpers/planner-web-forms.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fundPath, OVERVIEW } from "../../tests/helpers/planner-web-investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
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
  signedIn,
} from "../../tests/helpers/planner-web.js";
import type { LogEvent, WebRequest } from "./index.js";

/** Each path with the routes of its GET and its POST. */
const PATHS = FORM_KINDS.map((kind) => {
  const word = kind === "new-fund" ? "fund" : "entry";
  return [formPath(kind), `investment-${word}-form`, `investment-${word}-add`, kind] as const;
});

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

// ---- W151 ----

describe("W151 the constants and the current day", () => {
  it("limits.ts names INVESTMENT_ID_BYTES = 16 and EARLIEST_ENTRY_DAY = 1900-01-01", () => {
    const limits = readFileSync(repoPath("src/planner-web/limits.ts"), "utf8");
    expect(limits).toMatch(/export const INVESTMENT_ID_BYTES = 16\b/);
    expect(limits).toMatch(/export const EARLIEST_ENTRY_DAY = "1900-01-01"/);
  });

  it.each(FORM_KINDS)("%s: a POST that saves calls today once, and its GET never", async (kind) => {
    const world = await signedIn({ investments: STORED });
    const opened = await open(world, kind);
    expect(world.h.today.calls).toBe(0);
    await answerOf(world, () => send(world, opened, VALID[kind]), 303);
    expect(world.h.today.calls).toBe(1);
  });

  it("a POST that is answered before step 6, a page and a refused request do not call today", async () => {
    const world = await signedIn({ investments: STORED });
    const { h, s } = world;
    const opened = await open(world, "purchase");
    await get(h, "/", s);
    await get(h, OVERVIEW, s);
    await get(h, fundPath("fund-a"), s);
    await answerOf(world, () => send(world, opened, ["", "500"]), 422);
    await answerOf(world, () => send(world, opened, VALID.purchase, { revision: "01" }), 422);
    const gone = { ...opened, path: formPath("purchase", "fund-d") };
    await answerOf(world, () => send(world, gone, VALID.purchase), 404);
    h.investments.documents = [{ version: 2 }];
    await answerOf(world, () => send(world, opened, VALID.purchase), 500, "investments-error");
    h.investments.failure = { kind: "storage" };
    await answerOf(world, () => send(world, opened, VALID.purchase), 500, "storage-error");
    expect((await h.web.handle(postRequest(opened.path, opened.hidden))).status).toBe(401);
    expect(h.today.calls).toBe(0);
  });

  it("the day is asked for again at each POST: a day that was in the future is saved when it has come", async () => {
    const world = await signedIn({ investments: STORED });
    const opened = await open(world, "purchase");
    await expectRefused(world, opened, ["2030-07-01", "500"], [MESSAGES.future]);
    world.h.today.day = "2030-07-01";
    await answerOf(world, () => send(world, opened, ["2030-07-01", "500"]), 303);
    expect(world.h.today.calls).toBe(2);
  });

  it("with a today that throws, a POST gives 500 internal-error and add is not called", async () => {
    const world = await signedIn({ investments: STORED });
    const opened = await open(world, "value");
    world.h.today.day = new RangeError("synthetic exception text");
    const { response, added } = await answerOf(
      world,
      () => send(world, opened, VALID.value),
      500,
      "internal-error",
    );
    expect(added).toEqual([]);
    expect(response.body).not.toContain("synthetic exception text");
  });
});

// ---- W152 ----

/** A name, an id, a group, a day or an amount of the entries. */
const ENTRY_TEXT = /Example fund|fund-[abc]|Stocks|\bkr\b|20(?:29|30)-/;

describe("W152 routes (K1)", () => {
  it.each(PATHS)("GET %s gives 200, and a query string has no meaning", async (path, route) => {
    const { h, s } = await signedIn({ investments: STORED });
    for (const query of ["", "?x=1", "?kind=value&day=2030-01-31"]) {
      const { body } = await expectAnswer(h, getRequest(`${path}${query}`, s), [200, route]);
      expect(formsTo(parsePage(body), path), query).toHaveLength(1);
      expect(body, query).not.toContain("2030-01-31");
    }
  });

  it.each(PATHS)(
    "GET and POST %s without a session give 401 without anything of the entries",
    async (path, form, add, kind) => {
      const h = setUp({ investments: STORED });
      const unknown = { cookie: `planner_session=${"A".repeat(43)}`, csrf: "" };
      const [first, second] = VALID[kind];
      for (const s of [null, unknown]) {
        const got = await expectAnswer(h, getRequest(path, s), [401, form]);
        const fields = { day: first, amount: second, name: first, group: second };
        const posted = await expectAnswer(h, postRequest(path, fields, s), [401, add]);
        for (const { body } of [got, posted]) expect(body).not.toMatch(ENTRY_TEXT);
      }
      expect(h.investments.calls).toEqual([]);
    },
  );

  it.each(PATHS)("GET and POST %s with an unknown host give 421", async (path) => {
    const { h, s } = await signedIn({ investments: STORED });
    const host = { host: "attacker.example" };
    for (const sent of [getRequest(path, s, host), postRequest(path, {}, s, host)])
      await expectAnswer(h, sent, [421, "unmatched", "host-refused"]);
    expect(h.investments.calls).toEqual([]);
  });

  it.each(PATHS)(
    "PUT, HEAD and DELETE to %s give 405 with Allow: GET, POST and the GET route, also without a session",
    async (path, form) => {
      const { h, s } = await signedIn({ investments: STORED });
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
    async (path, _form, add, kind) => {
      const world = await signedIn({ investments: STORED });
      const { h, s } = world;
      const { hidden } = await open(world, kind);
      const [first, second] = VALID[kind];
      const fields = { ...hidden, name: first, group: second, day: first, amount: second };
      const good = postRequest(path, fields, s);
      h.investments.calls.length = 0;

      const json = { ...good.headers, "content-type": "application/json" };
      await expectAnswer(h, { ...good, headers: json }, [415, add]);
      const large = new Uint8Array(MAX_BODY_BYTES + 1).fill(97);
      await expectAnswer(h, { ...good, body: large }, [413, add]);
      for (const refused of [
        request(
          "POST",
          path,
          s,
          { "content-type": FORM_TYPE },
          new URLSearchParams(hidden).toString(),
        ),
        postRequest(path, { ...fields, csrf: "wrong" }, s),
        postRequest(path, fields, s, { origin: "null" }),
        postRequest(path, fields, s, { "sec-fetch-site": "cross-site" }),
      ])
        await expectAnswer(h, refused, [403, add, "csrf-refused"]);
      expect(h.investments.calls).toEqual([]);

      // The same form is saved when nothing is wrong with the request.
      expect((await h.web.handle(good)).status).toBe(303);
    },
  );

  it.each([
    "/investments/funds/fund-a/enter",
    "/investments/funds/fund-a/enter/",
    "/investments/funds/fund-a/enter/fee",
    "/investments/funds/fund-a/enter/Sale",
    "/investments/funds/fund-a/enter/sale/",
    "/investments/funds/fund-a/enter/sale-in-full-x",
    "/investments/new-fund/",
    "/investments/funds/Fund-A/enter/sale",
    `/investments/funds/${"a".repeat(65)}/enter/sale`,
  ])("GET and POST %s: an unknown path, 404 and unmatched", async (path) => {
    const { h, s } = await signedIn({ investments: STORED });
    // The same handler does know the path of a sale.
    await expectAnswer(h, getRequest(formPath("sale"), s), [200, "investment-entry-form"]);
    for (const sent of [getRequest(path, s), postRequest(path, {}, s)])
      await expectAnswer(h, sent, [404, "unmatched"]);
  });

  it("GET and POST for a fund that was never entered, and for one that was withdrawn, give 404 as for an unknown path", async () => {
    const world = await signedIn({ investments: STORED });
    const { h, s } = world;
    const unknownPath = parsePage((await get(h, "/nowhere", s)).body);
    const { hidden } = await open(world, "sale");
    const fields = { ...hidden, day: "2030-06-01", amount: "500" };
    const check = async (id: string): Promise<void> => {
      const path = formPath("sale", id);
      for (const [sent, route] of [
        [getRequest(path, s), "investment-entry-form"],
        [postRequest(path, fields, s), "investment-entry-add"],
      ] as const) {
        const { body } = await expectAnswer(h, sent, [404, route]);
        const root = parsePage(body);
        for (const line of textLines(unknownPath)) expect(textLines(root)).toContain(line);
        expect(formsTo(root, "/logout")).toHaveLength(1);
        expect(formsTo(root, path)).toEqual([]);
        expect(body).not.toMatch(ENTRY_TEXT);
      }
    };
    await check("fund-d");
    h.investments.documents = [...STORED, stored(noFund("A"))];
    await check("fund-a");
    await expectAnswer(h, getRequest(formPath("sale", "fund-b"), s), [
      200,
      "investment-entry-form",
    ]);
  });
});
