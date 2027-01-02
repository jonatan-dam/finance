// T218 planner-web: the pages that correct and withdraw an investment entry, the links to them, their markup and the log
// (src/planner-web/SPEC.md § Correcting and withdrawing investments, Correction fields and Withdrawing an entry; criteria
// W163, W166 and W170, examples L4, L12 and L13). Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  control,
  elements,
  formTo,
  forms,
  type HtmlElement,
  parsePage,
  textLines,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fund,
  IO,
  LARGEST,
  movement,
  opening,
  stored,
  value,
} from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Action,
  ACTIONS,
  ENTRIES,
  type EntryPath,
  expectFormAgain,
  fieldOf,
  openForm,
  OPENING_B,
  optionsOf,
  pathOf,
  PURCHASE_A,
  sendForm,
  VALUE_A,
  WITHDRAW_NOTE,
  worldWith,
  ZERO_NOTE,
} from "../../tests/helpers/planner-web-corrections.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  answerOf,
  expectTextPage,
  FORM_NOTES,
  MESSAGES,
  STORED,
  type World,
} from "../../tests/helpers/planner-web-forms.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fundDocs,
  fundPageOf,
  fundPath,
  linksIn,
  nb,
  overviewOf,
  paragraphs,
  tableOf,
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

const FUNDS = [
  ["fund-a", "Example fund A"],
  ["fund-b", "Example fund B"],
];
const TYPES = [
  ["purchase", "Purchase"],
  ["sale", "Sale"],
  ["payout", "Payout"],
];
const LABELS = { fund: "Fund", type: "Type", day: "Day", amount: "Amount" } as const;
type FieldName = keyof typeof LABELS;

/** The text of an element without that of a `select` in it. */
const ownText = (element: HtmlElement): string =>
  element.children
    .map((child) => {
      if (typeof child === "string") return child;
      return child.tag === "select" ? "" : ownText(child);
    })
    .join("");

/** The text of the label of a field: around it, or with its id. */
function labelOf(root: HtmlElement, field: HtmlElement): string {
  const around = ancestors(field).filter(({ tag }) => tag === "label");
  const id = field.attrs.get("id");
  const byId = elements(root, "label").filter(
    ({ attrs }) => id !== undefined && attrs.get("for") === id,
  );
  return ownText(only([...new Set([...around, ...byId])], "label")).trim();
}

/** The parts that a correction and a withdrawal share: title, hidden fields, button, last link, and no other form. */
function expectFrame(
  world: World,
  root: HtmlElement,
  [fundId, entry]: EntryPath,
  action: Action,
  title: string,
): void {
  const form = formTo(root, pathOf([fundId, entry], action));
  expect(form.method).toBe("post");
  expect(titleOf(root)).toBe(title);
  expect(headings(root).map(trimmed)).toContain(title);
  expect(control(form, "csrf").value).toBe(world.s.csrf);
  expect(control(form, "revision").value).toBe(String(world.h.investments.documents.length));
  for (const name of ["csrf", "revision"])
    expect(fieldOf(root, form.action, name).attrs.get("type"), name).toBe("hidden");
  expect(elements(form.element, "button").map(trimmed)).toEqual([
    action === "correct" ? "Save" : "Withdraw",
  ]);
  expect(linksIn(root)).toEqual([[fundPath(fundId), "Back to the fund"]]);
  expect(textLines(root).at(-1)).toBe("Back to the fund");
  expect(textLines(root)).not.toContain("Nothing was saved.");
  expect(forms(root)).toHaveLength(2);
}

// ---- W163 ----

