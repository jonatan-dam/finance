// T039 planner-web client scripts: the preview panel and the charts (src/planner-web/SPEC.md § Interactive
// pages, Client scripts and Charts; criteria W56 to W61, examples Z13 to Z16). The client runs on a fake
// DOM, a fake fetch and a fake clock (tests/helpers/fake-dom.ts); no browser.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { HTML_NS, SVG_NS, settle } from "../../tests/helpers/fake-dom.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALLOWED_ATTRIBUTES,
  amount,
  expectOnlyAllowedTexts,
  hasAncestor,
  answer,
  BUDGET_LABEL,
  bars,
  body,
  type Client,
  CONFLICT_MESSAGE,
  CSRF,
  call,
  chart,
  check,
  FIELDS_MESSAGE,
  formBody,
  headerOf,
  kr,
  LENDING_LABEL,
  limitLines,
  NOT_AVAILABLE,
  PREVIEW_EDITS,
  type PreviewResponse,
  panelTexts,
  REFUSED_REASONS,
  type RefusedReason,
  type ResultResponse,
  result,
  row,
  SESSION_MESSAGE,
  SOURCE,
  shown,
  startClient,
  tableRows,
  topGroups,
  type WireRow,
} from "../../tests/helpers/planner-web-client.js";
import { CHART_UNITS, PREVIEW_DELAY_MS } from "./client/index.js";

/** Types in `savings` at `time` and moves the clock on until the POST for it is sent. */
async function postAt(c: Client, time: number, value = "6 000"): Promise<void> {
  c.clock.advanceTo(time);
  c.type("savings", value);
  c.clock.advanceTo(time + PREVIEW_DELAY_MS);
  await settle();
}

/** The status the server gives each refused reason (SPEC § Routes, pipeline and handler table). */
const REFUSED_STATUS: Readonly<Record<RefusedReason, number>> = {
  session: 401,
  csrf: 403,
  "media-type": 415,
  "too-large": 413,
  "not-found": 404,
  revision: 422,
  conflict: 409,
  unreadable: 422,
  internal: 500,
};

const STATUS_TEXT = /^(Baseline|Scenario): (pass|fail|unknown|not-applicable)$/;

describe("W56 the client requests only the page's own paths", () => {
  it("without #preview it sends no request, also after input", async () => {
    const c = startClient({ panel: false });
    await settle();
    c.clock.advanceTo(100);
    c.type("savings", "1");
    c.type("category.cat-other", "2", "change");
    c.clock.advanceTo(10_000);
    await settle();
    expect(c.net.calls).toEqual([]);
  });

  it("with #preview it removes hidden and sends one GET to data-preview-source", async () => {
    const c = startClient();
    await settle();
    expect(c.panel().hasAttribute("hidden")).toBe(false);
    expect(c.net.calls.map((r) => [r.path, r.init.method])).toEqual([[SOURCE, "GET"]]);
    c.clock.advanceTo(10_000);
    await settle();
    expect(c.net.calls).toHaveLength(1);
  });

  it.each(["//x.example", "http://x.example", "x"])(
    "a data-preview-source of %j gives no request",
    async (source) => {
      const c = startClient({ source });
      await settle();
      c.clock.advanceTo(10_000);
      await settle();
      expect(c.net.calls).toEqual([]);
    },
  );

  it.each(["//x.example", "http://x.example", "x"])(
    "a data-preview of %j gives no POST after input",
    async (preview) => {
      const c = startClient({ preview });
      await settle();
      await answer(c, 0, result());
      await postAt(c, 100);
      c.clock.advanceTo(10_000);
      await settle();
      expect(c.net.calls.map((r) => r.path)).toEqual([SOURCE]);
    },
  );
});

