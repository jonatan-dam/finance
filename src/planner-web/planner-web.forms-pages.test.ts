// T216 planner-web: the pages of the investment forms, the links to them, their markup and the log (src/planner-web/SPEC.md
// § Investment forms, Form routes and Form fields; criteria W153 and W160). Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  control,
  controlNames,
  elements,
  forms,
  formTo,
  type HtmlElement,
  parsePage,
  textContent,
  textLines,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fund,
  IO,
  LARGEST,
  movement,
  noFund,
  noOpening,
  stored,
} from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  answerOf,
  expectRefused,
  expectTextPage,
  ENTRY_KINDS,
  FORM_KINDS,
  FORM_NOTES,
  formPath,
  idField,
  LINK_TEXTS,
  MESSAGES,
  NEW_FUND,
  newIdOf,
  open,
  send,
  STORED,
  titleOfForm,
  TO_FUND_A,
  TO_OVERVIEW,
  typedNames,
  VALID,
  type World,
} from "../../tests/helpers/planner-web-forms.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fundDocs,
  fundPageOf,
  fundPath,
  linksIn,
  overviewOf,
  paragraphs,
  placesOf,
  titleOf,
  TOO_LARGE,
} from "../../tests/helpers/planner-web-investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ancestors, headings, only, trimmed } from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectSafePage, get, signedIn } from "../../tests/helpers/planner-web.js";
import type { RepositoryError } from "./index.js";

const ERROR_KINDS = [
  "not-found",
  "already-exists",
  "revision-conflict",
  "storage",
] as const satisfies readonly RepositoryError["kind"][];

const inputOf = (root: HtmlElement, path: string, name: string): HtmlElement =>
  only(
    elements(formTo(root, path).element, "input").filter((e) => e.attrs.get("name") === name),
    `input ${name}`,
  );

/** The text of the label of an input: around it, or with its id. */
function labelOf(root: HtmlElement, input: HtmlElement): string {
  const around = ancestors(input).filter(({ tag }) => tag === "label");
  const id = input.attrs.get("id");
  const byId = elements(root, "label").filter(
    ({ attrs }) => id !== undefined && attrs.get("for") === id,
  );
  return trimmed(only([...new Set([...around, ...byId])], "label"));
}

// ---- W153 ----

