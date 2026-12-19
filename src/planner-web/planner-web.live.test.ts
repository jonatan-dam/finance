// T046 planner-web: the live updates on the server's side (src/planner-web/SPEC.md § Scenario page, Live
// updates; criteria W92 to W96, examples T1 to T6, T9 and T10). The client is in
// planner-web.live-client.test.ts, the invariants in planner-web.live-properties.test.ts and the stylesheet
// (W102) in planner-web.stylesheet.test.ts. Every value is invented.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { FakeDocument, FakeElement } from "../../tests/helpers/fake-dom.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineDocumentB,
  baselineFails,
  CHANGE_POSTS,
  type Fields,
  get,
  type Harness,
  lockedFood,
  post,
  SCN,
  SCN_2,
  type Session,
  seed,
  signedIn,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { NBSP } from "../../tests/helpers/planner-web-client.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  compareDom,
  comparePageText,
  domOf,
  editsFormOf,
  lineInputs,
  live,
  liveOfPage,
  preview,
  restOfPage,
  savedPage,
  type WireLive,
  withHeader,
} from "../../tests/helpers/planner-web-live.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addFixedCost, changeA, nok, setRate } from "../../tests/helpers/planner.js";
import type { BudgetEdits, Change } from "../planner/index.js";

const LOAN = changeA({ id: "new-loan-1" });
const kr = (text: string): string => `${text.replaceAll(" ", NBSP)}${NBSP}kr`;

/** A signed-in session with one stored scenario at revision 2, as after X8. */
async function stored(
  over: { changes?: readonly Change[]; edits?: BudgetEdits; baseline?: unknown } = {},
): Promise<{ h: Harness; s: Session }> {
  const { baseline, ...rest } = over;
  const { h, s } = await signedIn(baseline === undefined ? {} : { baseline });
  seed(h, { changes: [LOAN], ...rest }, 2);
  return { h, s };
}

const EMPTY: Fields = {
  revision: "2",
  savings: "",
  "category.cat-food": "",
  "category.cat-transport": "",
  "category.cat-other": "",
};
const typed = (over: Fields): Fields => ({ ...EMPTY, ...over });
const food = (text: string): Fields => typed({ "category.cat-food": text });

// ---- W92 ----

/** The attributes of an element, sorted by name. */
const attrsOf = (e: FakeElement): [string, string][] =>
  [...e.attrs].sort(([a], [b]) => (a < b ? -1 : 1));

