// T214 planner-web: the investment pages without figures, and the markup and log of both pages (src/planner-web/SPEC.md
// § Investments, Investment routes; criteria W124 and W125, example J9). Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  elements,
  forms,
  type HtmlElement,
  parsePage,
  textContent,
  textLines,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fund, IO, LARGEST, movement, noFund, stored } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_MARKS,
  ENTRIES_NOTE,
  figures,
  FUND_NOTE,
  fundDocs,
  fundPageOf,
  fundPath,
  J1,
  J2,
  J3,
  J4,
  J5,
  lineAfter,
  linksIn,
  marks,
  NO_FUNDS,
  NOTES,
  OVERVIEW,
  overviewOf,
  paragraphs,
  placesOf,
  shareBars,
  SHARES_NOTE,
  tableOf,
  tables,
  titleOf,
  TOO_LARGE,
  TOTAL_NOTE,
} from "../../tests/helpers/planner-web-investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectSafePage,
  expectSecurityHeaders,
  get,
  type Harness,
  type Session,
  signedIn,
} from "../../tests/helpers/planner-web.js";
import type { LogEvent, RepositoryError } from "./index.js";

const FUND_A = fundPath("fund-a");
/** The two pages and their routes. */
const PAGES = [
  [OVERVIEW, "investments"],
  [FUND_A, "investment-fund"],
] as const;
const DATA_NAMES = ["data-figure", "data-mark", "data-bar"];

/** The `data-` attributes of figures, marks and bars on the page. */
const dataPaths = (root: HtmlElement): string[] =>
  elements(root).flatMap(({ attrs }) => DATA_NAMES.flatMap((name) => attrs.get(name) ?? []));

/** The page that answers one GET, with its status and its one log entry checked. */
async function answer(
  { h, s }: { readonly h: Harness; readonly s: Session },
  [target, route]: readonly [string, string],
  status: number,
  event: LogEvent | null,
): Promise<HtmlElement> {
  const before = h.logs.length;
  const response = await get(h, target, s);
  expect(response.status, target).toBe(status);
  expect(h.logs.slice(before), target).toEqual([{ method: "GET", route, status, event }]);
  expectSecurityHeaders(response, target);
  return parsePage(response.body);
}

// ---- W124 ----

describe("W124 no funds", () => {
  it.each([
    ["nothing was entered", []],
    ["the only fund was withdrawn", [...fundDocs("A", IO.IO1.entries), stored(noFund("A"))]],
  ])(
    "%s: the overview has the notes, the text and the link, and none of the parts 2 to 4",
    async (_name, documents) => {
      const world = await signedIn({ investments: documents });
      const root = await answer(world, [OVERVIEW, "investments"], 200, null);
      expect(titleOf(root)).toBe("Investments");
      const places = placesOf(root, [...NOTES, NO_FUNDS, "All scenarios"]);
      expect(places).not.toContain(-1);
      expect(places).toEqual([...places].sort((a, b) => a - b));
      expect(linksIn(root).at(-1)).toEqual(["/", "All scenarios"]);
      for (const text of ["Total", "Funds", "How the value is divided", TOTAL_NOTE, SHARES_NOTE])
        expect(textLines(root), text).not.toContain(text);
      expect(tables(root)).toEqual([]);
      expect(dataPaths(root)).toEqual([]);
      await answer(world, [FUND_A, "investment-fund"], 404, null);
    },
  );
});

