// T031 planner-web: headers, CSRF, pipeline order and GET without writes (src/planner-web/SPEC.md
// § Request pipeline; criteria W4, W8, W9, W10 and W26).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  CHANGE_KINDS,
  encodeFields,
  expectSecurityHeaders,
  FORM_TYPE,
  get,
  header,
  MAX_BODY_BYTES,
  pendingLogin,
  post,
  postRequest,
  postRoutes,
  request,
  SCN,
  SCN_2,
  seed,
  signedIn,
  tour,
  TWO_COSTS,
} from "../../tests/helpers/planner-web.js";

const ORIGIN = "http://127.0.0.1:8790";

describe("W4, W26 every response carries the security headers", () => {
  it("over every route and every status", async () => {
    const { steps } = await tour();
    const statuses = new Set(steps.map((s) => s.response.status));
    expect([...statuses].sort()).toEqual([
      200, 303, 401, 403, 404, 405, 409, 413, 415, 421, 422, 500,
    ]);
    for (const { name, response } of steps) {
      expectSecurityHeaders(response, name);
      expect(header(response, "referrer-policy"), name).toBe("same-origin");
    }
  });

  it("content-type is HTML for every page and CSS for the stylesheet; a 303 has an empty body", async () => {
    const { steps } = await tour();
    for (const { name, response, expected } of steps) {
      const css = expected.route === "style" && response.status === 200;
      expect(header(response, "content-type"), name).toBe(
        css ? "text/css; charset=utf-8" : "text/html; charset=utf-8",
      );
      if (response.status === 303) expect(response.body, name).toBe("");
      else expect(response.body, name).not.toBe("");
    }
  });
});

describe("W8 CSRF", () => {
  const ROUTES = [...postRoutes(SCN).map(([route]) => route), "logout"];
  const routeRequest = (route: string) =>
    route === "logout"
      ? (["/logout", {}] as const)
      : (postRoutes(SCN)
          .filter(([name]) => name === route)
          .map(([, target, fields]) => [target, fields] as const)[0] ?? (["", {}] as const));

  it.each(ROUTES)("%s is refused with 403 and writes nothing", async (route) => {
    const { h, s } = await signedIn();
    seed(h, { changes: TWO_COSTS });
    const before = h.repo.all();
    const [target, fields] = routeRequest(route);
    const other = (c: string): string => (c.startsWith("A") ? "B" : "A");
    const refused = [
      ["no csrf", postRequest(target, fields, { ...s, csrf: "" })],
      [
        "csrf field absent",
        { ...postRequest(target, fields), headers: postRequest(target, {}, s).headers },
      ],
      ["wrong csrf", postRequest(target, fields, { ...s, csrf: "wrong" })],
      [
        "csrf changed",
        postRequest(target, fields, { ...s, csrf: other(s.csrf) + s.csrf.slice(1) }),
      ],
      ["csrf cut short", postRequest(target, fields, { ...s, csrf: s.csrf.slice(0, -1) })],
      ["csrf in the query", postRequest(`${target}?csrf=${s.csrf}`, fields, { ...s, csrf: "" })],
      ...[
        "null",
        "https://other.example",
        "http://127.0.0.1:8791",
        "http://127.0.0.1",
        "ftp://127.0.0.1:8790",
        "127.0.0.1:8790",
        `${ORIGIN}/`,
        `${ORIGIN}.other.example`,
        "",
      ].map((origin) => [`origin ${origin}`, postRequest(target, fields, s, { origin })] as const),
      ...["cross-site", "same-site", "zq"].map(
        (site) =>
          [
            `sec-fetch-site ${site}`,
            postRequest(target, fields, s, { "sec-fetch-site": site }),
          ] as const,
      ),
      [
        "good origin, bad site",
        postRequest(target, fields, s, { origin: ORIGIN, "sec-fetch-site": "cross-site" }),
      ],
    ] as const;
    for (const [name, req] of refused) {
      const response = await h.web.handle(req);
      expect(response.status, name).toBe(403);
      expect(h.logs.at(-1), name).toEqual({
        method: "POST",
        route,
        status: 403,
        event: "csrf-refused",
      });
    }
    expect(h.repo.writes).toEqual([]);
    expect(h.repo.all()).toEqual(before);
    expect((await get(h, "/", s)).status, "the session goes on").toBe(200);
  });

  it.each(ROUTES)(
    "W26 %s with the page's own origin and sec-fetch-site succeeds",
    async (route) => {
      const { h, s } = await signedIn();
      seed(h, { changes: TWO_COSTS });
      const [target, fields] = routeRequest(route);
      const headers = { origin: ORIGIN, "sec-fetch-site": "same-origin" };
      expect((await post(h, target, fields, s, headers)).status).toBe(303);
    },
  );

  it.each([
    { origin: "http://localhost:8790" },
    { origin: "https://planner.example" },
    { origin: "http://planner.example" },
    { "sec-fetch-site": "none" },
    { "sec-fetch-site": "same-origin" },
    {},
  ])("accepted headers: %j", async (headers) => {
    const { h, s } = await signedIn();
    expect((await post(h, "/scenarios", { name: "Example" }, s, headers)).status).toBe(303);
  });

  it("a GET does not need an origin or sec-fetch-site", async () => {
    const { h, s } = await signedIn();
    const headers = { origin: "null", "sec-fetch-site": "cross-site" };
    expect((await get(h, "/", s, headers)).status).toBe(200);
  });
});