describe("W163 the forms that correct an entry (L4)", () => {
  const A2 = "a-m2";
  const ofA2: EntryPath = ["fund-a", `movements/${A2}`];
  const sale = stored(movement(A2, "sale", "A", "03-10", 123_456_789));
  const payout = stored(movement(A2, "payout", "A", "2029-06-01", 5));

  it.each<
    [string, readonly unknown[], EntryPath, string, Partial<Record<FieldName, string>>, string]
  >([
    [
      "the purchase of A",
      [],
      PURCHASE_A,
      "Correct: Purchase",
      { fund: "fund-a", type: "purchase", day: "2030-01-10", amount: "1 000,00" },
      FORM_NOTES.purchase,
    ],
    [
      "a sale",
      [sale],
      ofA2,
      "Correct: Sale",
      { fund: "fund-a", type: "sale", day: "2030-03-10", amount: "1 234 567,89" },
      FORM_NOTES.sale,
    ],
    [
      "a payout",
      [payout],
      ofA2,
      "Correct: Payout",
      { fund: "fund-a", type: "payout", day: "2029-06-01", amount: "0,05" },
      FORM_NOTES.payout,
    ],
    [
      "a movement that was corrected to B",
      [stored(movement("a-m1", "sale", "B", "01-11", 90_000))],
      ["fund-b", "movements/a-m1"],
      "Correct: Sale",
      { fund: "fund-b", type: "sale", day: "2030-01-11", amount: "900,00" },
      FORM_NOTES.sale,
    ],
    [
      "the value of A on 01-31",
      [],
      VALUE_A,
      "Correct: Value",
      { fund: "fund-a", day: "2030-01-31", amount: "900,00" },
      FORM_NOTES.value,
    ],
    [
      "a value of 0",
      [stored(value("A", "01-31", 0))],
      VALUE_A,
      "Correct: Value",
      { fund: "fund-a", day: "2030-01-31", amount: "0,00" },
      FORM_NOTES.value,
    ],
    [
      "the opening of B",
      [],
      OPENING_B,
      "Correct: Opening holding",
      { day: "2029-12-31", amount: "5 000,00" },
      FORM_NOTES.opening,
    ],
    [
      "an opening whose amount is not known",
      [stored(opening("B", "2029-12-30", null))],
      OPENING_B,
      "Correct: Opening holding",
      { day: "2029-12-30", amount: "" },
      FORM_NOTES.opening,
    ],
  ])(
    "%s: exactly the stated fields in their order, filled in with what counts now, with the title, note, button and link",
    async (_name, more, entry, title, filledIn, note) => {
      const world = await worldWith(...more);
      const { root, path, fields } = await openForm(world, entry);
      expectFrame(world, root, entry, "correct", title);

      const names = Object.keys(filledIn) as FieldName[];
      const controls = formTo(root, path).controls.map(({ name }) => name);
      expect(controls.filter((name) => name !== "csrf" && name !== "revision")).toEqual(names);
      expect(controls.toSorted()).toEqual([...names, "csrf", "revision"].toSorted());
      const amount = nb(filledIn.amount ?? "");
      expect(fields).toEqual({
        ...filledIn,
        amount,
        revision: String(STORED.length + more.length),
      });
      for (const name of names) {
        const field = fieldOf(root, path, name);
        expect(labelOf(root, field), name).toBe(LABELS[name]);
        expect(field.attrs.get("autocomplete"), name).toBe("off");
        if (name === "fund" || name === "type") {
          const options = name === "fund" ? FUNDS : TYPES;
          expect(optionsOf(root, path, name)).toEqual({ options, selected: [filledIn[name]] });
          continue;
        }
        expect(field.tag, name).toBe("input");
        expect(field.attrs.get("type"), name).toBe(name === "day" ? "date" : "text");
        if (name === "amount") expect(field.attrs.get("inputmode")).toBe("decimal");
      }

      expect(paragraphs(root).filter((text) => text === note)).toHaveLength(1);
      for (const other of [...Object.values(FORM_NOTES), ZERO_NOTE, WITHDRAW_NOTE])
        if (other !== note) expect(textLines(root)).not.toContain(other);
      const fundLines = textLines(root).filter((line) => line.startsWith("Fund:"));
      expect(fundLines).toEqual(entry === OPENING_B ? ["Fund: Example fund B"] : []);
    },
  );

  it("the options of fund are the funds that count, in their order, with their names of now", async () => {
    const world = await worldWith(
      stored(fund("D")),
      stored(fund("C")),
      stored(fund("A", "Example new name")),
      stored({ kind: "fund", fundId: "fund-b", fund: null }),
    );
    for (const entry of [PURCHASE_A, VALUE_A]) {
      const { root, path } = await openForm(world, entry);
      expect(optionsOf(root, path, "fund")).toEqual({
        options: [
          ["fund-a", "Example new name"],
          ["fund-d", "Example fund D"],
          ["fund-c", "Example fund C"],
        ],
        selected: ["fund-a"],
      });
    }
  });

  it("no GET calls add or today, and each calls list once", async () => {
    const world = await worldWith();
    const { h } = world;
    for (const entry of ENTRIES)
      for (const action of ACTIONS) {
        h.investments.calls.length = 0;
        await openForm(world, entry, action);
        expect(h.investments.calls).toEqual(["list"]);
      }
    expect(h.today.calls).toBe(0);
  });

  it.each(ACTIONS)(
    "%s: a list that fails, and entries that are not valid, give the 500 pages of the investment pages",
    async (action) => {
      const world = await worldWith();
      const { h, s } = world;
      const home = ["/", "All scenarios"] as const;
      for (const entry of ENTRIES) {
        const load = () => get(h, pathOf(entry, action), s);
        for (const kind of ERROR_KINDS) {
          h.investments.failure = { kind };
          const { response } = await answerOf(world, load, 500, "storage-error");
          expectTextPage(response, "Error", "The investments are not available.", home);
        }
        h.investments.failure = null;
        h.investments.documents = [...STORED, { version: 2 }];
        const { response } = await answerOf(world, load, 500, "investments-error");
        const text =
          "The stored investment entries cannot be used, so no figure is shown. Nothing was changed.";
        expectTextPage(response, "Error", text, home);
        h.investments.documents = STORED;
      }
    },
  );
});

