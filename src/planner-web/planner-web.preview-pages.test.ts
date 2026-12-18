// T039 planner-web: which pages carry the script element and the preview panel (src/planner-web/SPEC.md
// § Interactive pages, Client scripts › Pages; criterion W49 as amended by T046, with W16 as amended by
// T039). The rest of the compare page's markup for the live updates (W92) is in planner-web.live.test.ts.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  elements,
  formTo,
  type HtmlElement,
  parsePage,
  readableText,
  textContent,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineFails,
  expectSafePage,
  get,
  type Harness,
  page,
  SCN,
  SCN_MISSING,
  request,
  type Session,
  seed,
  signedIn,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { DISCLAIMER } from "../../tests/helpers/planner-web-client.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { changeA, pct } from "../../tests/helpers/planner.js";

const CHANGE_FORM = at(SCN, "/changes/new?kind=add-loan");

/** A stored change that `applyChanges` rejects (X17's scenario: the debt does not exist). */
const UNKNOWN_DEBT = { kind: "set-rate", debtId: "debt-999", annualRate: pct("5") } as const;

async function body(h: Harness, target: string, s: Session | null): Promise<string> {
  return (await get(h, target, s)).body;
}

/** The page's script elements, each with its parent's tag and its attributes. */
const scripts = (root: HtmlElement): [string | undefined, [string, string][]][] =>
  elements(root, "script").map((e) => [e.parent?.tag, [...e.attrs]]);

const ONE_SCRIPT_IN_HEAD = [
  [
    "head",
    [
      ["type", "module"],
      ["src", "/client/planner.js"],
    ],
  ],
];

const panels = (root: HtmlElement): HtmlElement[] =>
  elements(root).filter((e) => e.attrs.get("id") === "preview");

/** The panel of § Interactive pages: hidden, its source, the heading, the disclaimer and an empty body. */
function expectPanel(root: HtmlElement, id: string): void {
  const found = panels(root);
  expect(found).toHaveLength(1);
  const [panel] = found;
  if (panel === undefined) return;
  expect(panel.tag).toBe("section");
  expect(panel.attrs.get("class")).toBe("preview");
  expect(panel.attrs.get("data-preview-source")).toBe(`/scenarios/${id}/evaluation`);
  expect(panel.attrs.has("hidden")).toBe(true);
  const headings = elements(panel).filter((e) => /^h[1-6]$/.test(e.tag));
  expect(headings.map((e) => textContent(e).trim())).toContain("Preview");
  expect(readableText(panel)).toContain(DISCLAIMER);
  const bodies = elements(panel).filter((e) => e.attrs.has("data-preview-body"));
  expect(bodies.map((e) => [e.tag, e.children])).toEqual([["div", []]]);
}

/** Neither the script element nor the panel nor any `data-preview` attribute. */
function expectNoPreview(text: string, name: string): void {
  const root = parsePage(text);
  expect(scripts(root), name).toEqual([]);
  expect(panels(root), name).toEqual([]);
  const withPreview = [root, ...elements(root)].filter(
    (e) => e.attrs.has("data-preview") || e.attrs.has("data-preview-source"),
  );
  expect(
    withPreview.map((e) => e.tag),
    name,
  ).toEqual([]);
  expectSafePage(text, name);
}

describe("W49 the compare page and the change-form page carry the script and the panel", () => {
  it("the compare page with an evaluation: one script in head, the edits form's data-preview, and no panel", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [changeA({ id: "new-loan-1" })] });
    const text = await body(h, at(SCN), s);
    const root = parsePage(text);
    expect(scripts(root)).toEqual(ONE_SCRIPT_IN_HEAD);
    expect(panels(root)).toEqual([]);
    expect(formTo(root, at(SCN, "/edits")).element.attrs.get("data-preview")).toBe(
      `/scenarios/${SCN}/preview/edits`,
    );
    expectSafePage(text, "compare page");
  });

  it("the compare page of a scenario without changes has the script and no panel too", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const root = await page(h, at(SCN), s);
    expect(scripts(root)).toEqual(ONE_SCRIPT_IN_HEAD);
    expect(panels(root)).toEqual([]);
  });

  it("the change-form page with a form: one script in head, the panel, the change form's data-preview", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const text = await body(h, CHANGE_FORM, s);
    const root = parsePage(text);
    expect(scripts(root)).toEqual(ONE_SCRIPT_IN_HEAD);
    expectPanel(root, SCN);
    expect(formTo(root, at(SCN, "/changes")).element.attrs.get("data-preview")).toBe(
      `/scenarios/${SCN}/preview/changes`,
    );
    expectSafePage(text, "change-form page");
  });

  it("only the edits form and the change form carry data-preview", async () => {
    const { h, s } = await signedIn();
    seed(h);
    for (const [target, action] of [
      [at(SCN), at(SCN, "/edits")],
      [CHANGE_FORM, at(SCN, "/changes")],
    ] as const) {
      const root = await page(h, target, s);
      const marked = elements(root).filter((e) => e.attrs.has("data-preview"));
      expect(
        marked.map((e) => [e.tag, e.attrs.get("action")]),
        target,
      ).toEqual([["form", action]]);
    }
  });
});

describe("W49 no other page has the script or the panel", () => {
  it("the list page", async () => {
    const { h, s } = await signedIn();
    seed(h);
    expectNoPreview(await body(h, "/", s), "list page");
  });

  it("the confirmation page", async () => {
    const { h, s } = await signedIn();
    seed(h);
    expectNoPreview(await body(h, at(SCN, "/delete"), s), "confirmation page");
  });

  it("the 401 page", async () => {
    const { h } = await signedIn();
    seed(h);
    const response = await get(h, at(SCN), null);
    expect(response.status).toBe(401);
    expectNoPreview(response.body, "401");
  });

  it("the 404 page of an unknown scenario, the HTML 404 of an unknown path and the 405 page", async () => {
    const { h, s } = await signedIn();
    seed(h);
    for (const [target, status] of [
      [at(SCN_MISSING), 404],
      ["/no-such-page", 404],
    ] as const) {
      const response = await get(h, target, s);
      expect(response.status, target).toBe(status);
      expectNoPreview(response.body, target);
    }
    const wrong = await h.web.handle(request("PUT", at(SCN, "/delete"), s));
    expect(wrong.status).toBe(405);
    expectNoPreview(wrong.body, "405");
  });

  it.each(["missing", "invalid-json"] as const)(
    "the compare page and the change-form page with a baseline error (%s)",
    async (kind) => {
      const { h, s } = await signedIn();
      seed(h);
      baselineFails(h, kind);
      for (const target of [at(SCN), CHANGE_FORM])
        expectNoPreview(await body(h, target, s), `${target} (${kind})`);
    },
  );

  it("the compare page with a planner error", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [UNKNOWN_DEBT] });
    expectNoPreview(await body(h, at(SCN), s), "planner error");
  });

  it("the compare page and the change-form page of an unreadable scenario", async () => {
    const { h, s } = await signedIn();
    h.repo.seed(SCN, { version: 1, id: SCN, name: "", changes: [], edits: {} });
    for (const target of [at(SCN), CHANGE_FORM])
      expectNoPreview(await body(h, target, s), `${target} (unreadable)`);
  });

  it("the change-form page without a form, when the current changes fail applyChanges", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [UNKNOWN_DEBT] });
    const text = await body(h, CHANGE_FORM, s);
    expect(elements(parsePage(text), "form").map((f) => f.attrs.get("action"))).not.toContain(
      at(SCN, "/changes"),
    );
    expectNoPreview(text, "change-form page without a form");
  });
});