describe("W57 input waits PREVIEW_DELAY_MS, then sends one POST of the form", () => {
  it("input at 0, 100 and 200 ms gives one POST at 500 ms, to data-preview, with the form's fields and the CSRF header", async () => {
    expect(PREVIEW_DELAY_MS, "SPEC § Constants (T039)").toBe(300);
    const c = startClient();
    await settle();
    await answer(c, 0, result());
    c.type("savings", "6");
    c.clock.advanceTo(100);
    c.type("savings", "60");
    c.clock.advanceTo(200);
    c.type("savings", "600");
    c.clock.advanceTo(499);
    await settle();
    expect(c.net.calls).toHaveLength(1);
    c.clock.advanceTo(500);
    await settle();
    expect(c.net.calls).toHaveLength(2);
    const post = call(c, 1);
    expect(post.at).toBe(500);
    expect(post.path).toBe(PREVIEW_EDITS);
    expect(post.init.method).toBe("POST");
    expect(post.init.body).toBe(formBody(c.form()));
    expect(post.init.body).toBe(
      new URLSearchParams([
        ["csrf", CSRF],
        ["revision", "2"],
        ["savings", "600"],
        ["category.cat-food", "10 000,00"],
        ["category.cat-other", ""],
      ]).toString(),
    );
    expect(headerOf(post.init, "x-csrf-token")).toBe(CSRF);
    expect(headerOf(post.init, "content-type")).toMatch(/^application\/x-www-form-urlencoded\b/);
    expect(post.init).toMatchObject({
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    });
    c.clock.advanceTo(10_000);
    await settle();
    expect(c.net.calls).toHaveLength(2);
  });

  it("the first GET uses the same request options", async () => {
    const c = startClient();
    await settle();
    expect(call(c, 0).init).toMatchObject({
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    });
  });

  it("a change event starts the wait too", async () => {
    const c = startClient();
    await settle();
    await answer(c, 0, result());
    c.clock.advanceTo(1_000);
    c.type("category.cat-other", "400", "change");
    c.clock.advanceTo(1_000 + PREVIEW_DELAY_MS);
    await settle();
    expect(c.net.calls.map((r) => [r.path, r.at])).toEqual([
      [SOURCE, 0],
      [PREVIEW_EDITS, 1_000 + PREVIEW_DELAY_MS],
    ]);
  });

  it("the client never submits the form: the form's action and fields are left as they were", async () => {
    const c = startClient();
    await settle();
    await answer(c, 0, result());
    await postAt(c, 0);
    await answer(c, 1, result());
    expect(c.form().getAttribute("action")).toBe("/scenarios/scn-0011223344556677/edits");
    expect(c.doc.record.set.filter((s) => s.element === c.form())).toEqual([]);
  });
});

describe("W58 only the latest request's answer is shown (Z16)", () => {
  it("Z16 input at 0, 100, 200 and 600 ms: POSTs at 500 and 900 ms; the second answer shows, the first is ignored", async () => {
    const c = startClient();
    await settle();
    await answer(c, 0, result({}, 0));
    for (const t of [0, 100, 200]) {
      c.clock.advanceTo(t);
      c.type("savings", String(t));
    }
    c.clock.advanceTo(600);
    c.type("savings", "600");
    c.clock.advanceTo(2_000);
    await settle();
    expect(c.net.calls.map((r) => r.at)).toEqual([0, 500, 900]);
    await answer(c, 2, result({}, 2));
    expect(panelTexts(c)).toContain(kr(5_000_002));
    await answer(c, 1, result({}, 1));
    expect(panelTexts(c)).toContain(kr(5_000_002));
    expect(panelTexts(c)).not.toContain(kr(5_000_001));
  });

  it("the first GET's answer is ignored when it comes after a POST's answer", async () => {
    const c = startClient();
    await settle();
    await postAt(c, 0);
    await answer(c, 1, result({}, 1));
    await answer(c, 0, result({}, 0));
    expect(panelTexts(c)).toContain(kr(5_000_001));
    expect(panelTexts(c)).not.toContain(kr(5_000_000));
  });
});