describe("W153 the seven forms", () => {
  it.each(FORM_KINDS)(
    "%s: exactly the stated fields, empty, with the note, title, button and link",
    async (kind) => {
      const world = await signedIn({ investments: STORED });
      const { root, path } = await open(world, kind);
      const form = formTo(root, path);
      const id = idField(kind);
      const names = [...typedNames(kind), "csrf", "revision", ...(id === null ? [] : [id])];
      expect(form.method).toBe("post");
      expect(form.controls.map(({ name }) => name).toSorted()).toEqual(names.toSorted());
      expect(controlNames(form)).toEqual(names.toSorted());
      expect(control(form, "csrf").value).toBe(world.s.csrf);
      expect(control(form, "revision").value).toBe("8");

      for (const name of names) {
        const { attrs } = inputOf(root, path, name);
        const isTyped = typedNames(kind).includes(name);
        expect(attrs.get("type") === "hidden", name).toBe(!isTyped);
        if (!isTyped) continue;
        expect(attrs.get("value") ?? "", name).toBe("");
        expect(attrs.has("placeholder"), name).toBe(false);
        expect(attrs.get("autocomplete"), name).toBe("off");
        expect(attrs.get("type"), name).toBe(name === "day" ? "date" : "text");
        if (name === "amount") expect(attrs.get("inputmode")).toBe("decimal");
      }
      const labels = typedNames(kind).map((name) => labelOf(root, inputOf(root, path, name)));
      expect(labels).toEqual(kind === "new-fund" ? ["Name", "Group"] : ["Day", "Amount"]);

      expect(titleOf(root)).toBe(titleOfForm(kind));
      expect(headings(root).map(trimmed)).toContain(titleOfForm(kind));
      expect(paragraphs(root).filter((text) => text === FORM_NOTES[kind])).toHaveLength(1);
      for (const other of FORM_KINDS)
        if (other !== kind) expect(textLines(root)).not.toContain(FORM_NOTES[other]);
      expect(elements(form.element, "button").map(trimmed)).toEqual(["Save"]);
      expect(linksIn(root)).toEqual([kind === "new-fund" ? TO_OVERVIEW : TO_FUND_A]);
      expect(textLines(root).at(-1)).toBe(linksIn(root)[0]?.[1]);
      const fundLines = textLines(root).filter((line) => line.startsWith("Fund:"));
      expect(fundLines).toEqual(kind === "new-fund" ? [] : ["Fund: Example fund A"]);
      expect(textLines(root)).not.toContain("Nothing was saved.");
    },
  );

  it.each(FORM_KINDS)("%s: revision is the number of stored documents", async (kind) => {
    const world = await signedIn({ investments: STORED.slice(0, 1) });
    expect((await open(world, kind)).hidden.revision).toBe("1");
    world.h.investments.documents = [...STORED, stored(noOpening("B"))];
    expect((await open(world, kind)).hidden.revision).toBe("9");
  });

  it("new fund without a stored document: revision is 0", async () => {
    expect((await open(await signedIn(), "new-fund")).hidden.revision).toBe("0");
  });

  it.each(FORM_KINDS)(
    "%s: each GET makes its id from randomBytes(16), and calls no add",
    async (kind) => {
      const world = await signedIn({ investments: STORED });
      const { h } = world;
      const from = h.draws.length;
      const opened = [await open(world, kind), await open(world, kind)];
      const drawn = h.draws.slice(from).map((bytes) => Buffer.from(bytes).toString("hex"));
      if (idField(kind) === null) expect(drawn).toEqual([]);
      else {
        expect(opened.map(newIdOf)).toEqual(drawn);
        for (const id of drawn) expect(id).toMatch(/^[0-9a-f]{32}$/);
        expect(new Set(drawn).size).toBe(2);
      }
      expect(h.investments.calls).toEqual(["list", "list"]);
    },
  );

  it("the form of an opening is there also when one counts already", async () => {
    const world = await signedIn({ investments: STORED });
    const { root } = await open(world, "opening", "fund-b");
    expect(textLines(root)).toContain("Fund: Example fund B");
    expect(linksIn(root)).toEqual([[fundPath("fund-b"), "Back to the fund"]]);
    expect(textContent(root)).not.toContain("2029-12-31");
  });

  it.each(FORM_KINDS)(
    "%s: a list that fails, and entries that are not valid, give the 500 pages of the investment pages",
    async (kind) => {
      const world = await signedIn({ investments: STORED });
      const { h, s } = world;
      const back = ["/", "All scenarios"] as const;
      const load = () => get(h, formPath(kind), s);
      for (const error of ERROR_KINDS) {
        h.investments.failure = { kind: error };
        const { response } = await answerOf(world, load, 500, "storage-error");
        expectTextPage(response, "Error", "The investments are not available.", back);
      }
      h.investments.failure = null;
      h.investments.documents = [...STORED, { version: 2 }];
      const { response } = await answerOf(world, load, 500, "investments-error");
      const text =
        "The stored investment entries cannot be used, so no figure is shown. Nothing was changed.";
      expectTextPage(response, "Error", text, back);
    },
  );
});

// ---- W160 ----