// ---- W166 ----

describe("W166 the pages that withdraw an entry (L12)", () => {
  it.each<[string, readonly unknown[], EntryPath, string, readonly string[]]>([
    [
      "the purchase of A",
      [],
      PURCHASE_A,
      "Withdraw: Purchase",
      ["Fund: Example fund A", "Day: 2030-01-10", "Amount: 1 000,00 kr"],
    ],
    [
      "a payout",
      [stored(movement("a-m2", "payout", "A", "04-10", 3_000))],
      ["fund-a", "movements/a-m2"],
      "Withdraw: Payout",
      ["Fund: Example fund A", "Day: 2030-04-10", "Amount: 30,00 kr"],
    ],
    [
      "the value of A on 01-31",
      [],
      VALUE_A,
      "Withdraw: Value",
      ["Fund: Example fund A", "Day: 2030-01-31", "Amount: 900,00 kr"],
    ],
    [
      "the opening of B",
      [],
      OPENING_B,
      "Withdraw: Opening holding",
      ["Fund: Example fund B", "Day: 2029-12-31", "Amount: 5 000,00 kr"],
    ],
    [
      "an opening whose amount is not known",
      [stored(opening("B", "2029-12-31", null))],
      OPENING_B,
      "Withdraw: Opening holding",
      ["Fund: Example fund B", "Day: 2029-12-31", "Amount: not entered"],
    ],
  ])(
    "%s: the title, the three lines, the note, and no field but the hidden ones",
    async (_name, more, entry, title, lines) => {
      const world = await worldWith(...more);
      const { root, path } = await openForm(world, entry, "withdraw");
      expectFrame(world, root, entry, "withdraw", title);
      expect(
        formTo(root, path)
          .controls.map(({ name }) => name)
          .toSorted(),
      ).toEqual(["csrf", "revision"]);
      const shown = textLines(root).filter((line) => /^(?:Fund|Type|Day|Amount):/.test(line));
      expect(shown).toEqual(lines.map(nb));
      expect(paragraphs(root).filter((text) => text === WITHDRAW_NOTE)).toHaveLength(1);
      for (const other of [...Object.values(FORM_NOTES), ZERO_NOTE])
        expect(textLines(root)).not.toContain(other);
    },
  );
});

describe("W166 a sale with a value of 0 on the same day (L13)", () => {
  const SALE: EntryPath = ["fund-a", "movements/a-m2"];
  const sold = stored(movement("a-m2", "sale", "A", "05-10", 120_000));
  const ofType = (type: "purchase" | "payout") =>
    stored(movement("a-m2", type, "A", "05-10", 120_000));

  it.each([
    ["a value of 0 on that day", [sold, stored(value("A", "05-10", 0))], true],
    ["a value of 1 øre", [sold, stored(value("A", "05-10", 1))], false],
    ["the 0 on the day before", [sold, stored(value("A", "05-09", 0))], false],
    ["the 0 on that day in B", [sold, stored(value("B", "05-10", 0))], false],
    [
      "a 0 that was withdrawn",
      [sold, stored(value("A", "05-10", 0)), stored(value("A", "05-10", null))],
      false,
    ],
    ["a payout in place of the sale", [ofType("payout"), stored(value("A", "05-10", 0))], false],
    ["a purchase in its place", [ofType("purchase"), stored(value("A", "05-10", 0))], false],
  ])("%s: the note on both pages of the movement is there: %#", async (_name, more, isThere) => {
    const world = await worldWith(...more);
    for (const action of ACTIONS) {
      const { root } = await openForm(world, SALE, action);
      const notes = paragraphs(root).filter((text) => text === ZERO_NOTE);
      expect(notes, action).toHaveLength(isThere ? 1 : 0);
    }
  });

  it("the value of 0 itself has no such note on its pages", async () => {
    const world = await worldWith(sold, stored(value("A", "05-10", 0)));
    for (const action of ACTIONS) {
      const { root } = await openForm(world, ["fund-a", "values/2030-05-10"], action);
      expect(textLines(root), action).not.toContain(ZERO_NOTE);
    }
  });
});

