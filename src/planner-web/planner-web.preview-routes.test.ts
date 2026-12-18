// T039 planner-web: the script route and the JSON routes of § Interactive pages (src/planner-web/SPEC.md
// § Interactive pages, Routes and Wire format; criteria W46, W50 to W55, examples Z1 to Z12; from T043
// W70, Z17 and Z18). The handler is called directly, as in the other server tests.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type HtmlElement, newLines, parsePage } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineFails,
  CHANGE_POSTS,
  differenceCells,
  differencePath,
  evaluated,
  expectSameAsPage,
  expectSecurityHeaders,
  expectWholeKroneTexts,
  type Fields,
  get,
  type Harness,
  type Headers,
  header,
  MAX_BODY_BYTES,
  NBSP,
  page,
  post,
  postRequest,
  request,
  SCN,
  SCN_2,
  SCN_MISSING,
  type Session,
  seed,
  signedIn,
  wholeKr,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type {
  PreviewResponse,
  ResultResponse,
  WireAmount,
} from "../../tests/helpers/planner-web-client.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addFixedCost,
  changeA,
  changeO,
  m,
  pct,
  setRate,
  unwrap,
} from "../../tests/helpers/planner.js";
import type { WebResponse } from "./index.js";

const JSON_TYPE = "application/json; charset=utf-8";
const X8: Fields = { kind: "add-loan", ...CHANGE_POSTS["add-loan"].fields };
const EDITS_Z4: Fields = {
  savings: "",
  "category.cat-food": "10000",
  "category.cat-transport": "",
  "category.cat-other": "",
};
const MAX = Number.MAX_SAFE_INTEGER;

const evaluation = (id = SCN): string => at(id, "/evaluation");
const previewEdits = (id = SCN): string => at(id, "/preview/edits");
const previewChange = (id = SCN): string => at(id, "/preview/changes");

/** A preview POST: form-encoded fields (with the `csrf` field) and the `x-csrf-token` header. */
const previewPost = (
  h: Harness,
  s: Session,
  target: string,
  fields: Fields,
  headers: Headers = {},
): Promise<WebResponse> => post(h, target, fields, s, { "x-csrf-token": s.csrf, ...headers });

/** The JSON body of a response from a route of § Interactive pages, after the checks on every such answer. */
function wire(response: WebResponse, name = ""): PreviewResponse {
  expect(header(response, "content-type"), name).toBe(JSON_TYPE);
  expectSecurityHeaders(response, name);
  return JSON.parse(response.body) as PreviewResponse;
}

function asResult(response: WebResponse): ResultResponse {
  expect(response.status).toBe(200);
  const body = wire(response);
  if (body.kind !== "result") throw new Error(`expected a result, got ${JSON.stringify(body)}`);
  return body;
}

/** The scenario after X8: change A with id new-loan-1, stored revision 2. */
async function afterX8(): Promise<{ h: Harness; s: Session }> {
  const { h, s } = await signedIn();
  seed(h, { changes: [changeA({ id: "new-loan-1" })] }, 2);
  return { h, s };
}

/** Runs `run` and checks W51: no write call, and the stored records are unchanged. */
async function withoutWrites<T>(h: Harness, run: () => Promise<T>): Promise<T> {
  const before = h.repo.all();
  const writes = h.repo.writes.length;
  const value = await run();
  expect(h.repo.writes.slice(writes)).toEqual([]);
  expect(h.repo.all()).toEqual(before);
  return value;
}

/** Loads a module the implementation adds; null when it does not exist yet. */
async function optional<T>(file: string): Promise<T | null> {
  try {
    return (await import(/* @vite-ignore */ repoPath(file))) as T;
  } catch {
    return null;
  }
}

async function clientFiles(): Promise<Readonly<Record<string, string>>> {
  const mod = await optional<{ CLIENT_FILES?: Readonly<Record<string, string>> }>(
    "src/planner-web/client-files.ts",
  );
  expect(mod?.CLIENT_FILES, "src/planner-web/client-files.ts exports CLIENT_FILES").toBeDefined();
  return mod?.CLIENT_FILES ?? {};
}