describe("W124 entries that cannot be read or used", () => {
  /** A 500 page: the title, the text, the link, and nothing of the entries. */
  function expectErrorPage(root: HtmlElement, text: string): void {
    expect(titleOf(root)).toBe("Error");
    expect(textLines(root)).toContain(text);
    expect(linksIn(root)).toContainEqual(["/", "All scenarios"]);
    expect(dataPaths(root)).toEqual([]);
    expect(tables(root)).toEqual([]);
    expect(textContent(root)).not.toMatch(/Example fund|fund-a|Stocks|\bkr\b|20(?:29|30)-/);
  }

  const KINDS = [
    "not-found",
    "already-exists",
    "revision-conflict",
    "storage",
  ] as const satisfies readonly RepositoryError["kind"][];
  it.each(KINDS)(
    "list gives %s: 500, storage-error and the stated text on both pages",
    async (kind) => {
      const world = await signedIn({ investments: J1 });
      world.h.investments.failure = { kind };
      for (const target of PAGES)
        expectErrorPage(
          await answer(world, target, 500, "storage-error"),
          "The investments are not available.",
        );
    },
  );

  it.each([
    ["a version that is not known", [...J1, { version: 2, kind: "fund" }]],
    ["a document that is no object", ["fund-a", ...J1]],
    [
      "a movement of a fund that was not added",
      [...J1, stored(movement("d-m1", "sale", "D", "01-10", 1))],
    ],
  ])(
    "stored-invalid (%s): 500, investments-error and the stated text on both pages",
    async (_name, documents) => {
      const world = await signedIn({ investments: documents });
      for (const target of PAGES)
        expectErrorPage(
          await answer(world, target, 500, "investments-error"),
          "The stored investment entries cannot be used, so no figure is shown. Nothing was changed.",
        );
      expect(world.h.investments.documents).toEqual(documents);
    },
  );

  it.each([new RangeError("fund-a 1 000,00 kr"), new Error("fund-a 1 000,00 kr")])(
    "list rejects with %s: 500 and internal-error on both pages, and not the text for large amounts",
    async (error) => {
      const world = await signedIn({ investments: J1 });
      world.h.investments.failure = error;
      for (const target of PAGES) {
        const root = await answer(world, target, 500, "internal-error");
        expect(textContent(root)).not.toMatch(/too large|Example fund|fund-a|\bkr\b/);
        expect(dataPaths(root)).toEqual([]);
      }
    },
  );
});