// ---- W170 ----

describe("W170 the links of the fund page", () => {
  /** Each row has the links "Correct" and "Withdraw" of its own entry, with a space between, in its last cell only. */
  function expectRowLinks(
    root: HtmlElement,
    fundId: string,
    heading: string,
    entries: readonly string[],
  ): void {
    const { columns, cells } = tableOf(root, heading);
    expect(columns.at(-1), heading).toBe("Change");
    expect(columns.filter((name) => name === "Change")).toHaveLength(1);
    expect(cells.map((row) => row.slice(0, -1).flatMap((cell) => linksIn(cell)))).toEqual(
      entries.map(() => []),
    );
    const last = cells.map((row) => only(row.slice(-1), "last cell"));
    expect(last.map(trimmed)).toEqual(entries.map(() => "Correct Withdraw"));
    expect(last.map(linksIn)).toEqual(
      entries.map((entry) => [
        [pathOf([fundId, entry]), "Correct"],
        [pathOf([fundId, entry], "withdraw"), "Withdraw"],
      ]),
    );
  }

  it("each row of the three tables has the two links of its own entry, and each leads to its page", async () => {
    const world = await worldWith(
      stored(movement("b-m2", "payout", "B", "01-09", 300)),
      stored(movement("a-m1", "purchase", "B", "01-10", 100_000)),
      stored(value("B", "01-31", 400)),
    );
    const root = await fundPageOf(world, world.h.investments.documents, "fund-b");
    expectRowLinks(root, "fund-b", "Opening holding", ["opening"]);
    // By day, and those of one day in the order in which their ids were first added.
    const movements = ["movements/b-m2", "movements/a-m1", "movements/b-m1"];
    expectRowLinks(root, "fund-b", "Movements", movements);
    expectRowLinks(root, "fund-b", "Values", ["values/2030-01-31", "values/2030-02-28"]);
    for (const [href, text] of linksIn(root))
      if (text === "Correct" || text === "Withdraw") {
        const page = parsePage((await get(world.h, href, world.s)).body);
        expect(titleOf(page), href).toMatch(new RegExp(`^${text}: `));
      }
  });

  it("also with amounts that are too large to calculate, and their pages work too", async () => {
    const count = 90_072;
    const entries = Array.from({ length: count }, (_, i) => `a-m${String(i)}`);
    const documents = fundDocs("A", (x) => [
      opening(x, "2029-12-31", 0),
      ...entries.map((id) => movement(id, "purchase", x, "01-10", LARGEST)),
      value(x, "01-31", 0),
    ]);
    const world = await signedIn();
    const root = await fundPageOf(world, documents);
    expect(textLines(root)).toContain(TOO_LARGE);
    expectRowLinks(root, "fund-a", "Opening holding", ["opening"]);
    const paths = entries.map((id) => `movements/${id}`);
    expectRowLinks(root, "fund-a", "Movements", paths);
    expectRowLinks(root, "fund-a", "Values", ["values/2030-01-31"]);
    for (const action of ACTIONS) await openForm(world, ["fund-a", "movements/a-m7"], action);
  }, 60_000);

  it("the overview page has no link to a correction", async () => {
    const world = await worldWith();
    expect((await fundPageOf(world, STORED)).children).not.toEqual([]);
    expect(linksIn(await fundPageOf(world, STORED)).map(([, text]) => text)).toContain("Correct");
    const links = linksIn(await overviewOf(world, STORED));
    expect(links.map(([, text]) => text)).toEqual([
      "Example fund A",
      "Example fund B",
      "Add a fund",
      "All scenarios",
    ]);
  });
});