function expectLiveMarkup(doc: FakeDocument, lines: readonly string[]): void {
  const all = doc.all("*");
  const indexOf = (e: FakeElement): number => all.indexOf(e);

  expect(doc.all("script").map((e) => [e.parent?.localName, attrsOf(e)])).toEqual([
    [
      "head",
      [
        ["src", "/client/planner.js"],
        ["type", "module"],
      ],
    ],
  ]);

  const form = editsFormOf(doc);
  expect(form.getAttribute("data-preview")).toBe(at(SCN, "/preview/edits"));
  expect(form.getAttribute("data-baseline")).toMatch(/^[0-9a-f]{64}$/);
  expect(doc.all("[data-baseline]")).toEqual([form]);

  const kinds = doc.all("[data-live]").map((e) => e.getAttribute("data-live"));
  expect(kinds.toSorted()).toEqual(
    ["bar-text", "bars", "figure", "mark", "mark", "mark", "mark", "mark", "message"].toSorted(),
  );

  const figure = doc.one('[data-live="figure"]');
  expect(figure.localName).toBe("div");
  expect(doc.one("section.summary").querySelectorAll("[data-summary]").slice(2, 4)).toEqual(
    figure.querySelectorAll("[data-summary]"),
  );

  const rows = doc.one('[data-live="bars"]');
  const comparison = doc.one("section.comparison");
  expect(rows.localName).toBe("div");
  for (const what of ["h3", "[data-bar]"]) {
    expect(rows.querySelectorAll(what).length, what).toBeGreaterThan(0);
    expect(rows.querySelectorAll(what), what).toEqual(comparison.querySelectorAll(what));
  }
  expect(rows.querySelectorAll("h2, .note, .live-mark")).toEqual([]);

  expect(doc.all("[data-live-amount]").map((e) => e.getAttribute("data-live-amount"))).toEqual(
    lines,
  );
  for (const input of lineInputs(doc)) {
    const cells = input.closest("tr")?.querySelectorAll("td") ?? [];
    expect(cells[1]?.getAttribute("data-live-amount")).toBe(input.getAttribute("name"));
  }

  const marks = doc.all('[data-live="mark"]');
  expect(doc.all(".live-mark")).toEqual(marks);
  for (const mark of marks) {
    expect([mark.localName, attrsOf(mark), mark.nodes]).toEqual([
      "span",
      [
        ["class", "live-mark"],
        ["data-live", "mark"],
        ["hidden", ""],
      ],
      [],
    ]);
  }
  const places = marks.slice(0, 4).map((mark) => mark.parent);
  expect(places.map((e) => [e?.localName, e?.textContent.trim()])).toEqual([
    ["h2", "Summary"],
    ["h2", "Baseline and scenario"],
    ["h2", "Edit the budget"],
    ["summary", "Budget a month"],
  ]);
  for (const [i, place] of places.entries()) expect(place?.nodes.at(-1)).toBe(marks[i]);

  const message = doc.one('[data-live="message"]');
  expect([message.localName, attrsOf(message), message.nodes]).toEqual([
    "p",
    [
      ["data-live", "message"],
      ["role", "status"],
    ],
    [],
  ]);
  // The message of a refused write keeps its role="alert" from before T046 [U, SPEC-QUESTION in the task file].
  expect(doc.all('[role="status"], [aria-live]')).toEqual([message]);
  expect(message.closest("section")).toBe(form.closest("section"));
  const lastField = form.querySelectorAll("[name]").at(-1);
  expect(lastField).toBeDefined();
  if (lastField !== undefined) expect(indexOf(message)).toBeGreaterThan(indexOf(lastField));

  const bar = doc.one(".live-bar");
  expect([bar.localName, attrsOf(bar)]).toEqual([
    "div",
    [
      ["aria-hidden", "true"],
      ["class", "live-bar"],
      ["hidden", ""],
    ],
  ]);
  const text = doc.one('[data-live="bar-text"]');
  expect(bar.descendants()).toEqual([marks[4], text]);
  expect([text.localName, attrsOf(text), bar.textContent.trim()]).toEqual([
    "span",
    [["data-live", "bar-text"]],
    "",
  ]);
  expect(all.slice(indexOf(bar) + 1), "nothing comes after the bar").toEqual(bar.descendants());
  expect(doc.all("#preview, [data-preview-source], [data-preview-body]")).toEqual([]);
}

/** Two costs whose sum is outside the safe range, as in X28. */
const TWO_HUGE_COSTS: readonly Change[] = ["new-cost-1", "new-cost-2"].map((id) =>
  addFixedCost(nok(90_071_992_547_409), id),
);
const LINES = ["savings", "category.cat-food", "category.cat-transport", "category.cat-other"];

describe("W92 the markup for the live updates", () => {
  it.each([
    ["a scenario without changes", { changes: [] }],
    ["change A", {}],
    ["a locked line", { edits: lockedFood(1_000_050) }],
  ] as const)("with an evaluation: %s", async (_name, over) => {
    const { h, s } = await stored(over);
    expectLiveMarkup(await compareDom(h, s), LINES);
  });

  it("with an evaluation after a refused write (422)", async () => {
    const { h, s } = await stored();
    const response = await post(h, at(SCN, "/edits"), typed({ savings: "x" }), s);
    expect(response.status).toBe(422);
    expectLiveMarkup(domOf(response.body), LINES);
  });

  it("a baseline without categories has the savings line only", async () => {
    const { h, s } = await stored({
      baseline: { ...(baselineDocumentB() as object), categories: [] },
    });
    expectLiveMarkup(await compareDom(h, s), ["savings"]);
  });

  it.each([
    ["a planner error", [setRate("debt-999", "5")], false],
    ["amounts too large", TWO_HUGE_COSTS, false],
    ["a baseline error", [LOAN], true],
  ] as const)(
    "without an evaluation there is none of it, and no script: %s",
    async (_name, changes, broken) => {
      const { h, s } = await stored({ changes });
      if (broken) baselineFails(h, "missing");
      const doc = await compareDom(h, s);
      expect(
        doc.all(
          "script, [data-live], [data-live-amount], .live-mark, .live-bar, [data-preview], [data-baseline], #preview, [role='status']",
        ),
      ).toEqual([]);
    },
  );
});

// ---- W93 ----

const fingerprint = async (h: Harness, s: Session, id = SCN): Promise<string> => {
  const form = domOf(await comparePageText(h, s, id)).one("form[data-baseline]");
  return form.getAttribute("data-baseline") ?? "";
};

const fingerprintOf = async (baseline: unknown): Promise<string> => {
  const { h, s } = await stored({ baseline, changes: [] });
  return fingerprint(h, s);
};

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