describe("W59 a result gives the table, the deduction line and the charts, with the response's texts only", () => {
  it("one table row per WireRow with exactly its texts, and an edited note where edited is true", async () => {
    const r = result();
    const c = await shown(r);
    const rows = tableRows(c);
    expect(rows).toHaveLength(r.rows.length);
    r.rows.forEach((wire, i) => {
      const texts = rows[i]?.texts().filter((t) => t.trim() !== "") ?? [];
      const expected = [
        wire.heading,
        wire.baseline?.text,
        wire.scenario?.text,
        wire.difference?.text,
      ];
      expect(
        texts.filter((t) => t !== "edited"),
        wire.key,
      ).toEqual(expected.filter((t) => t !== undefined));
      expect(
        texts.filter((t) => t === "edited"),
        wire.key,
      ).toHaveLength(wire.edited ? 1 : 0);
    });
  });

  it("the table has the caption Key figures and the columns Baseline, Preview and Difference", async () => {
    const c = await shown();
    const [table] = body(c).querySelectorAll("table");
    expect(table?.querySelector("caption")?.textContent).toBe("Key figures");
    const header = table?.querySelectorAll("th").map((th) => th.textContent) ?? [];
    expect(header.filter((t) => ["Baseline", "Preview", "Difference"].includes(t))).toEqual([
      "Baseline",
      "Preview",
      "Difference",
    ]);
  });

  it("the deduction line shows the deduction's text, or unknown when it is null", async () => {
    const outside = (c: Client): string[] =>
      [body(c), ...body(c).descendants()]
        .filter((e) => !["table", "svg"].some((t) => e.localName === t || hasAncestor(e, t)))
        .flatMap((e) => e.nodes.flatMap((n) => ("data" in n ? [n.data] : [])));
    expect(outside(await shown(result()))).toContain(kr(264_000));
    const unknown = await shown(result({ deduction: null }));
    expect(outside(unknown)).toContain("unknown");
    expect(panelTexts(unknown)).not.toContain(kr(264_000));
  });

  it("every text node in the panel is a string from the response or a fixed text", async () => {
    const r = result({
      lending: {
        baseline: [check("stress-test", "stress-test", "fail", 0, -10_000)],
        scenario: [check("stress-test", "stress-test", "unknown", null, null)],
      },
    });
    const c = await shown(r);
    expectOnlyAllowedTexts(c, r);
  });

  it("every attribute the client sets is in the stated list, and it creates only HTML or SVG elements", async () => {
    const c = await shown();
    await postAt(c, 0);
    await answer(
      c,
      1,
      { kind: "field-errors", errors: [{ field: "savings", message: "Savings: synthetic rule." }] },
      422,
    );
    const names = new Set([...c.doc.record.set, ...c.doc.record.removed].map((s) => s.name));
    for (const name of names) expect(ALLOWED_ATTRIBUTES, name).toContain(name);
    for (const { namespace, name } of c.doc.record.created) {
      expect([HTML_NS, SVG_NS]).toContain(namespace);
      expect([
        "script",
        "iframe",
        "a",
        "img",
        "form",
        "link",
        "style",
        "object",
        "embed",
        "base",
      ]).not.toContain(name.toLowerCase());
    }
    expect(c.doc.record.created.some((e) => e.namespace === SVG_NS && e.name === "svg")).toBe(true);
  });
});