describe("W46 the script route serves CLIENT_FILES (Z1, Z2)", () => {
  it("Z1 GET /client/planner.js without a session: 200, text/javascript, exactly CLIENT_FILES['planner.js'], route client-script", async () => {
    const files = await clientFiles();
    const { h } = await signedIn();
    const response = await get(h, "/client/planner.js");
    expect(response.status).toBe(200);
    expect(header(response, "content-type")).toBe("text/javascript; charset=utf-8");
    expect(response.body).toBe(files["planner.js"]);
    expect(h.logs.at(-1)).toEqual({
      method: "GET",
      route: "client-script",
      status: 200,
      event: null,
    });
    expectSecurityHeaders(response, "client-script");
  });

  it("every name in CLIENT_FILES is served", async () => {
    const files = await clientFiles();
    expect(Object.keys(files)).toContain("planner.js");
    const { h } = await signedIn();
    for (const [name, text] of Object.entries(files)) {
      expect(name).toMatch(/^[a-z-]+\.js$/);
      const response = await get(h, `/client/${name}`);
      expect(response.status, name).toBe(200);
      expect(response.body, name).toBe(text);
    }
  });

  it.each([
    "/client/nope.js",
    "/client/other.js",
    "/client/Planner.js",
    "/client/../x.js",
    "/client/planner.js/",
  ])("Z2 GET %s gives 404", async (target) => {
    await clientFiles();
    const { h, s } = await signedIn();
    const response = await get(h, target, s);
    expect(response.status).toBe(404);
    expectSecurityHeaders(response, target);
  });

  it("POST /client/planner.js gives 405 with Allow: GET", async () => {
    await clientFiles();
    const { h, s } = await signedIn();
    const response = await post(h, "/client/planner.js", {}, s);
    expect(response.status).toBe(405);
    expect(header(response, "allow")).toBe("GET");
  });
});

describe("W50 the JSON routes refuse requests as JSON", () => {
  const ROUTES = [
    ["preview-edits", previewEdits(), { ...EDITS_Z4, revision: "2" }],
    ["preview-change", previewChange(), { ...X8, revision: "2" }],
  ] as const;

  it.each([
    ["evaluation", "GET"],
    ["preview-edits", "POST"],
    ["preview-change", "POST"],
  ] as const)("Z10 %s without a session: 401 refused session", async (route, method) => {
    const { h } = await afterX8();
    const target = {
      evaluation: evaluation(),
      "preview-edits": previewEdits(),
      "preview-change": previewChange(),
    }[route];
    const response = await withoutWrites(h, () =>
      method === "GET" ? get(h, target) : post(h, target, { revision: "2" }, null),
    );
    expect(response.status).toBe(401);
    expect(wire(response, route)).toEqual({ kind: "refused", reason: "session" });
    expect(h.logs.at(-1)).toMatchObject({ route, status: 401 });
  });

  describe.each(ROUTES)("%s", (route, target, fields) => {
    const refusedCsrf: [string, Headers][] = [
      ["a valid csrf field but no x-csrf-token (Z5)", { "x-csrf-token": undefined }],
      ["a wrong x-csrf-token", { "x-csrf-token": "synthetic-wrong-token" }],
      ["a refused origin", { origin: "https://other.example" }],
      ["origin null", { origin: "null" }],
      ["sec-fetch-site cross-site", { "sec-fetch-site": "cross-site" }],
      ["sec-fetch-site same-site", { "sec-fetch-site": "same-site" }],
    ];

    it.each(refusedCsrf)("%s: 403 refused csrf, event csrf-refused", async (_, headers) => {
      const { h, s } = await afterX8();
      const response = await withoutWrites(h, () => previewPost(h, s, target, fields, headers));
      expect(response.status).toBe(403);
      expect(wire(response)).toEqual({ kind: "refused", reason: "csrf" });
      expect(h.logs.at(-1)).toEqual({ method: "POST", route, status: 403, event: "csrf-refused" });
    });

    it("another content type: 415 refused media-type", async () => {
      const { h, s } = await afterX8();
      const response = await withoutWrites(h, () =>
        previewPost(h, s, target, fields, { "content-type": "application/json" }),
      );
      expect(response.status).toBe(415);
      expect(wire(response)).toEqual({ kind: "refused", reason: "media-type" });
    });

    it("a body over MAX_BODY_BYTES: 413 refused too-large", async () => {
      const { h, s } = await afterX8();
      const req = postRequest(target, fields, s, { "x-csrf-token": s.csrf });
      const large = new Uint8Array(MAX_BODY_BYTES + 1).fill(97);
      const response = await withoutWrites(h, () => h.web.handle({ ...req, body: large }));
      expect(response.status).toBe(413);
      expect(wire(response)).toEqual({ kind: "refused", reason: "too-large" });
    });

    it("the header with an origin and sec-fetch-site of the same origin passes (X20's headers)", async () => {
      const { h, s } = await afterX8();
      const response = await withoutWrites(h, () =>
        previewPost(h, s, target, fields, {
          origin: "http://127.0.0.1:8790",
          "sec-fetch-site": "same-origin",
        }),
      );
      expect(asResult(response).kind).toBe("result");
    });

    it("a bad Host still gives the HTML 421, where the same request with a good Host gives JSON", async () => {
      const { h, s } = await afterX8();
      expect(asResult(await previewPost(h, s, target, fields)).kind).toBe("result");
      const response = await previewPost(h, s, target, fields, { host: "attacker.example" });
      expect(response.status).toBe(421);
      expect(header(response, "content-type")).toBe("text/html; charset=utf-8");
    });

    it("GET gives the HTML 405 with Allow: POST", async () => {
      const { h, s } = await afterX8();
      const response = await get(h, target, s);
      expect(response.status).toBe(405);
      expect(header(response, "allow")).toBe("POST");
      expect(header(response, "content-type")).toBe("text/html; charset=utf-8");
    });
  });

  it.each(["cross-site", "same-site"])(
    "Z12 evaluation with sec-fetch-site %s: 403 refused csrf, event csrf-refused",
    async (site) => {
      const { h, s } = await afterX8();
      const response = await get(h, evaluation(), s, { "sec-fetch-site": site });
      expect(response.status).toBe(403);
      expect(wire(response)).toEqual({ kind: "refused", reason: "csrf" });
      expect(h.logs.at(-1)).toEqual({
        method: "GET",
        route: "evaluation",
        status: 403,
        event: "csrf-refused",
      });
    },
  );

  it.each(["same-origin", "none"])("evaluation with sec-fetch-site %s passes", async (site) => {
    const { h, s } = await afterX8();
    expect(asResult(await get(h, evaluation(), s, { "sec-fetch-site": site })).revision).toBe(2);
  });

  it("evaluation: a bad Host gives the HTML 421, and POST the HTML 405 with Allow: GET", async () => {
    const { h, s } = await afterX8();
    const badHost = await get(h, evaluation(), s, { host: "attacker.example" });
    expect(badHost.status).toBe(421);
    expect(header(badHost, "content-type")).toBe("text/html; charset=utf-8");
    const wrongMethod = await post(h, evaluation(), {}, s);
    expect(wrongMethod.status).toBe(405);
    expect(header(wrongMethod, "allow")).toBe("GET");
  });

  it("an unknown path under a scenario gives the HTML 404, next to the JSON preview routes", async () => {
    const { h, s } = await afterX8();
    expect(
      asResult(await previewPost(h, s, previewEdits(), { ...EDITS_Z4, revision: "2" })).kind,
    ).toBe("result");
    const response = await previewPost(h, s, at(SCN, "/preview/other"), { revision: "2" });
    expect(response.status).toBe(404);
    expect(header(response, "content-type")).toBe("text/html; charset=utf-8");
  });
});