/** The document with one value changed, for each amount, label, id, rate and term in it. */
function changedDocuments(whole: Json): (readonly [string, Json])[] {
  const found: (readonly [string, Json])[] = [];
  const walk = (value: Json, path: string, put: (changed: Json) => Json): void => {
    const key = path.split(".").findLast((part) => !/^\d+$/.test(part)) ?? "";
    if (Array.isArray(value)) {
      const items = value as readonly Json[];
      items.forEach((item, i) => {
        walk(item, `${path}.${String(i)}`, (changed) => put(items.with(i, changed)));
      });
    } else if (value !== null && typeof value === "object") {
      const whole = value as { readonly [key: string]: Json };
      for (const [name, item] of Object.entries(whole))
        walk(item, `${path}.${name}`, (changed) => put({ ...whole, [name]: changed }));
    } else if (typeof value === "number" && key !== "version") found.push([path, put(value + 1)]);
    else if (key === "label" || key === "id") found.push([path, put(`${String(value)}x`)]);
    else if (key === "rate") found.push([path, put("1")]);
  };
  walk(whole, "", (changed) => changed);
  return found;
}

/** The same document with the properties of every object in the opposite order. */
const reversedKeys = (value: Json): Json => {
  if (Array.isArray(value)) return (value as readonly Json[]).map(reversedKeys);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .toReversed()
      .map(([key, item]) => [key, reversedKeys(item)]),
  );
};

describe("W93 the baseline fingerprint", () => {
  const B = baselineDocumentB() as { readonly [key: string]: Json };

  it("is 64 lower-case hex digits, equal for two requests, two scenarios and two servers", async () => {
    const { h, s } = await stored();
    seed(h, { id: SCN_2, name: "Other example" });
    const first = await fingerprint(h, s);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(await fingerprint(h, s)).toBe(first);
    expect(await fingerprint(h, s, SCN_2)).toBe(first);
    expect(await fingerprintOf(B)).toBe(first);
  });

  it("is of the parsed plan: the order of the properties in the file does not matter", async () => {
    expect(await fingerprintOf(reversedKeys(B))).toBe(await fingerprintOf(B));
  });

  it("differs after a change to any amount, label, id, rate or term", async () => {
    const seen = new Map([[await fingerprintOf(B), "unchanged"]]);
    const changed = changedDocuments(B);
    expect(changed.length).toBeGreaterThan(30);
    for (const [path, document] of changed) {
      const print = await fingerprintOf(document);
      expect(seen.get(print), path).toBeUndefined();
      seen.set(print, path);
    }
  });

  it.each(["categories", "fixed_costs", "borrowers"])(
    "differs after a change to the order of %s",
    async (list) => {
      const items = B[list] as readonly Json[];
      expect(await fingerprintOf({ ...B, [list]: items.toReversed() })).not.toBe(
        await fingerprintOf(B),
      );
    },
  );

  it("is in no log entry", async () => {
    const { h, s } = await stored();
    const print = await fingerprint(h, s);
    await preview(h, s, food("10000"));
    await savedPage(h, s, food("10000"));
    expect(h.logs.length).toBeGreaterThan(3);
    expect(JSON.stringify(h.logs)).not.toContain(print);
  });
});

// ---- W94 ----

/** `live` for the fields, checked against the page after saving the same fields. */
async function liveAndPage(h: Harness, s: Session, fields: Fields): Promise<WireLive> {
  const answer = await live(h, s, fields);
  const { saved, ...shown } = answer;
  expect(typeof saved).toBe("boolean");
  expect(shown).toEqual(liveOfPage(await savedPage(h, s, fields)));
  return answer;
}

const line = (name: string, text: string, edited = false) => ({ name, text: kr(text), edited });
const widths = (answer: WireLive): Record<string, string[]> =>
  Object.fromEntries(answer.bars.map((row) => [row.heading, row.sides.map((side) => side.width)]));
const cellOf = (answer: WireLive, path: string) => answer.table.find((cell) => cell.path === path);