describe("W160 the links to the forms", () => {
  const ADD = [NEW_FUND, "Add a fund"] as const;
  const HOME = ["/", "All scenarios"] as const;
  const entryLinks = (id: string, kinds: readonly (typeof ENTRY_KINDS)[number][]) => [
    ...kinds.map((kind) => [formPath(kind, id), LINK_TEXTS[kind]]),
    TO_OVERVIEW,
  ];
  const NO_OPENING = ENTRY_KINDS.filter((kind) => kind !== "opening");
  /** The links of these entries in the tables of the fund page (T217). */
  const changeLinks = (id: string, entries: readonly string[]) =>
    entries.flatMap((entry) => [
      [`${fundPath(id)}/${entry}`, "Correct"],
      [`${fundPath(id)}/${entry}/withdraw`, "Withdraw"],
    ]);

  it.each([
    ["two funds", STORED, 2],
    ["nothing entered", [], 0],
    ["only a fund that was withdrawn", [stored(fund("A")), stored(noFund("A"))], 0],
  ])(
    "overview with %s: 'Add a fund' right before 'All scenarios'",
    async (_name, documents, funds) => {
      const links = linksIn(await overviewOf(await signedIn(), documents));
      expect(links.slice(funds)).toEqual([ADD, HOME]);
      expect(links).toHaveLength(funds + 2);
    },
  );

  it("fund page: after the tables the heading 'Add an entry' with the links, and 'Opening holding' only when no opening counts", async () => {
    const world = await signedIn();
    const withdrawn = [...STORED, stored(noOpening("B"))];
    const ofA = ["movements/a-m1", "values/2030-01-31", "values/2030-02-28"];
    const ofB = ["movements/b-m1", "values/2030-02-28"];
    for (const [documents, id, kinds, entries] of [
      [STORED, "fund-a", ENTRY_KINDS, ofA],
      [STORED, "fund-b", NO_OPENING, ["opening", ...ofB]],
      [withdrawn, "fund-b", ENTRY_KINDS, ofB],
    ] as const) {
      const root = await fundPageOf(world, documents, id);
      expect(linksIn(root)).toEqual([...changeLinks(id, entries), ...entryLinks(id, kinds)]);
      const texts = headings(root).map(trimmed);
      expect(texts.filter((text) => text === "Add an entry")).toHaveLength(1);
      expect(texts.slice(-2)).toEqual(["Values", "Add an entry"]);
      const lastLines = ["Add an entry", "Sale in full", "All investments"];
      const places = placesOf(root, lastLines);
      expect(places).not.toContain(-1);
      expect(places).toEqual(places.toSorted((a, b) => a - b));
      const order = elements(root);
      const heading = headings(root).at(-1);
      if (heading === undefined) throw new Error("no heading");
      const links = elements(root, "a").slice(2 * entries.length);
      for (const table of elements(root, "table"))
        expect(order.indexOf(table)).toBeLessThan(order.indexOf(heading));
      for (const link of links) expect(order.indexOf(link)).toBeGreaterThan(order.indexOf(heading));
    }
  });

  it("with amounts that are too large to calculate, both pages still have their links", async () => {
    const purchases = fundDocs("A", (x) =>
      Array.from({ length: 90_072 }, (_, i) =>
        movement(`a-m${String(i)}`, "purchase", x, "01-10", LARGEST),
      ),
    );
    const world = await signedIn();
    const overview = await overviewOf(world, purchases);
    expect(textLines(overview)).toContain(TOO_LARGE);
    expect(linksIn(overview)).toEqual([[fundPath("fund-a"), "Example fund A"], ADD, HOME]);
    const page = await fundPageOf(world, purchases);
    expect(textLines(page)).toContain(TOO_LARGE);
    const entries = Array.from({ length: 90_072 }, (_, i) => `movements/a-m${String(i)}`);
    expect(linksIn(page)).toEqual([
      ...changeLinks("fund-a", entries),
      ...entryLinks("fund-a", ENTRY_KINDS),
    ]);
  }, 60_000);
});