/** Every page that a route of this section can answer with: open, refused, not complete, changed, not stored. */
async function everyPage(
  world: World,
): Promise<readonly (readonly [name: string, body: string])[]> {
  const { h, s } = world;
  const future: EntryPath = ["fund-a", "values/2030-07-01"];
  const pages: [string, string][] = [];
  for (const entry of [...ENTRIES, future])
    for (const action of ACTIONS) {
      const before = h.investments.documents;
      const opened = await openForm(world, entry, action);
      const name = `${action} ${entry.join(" ")}`;
      pages.push([`${name}, open`, (await get(h, opened.path, s)).body]);
      const typed = { amount: "950" };
      for (const [what, status, over] of [
        ["not complete", 422, { ...typed, revision: "x" }],
        ["changed", 409, { ...typed, revision: "999" }],
      ] as const) {
        const response = await sendForm(world, opened, over);
        expect(response.status, `${name}, ${what}`).toBe(status);
        pages.push([`${name}, ${what}`, response.body]);
      }
      if (action === "correct" || entry === future) {
        const response = await sendForm(world, opened, { day: "", fund: "fund-d" });
        expect(response.status, `${name}, refused`).toBe(422);
        pages.push([`${name}, refused`, response.body]);
      }
      if (entry !== future) {
        h.investments.addFailure = { kind: "storage" };
        const response = await sendForm(world, opened, typed);
        expect(response.status, `${name}, not stored`).toBe(500);
        pages.push([`${name}, not stored`, response.body]);
        h.investments.addFailure = null;
      }
      expect(h.investments.documents).toEqual(before);
    }
  return pages;
}
const withFuture = (): Promise<World> => worldWith(stored(value("A", "07-01", 100)));

describe("W170 markup and log", () => {
  it("W16 holds for every page of a correction route, and none has a script", async () => {
    const pages = await everyPage(await withFuture());
    // 8 forms that are open, not complete and changed; 5 that are refused; 6 that are not stored.
    expect(pages).toHaveLength(35);
    for (const [name, body] of pages) {
      expectSafePage(body, name);
      const root = parsePage(body);
      expect(elements(root, "script"), name).toEqual([]);
      const logout = forms(root).filter(({ action }) => action === "/logout");
      expect(logout, name).toHaveLength(1);
    }
  });

  const RAW = `<b>x</b> & "two" 'three'`;
  const PARTS = ["<b>", "</b>", `"two"`, "'three'", " & "];

  it("the name of a fund with special characters is in every page only as entities, in an option too", async () => {
    const documents = [
      stored(fund("A", RAW)),
      stored(opening("A", "2029-12-31", 100)),
      ...IO.IO1.entries("A").map(stored),
    ];
    const world = await signedIn({ investments: documents });
    for (const entry of [["fund-a", "opening"], PURCHASE_A, VALUE_A] as const)
      for (const action of ACTIONS) {
        const { root, path } = await openForm(world, entry, action);
        if (action === "correct" && entry[1] !== "opening")
          expect(optionsOf(root, path, "fund").options).toEqual([["fund-a", RAW]]);
        else expect(textLines(root)).toContain(`Fund: ${RAW}`);
        const { body } = await get(world.h, path, world.s);
        for (const part of PARTS) expect(body, `${path}: ${part}`).not.toContain(part);
      }
  });

  it("a typed day and amount come back only as entities, and a posted fund and type that are no option not at all", async () => {
    const world = await worldWith();
    const opened = await openForm(world, PURCHASE_A);
    const typed = { day: RAW, amount: RAW, fund: `zq-fund ${RAW}`, type: `zq-type ${RAW}` };
    await expectFormAgain(world, opened, typed, [MESSAGES.day, MESSAGES.amountUnread]);
    const { body } = await sendForm(world, opened, typed);
    expectSafePage(body);
    for (const part of [...PARTS, "zq"]) expect(body, part).not.toContain(part);
    expect(elements(parsePage(body), "b")).toEqual([]);
  });

  it("no log entry holds an id, a kind, a name, an amount or a day, whatever the answer was", async () => {
    const world = await withFuture();
    const from = world.h.logs.length;
    await everyPage(world);
    const opened = await openForm(world, VALUE_A);
    expect((await sendForm(world, opened, { amount: "950" })).status).toBe(303);
    const withdrawal = await openForm(world, PURCHASE_A, "withdraw");
    expect((await sendForm(world, withdrawal)).status).toBe(303);
    expect((await get(world.h, withdrawal.path, world.s)).status).toBe(404);
    const entries = world.h.logs.slice(from);
    expect(new Set(entries.map(({ status }) => status))).toEqual(
      new Set([200, 303, 404, 409, 422, 500]),
    );
    expect(new Set(entries.map(({ route }) => route)).size).toBe(4);
    for (const entry of entries) {
      expect(Object.keys(entry).sort()).toEqual(["event", "method", "route", "status"]);
      expect(entry.route).toMatch(/^investment-entry-(?:edit|withdraw)(?:-form)?$/);
      expect(JSON.stringify(entry)).not.toMatch(
        /fund-[ab]\b|a-m1|Example|\d{4}|\bkr\b|opening|movement|purchase|sale|payout|value/,
      );
    }
  });
});