describe("W52 the handler table, row by row", () => {
  it.each([
    ["evaluation", (h: Harness, s: Session) => get(h, evaluation(SCN_MISSING), s)],
    [
      "preview-edits",
      (h: Harness, s: Session) =>
        previewPost(h, s, previewEdits(SCN_MISSING), { ...EDITS_Z4, revision: "1" }),
    ],
    [
      "preview-change",
      (h: Harness, s: Session) =>
        previewPost(h, s, previewChange(SCN_MISSING), { ...X8, revision: "1" }),
    ],
  ] as const)("%s: scenario not found gives 404 refused not-found", async (_, send) => {
    const { h, s } = await afterX8();
    const response = await withoutWrites(h, () => send(h, s));
    expect(response.status).toBe(404);
    expect(wire(response)).toEqual({ kind: "refused", reason: "not-found" });
  });

  it("an unknown id with a bad revision gives 404", async () => {
    const { h, s } = await afterX8();
    const response = await previewPost(h, s, previewEdits(SCN_MISSING), {
      ...EDITS_Z4,
      revision: "x",
    });
    expect(response.status).toBe(404);
    expect(wire(response)).toEqual({ kind: "refused", reason: "not-found" });
  });

  describe.each([
    ["preview-edits", previewEdits(), EDITS_Z4],
    ["preview-change", previewChange(), X8],
  ] as const)("%s", (_, target, fields) => {
    it.each([[null], [""], ["x"], ["0"], ["-1"], ["1.5"], ["2e0"]])(
      "revision %j gives 422 refused revision",
      async (revision) => {
        const { h, s } = await afterX8();
        const posted = revision === null ? fields : { ...fields, revision };
        const response = await withoutWrites(h, () => previewPost(h, s, target, posted));
        expect(response.status).toBe(422);
        expect(wire(response)).toEqual({ kind: "refused", reason: "revision" });
      },
    );

    it("Z6 a stale revision gives 409 refused conflict", async () => {
      const { h, s } = await afterX8();
      const response = await withoutWrites(h, () =>
        previewPost(h, s, target, { ...fields, revision: "1" }),
      );
      expect(response.status).toBe(409);
      expect(wire(response)).toEqual({ kind: "refused", reason: "conflict" });
    });

    it("a stale revision with a bad field gives 409", async () => {
      const { h, s } = await afterX8();
      const bad = target.endsWith("/edits") ? { savings: "-1" } : { principal: "-1" };
      const response = await previewPost(h, s, target, { ...fields, ...bad, revision: "1" });
      expect(response.status).toBe(409);
      expect(wire(response)).toEqual({ kind: "refused", reason: "conflict" });
    });

    it("an unreadable scenario gives 422 refused unreadable", async () => {
      const { h, s } = await signedIn();
      h.repo.seed(SCN, { version: 1, id: SCN, name: "", changes: [], edits: {} }, 2);
      const response = await withoutWrites(h, () =>
        previewPost(h, s, target, { ...fields, revision: "2" }),
      );
      expect(response.status).toBe(422);
      expect(wire(response)).toEqual({ kind: "refused", reason: "unreadable" });
    });

    it("Z9 a baseline error gives 422 baseline-error with the page's lines, event baseline-error", async () => {
      const { h, s } = await afterX8();
      baselineFails(h, "missing");
      const response = await withoutWrites(h, () =>
        previewPost(h, s, target, { ...fields, revision: "2" }),
      );
      expect(response.status).toBe(422);
      expect(wire(response)).toEqual({
        kind: "baseline-error",
        lines: ["Baseline file not found"],
      });
      expect(h.logs.at(-1)).toMatchObject({ status: 422, event: "baseline-error" });
    });

    it("any other exception gives 500 refused internal, event internal-error, without its message", async () => {
      const { h, s } = await afterX8();
      h.repo.failures.get = new Error("zqmark 81726354");
      const response = await previewPost(h, s, target, { ...fields, revision: "2" });
      expect(response.status).toBe(500);
      expect(wire(response)).toEqual({ kind: "refused", reason: "internal" });
      expect(response.body).not.toMatch(/zqmark|81726354/);
      expect(h.logs.at(-1)).toMatchObject({ status: 500, event: "internal-error" });
    });
  });

  it("evaluation: an unreadable scenario gives 422 refused unreadable", async () => {
    const { h, s } = await signedIn();
    h.repo.seed(SCN, null, 1);
    const response = await withoutWrites(h, () => get(h, evaluation(), s));
    expect(response.status).toBe(422);
    expect(wire(response)).toEqual({ kind: "refused", reason: "unreadable" });
  });

  it("Z9 evaluation with the baseline missing: 200 baseline-error, event baseline-error", async () => {
    const { h, s } = await afterX8();
    baselineFails(h, "missing");
    const response = await withoutWrites(h, () => get(h, evaluation(), s));
    expect(response.status).toBe(200);
    expect(wire(response)).toEqual({ kind: "baseline-error", lines: ["Baseline file not found"] });
    expect(h.logs.at(-1)).toEqual({
      method: "GET",
      route: "evaluation",
      status: 200,
      event: "baseline-error",
    });
  });

  it("evaluation reads no revision: any revision in the query is ignored", async () => {
    const { h, s } = await afterX8();
    expect(asResult(await get(h, `${evaluation()}?revision=1`, s)).revision).toBe(2);
  });

  it("preview-change: current changes that fail applyChanges give 422 planner-error (X23's scenario)", async () => {
    const { h, s } = await signedIn();
    seed(h, {
      changes: [
        {
          kind: "set-rate",
          debtId: "debt-999",
          annualRate: pct("5"),
        },
      ],
    });
    const response = await withoutWrites(h, () =>
      previewPost(h, s, previewChange(), {
        kind: "remove-debt",
        target: "debt-001",
        revision: "1",
      }),
    );
    expect(response.status).toBe(422);
    const body = wire(response);
    expect(body).toMatchObject({ kind: "planner-error", revision: 1 });
    expect(body.kind === "planner-error" ? body.lines.join("\n") : "").toContain(
      "unknown-reference",
    );
  });

  it("the planner rejects the result: 200 planner-error with the revision, on evaluation and preview-edits (X17's scenario)", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [{ kind: "set-rate", debtId: "debt-999", annualRate: pct("5") }] });
    for (const response of [
      await get(h, evaluation(), s),
      await previewPost(h, s, previewEdits(), { ...EDITS_Z4, revision: "1" }),
    ]) {
      expect(response.status).toBe(200);
      const body = wire(response);
      expect(body).toMatchObject({ kind: "planner-error", revision: 1 });
      expect(body.kind === "planner-error" ? body.lines.join("\n") : "").toContain(
        "unknown-reference",
      );
    }
  });

  it("Z11 X28's scenario: evaluation gives 200 planner-error with Amounts are too large to calculate", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [addFixedCost(m(MAX), "new-cost-1"), addFixedCost(m(MAX), "new-cost-2")] });
    const response = await get(h, evaluation(), s);
    expect(response.status).toBe(200);
    expect(wire(response)).toEqual({
      kind: "planner-error",
      revision: 1,
      lines: ["Amounts are too large to calculate"],
    });
  });

  it("Z8 bad fields give 422 field-errors, one for rate, whose message does not contain -1", async () => {
    const { h, s } = await afterX8();
    const response = await withoutWrites(h, () =>
      previewPost(h, s, previewChange(), {
        kind: "set-rate",
        target: "debt-001",
        rate: "-1",
        revision: "2",
      }),
    );
    expect(response.status).toBe(422);
    const body = wire(response);
    if (body.kind !== "field-errors") throw new Error(JSON.stringify(body));
    expect(body.errors.map((e) => e.field)).toEqual(["rate"]);
    expect(body.errors[0]?.message).not.toContain("-1");
  });

  it("parseScenario issues (a label over 100 code units) give 422 field-errors for label", async () => {
    const { h, s } = await afterX8();
    const response = await previewPost(h, s, previewChange(), {
      kind: "add-fixed-cost",
      label: "x".repeat(101),
      monthly: "100",
      revision: "2",
    });
    expect(response.status).toBe(422);
    const body = wire(response);
    expect(body.kind === "field-errors" ? body.errors.map((e) => e.field) : body).toEqual([
      "label",
    ]);
  });
});