describe("W124 amounts that are too large to calculate (J9)", () => {
  const TIME_LIMIT = 60_000;
  /** The number of purchases of the largest amount that core can still add up, and one more. */
  const LAST_ACCEPTED = 90_071;
  const purchases = (count: number) =>
    fundDocs("A", (x) =>
      Array.from({ length: count }, (_, i) =>
        movement(`a-m${String(i)}`, "purchase", x, "01-10", LARGEST),
      ),
    );

  it(
    "90 071 purchases, the last number that is accepted, still have their sum on both pages",
    async () => {
      expect(Number.isSafeInteger((LAST_ACCEPTED + 1) * LARGEST)).toBe(false);
      const world = await signedIn({ investments: purchases(LAST_ACCEPTED) });
      const sum = "90 071 000 000 000,00 kr".replaceAll(" ", "\u00a0");
      const overview = await answer(world, [OVERVIEW, "investments"], 200, null);
      expect(figures(overview)["total.paidIn"]).toBe(sum);
      expect(textLines(overview)).not.toContain(TOO_LARGE);
      const fundPage = await answer(world, [FUND_A, "investment-fund"], 200, null);
      expect(figures(fundPage)["fund.paidIn"]).toBe(sum);
      expect(textLines(fundPage)).not.toContain(TOO_LARGE);
    },
    TIME_LIMIT,
  );

  it(
    "90 072 purchases: the overview has the text and a list of the funds with their links, and no figure, mark or bar",
    async () => {
      const documents = [...purchases(LAST_ACCEPTED + 1), ...fundDocs("B", IO.IO3.entries)];
      const world = await signedIn({ investments: documents });
      const root = await answer(world, [OVERVIEW, "investments"], 200, null);
      expect(titleOf(root)).toBe("Investments");
      const places = placesOf(root, [
        ...NOTES,
        TOO_LARGE,
        "Example fund A",
        "Example fund B",
        "Add a fund",
        "All scenarios",
      ]);
      expect(places).not.toContain(-1);
      expect(places).toEqual([...places].sort((a, b) => a - b));
      expect(linksIn(root)).toEqual([
        [FUND_A, "Example fund A"],
        [fundPath("fund-b"), "Example fund B"],
        ["/investments/new-fund", "Add a fund"],
        ["/", "All scenarios"],
      ]);
      expect(dataPaths(root)).toEqual([]);
      expect(tables(root)).toEqual([]);
      for (const text of [TOTAL_NOTE, SHARES_NOTE]) expect(textLines(root)).not.toContain(text);
    },
    TIME_LIMIT,
  );

  it(
    "90 072 purchases: the page of each fund has the text in place of its figures, and its tables without How it counts",
    async () => {
      const documents = [...purchases(LAST_ACCEPTED + 1), ...fundDocs("B", IO.IO9.entries)];
      const world = await signedIn({ investments: documents });
      const largest = "1 000 000 000,00 kr".replaceAll(" ", "\u00a0");

      const a = await answer(world, [FUND_A, "investment-fund"], 200, null);
      expect(titleOf(a)).toBe("Example fund A");
      const places = placesOf(a, [
        ...NOTES,
        "No group",
        TOO_LARGE,
        "Entries",
        ENTRIES_NOTE,
        "Opening holding",
        "Movements",
        "Values",
        "All investments",
      ]);
      expect(places).not.toContain(-1);
      expect(places).toEqual([...places].sort((x, y) => x - y));
      expect(textLines(a)).not.toContain(FUND_NOTE);
      expect(dataPaths(a)).toEqual([]);
      const { columns, rows } = tableOf(a, "Movements");
      expect(columns).toEqual(["Day", "Type", "Amount", "Change"]);
      expect(rows).toHaveLength(LAST_ACCEPTED + 1);
      expect(new Set(rows.map((row) => row.join(" | ")))).toEqual(
        new Set([`2030-01-10 | Purchase | ${largest} | Correct Withdraw`]),
      );
      expect(lineAfter(a, "Opening holding")).toBe("No opening holding is entered.");
      expect(lineAfter(a, "Values")).toBe("No values are entered.");

      const b = await answer(world, [fundPath("fund-b"), "investment-fund"], 200, null);
      expect(textLines(b)).toContain(TOO_LARGE);
      expect(dataPaths(b)).toEqual([]);
      expect(tables(b).map((t) => [t.heading, t.columns, t.rows.length])).toEqual([
        ["Opening holding", ["Day", "Paid in", "Change"], 1],
        ["Movements", ["Day", "Type", "Amount", "Change"], 2],
        ["Values", ["Day", "Value", "Change"], 1],
      ]);
      expect(textContent(b)).not.toContain("How it counts");
    },
    TIME_LIMIT,
  );
});

// ---- W125 ----