describe("W94 `live` is what the page shows after saving the same fields", () => {
  it("T1: food 10 000", async () => {
    const { h, s } = await stored();
    const answer = await liveAndPage(h, s, food("10000"));
    expect(answer.saved).toBe(false);
    expect(answer.figure).toEqual({
      heading: "Not allocated",
      amountPath: "scenario.budget.unallocated",
      amount: kr("0"),
      caption: "Difference",
      differencePath: "difference.unallocated",
      difference: "No change",
    });
    expect(answer.lines).toEqual([
      line("savings", "4 000"),
      line("category.cat-food", "10 000", true),
      line("category.cat-transport", "5 500"),
      line("category.cat-other", "5 500"),
    ]);
    expect(cellOf(answer, "scenario.budget.categories.cat-food.amount")).toEqual({
      path: "scenario.budget.categories.cat-food.amount",
      text: kr("10 000,00"),
      edited: true,
    });
    expect(cellOf(answer, "difference.categories.cat-food.amount")?.text).toBe(kr("-3 800,00"));
    expect(cellOf(answer, "difference.categories.cat-transport.amount")?.text).toBe(kr("+900,00"));
    expect(widths(answer)["category cat-food"]).toEqual(["100%", "72.5%"]);
    expect(widths(answer)["category cat-transport"]).toEqual(["33.3%", "39.9%"]);
  });

  it("T2: food 30 000 gives a shortfall and a new last row", async () => {
    const { h, s } = await stored();
    const answer = await liveAndPage(h, s, food("30000"));
    expect(answer.figure).toEqual({
      heading: "Shortfall",
      amountPath: "scenario.budget.shortfall",
      amount: kr("9 000"),
      caption: "Difference",
      differencePath: "difference.shortfall",
      difference: kr("+9 000"),
    });
    expect(widths(answer)).toEqual({
      "Fixed costs": ["40%", "40%"],
      "Debt costs": ["3.3%", "10%"],
      Savings: ["13.3%", "13.3%"],
      "category cat-food": ["46%", "100%"],
      "category cat-transport": ["15.3%", "0%"],
      "category cat-other": ["15.3%", "0%"],
      Shortfall: ["0%", "30%"],
    });
    expect(answer.bars.at(-1)?.heading).toBe("Shortfall");
  });

  it("T3: every line locked gives money not allocated and a new last row", async () => {
    const { h, s } = await stored();
    const answer = await liveAndPage(
      h,
      s,
      typed({
        savings: "4000",
        "category.cat-food": "12000",
        "category.cat-transport": "4000",
        "category.cat-other": "4000",
      }),
    );
    expect(answer.lines.map(({ edited }) => edited)).toEqual([true, true, true, true]);
    expect([answer.figure.heading, answer.figure.amount, answer.figure.difference]).toEqual([
      "Not allocated",
      kr("1 000"),
      kr("+1 000"),
    ]);
    expect(answer.bars.map(({ heading }) => heading).slice(-2)).toEqual([
      "category cat-other",
      "Not allocated",
    ]);
  });

  it("the table has the stated cells in the stated order", async () => {
    const { h, s } = await stored();
    const answer = await live(h, s, food("10000"));
    const categories = ["cat-food", "cat-transport", "cat-other"];
    expect(answer.table.map(({ path }) => path)).toEqual([
      "scenario.budget.savings.amount",
      "difference.savings",
      ...categories.flatMap((id) => [
        `scenario.budget.categories.${id}.amount`,
        `difference.categories.${id}.amount`,
      ]),
      "scenario.budget.unallocated",
      "difference.unallocated",
      "scenario.budget.shortfall",
      "difference.shortfall",
    ]);
  });

  it("a label with markup is plain text in `live`", async () => {
    const B = baselineDocumentB() as { categories: object[] };
    const baseline = {
      ...B,
      categories: B.categories.map((c, i) => (i === 0 ? { ...c, label: "<b>food</b> & more" } : c)),
    };
    const { h, s } = await stored({ baseline });
    const answer = await liveAndPage(h, s, food("10000"));
    expect(answer.bars[3]?.heading).toBe("<b>food</b> & more");
  });

  it("only a `preview-edits` result has `live`", async () => {
    const { h, s } = await stored();
    expect((await preview(h, s, EMPTY)).body).toHaveProperty("live");
    const evaluation = JSON.parse((await get(h, at(SCN, "/evaluation"), s)).body) as object;
    const { fields } = CHANGE_POSTS["add-fixed-cost"];
    const change = JSON.parse(
      (
        await post(
          h,
          at(SCN, "/preview/changes"),
          { kind: "add-fixed-cost", ...fields, revision: "2" },
          s,
          withHeader(s),
        )
      ).body,
    ) as object;
    for (const body of [evaluation, change]) {
      expect(body).toHaveProperty("kind", "result");
      expect(body).not.toHaveProperty("live");
    }
  });

  it("T9: no `live` with a planner error", async () => {
    const { h, s } = await stored();
    const huge = "90071992547409,91";
    const { body } = await preview(h, s, typed({ savings: huge, "category.cat-food": huge }));
    expect(body).toEqual({
      kind: "planner-error",
      revision: 2,
      lines: ["Amounts are too large to calculate"],
    });
  });

  it("T10: after a change to the baseline file `live.baseline` is the new page's, not the old one's", async () => {
    const { h, s } = await stored();
    const before = await fingerprint(h, s);
    const B = baselineDocumentB() as { fixed_costs: object[] };
    const fixed_costs = B.fixed_costs.map((c, i) =>
      i === 0 ? { ...c, monthly_ore: 1_100_000 } : c,
    );
    h.baseline.answer = { ok: true, value: { ...B, fixed_costs } };
    const answer = await live(h, s, food("10000"));
    expect(answer.baseline).not.toBe(before);
    expect(answer.baseline).toBe(await fingerprint(h, s));
  });
});