// Amended by T043: the preview is in whole kroner, so its exact øre are compared with the page's texts.
describe("W53 a preview has the amounts the compare page shows after the same input is saved", () => {
  it("Z4 preview-edits after X8: food 10 000 kr edited, transport 5 500 kr; no write, revision still 2", async () => {
    const { h, s } = await afterX8();
    const r = asResult(
      await withoutWrites(h, () =>
        previewPost(h, s, previewEdits(), { ...EDITS_Z4, revision: "2" }),
      ),
    );
    expect(r.revision).toBe(2);
    const food = r.rows.find((w) => w.key === "budget.categories.cat-food.amount");
    expect(food?.scenario).toEqual({ ore: 1_000_000, text: `10${NBSP}000${NBSP}kr` });
    expect(food?.edited).toBe(true);
    const transport = r.rows.find((w) => w.key === "budget.categories.cat-transport.amount");
    expect(transport?.scenario?.text).toBe(`5${NBSP}500${NBSP}kr`);
    expect(h.repo.stored(SCN).revision).toBe(2);
  });

  it("Z17 food 10 000,50 after X8: each amount is rounded from its own exact øre, so the row looks 1 kr off", async () => {
    const { h, s } = await afterX8();
    const fields = { ...EDITS_Z4, "category.cat-food": "10000,50", revision: "2" };
    const r = asResult(await withoutWrites(h, () => previewPost(h, s, previewEdits(), fields)));
    expect(r.rows.find((w) => w.key === "budget.categories.cat-food.amount")).toMatchObject({
      baseline: { ore: 1_380_000, text: `13${NBSP}800${NBSP}kr` },
      scenario: { ore: 1_000_050, text: `10${NBSP}001${NBSP}kr` },
      difference: { ore: -379_950, text: `-3${NBSP}800${NBSP}kr` },
    });
  });

  it("Z18 food 13 800,30 on X6's scenario: a difference of 30 øre is Under 1 kr", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const fields = { ...EDITS_Z4, "category.cat-food": "13800,30", revision: "1" };
    const r = asResult(await withoutWrites(h, () => previewPost(h, s, previewEdits(), fields)));
    const food = r.rows.find((w) => w.key === "budget.categories.cat-food.amount");
    expect(food?.difference).toEqual({ ore: 30, text: `Under 1${NBSP}kr` });
  });

  it("preview-edits equals the compare page after edits is posted with the same fields", async () => {
    const { h, s } = await afterX8();
    const fields = { ...EDITS_Z4, savings: "7 000", revision: "2" };
    const r = asResult(await previewPost(h, s, previewEdits(), fields));
    expect((await post(h, at(SCN, "/edits"), fields, s)).status).toBe(303);
    expectSameAsPage(r, await page(h, at(SCN), s));
  });

  it("Z7 preview-change on X6's scenario with X8's fields equals the compare page after change-add, new-loan-1 included", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const fields = { ...X8, revision: "1" };
    const r = asResult(await withoutWrites(h, () => previewPost(h, s, previewChange(), fields)));
    expect(r.revision).toBe(1);
    expect(r.lending.scenario.map((k) => k.key)).toContain("loan-to-value.new-loan-1");
    expect(h.repo.stored(SCN).document).toMatchObject({ changes: [] });
    expect((await post(h, at(SCN, "/changes"), fields, s)).status).toBe(303);
    expectSameAsPage(r, await page(h, at(SCN), s));
  });

  it("Z3 evaluation after X8: revision 2, the food and debt cost texts, and the loan-to-value check on the scenario side only", async () => {
    const { h, s } = await afterX8();
    const r = asResult(await withoutWrites(h, () => get(h, evaluation(), s)));
    expect(r.revision).toBe(2);
    const byKey = new Map(r.rows.map((w) => [w.key, w]));
    expect(byKey.get("budget.categories.cat-food.amount")?.scenario).toEqual({
      ore: 1_260_000,
      text: `12${NBSP}600${NBSP}kr`,
    });
    const differences = ["debtCostsTotal", "budget.available", "netIncome"].map(
      (key) => byKey.get(key)?.difference,
    );
    expect(differences).toEqual([
      { ore: 200_000, text: `+2${NBSP}000${NBSP}kr` },
      { ore: -200_000, text: `-2${NBSP}000${NBSP}kr` },
      { ore: 0, text: "No change" },
    ]);
    const ltv = r.lending.scenario.find((k) => k.key === "loan-to-value.new-loan-1");
    expect(ltv?.actual).toEqual({ ore: 60_000_000, text: `600${NBSP}000${NBSP}kr` });
    expect(ltv?.heading).toBe("loan-to-value: new-loan-1");
    expect(r.lending.baseline.map((k) => k.key)).not.toContain("loan-to-value.new-loan-1");
    expectSameAsPage(r, await page(h, at(SCN), s));
  });

  it("the rows come in the stated order with the stated headings and inBudgetChart, and each ore is the planner's value", async () => {
    const { h, s } = await afterX8();
    const r = asResult(await get(h, evaluation(), s));
    const ev = evaluated(h, {
      id: SCN,
      name: "Example",
      changes: [changeA({ id: "new-loan-1" })],
      edits: {},
    });
    if (!ev.ok) throw new Error("test setup: the planner rejects X8's scenario");
    const categories = ev.value.scenario.budget.categories;
    expect(r.rows.map((w) => [w.key, w.heading, w.inBudgetChart])).toEqual([
      ["netIncome", "Net income", false],
      ["fixedCostsTotal", "Fixed costs", true],
      ["debtCostsTotal", "Debt costs", true],
      ["firstYearInterestTotal", "Interest the first year", false],
      ["budget.available", "Available", false],
      ["budget.savings.amount", "Savings", true],
      ...categories.map((c) => [`budget.categories.${c.id}.amount`, c.label, true]),
      ["budget.unallocated", "Unallocated", false],
      ["budget.shortfall", "Shortfall", true],
    ]);
    const net = r.rows[0];
    expect([net?.baseline?.ore, net?.scenario?.ore, net?.difference?.ore]).toEqual([
      ev.value.baseline.netIncome,
      ev.value.scenario.netIncome,
      ev.value.difference.netIncome,
    ]);
    expect(r.lending.scenario.map((k) => [k.key, k.status, k.reason])).toEqual(
      ev.value.scenario.lending.map((k) => [
        k.subject === null ? k.rule : `${k.rule}.${k.subject}`,
        k.status,
        k.reason,
      ]),
    );
    for (const w of r.rows) expect(w.edited, w.key).toBe(false);
  });

  it("W70 ore is the planner's exact value and text its whole-krone form, for rows, limits, actuals and the deduction", async () => {
    const { h, s } = await signedIn();
    // Amounts with øre, a higher rate for a deduction, and a borrower's other debt for a null limit.
    const { changes, edits } = seed(h, {
      changes: [
        changeA({ id: "new-loan-1", principal: m(60_000_049), propertyValue: m(75_000_099) }),
        setRate("debt-001", "6"),
        addFixedCost(m(123_456), "new-cost-1"),
        changeO(),
      ],
      edits: { savings: m(612_345), categories: { "cat-food": m(1_000_050) } },
    });
    const r = asResult(await get(h, evaluation(), s));
    const ev = unwrap(evaluated(h, { id: SCN, name: "Example", changes, edits }));
    const { budget } = ev.scenario;
    const exact = Object.fromEntries(differenceCells(ev));
    expect(r.rows.map((w) => w.difference?.ore)).toEqual(
      r.rows.map((w) => exact[differencePath(w.key)]),
    );
    expect(r.rows.map((w) => w.scenario?.ore)).toEqual([
      ev.scenario.netIncome,
      ev.scenario.fixedCostsTotal,
      ev.scenario.debtCostsTotal,
      ev.scenario.firstYearInterestTotal,
      budget.available,
      budget.savings.amount,
      ...budget.categories.map((c) => c.amount),
      budget.unallocated,
      budget.shortfall,
    ]);
    for (const side of ["baseline", "scenario"] as const)
      expect(r.lending[side].map((k) => [k.limit.ore, k.actual.ore])).toEqual(
        ev[side].lending.map((k) => [k.limit, k.actual]),
      );
    const { interestDeduction } = ev;
    if (interestDeduction.status !== "estimate") throw new Error("test setup: no deduction");
    expect(r.deduction).toEqual({
      ore: interestDeduction.yearly,
      text: wholeKr(interestDeduction.yearly),
    });
    expect(interestDeduction.yearly, "test setup").not.toBe(0);
    expect(
      r.lending.scenario.map((k) => k.actual.text),
      "test setup: a null amount",
    ).toContain("-");
    expectWholeKroneTexts(r);
  });

  it("every WireAmount has ore as a safe integer or null, and the whole-krone text of ore or -", async () => {
    const { h, s } = await afterX8();
    const r = asResult(await get(h, evaluation(), s));
    const amounts: WireAmount[] = [
      ...r.rows.flatMap((w) => [w.baseline, w.scenario, w.difference]).filter((a) => a !== null),
      ...[...r.lending.baseline, ...r.lending.scenario].flatMap((k) => [k.limit, k.actual]),
      ...(r.deduction === null ? [] : [r.deduction]),
    ];
    for (const a of amounts) if (a.ore !== null) expect(Number.isSafeInteger(a.ore)).toBe(true);
    expectWholeKroneTexts(r);
  });
});