describe("W125 text and markup", () => {
  it.each([
    ["J1", J1],
    ["J2", J2],
    ["J3", J3],
    ["J4", J4],
    ["J5", J5],
    ["all marks", ALL_MARKS],
  ])(
    "%s: both pages have the notes, each path once, each table in its own box, and markup as W16 says",
    async (_name, documents) => {
      const { h, s } = await signedIn({ investments: documents });
      for (const [target] of PAGES) {
        const { body } = await get(h, target, s);
        expectSafePage(body, target);
        const root = parsePage(body);
        for (const note of NOTES)
          expect(
            paragraphs(root).filter((text) => text === note),
            note,
          ).toHaveLength(1);
        // These readers throw for a path that is there twice, and for a table without a box of its own.
        expect(Object.keys(figures(root)).length, target).toBeGreaterThanOrEqual(6);
        expect(() => marks(root), target).not.toThrow();
        expect(tables(root).length, target).toBeGreaterThanOrEqual(1);
        expect(elements(root, "script"), target).toEqual([]);
        expect(
          forms(root).map(({ action }) => action),
          target,
        ).toEqual(["/logout"]);
        for (const { attrs } of elements(root))
          for (const name of ["data-value", "data-summary", "data-live"])
            expect(attrs.has(name), name).toBe(false);
      }
    },
  );

  it("names and groups with special characters are shown as entered, and only as entities in the markup", async () => {
    const name = (x: string) => `Example <b>${x}</b> & "two" 'three'`;
    const group = `<i>Stocks</i> & "four" 'five'`;
    const documents = [
      stored(fund("A", name("A"), group)),
      ...IO.IO3.entries("A").map(stored),
      stored(fund("B", name("B"), group)),
      ...IO.IO13.entries("B").map(stored),
    ];
    const { h, s } = await signedIn({ investments: documents });
    const bodies: string[] = [];
    for (const [target] of PAGES) {
      const { body } = await get(h, target, s);
      bodies.push(body);
      expectSafePage(body, target);
      for (const raw of ["<b>", "</b>", "<i>", `"two"`, "'three'", `"four"`, "'five'", " & "])
        expect(body, `${target}: ${raw}`).not.toContain(raw);
      expect(elements(parsePage(body), "b"), target).toEqual([]);
      expect(elements(parsePage(body), "i"), target).toEqual([]);
    }
    const [overview, fundPage] = bodies.map(parsePage);
    if (overview === undefined || fundPage === undefined) throw new Error("not two pages");
    const [a, b] = [name("A"), name("B")];
    expect(titleOf(fundPage)).toBe(a);
    expect(textLines(fundPage)).toContain(`Group: ${group}`);
    expect(tableOf(overview, "Funds").rows.map((row) => row[0])).toEqual([a, b]);
    expect(marks(overview)).toMatchObject({
      "total.value.without": `Without: ${b}.`,
      "total.value.outdated": `Outdated: ${a}.`,
    });
    const texts = shareBars(overview).map(([, text]) => text);
    expect(texts).toHaveLength(3);
    expect(texts[0]?.startsWith(`${a}: `)).toBe(true);
    expect(texts[1]?.startsWith(`${b}: `)).toBe(true);
    expect(texts[2]?.startsWith(`${group}: `)).toBe(true);
    expect(texts[2]?.endsWith(`, without ${b}`)).toBe(true);
  });

  it("the list page ends with the section Investments and its one link to the overview", async () => {
    const { h, s } = await signedIn({ investments: J1 });
    const root = parsePage((await get(h, "/", s)).body);
    expect(textLines(root).slice(-2)).toEqual(["Investments", "Investment overview"]);
    expect(linksIn(root).filter(([href]) => href.startsWith("/investments"))).toEqual([
      ["/investments", "Investment overview"],
    ]);
  });

  it("no log entry holds an id, a name, an amount or a day, whatever the answer was", async () => {
    const world = await signedIn({ investments: J1 });
    const { h, s } = world;
    const from = h.logs.length;
    await overviewOf(world, J1);
    await fundPageOf(world, J1);
    for (const documents of [[], [...J1, { version: 2, fundId: "fund-a" }]]) {
      h.investments.documents = documents;
      for (const [target] of PAGES) await get(h, `${target}?name=Stocks&day=2030-01-31`, s);
    }
    for (const failure of [
      { kind: "storage" } as const,
      new Error("fund-a Example fund A 500000 2030-01-31"),
    ]) {
      h.investments.failure = failure;
      for (const [target] of PAGES) await get(h, target, s);
    }
    const entries = h.logs.slice(from);
    expect(entries).toHaveLength(10);
    expect(new Set(entries.map(({ status }) => status))).toEqual(new Set([200, 404, 500]));
    for (const entry of entries) {
      expect(Object.keys(entry).sort()).toEqual(["event", "method", "route", "status"]);
      expect(JSON.stringify(entry)).not.toMatch(/fund-a|Example|Stocks|\d{4}|\bkr\b/);
    }
  });
});