/** Every page that a form route can answer with: open, refused, not complete, changed, not stored. */
async function everyPage(
  world: World,
): Promise<readonly (readonly [name: string, body: string])[]> {
  const { h, s } = world;
  const pages: [string, string][] = [];
  for (const kind of FORM_KINDS) {
    const before = h.investments.documents;
    const opened = await open(world, kind);
    const bad = ["", "\u0007"] as const;
    const ahead = { revision: "999" };
    pages.push([`${kind}, open`, (await get(h, opened.path, s)).body]);
    for (const [name, status, typed, over] of [
      ["refused", 422, bad, {}],
      ["not complete", 422, VALID[kind], { revision: "x" }],
      ["changed", 409, VALID[kind], ahead],
    ] as const) {
      const response = await send(world, opened, typed, over);
      expect(response.status, `${kind}, ${name}`).toBe(status);
      pages.push([`${kind}, ${name}`, response.body]);
    }
    h.investments.addFailure = { kind: "storage" };
    const response = await send(world, opened, VALID[kind]);
    expect(response.status, `${kind}, not stored`).toBe(500);
    pages.push([`${kind}, not stored`, response.body]);
    h.investments.addFailure = null;
    expect(h.investments.documents).toEqual(before);
  }
  return pages;
}

describe("W160 markup and log", () => {
  it("W16 holds for every page of a form route, and none has a script", async () => {
    const pages = await everyPage(await signedIn({ investments: STORED }));
    expect(pages).toHaveLength(35);
    for (const [name, body] of pages) {
      expectSafePage(body, name);
      const root = parsePage(body);
      expect(elements(root, "script"), name).toEqual([]);
      expect(
        forms(root).filter(({ action }) => action === "/logout"),
        name,
      ).toHaveLength(1);
    }
  });

  const RAW = `<b>x</b> & "two" 'three'`;
  const PARTS = ["<b>", "</b>", `"two"`, "'three'", " & "];

  it("a typed name, group, day and amount with special characters come back only as entities", async () => {
    const world = await signedIn({ investments: STORED });
    const group = `${RAW} ${"g".repeat(100)}`;
    const cases = [
      [await open(world, "new-fund"), [RAW, group], [MESSAGES.group]],
      [await open(world, "value"), [RAW, RAW], [MESSAGES.day, MESSAGES.amountUnread]],
    ] as const;
    for (const [opened, typed, messages] of cases) {
      await expectRefused(world, opened, typed, messages);
      const { body } = await send(world, opened, typed);
      expectSafePage(body);
      for (const part of PARTS) expect(body, part).not.toContain(part);
      expect(elements(parsePage(body), "b")).toEqual([]);
    }
  });

  it("the name of a fund with special characters is in its forms only as entities", async () => {
    const documents = [stored(fund("A", RAW)), ...IO.IO1.entries("A").map(stored)];
    const world = await signedIn({ investments: documents });
    for (const kind of ENTRY_KINDS) {
      const { root, path } = await open(world, kind);
      expect(textLines(root), kind).toContain(`Fund: ${RAW}`);
      const { body } = await get(world.h, path, world.s);
      for (const part of PARTS) expect(body, `${kind}: ${part}`).not.toContain(part);
    }
  });

  it("no log entry holds an id, a kind, a name, an amount or a day, whatever the answer was", async () => {
    const world = await signedIn({ investments: STORED });
    const from = world.h.logs.length;
    await everyPage(world);
    for (const kind of FORM_KINDS) {
      const opened = await open(world, kind);
      expect((await send(world, opened, VALID[kind])).status, kind).toBe(303);
    }
    const entries = world.h.logs.slice(from);
    expect(new Set(entries.map(({ status }) => status))).toEqual(
      new Set([200, 303, 409, 422, 500]),
    );
    for (const entry of entries) {
      expect(Object.keys(entry).sort()).toEqual(["event", "method", "route", "status"]);
      expect(entry.route).toMatch(/^investment-(?:fund|entry)-(?:form|add)$/);
      expect(JSON.stringify(entry)).not.toMatch(
        /fund-a\b|Example|Bonds|\d{4}|[0-9a-f]{16}|\bkr\b|opening|purchase|sale|payout|value/,
      );
    }
  });
});