describe("W60 field errors, refusals and failures", () => {
  const touchedThenErrors = async (): Promise<Client> => {
    const c = await shown();
    c.type("savings", "-1");
    c.clock.advanceTo(PREVIEW_DELAY_MS);
    await settle();
    await answer(
      c,
      1,
      {
        kind: "field-errors",
        errors: [
          { field: "savings", message: "Savings: synthetic rule one." },
          { field: "category.cat-other", message: "category cat-other: synthetic rule two." },
        ],
      },
      422,
    );
    return c;
  };

  it("a field-errors answer shows a message right after each input the user typed in, and none after the others", async () => {
    const c = await touchedThenErrors();
    const next = c.input("savings").nextElementSibling;
    expect(next?.localName).toBe("span");
    expect(next?.getAttribute("class")?.split(/\s+/)).toContain("field-error");
    expect(next?.textContent).toBe("Savings: synthetic rule one.");
    expect(c.doc.all(".field-error")).toHaveLength(1);
    expect(c.input("category.cat-other").nextElementSibling).toBeNull();
    expect(panelTexts(c)).toContain(FIELDS_MESSAGE);
  });

  it("an input that was changed (change event) counts as touched", async () => {
    const c = await shown();
    c.type("category.cat-other", "x", "change");
    c.clock.advanceTo(PREVIEW_DELAY_MS);
    await settle();
    await answer(
      c,
      1,
      {
        kind: "field-errors",
        errors: [{ field: "category.cat-other", message: "Synthetic rule." }],
      },
      422,
    );
    expect(c.input("category.cat-other").nextElementSibling?.textContent).toBe("Synthetic rule.");
  });

  it("the next answer removes the field messages", async () => {
    const c = await touchedThenErrors();
    await postAt(c, 1_000, "6 000");
    await answer(c, 2, result());
    expect(c.doc.all(".field-error")).toEqual([]);
    expect(c.input("savings").nextElementSibling).toBeNull();
  });

  const cases: [string, PreviewResponse, number, readonly string[]][] = [
    ...REFUSED_REASONS.map((reason): [string, PreviewResponse, number, readonly string[]] => [
      `refused ${reason}`,
      { kind: "refused", reason },
      REFUSED_STATUS[reason],
      [
        reason === "conflict"
          ? CONFLICT_MESSAGE
          : reason === "session"
            ? SESSION_MESSAGE
            : NOT_AVAILABLE,
      ],
    ]),
    [
      "planner-error",
      { kind: "planner-error", revision: 2, lines: ["unknown-reference: debt-999", "change 0"] },
      200,
      ["unknown-reference: debt-999", "change 0"],
    ],
    [
      "baseline-error",
      { kind: "baseline-error", lines: ["Baseline file not found"] },
      422,
      ["Baseline file not found"],
    ],
  ];

  it.each(cases)(
    "%s shows the stated text and removes the table and the charts",
    async (_, reply, status, texts) => {
      const c = await shown();
      expect(body(c).querySelectorAll("table, svg").length).toBeGreaterThan(0);
      await postAt(c, 0);
      await answer(c, 1, reply, status);
      for (const text of texts) expect(panelTexts(c)).toContain(text);
      expect(body(c).querySelectorAll("table, svg")).toEqual([]);
    },
  );

  it("an answer that is not JSON shows Preview not available and removes the table and the charts", async () => {
    const c = await shown();
    await postAt(c, 0);
    call(c, 1).answer("<!doctype html><title>421</title>", 421, "text/html; charset=utf-8");
    await settle();
    expect(panelTexts(c)).toContain(NOT_AVAILABLE);
    expect(body(c).querySelectorAll("table, svg")).toEqual([]);
  });

  it("a rejected fetch shows Preview not available and removes the table and the charts", async () => {
    const c = await shown();
    await postAt(c, 0);
    call(c, 1).fail();
    await settle();
    expect(panelTexts(c)).toContain(NOT_AVAILABLE);
    expect(body(c).querySelectorAll("table, svg")).toEqual([]);
  });

  it("a rejected first GET shows Preview not available", async () => {
    const c = startClient();
    await settle();
    call(c, 0).fail();
    await settle();
    expect(panelTexts(c)).toContain(NOT_AVAILABLE);
  });
});