describe("W54 field-errors carry the form's messages, one per bad field, without the typed value", () => {
  const CASES: [string, Fields, readonly string[]][] = [
    ["set-rate", { kind: "set-rate", target: "debt-001", rate: "-1" }, ["rate"]],
    [
      "add-loan",
      { ...X8, principal: "zq81726354", term_months: "0" },
      ["principal", "term_months"],
    ],
    [
      "add-fixed-cost",
      { kind: "add-fixed-cost", label: "", monthly: "1.234,56" },
      ["label", "monthly"],
    ],
  ];

  /** The new lines of a refused form page against `base`. */
  async function formMessages(
    h: Harness,
    s: Session,
    target: string,
    fields: Fields,
    base: HtmlElement,
  ) {
    const response = await post(h, target, fields, s);
    expect(response.status).toBe(422);
    return newLines(parsePage(response.body), base);
  }

  it.each(CASES)("preview-change %s", async (kind, fields, bad) => {
    const { h, s } = await afterX8();
    const posted = { ...fields, revision: "2" };
    const response = await previewPost(h, s, previewChange(), posted);
    expect(response.status).toBe(422);
    const body = wire(response);
    if (body.kind !== "field-errors") throw new Error(JSON.stringify(body));
    expect(body.errors.map((e) => e.field).sort()).toEqual([...bad].sort());
    const base = await page(h, at(SCN, `/changes/new?kind=${kind}`), s);
    const lines = await formMessages(h, s, at(SCN, "/changes"), posted, base);
    for (const { field, message } of body.errors) {
      expect(message, field).not.toBe("");
      expect(
        lines.some((line) => line.includes(message)),
        `${field}: ${message} | ${lines.join(" | ")}`,
      ).toBe(true);
      for (const value of Object.values(fields).filter((v) => /zq|\d{2}/.test(v)))
        expect(message).not.toContain(value);
    }
  });

  it("preview-edits with savings -1", async () => {
    const { h, s } = await afterX8();
    const posted = { ...EDITS_Z4, savings: "-1", revision: "2" };
    const body = wire(await previewPost(h, s, previewEdits(), posted));
    if (body.kind !== "field-errors") throw new Error(JSON.stringify(body));
    expect(body.errors.map((e) => e.field)).toEqual(["savings"]);
    const base = await page(h, at(SCN), s);
    const lines = await formMessages(h, s, at(SCN, "/edits"), posted, base);
    expect(lines.some((line) => line.includes(body.errors[0]?.message ?? "\u0000"))).toBe(true);
    expect(body.errors[0]?.message).not.toContain("-1");
  });
});

