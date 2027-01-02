// T031 planner-web: one log entry per request, without any value from it (src/planner-web/SPEC.md
// § Logging; criterion W22).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineDocumentB,
  get,
  post,
  request,
  SCN,
  seed,
  signedIn,
  tour,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { changeA, m } from "../../tests/helpers/planner.js";

describe("W22 logging", () => {
  it("each request gives exactly one entry with the stated method, route, status and event", async () => {
    const { steps } = await tour();
    for (const { name, response, expected, logged } of steps) {
      expect(logged, name).toEqual([expected]);
      expect(response.status, name).toBe(expected.status);
    }
  });

  it("the tour covers every route name and every event", async () => {
    const { steps } = await tour();
    // Amended by T214: the two routes and the event of § Investments. Amended by T216: the four form routes.
    // Amended by T218: the four correction routes.
    expect(new Set(steps.map((s) => s.expected.route)).size).toBe(26);
    expect(new Set(steps.map((s) => s.expected.event)).size).toBe(11);
  });

  it("an entry has the four fields and nothing else", async () => {
    const { h } = await tour();
    for (const entry of h.logs)
      expect(Object.keys(entry).sort()).toEqual(["event", "method", "route", "status"]);
  });

  it("values from the path, query, headers, cookie, body, baseline and scenarios never appear", async () => {
    const baseline = setAt(baselineDocumentB() as JsonObject, "debts[0].label", "zqmark baseline");
    setAt(baseline, "debts[0].id", "zqmark-debt");
    setAt(baseline, "incomes[0].net_monthly_ore", 81_726_354);
    const { h, s } = await signedIn({ baseline });
    seed(h, {
      name: "zqmark name",
      changes: [changeA({ label: "zqmark label", principal: m(81_726_354) })],
    });
    const headers = {
      "user-agent": "zqmark agent",
      "x-zqmark": "zqmark",
      referer: "http://zqmark.example/",
    };
    const other = { ...s, cookie: `zqmark=zqmark; ${s.cookie}` };
    await get(h, at(SCN, "?zqmark=81726354"), other, headers);
    await get(h, "/?token=zqmark", other, headers);
    await get(h, "/zqmark/81726354", other, headers);
    await get(h, "/login?token=zqmark", null, headers);
    await get(h, at(SCN, "/changes/new?kind=zqmark"), s, headers);
    await get(h, "/", { cookie: "planner_session=zqmark", csrf: "" });
    await get(h, "/", s, { host: "zqmark.example" });
    await h.web.handle(request("ZQMARK", "/", s, headers));
    await post(h, "/scenarios", { name: "zqmark", zqmark: "zqmark" }, s, headers);
    await post(h, "/scenarios", { name: "zqmark", csrf: "zqmark" }, s, headers);
    await post(h, "/scenarios", { name: "x" }, s, { origin: "https://zqmark.example" });
    await post(h, at(SCN, "/edits"), { savings: "zqmark", revision: "1" }, s);
    await post(h, at(SCN, "/rename"), { name: "x", revision: "zqmark" }, s);
    h.repo.failures.get = new Error("zqmark 81726354");
    await get(h, at(SCN), s);
    expect(h.logs.length).toBeGreaterThanOrEqual(14);
    expect(JSON.stringify(h.logs)).not.toMatch(/zqmark|81726354/i);
    for (const secret of [s.csrf, s.cookie.replace("planner_session=", ""), SCN])
      expect(JSON.stringify(h.logs)).not.toContain(secret);
  });

  it("an exception in a handler gives 500 and internal-error, without its message on the page", async () => {
    const { h, s } = await signedIn();
    h.repo.failures.list = new Error("zqmark 81726354");
    const response = await get(h, "/", s);
    expect(response.status).toBe(500);
    expect(response.body).not.toMatch(/zqmark|81726354/);
    expect(h.logs.at(-1)).toEqual({
      method: "GET",
      route: "list",
      status: 500,
      event: "internal-error",
    });
  });
});