describe("W61 the budget chart", () => {
  it("has role img, its aria-label, and one group per row with inBudgetChart, in row order", async () => {
    const r = result();
    const c = await shown(r);
    const svg = chart(c, BUDGET_LABEL);
    expect(svg.namespace).toBe(SVG_NS);
    expect(svg.getAttribute("role")).toBe("img");
    const charted = r.rows.filter((w) => w.inBudgetChart);
    const groups = topGroups(svg, (g) => g.querySelectorAll("[data-key]").length > 0);
    expect(groups).toHaveLength(charted.length);
    groups.forEach((g, i) => {
      const wire = charted[i] as WireRow;
      const marked = g.querySelectorAll("[data-key]");
      expect(
        marked.map((b) => b.getAttribute("data-key")),
        wire.key,
      ).toEqual([wire.key, wire.key]);
      expect(marked.map((b) => b.getAttribute("data-side")).sort(), wire.key).toEqual([
        "baseline",
        "scenario",
      ]);
      expect(g.texts(), wire.key).toContain(wire.heading);
    });
  });

  it("each bar has the title <heading>, <Baseline|Scenario>: <text>", async () => {
    const r = result();
    const c = await shown(r);
    const titles = bars(chart(c, BUDGET_LABEL)).map((b) => [
      b.element.getAttribute("data-key"),
      b.element.getAttribute("data-side"),
      b.title,
    ]);
    const expected = r.rows
      .filter((w) => w.inBudgetChart)
      .flatMap((w) => [
        [w.key, "baseline", `${w.heading}, Baseline: ${w.baseline?.text ?? ""}`],
        [w.key, "scenario", `${w.heading}, Scenario: ${w.scenario?.text ?? ""}`],
      ]);
    expect(titles.sort()).toEqual(expected.sort());
  });

  it("Z13 the values 0, 50 000 and 100 000 øre: x(0) is 0 and the widths are 0, 500 and 1 000", async () => {
    expect(CHART_UNITS, "SPEC § Constants (T039)").toBe(1000);
    const r = result({
      rows: [
        row("netIncome", "Net income", [9_000_000, 9_000_000, 0]),
        row("fixedCostsTotal", "Fixed costs", [0, 50_000, 50_000], { inBudgetChart: true }),
        row("debtCostsTotal", "Debt costs", [100_000, 100_000, 0], { inBudgetChart: true }),
        row("budget.savings.amount", "Savings", [50_000, 0, -50_000], { inBudgetChart: true }),
        row("budget.shortfall", "Shortfall", [0, 0, 0], { inBudgetChart: true }),
      ],
    });
    const c = await shown(r);
    const found = bars(chart(c, BUDGET_LABEL)).map((b) => [
      b.element.getAttribute("data-key"),
      b.element.getAttribute("data-side"),
      b.x,
      b.width,
    ]);
    expect(found.sort()).toEqual(
      [
        ["fixedCostsTotal", "baseline", 0, 0],
        ["fixedCostsTotal", "scenario", 0, 500],
        ["debtCostsTotal", "baseline", 0, 1000],
        ["debtCostsTotal", "scenario", 0, 1000],
        ["budget.savings.amount", "baseline", 0, 500],
        ["budget.savings.amount", "scenario", 0, 0],
        ["budget.shortfall", "baseline", 0, 0],
        ["budget.shortfall", "scenario", 0, 0],
      ].sort(),
    );
  });

  it("a negative value: the bar runs from x(v) to x(0)", async () => {
    const r = result({
      rows: [
        row("fixedCostsTotal", "Fixed costs", [300_000, 300_000, 0], { inBudgetChart: true }),
        row("budget.shortfall", "Shortfall", [-100_000, 0, 100_000], { inBudgetChart: true }),
      ],
    });
    const c = await shown(r);
    const byKey = Object.fromEntries(
      bars(chart(c, BUDGET_LABEL)).map((b) => [
        `${b.element.getAttribute("data-key") ?? ""} ${b.element.getAttribute("data-side") ?? ""}`,
        [b.x, b.width],
      ]),
    );
    expect(byKey).toEqual({
      "fixedCostsTotal baseline": [250, 750],
      "fixedCostsTotal scenario": [250, 750],
      "budget.shortfall baseline": [0, 250],
      "budget.shortfall scenario": [250, 0],
    });
  });
});