// ---- W95 ----

describe("W95 `live.saved` is true exactly when saving would leave the stored edits unchanged", () => {
  const LOCKED = lockedFood(1_000_050);
  const ALL: BudgetEdits = { savings: nok(4000), ...lockedFood(1_260_000) };
  const CASES: readonly (readonly [string, BudgetEdits, Fields, boolean])[] = [
    ["T4: the same amount in another form", LOCKED, food("10000.5"), true],
    ["the same amount with spaces", LOCKED, food(" 10 000,50 "), true],
    ["T5: a locked line that was emptied", LOCKED, EMPTY, false],
    ["one øre more", LOCKED, food("10000,51"), false],
    ["the same whole krone, other øre", LOCKED, food("10001"), false],
    ["T6: a suggestion typed as an amount", {}, food("12600"), false],
    ["T6: then nothing typed", {}, EMPTY, true],
    ["nothing typed and an empty list of categories stored", { categories: {} }, EMPTY, true],
    ["savings typed as its suggestion", {}, typed({ savings: "4000" }), false],
    [
      "savings and food as stored",
      ALL,
      typed({ savings: "4000", "category.cat-food": "12600" }),
      true,
    ],
    ["savings emptied, food as stored", ALL, food("12600"), false],
    ["savings as stored, food emptied", ALL, typed({ savings: "4000" }), false],
    [
      "the stored amount on another line",
      LOCKED,
      typed({ "category.cat-other": "10000,50" }),
      false,
    ],
    ["a line locked at 0", {}, food("0"), false],
    ["a line stored at 0 and emptied", lockedFood(0), EMPTY, false],
    ["a line stored at 0 and typed as 0", lockedFood(0), food("0,00"), true],
  ];

  /** The stored edits, with no difference between no categories and an empty list. */
  const editsStored = (h: Harness) => {
    const { document } = h.repo.stored(SCN) as { document: { edits: object } };
    return { categories: {}, ...document.edits };
  };

  it.each(CASES)("%s", async (_name, edits, fields, saved) => {
    const { h, s } = await stored({ edits });
    expect((await live(h, s, fields)).saved).toBe(saved);
    const before = editsStored(h);
    await savedPage(h, s, fields);
    if (saved) expect(editsStored(h)).toEqual(before);
    else expect(editsStored(h)).not.toEqual(before);
  });

  it("T5: the emptied line shows its suggestion again", async () => {
    const { h, s } = await stored({ edits: LOCKED });
    const answer = await live(h, s, EMPTY);
    expect(answer.lines[1]).toEqual(line("category.cat-food", "12 600"));
  });
});

// ---- W96 ----

describe("W96 outside the live parts the pages before and after saving are equal", () => {
  it.each([
    ["T1", {}, food("10000")],
    ["T2, with a shortfall", {}, food("30000")],
    [
      "T3, with money not allocated",
      {},
      typed({
        savings: "1",
        "category.cat-food": "1",
        "category.cat-transport": "1",
        "category.cat-other": "1",
      }),
    ],
    ["a locked line that is emptied", lockedFood(1_000_050), EMPTY],
  ] as const)("%s", async (_name, edits, fields) => {
    const { h, s } = await stored({
      edits,
      changes: [LOAN, addFixedCost(nok(2000), "new-cost-1")],
    });
    const before = restOfPage(await compareDom(h, s), "ignore");
    const after = restOfPage(await savedPage(h, s, fields), "ignore");
    expect(after).toEqual(before);
    expect(JSON.stringify(after)).toContain("interestDeduction.yearly");
    expect(JSON.stringify(after)).toContain("scenario.lending.stress-test.actual");
  });
});