describe("W55 one log entry per request, without request or stored values", () => {
  it("each request gives one entry with its route, status and event", async () => {
    const { h, s } = await afterX8();
    const steps: [() => Promise<WebResponse>, object][] = [
      [
        () => get(h, "/client/planner.js"),
        { method: "GET", route: "client-script", status: 200, event: null },
      ],
      [
        () => get(h, evaluation(), s),
        { method: "GET", route: "evaluation", status: 200, event: null },
      ],
      [
        () => get(h, evaluation()),
        { method: "GET", route: "evaluation", status: 401, event: null },
      ],
      [
        () => previewPost(h, s, previewEdits(), { ...EDITS_Z4, revision: "2" }),
        { method: "POST", route: "preview-edits", status: 200, event: null },
      ],
      [
        () => previewPost(h, s, previewChange(), { ...X8, revision: "2" }),
        { method: "POST", route: "preview-change", status: 200, event: null },
      ],
      [
        () =>
          previewPost(
            h,
            s,
            previewChange(),
            { ...X8, revision: "2" },
            { "x-csrf-token": undefined },
          ),
        { method: "POST", route: "preview-change", status: 403, event: "csrf-refused" },
      ],
    ];
    for (const [send, entry] of steps) {
      const before = h.logs.length;
      await send();
      expect(h.logs.slice(before)).toEqual([entry]);
    }
  });

  it("values injected into the path, headers, body, baseline and scenarios never appear", async () => {
    const { h, s } = await signedIn();
    seed(h, {
      name: "zqmark name",
      changes: [changeA({ id: "new-loan-1", label: "zqmark label", principal: m(81_726_354) })],
    });
    const headers = { "user-agent": "zqmark agent", "x-zqmark": "zqmark" };
    await get(h, "/client/zqmark.js", s, headers);
    await get(h, `${evaluation()}?zqmark=81726354`, s, headers);
    await get(h, evaluation(), s, headers);
    await previewPost(
      h,
      s,
      previewEdits(),
      { savings: "81726354", zqmark: "zqmark", revision: "1" },
      headers,
    );
    await previewPost(h, s, previewChange(), {
      kind: "add-fixed-cost",
      label: "zqmark",
      monthly: "817263,54",
      revision: "1",
    });
    await previewPost(h, s, previewChange(), { kind: "zqmark", revision: "zqmark" });
    await previewPost(h, s, previewEdits(), { revision: "1" }, { "x-csrf-token": "zqmark" });
    h.repo.failures.get = new Error("zqmark 81726354");
    await get(h, evaluation(), s);
    expect(h.logs.length).toBeGreaterThanOrEqual(8);
    expect(h.logs.map((entry) => entry.route)).toEqual(
      expect.arrayContaining(["evaluation", "preview-edits", "preview-change"]),
    );
    expect(JSON.stringify(h.logs)).not.toMatch(/zqmark|81726354|817263/i);
    for (const secret of [s.csrf, s.cookie.replace("planner_session=", ""), SCN])
      expect(JSON.stringify(h.logs)).not.toContain(secret);
  });
});

describe("W51 no route of § Interactive pages writes", () => {
  it("a successful request to each route leaves the repository alone (spy and stored records)", async () => {
    const { h, s } = await afterX8();
    seed(h, { id: SCN_2, name: "Second" });
    await withoutWrites(h, async () => {
      await get(h, "/client/planner.js");
      asResult(await get(h, evaluation(), s));
      asResult(
        await previewPost(h, s, previewEdits(), { ...EDITS_Z4, savings: "1", revision: "2" }),
      );
      asResult(await previewPost(h, s, previewChange(), { ...X8, revision: "2" }));
      asResult(
        await previewPost(h, s, previewChange(SCN_2), {
          kind: "remove-debt",
          target: "debt-001",
          revision: "1",
        }),
      );
    });
    expect(h.repo.stored(SCN).revision).toBe(2);
  });

  it("a request through the real request builder with the form's csrf field only never reaches the handler's work", async () => {
    const { h, s } = await afterX8();
    const req = request(
      "POST",
      previewEdits(),
      s,
      { "content-type": "application/x-www-form-urlencoded" },
      `csrf=${s.csrf}&revision=2`,
    );
    const response = await withoutWrites(h, () => h.web.handle(req));
    expect(response.status).toBe(403);
  });
});