describe("W61 the lending chart", () => {
  const lending: ResultResponse["lending"] = {
    baseline: [
      check("debt-to-income", "debt-to-income", "pass", 5_000_000, 3_000_000),
      check("stress-test", "stress-test", "fail", 0, -10_000),
    ],
    scenario: [
      check("stress-test", "stress-test", "unknown", null, null),
      check("loan-to-value.new-loan-1", "loan-to-value: new-loan-1", "pass", 1_000, 800),
      check("debt-to-income", "debt-to-income", "unknown", null, 3_000_000),
    ],
  };

  it("has role img and its aria-label", async () => {
    const c = await shown(result({ lending }));
    const svg = chart(c, LENDING_LABEL);
    expect(svg.namespace).toBe(SVG_NS);
    expect(svg.getAttribute("role")).toBe("img");
  });

  it("has one group per check key, in the baseline's order and then the scenario's own keys, with the status texts", async () => {
    const c = await shown(result({ lending }));
    const svg = chart(c, LENDING_LABEL);
    const groups = topGroups(svg, (g) => g.texts().some((t) => STATUS_TEXT.test(t)));
    expect(groups.map((g) => g.texts().filter((t) => STATUS_TEXT.test(t)))).toEqual([
      ["Baseline: pass", "Scenario: unknown"],
      ["Baseline: fail", "Scenario: unknown"],
      ["Scenario: pass"],
    ]);
  });

  it("has a bar and a limit line only where actual and limit are both non-null, with the stated bar titles", async () => {
    const c = await shown(result({ lending }));
    const svg = chart(c, LENDING_LABEL);
    expect(
      bars(svg)
        .map((b) => b.title)
        .sort(),
    ).toEqual(
      [
        `debt-to-income, Baseline: ${kr(3_000_000)} (limit ${kr(5_000_000)})`,
        `stress-test, Baseline: ${kr(-10_000)} (limit ${kr(0)})`,
        `loan-to-value: new-loan-1, Scenario: ${kr(800)} (limit ${kr(1_000)})`,
      ].sort(),
    );
    expect(limitLines(svg)).toHaveLength(3);
  });

  it("Z14 baseline actual −100 000, scenario actual 300 000, limit 0: x(0) is 250", async () => {
    const c = await shown(
      result({
        lending: {
          baseline: [check("stress-test", "stress-test", "fail", 0, -100_000)],
          scenario: [check("stress-test", "stress-test", "pass", 0, 300_000)],
        },
      }),
    );
    const svg = chart(c, LENDING_LABEL);
    const found: Record<string, number[]> = Object.fromEntries(
      bars(svg).map((b) => [b.title.split(":")[0] ?? "", [b.x, b.width]]),
    );
    expect(found).toEqual({
      "stress-test, Baseline": [0, 250],
      "stress-test, Scenario": [250, 750],
    });
    expect(
      limitLines(svg).map((l) => [Number(l.getAttribute("x1")), Number(l.getAttribute("x2"))]),
    ).toEqual([
      [250, 250],
      [250, 250],
    ]);
  });

  it("each group has its own domain", async () => {
    const c = await shown(
      result({
        lending: {
          baseline: [
            check("debt-to-income", "debt-to-income", "pass", 200_000, 100_000),
            check("stress-test", "stress-test", "pass", 1_000, 3_000),
          ],
          scenario: [],
        },
      }),
    );
    const svg = chart(c, LENDING_LABEL);
    expect(bars(svg).map((b) => [b.title.split(",")[0], b.x, b.width])).toEqual([
      ["debt-to-income", 0, 500],
      ["stress-test", 0, 1000],
    ]);
    expect(limitLines(svg).map((l) => Number(l.getAttribute("x1")))).toEqual([1000, 333]);
  });
});

describe("Z15 a chart where every value is 0", () => {
  it("every bar has x 0 and width 0, and every limit line is at 0", async () => {
    const zero = (w: WireRow): WireRow => ({
      ...w,
      baseline: amount(0),
      scenario: amount(0),
      difference: w.difference === null ? null : amount(0),
    });
    const r = result({
      rows: result().rows.map(zero),
      lending: {
        baseline: [check("stress-test", "stress-test", "pass", 0, 0)],
        scenario: [check("stress-test", "stress-test", "pass", 0, 0)],
      },
    });
    const c = await shown(r);
    for (const label of [BUDGET_LABEL, LENDING_LABEL]) {
      const found = bars(chart(c, label));
      expect(found.length, label).toBeGreaterThan(0);
      for (const b of found) expect([b.x, b.width], b.title).toEqual([0, 0]);
    }
    for (const line of limitLines(chart(c, LENDING_LABEL)))
      expect([line.getAttribute("x1"), line.getAttribute("x2")]).toEqual(["0", "0"]);
  });
});