describe("W9 paths and methods", () => {
  it.each([
    "/nowhere",
    "/scenarios/",
    `${at(SCN)}/`,
    "//",
    "/index.html",
    "/Login",
    "/%6cogin",
    "/scenarios/scn-1",
    "/scenarios/scn-001122334455667G",
    "/scenarios/scn-00112233445566AA",
    "/scenarios/scn-00112233445566778",
    "/scenarios/%73cn-0011223344556677",
    `/scenarios/../scenarios/${SCN}`,
    at(SCN, "/nowhere"),
    at(SCN, "/changes/"),
    at(SCN, "/changes/01/delete"),
    at(SCN, "/changes/-1/delete"),
    at(SCN, "/changes/1.0/move"),
    at(SCN, "/changes//delete"),
    at(SCN, "/changes/0"),
    "",
    "login",
    "*",
    "http://127.0.0.1:8790/",
  ])("unknown path %j gives 404, for GET and POST", async (target) => {
    const { h, s } = await signedIn();
    seed(h, { changes: TWO_COSTS });
    for (const req of [request("GET", target, s), postRequest(target, { revision: "1" }, s)]) {
      expect((await h.web.handle(req)).status, req.method).toBe(404);
      expect(h.logs.at(-1)).toMatchObject({ route: "unmatched", status: 404, event: null });
    }
    expect(h.repo.writes).toEqual([]);
  });

  it.each([
    ["/login", "GET", "login"],
    ["/logout", "POST", "logout"],
    ["/style.css", "GET", "style"],
    ["/", "GET", "list"],
    ["/scenarios", "POST", "create"],
    [at(SCN), "GET", "show"],
    [at(SCN, "/rename"), "POST", "rename"],
    [at(SCN, "/duplicate"), "POST", "duplicate"],
    [at(SCN, "/delete"), "GET, POST", "delete-confirm"],
    [at(SCN, "/changes/new"), "GET", "change-form"],
    [at(SCN, "/changes"), "POST", "change-add"],
    [at(SCN, "/changes/0/delete"), "POST", "change-delete"],
    [at(SCN, "/changes/12/move"), "POST", "change-move"],
    [at(SCN, "/edits"), "POST", "edits"],
  ])("%s answers every other method with 405 and Allow: %s", async (target, allow, route) => {
    const { h, s } = await signedIn();
    seed(h);
    for (const method of [
      "GET",
      "POST",
      "PUT",
      "DELETE",
      "PATCH",
      "HEAD",
      "OPTIONS",
      "get",
      "ZQ",
    ]) {
      if (allow.split(", ").includes(method)) continue;
      for (const session of [s, null]) {
        const response = await h.web.handle(request(method, target, session));
        expect(response.status, method).toBe(405);
        expect(header(response, "allow"), method).toBe(allow);
        expect(h.logs.at(-1), method).toMatchObject({ route, status: 405, event: null });
      }
    }
    expect(h.repo.writes).toEqual([]);
  });

  it("a query string does not change the route", async () => {
    const { h, s } = await signedIn();
    seed(h);
    expect((await get(h, "/?x=1", s)).status).toBe(200);
    expect((await get(h, `${at(SCN)}?kind=add-loan`, s)).status).toBe(200);
  });
});

describe("W9 request bodies", () => {
  it.each([
    undefined,
    "",
    "application/json",
    "text/plain",
    "multipart/form-data; boundary=x",
    `${FORM_TYPE}-zq`,
    `text/plain; ${FORM_TYPE}`,
  ])("content type %j gives 415", async (type) => {
    const { h, s } = await signedIn();
    const headers = { "content-type": type };
    expect((await post(h, "/scenarios", { name: "x" }, s, headers)).status).toBe(415);
    expect(h.repo.writes).toEqual([]);
  });

  it("a charset parameter is allowed", async () => {
    const { h, s } = await signedIn();
    const headers = { "content-type": `${FORM_TYPE}; charset=UTF-8` };
    expect((await post(h, "/scenarios", { name: "x" }, s, headers)).status).toBe(303);
  });

  it("a body of exactly the limit passes and one byte more gives 413", async () => {
    const { h, s } = await signedIn();
    const start = `${encodeFields({ csrf: s.csrf, name: "Example" })}&unknown=`;
    const headers = { "content-type": FORM_TYPE };
    const full = start.padEnd(MAX_BODY_BYTES, "a");
    const over = await h.web.handle(request("POST", "/scenarios", s, headers, `${full}a`));
    expect(over.status).toBe(413);
    expect(h.repo.writes).toEqual([]);
    const exact = await h.web.handle(request("POST", "/scenarios", s, headers, full));
    expect(exact.status).toBe(303);
  });

  it("text is read as UTF-8, + as a space, and the first of two equal fields counts", async () => {
    const { h, s } = await signedIn();
    const headers = { "content-type": FORM_TYPE };
    const body = `csrf=${s.csrf}&name=bl%C3%A5+b%C3%A6r&name=second&csrf=wrong`;
    expect((await h.web.handle(request("POST", "/scenarios", s, headers, body))).status).toBe(303);
    expect(h.repo.all().map((r) => r.document)).toMatchObject([{ name: "blå bær" }]);
  });
});

describe("W9 a request that fails several checks gets the status of the earliest", () => {
  it("host, path, method, session, content type, size, CSRF, then the fields", async () => {
    const { h, s } = await signedIn();
    const big = new Uint8Array(MAX_BODY_BYTES + 1).fill(97);
    const json = { "content-type": "application/json" };
    const form = { "content-type": FORM_TYPE };
    const badHost = { ...json, host: "attacker.example" };
    const noToken = encodeFields({ name: "" });
    const withToken = encodeFields({ csrf: s.csrf, name: "" });
    for (const [name, req, status] of [
      ["host before path", request("POST", "/nowhere", null, badHost, big), 421],
      ["host before method", request("PUT", "/scenarios", null, badHost, big), 421],
      ["path before session", request("POST", "/nowhere", null, json, big), 404],
      ["method before session", request("PUT", "/scenarios", null, json, big), 405],
      ["session before content type", request("POST", "/scenarios", null, json, big), 401],
      ["content type before size", request("POST", "/scenarios", s, json, big), 415],
      ["size before CSRF", request("POST", "/scenarios", s, form, big), 413],
      ["CSRF before fields", request("POST", "/scenarios", s, form, noToken), 403],
      ["fields last", request("POST", "/scenarios", s, form, withToken), 422],
    ] as const)
      expect((await h.web.handle(req)).status, name).toBe(status);
    expect(h.repo.writes).toEqual([]);
  });

  it("CSRF comes before the scenario is looked up", async () => {
    const { h, s } = await signedIn();
    const response = await post(h, at(SCN, "/rename"), { name: "x", csrf: "" }, s);
    expect(response.status).toBe(403);
  });
});

describe("W10 no GET request writes", () => {
  it("over every GET route, with a working and with a missing baseline", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: TWO_COSTS });
    h.repo.seed(SCN_2, { unreadable: true });
    const before = h.repo.all();
    for (const answer of [h.baseline.answer, { ok: false, error: { kind: "missing" } } as const]) {
      h.baseline.answer = answer;
      for (const id of [SCN, SCN_2])
        for (const target of [
          "/",
          "/style.css",
          "/login?token=wrong",
          pendingLogin(h),
          at(id),
          at(id, "/delete"),
          ...CHANGE_KINDS.map((kind) => at(id, `/changes/new?kind=${kind}`)),
        ])
          expect(
            (await get(h, target, target.startsWith("/login") ? null : s)).status,
            target,
          ).toBeLessThan(404);
    }
    expect(h.repo.writes).toEqual([]);
    expect(h.repo.all()).toEqual(before);
  });
});
