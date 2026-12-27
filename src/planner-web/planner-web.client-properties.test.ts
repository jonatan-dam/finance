// T042 planner-web: property tests for the invariants marked (T039) in src/planner-web/SPEC.md §
// Invariants, for the client scripts: answer order (P1), chart geometry (P2, P3), texts (P4),
// attributes (P5) and paths (P6). Every answer, text and value is invented.
import * as fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { FakeText, type FakeElement, settle } from "../../tests/helpers/fake-dom.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALLOWED_ATTRIBUTES,
  bars,
  body,
  check,
  chart,
  type Client,
  CONFLICT_MESSAGE,
  FIELDS_MESSAGE,
  FIXED_TEXTS,
  kr,
  limitLines,
  NOT_AVAILABLE,
  REFUSED_REASONS,
  type RefusedReason,
  result,
  row,
  SESSION_MESSAGE,
  shown,
  startClient,
  topGroups,
  BUDGET_LABEL,
  LENDING_LABEL,
  type PreviewResponse,
  type ResultResponse,
  type WireCheck,
  type WireRow,
} from "../../tests/helpers/planner-web-client.js";
import { CHART_UNITS, PREVIEW_DELAY_MS } from "./client/index.js";

fc.configureGlobal({ seed: 26026, numRuns: 100, includeErrorInReport: true });

const MAX = Number.MAX_SAFE_INTEGER;

/** Types in `savings`, then lets the debounce run so that the POST goes out. */
function typeAndSend(c: Client, value: string, name = "savings"): void {
  c.type(name, value);
  c.clock.advanceTo(c.clock.now + PREVIEW_DELAY_MS);
}

// ---- Answers ----

type Mode = "json" | "html" | "badjson" | "shape" | "reject";
type Reply = { readonly mode: Mode; readonly wire?: PreviewResponse };

/** Answers the request at `index` as the reply says. */
function reply(c: Client, index: number, r: Reply): void {
  const call = c.net.calls[index];
  if (call === undefined) throw new Error("request was not sent");
  switch (r.mode) {
    case "json":
      call.answer(JSON.stringify(r.wire), 200);
      break;
    case "html":
      call.answer(JSON.stringify(r.wire ?? {}), 200, "text/html; charset=utf-8");
      break;
    case "badjson":
      call.answer("{not json", 200);
      break;
    case "shape":
      call.answer('{"kind":"result"}', 200);
      break;
    case "reject":
      call.fail();
      break;
  }
}

const REFUSED_TEXT = (reason: RefusedReason): string =>
  reason === "conflict" ? CONFLICT_MESSAGE : reason === "session" ? SESSION_MESSAGE : NOT_AVAILABLE;

// ---- P1 answer order ----

type Kind =
  | "result"
  | "planner-error"
  | "baseline-error"
  | "field-errors"
  | "refused"
  | "html"
  | "badjson"
  | "shape"
  | "reject";
const KINDS: readonly Kind[] = [
  "result",
  "planner-error",
  "baseline-error",
  "field-errors",
  "refused",
  "html",
  "badjson",
  "shape",
  "reject",
];

/** The answer of kind `kind` for request number `i`; every text names `i`. */
function tagged(kind: Kind, i: number, reason: RefusedReason): Reply {
  switch (kind) {
    case "result":
      return { mode: "json", wire: result({}, i) };
    case "planner-error":
    case "baseline-error":
      return {
        mode: "json",
        wire:
          kind === "planner-error"
            ? { kind, revision: 1, lines: [`line ${String(i)}`] }
            : { kind, lines: [`line ${String(i)}`] },
      };
    case "field-errors":
      return {
        mode: "json",
        wire: { kind, errors: [{ field: "savings", message: `message ${String(i)}` }] },
      };
    case "refused":
      return { mode: "json", wire: { kind, reason } };
    default:
      return { mode: kind };
  }
}

/** What the panel and the field messages show after the answer, written out for each kind. */
type View =
  | { readonly t: "empty" }
  | { readonly t: "result"; readonly tag: number }
  | { readonly t: "texts"; readonly body: readonly string[]; readonly marks: readonly string[] };

function expectedView(kind: Kind, i: number, reason: RefusedReason, typed: boolean): View {
  switch (kind) {
    case "result":
      return { t: "result", tag: i };
    case "planner-error":
    case "baseline-error":
      return { t: "texts", body: [`line ${String(i)}`], marks: [] };
    case "field-errors":
      return {
        t: "texts",
        body: [FIELDS_MESSAGE],
        marks: typed ? [`message ${String(i)}`] : [],
      };
    case "refused":
      return { t: "texts", body: [REFUSED_TEXT(reason)], marks: [] };
    default:
      return { t: "texts", body: [NOT_AVAILABLE], marks: [] };
  }
}

function expectView(c: Client, view: View, note: string): void {
  const texts = body(c)
    .texts()
    .filter((t) => t.trim() !== "");
  const marks = c.doc.all(".field-error").map((e) => e.textContent);
  if (view.t === "empty") {
    expect(texts, note).toEqual([]);
    expect(marks, note).toEqual([]);
  } else if (view.t === "result") {
    expect(body(c).querySelectorAll("table").length, note).toBe(1);
    expect(texts, note).toContain(kr(5_000_000 + view.tag));
    expect(texts, note).not.toContain(NOT_AVAILABLE);
    expect(marks, note).toEqual([]);
  } else {
    expect(texts, note).toEqual(view.body);
    expect(marks, note).toEqual(view.marks);
  }
}

const replyArb = fc.record({
  kind: fc.constantFrom(...KINDS),
  reason: fc.constantFrom(...REFUSED_REASONS),
});
const stepArb = fc.record({ send: fc.boolean(), pick: fc.nat(), reply: replyArb });

describe("P1 the latest request's answer is the one shown", () => {
  for (const settleEach of [true, false]) {
    it(`any order of answers, ${settleEach ? "checked after each step" : "settled once at the end"}`, async () => {
      let staleDiffering = 0;
      let runs = 0;
      await fc.assert(
        fc.asyncProperty(
          fc.array(stepArb, { minLength: 1, maxLength: 14 }),
          fc.array(fc.nat(), { minLength: 1, maxLength: 6 }),
          async (steps, endPicks) => {
            runs += 1;
            const c = startClient();
            await settle();
            const sent: { kind: Kind; reason: RefusedReason; typed: boolean }[] = [
              { kind: "reject", reason: "internal", typed: false },
            ];
            const open: number[] = [0];
            let latest = 0;
            let view: View = { t: "empty" };
            let latestAnswered = false;
            const answerOne = (pick: number): void => {
              const at = pick % open.length;
              const index = open.splice(at, 1)[0] as number;
              const s = sent[index] as (typeof sent)[number];
              reply(c, index, tagged(s.kind, index, s.reason));
              if (index === latest) {
                view = expectedView(s.kind, index, s.reason, s.typed);
                latestAnswered = true;
              } else if (latestAnswered) {
                const last = sent[latest] as (typeof sent)[number];
                const a = JSON.stringify(expectedView(s.kind, index, s.reason, s.typed));
                const b = JSON.stringify(expectedView(last.kind, latest, last.reason, last.typed));
                if (a.replace(/\d+/g, "") !== b.replace(/\d+/g, "") || s.kind !== last.kind)
                  staleDiffering += 1;
              }
            };
            // The first request (GET) gets the kind of the first step.
            const first = steps[0] as (typeof steps)[number];
            sent[0] = { kind: first.reply.kind, reason: first.reply.reason, typed: false };
            for (const [n, step] of steps.entries()) {
              if (step.send || open.length === 0) {
                typeAndSend(c, String(n + 1));
                latest = c.net.calls.length - 1;
                sent[latest] = { kind: step.reply.kind, reason: step.reply.reason, typed: true };
                open.push(latest);
                latestAnswered = false;
              } else answerOne(step.pick);
              if (settleEach) {
                await settle();
                expectView(c, view, `after step ${String(n)}`);
              }
            }
            for (const pick of endPicks) if (open.length > 0) answerOne(pick);
            while (open.length > 0) answerOne(0);
            await settle();
            expectView(c, view, "at the end");
          },
        ),
      );
      expect(runs).toBeGreaterThan(0);
      expect(staleDiffering).toBeGreaterThan(5);
    });
  }

  it("fixed example: a stale answer after the latest one changes nothing", async () => {
    const c = startClient();
    await settle();
    typeAndSend(c, "1");
    reply(c, 1, tagged("result", 1, "internal"));
    await settle();
    reply(c, 0, tagged("planner-error", 0, "internal"));
    await settle();
    expectView(c, { t: "result", tag: 1 }, "stale answer");
  });
});

// ---- P2, P3 chart geometry ----

const oreArb = fc.oneof(
  { weight: 2, arbitrary: fc.constantFrom(0, 1, -1, MAX, -MAX, MAX - 1, 1 - MAX) },
  { weight: 3, arbitrary: fc.integer({ min: -1000, max: 1000 }) },
  { weight: 3, arbitrary: fc.maxSafeInteger() },
  { weight: 1, arbitrary: fc.constant(null) },
);
/** Values that are independent, or all the same. */
const oresArb = (n: number): fc.Arbitrary<(number | null)[]> =>
  fc.oneof(
    fc.array(oreArb, { minLength: n, maxLength: n }),
    oreArb.chain((v) => fc.constant(Array.from({ length: n }, () => v))),
  );

type Item = {
  readonly value: number;
  readonly left: number;
  readonly right: number;
  readonly bar: boolean;
};

const INT = /^\d+$/;
function edge(e: FakeElement, name: string): number {
  const v = e.getAttribute(name);
  expect(v, `${name} of ${e.localName}`).toMatch(INT);
  return Number(v);
}

/** Checks one domain. `values` holds every non-null value of the domain; `zero` is the axis position. */
function checkDomain(items: readonly Item[], values: readonly number[], zero: number): void {
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const D = BigInt(hi) - BigInt(lo);
  const pos = (i: Item): number => (i.bar ? (i.value < 0 ? i.left : i.right) : i.left);
  for (const i of items) {
    for (const e of [i.left, i.right]) {
      expect(Number.isInteger(e)).toBe(true);
      expect(e).toBeGreaterThanOrEqual(0);
      expect(e).toBeLessThanOrEqual(CHART_UNITS);
    }
    if (i.bar) expect(i.left === zero || i.right === zero, "a bar has an edge at x(0)").toBe(true);
    if (i.value === 0) expect(i.left).toBe(i.right);
    if (D === 0n) {
      expect(i.left).toBe(0);
      expect(i.right).toBe(0);
      continue;
    }
    // The SPEC's scale, to half a unit (and one part in 10^9 for the floating-point division).
    const exact = (v: number, p: number): void => {
      const err = BigInt(p) * D - (BigInt(v) - BigInt(lo)) * BigInt(CHART_UNITS);
      const abs = err < 0n ? -err : err;
      expect(2n * abs * 1_000_000_000n <= D * 1_000_000_001n, `x(${String(v)})`).toBe(true);
    };
    exact(i.value, pos(i));
    if (i.value === hi && hi > 0) expect(pos(i)).toBe(CHART_UNITS);
  }
  if (D !== 0n) exact0(zero, lo, D);
  const sorted = [...items].sort((a, b) => a.value - b.value);
  for (let k = 1; k < sorted.length; k += 1) {
    const a = sorted[k - 1] as Item;
    const b = sorted[k] as Item;
    expect(pos(a)).toBeLessThanOrEqual(pos(b));
    if (a.bar && b.bar) {
      expect(a.left).toBeLessThanOrEqual(b.left);
      expect(a.right).toBeLessThanOrEqual(b.right);
    }
  }
}

function exact0(zero: number, lo: number, D: bigint): void {
  const err = BigInt(zero) * D - (0n - BigInt(lo)) * BigInt(CHART_UNITS);
  const abs = err < 0n ? -err : err;
  expect(2n * abs * 1_000_000_000n <= D * 1_000_000_001n, "x(0)").toBe(true);
}

const axisX = (g: FakeElement): number => {
  const lines = g
    .descendants()
    .filter((e) => e.localName === "line" && e.getAttribute("class") === "axis");
  expect(lines.length).toBe(1);
  return edge(lines[0] as FakeElement, "x1");
};

const barItem = (e: FakeElement, value: number): Item => {
  const left = edge(e, "x");
  return { value, left, right: left + edge(e, "width"), bar: true };
};

describe("P2 budget chart geometry", () => {
  const rowsArb = fc
    .integer({ min: 1, max: 6 })
    .chain((n) =>
      fc.tuple(oresArb(n), oresArb(n), fc.array(fc.boolean(), { minLength: n, maxLength: n })),
    )
    .map(([b, s, flags]): WireRow[] =>
      b.map((v, i) =>
        row(`k${String(i)}`, `Row ${String(i)}`, [v, s[i] ?? null, null], {
          inBudgetChart: i === 0 || flags[i] === true,
        }),
      ),
    );

  it("every bar is on an integer in range, ordered, at x(0) and the largest at the end", async () => {
    const seen = { negative: 0, nonPositive: 0, hugeSpan: 0, zeros: 0, outside: 0, nulls: 0 };
    await fc.assert(
      fc.asyncProperty(rowsArb, async (rows) => {
        const c = await shown(result({ rows }));
        expect(c.doc.all("table").length).toBe(1);
        const svg = chart(c, BUDGET_LABEL);
        const charted = rows.filter((r) => r.inBudgetChart);
        const values = charted.flatMap((r) =>
          [r.baseline?.ore, r.scenario?.ore].filter((v): v is number => typeof v === "number"),
        );
        const drawn = bars(svg);
        expect(drawn.length).toBe(charted.length * 2);
        const items: Item[] = [];
        for (const b of drawn) {
          const key = b.element.getAttribute("data-key");
          const side = b.element.getAttribute("data-side");
          const r = rows.find((x) => x.key === key) as WireRow;
          const amountOf = side === "baseline" ? r.baseline : r.scenario;
          if (amountOf?.ore === null || amountOf === null) {
            expect(edge(b.element, "width")).toBe(0);
            expect(edge(b.element, "x")).toBe(axisX(svg));
          } else items.push(barItem(b.element, amountOf.ore));
        }
        checkDomain(items, values, axisX(svg));
        if (values.some((v) => v < 0)) seen.negative += 1;
        if (values.length > 0 && values.every((v) => v <= 0)) seen.nonPositive += 1;
        if (values.length > 0 && Math.max(0, ...values) - Math.min(0, ...values) > MAX)
          seen.hugeSpan += 1;
        if (values.length > 0 && values.every((v) => v === 0)) seen.zeros += 1;
        if (values.length < charted.length * 2) seen.nulls += 1;
        const outside = rows
          .filter((r) => !r.inBudgetChart)
          .flatMap((r) => [r.baseline?.ore, r.scenario?.ore])
          .some((v) => typeof v === "number" && Math.abs(v) > 1_000_000);
        if (outside) seen.outside += 1;
      }),
      { numRuns: 200 },
    );
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(0);
  });

  it("fixed example: an uncharted extreme row does not change the domain", async () => {
    const rows = [
      row("a", "A", [1000, -500, null], { inBudgetChart: true }),
      row("b", "B", [MAX, -MAX, null]),
    ];
    const c = await shown(result({ rows }));
    const [first] = bars(chart(c, BUDGET_LABEL));
    expect((first as { x: number }).x).toBeGreaterThanOrEqual(0);
    expect(bars(chart(c, BUDGET_LABEL)).length).toBe(2);
    expect(Math.max(...bars(chart(c, BUDGET_LABEL)).map((b) => b.x + b.width))).toBe(CHART_UNITS);
  });
});

describe("P3 lending chart geometry", () => {
  const POOL = ["k0", "k1", "k2"] as const;
  const checkArb = (key: string): fc.Arbitrary<WireCheck> =>
    fc
      .tuple(oreArb, oreArb)
      .map(([limit, actual]) => check(key, `H ${key}`, "pass", limit, actual));
  const sideArb = fc
    .uniqueArray(fc.constantFrom(...POOL), { maxLength: 3 })
    .chain((keys) => fc.tuple(...keys.map(checkArb)));
  const sideEqual = fc.tuple(oreArb, oreArb).map(([l, a]) => [l, a] as const);

  it("each group has its own domain over both sides, bars and lines only with both values", async () => {
    const seen = { negative: 0, hugeSpan: 0, zeros: 0, drawnAndNot: 0, empty: 0 };
    await fc.assert(
      fc.asyncProperty(sideArb, sideArb, fc.option(sideEqual), async (base, scen, equal) => {
        const fix = (list: readonly WireCheck[]): WireCheck[] =>
          equal === null
            ? [...list]
            : list.map((k) => check(k.key, k.heading, k.status, equal[0], equal[1]));
        const lending = { baseline: fix(base), scenario: fix(scen) };
        const c = await shown(result({ lending }));
        const keys: string[] = [];
        for (const k of [...lending.baseline, ...lending.scenario])
          if (!keys.includes(k.key)) keys.push(k.key);
        if (keys.length === 0) {
          seen.empty += 1;
          expect(
            c.doc.all("svg").filter((e) => e.getAttribute("aria-label") === LENDING_LABEL).length,
          ).toBe(0);
          return;
        }
        expect(c.doc.all("table").length).toBe(1);
        const svg = chart(c, LENDING_LABEL);
        const groups = topGroups(svg, () => true);
        expect(groups.length).toBe(keys.length);
        let someDrawn = false;
        let someNot = false;
        for (const [gi, key] of keys.entries()) {
          const g = groups[gi] as FakeElement;
          const present = (["baseline", "scenario"] as const)
            .map((side) => ({ side, c: lending[side].find((k) => k.key === key) }))
            .filter((x): x is { side: "baseline" | "scenario"; c: WireCheck } => x.c !== undefined);
          const values = present.flatMap((p) =>
            [p.c.actual.ore, p.c.limit.ore].filter((v): v is number => v !== null),
          );
          const both = present.filter((p) => p.c.actual.ore !== null && p.c.limit.ore !== null);
          if (both.length > 0) someDrawn = true;
          if (both.length < present.length) someNot = true;
          const gBars = bars(g);
          const lines = limitLines(g);
          expect(gBars.length).toBe(both.length);
          expect(lines.length).toBe(both.length);
          const items: Item[] = [];
          for (const [i, p] of both.entries()) {
            const b = gBars[i] as (typeof gBars)[number];
            expect(b.element.getAttribute("class")).toBe(`bar ${p.side}`);
            items.push(barItem(b.element, p.c.actual.ore as number));
            const line = lines[i] as FakeElement;
            const at = edge(line, "x1");
            expect(edge(line, "x2")).toBe(at);
            items.push({ value: p.c.limit.ore as number, left: at, right: at, bar: false });
          }
          checkDomain(items, values, axisX(g));
          if (values.some((v) => v < 0)) seen.negative += 1;
          if (values.length > 0 && Math.max(0, ...values) - Math.min(0, ...values) > MAX)
            seen.hugeSpan += 1;
          if (values.length > 0 && values.every((v) => v === 0)) seen.zeros += 1;
        }
        if (someDrawn && someNot) seen.drawnAndNot += 1;
      }),
      { numRuns: 250 },
    );
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(0);
  });
});

// ---- P4, P5 texts and attributes ----

const MARKUP = ["<", ">", "&", '"', "'", "`", "/", "\\", "=", ";", "{", "}", "$", "%"];
const hostile = fc
  .string({
    unit: fc.constantFrom(...MARKUP, "a", "b", "z", "1", " ", "<script>", "</title>", "&amp;"),
    minLength: 1,
    maxLength: 12,
  })
  .filter((s) => s.trim() !== "");
const KEYS = ["<k0>", "&k1;", '"k2'] as const;
const hostileAmount = fc.tuple(oreArb, hostile).map(([ore, text]) => ({ ore, text }));
const optAmount = fc.option(hostileAmount, { nil: null });
const FIELD_NAMES = [
  "savings",
  "category.cat-food",
  "category.cat-other",
  "unknown.field",
] as const;

const wireArb: fc.Arbitrary<PreviewResponse> = fc.oneof(
  fc
    .record({
      rows: fc.uniqueArray(fc.constantFrom(...KEYS), { maxLength: 3 }).chain((keys) =>
        fc.tuple(
          ...keys.map((key) =>
            fc
              .record({
                heading: hostile,
                baseline: optAmount,
                scenario: optAmount,
                difference: optAmount,
                edited: fc.boolean(),
                inBudgetChart: fc.boolean(),
              })
              .map((r): WireRow => ({ key, ...r })),
          ),
        ),
      ),
      baseline: fc.uniqueArray(fc.constantFrom(...KEYS), { maxLength: 3 }),
      scenario: fc.uniqueArray(fc.constantFrom(...KEYS), { maxLength: 3 }),
      deduction: optAmount,
      status: fc.constantFrom("pass", "fail", "unknown", "not-applicable" as const),
      heading: hostile,
      pair: fc.tuple(hostileAmount, hostileAmount),
    })
    .map((r): ResultResponse => {
      const mk = (key: string): WireCheck => ({
        key,
        heading: `${r.heading}${key}`,
        status: r.status,
        reason: null,
        limit: r.pair[0],
        actual: r.pair[1],
      });
      return {
        kind: "result",
        revision: 1,
        rows: r.rows,
        lending: { baseline: r.baseline.map(mk), scenario: r.scenario.map(mk) },
        deduction: r.deduction,
      };
    }),
  fc
    .array(hostile, { maxLength: 3 })
    .map((lines): PreviewResponse => ({ kind: "planner-error", revision: 1, lines })),
  fc
    .array(hostile, { maxLength: 3 })
    .map((lines): PreviewResponse => ({ kind: "baseline-error", lines })),
  fc
    .array(fc.record({ field: fc.constantFrom(...FIELD_NAMES), message: hostile }), {
      maxLength: 4,
    })
    .map((errors): PreviewResponse => ({ kind: "field-errors", errors })),
  fc
    .constantFrom(...REFUSED_REASONS)
    .map((reason): PreviewResponse => ({ kind: "refused", reason })),
);
const anyReply: fc.Arbitrary<Reply> = fc.oneof(
  { weight: 8, arbitrary: wireArb.map((wire): Reply => ({ mode: "json", wire })) },
  {
    weight: 1,
    arbitrary: fc.constantFrom<Reply>(
      { mode: "html" },
      { mode: "badjson" },
      { mode: "shape" },
      { mode: "reject" },
    ),
  },
);
const typedArb = fc.subarray(["savings", "category.cat-food", "category.cat-other"], {
  minLength: 0,
});

/** Plays a page: types in `typed` (one request), answers it, and returns what the client did. */
async function play(typed: readonly string[], r: Reply): Promise<Client> {
  const c = startClient();
  await settle();
  for (const name of typed) c.type(name, "7");
  if (typed.length > 0) c.clock.advanceTo(c.clock.now + PREVIEW_DELAY_MS);
  reply(c, c.net.calls.length - 1, r);
  await settle();
  return c;
}

const plain = (s: string): string =>
  KEYS.includes(s as (typeof KEYS)[number])
    ? `k${String(KEYS.indexOf(s as (typeof KEYS)[number]))}`
    : "w";
/** The same answer with every string replaced by a plain word (keys keep their equalities). */
function sanitize(r: Reply): Reply {
  const w = r.wire;
  if (w === undefined) return r;
  return { mode: r.mode, wire: sanitizeWire(w) };
}
function sanitizeWire(w: PreviewResponse): PreviewResponse {
  const amt = (a: { ore: number | null; text: string } | null) =>
    a === null ? null : { ore: a.ore, text: "w" };
  switch (w.kind) {
    case "result":
      return {
        ...w,
        rows: w.rows.map((r) => ({
          ...r,
          key: plain(r.key),
          heading: "w",
          baseline: amt(r.baseline),
          scenario: amt(r.scenario),
          difference: amt(r.difference),
        })),
        lending: {
          baseline: w.lending.baseline.map((k) => ({
            ...k,
            key: plain(k.key),
            heading: "w",
            limit: amt(k.limit) as never,
            actual: amt(k.actual) as never,
          })),
          scenario: w.lending.scenario.map((k) => ({
            ...k,
            key: plain(k.key),
            heading: "w",
            limit: amt(k.limit) as never,
            actual: amt(k.actual) as never,
          })),
        },
        deduction: amt(w.deduction),
      };
    case "planner-error":
    case "baseline-error":
      return { ...w, lines: w.lines.map(() => "w") };
    case "field-errors":
      return { ...w, errors: w.errors.map((e) => ({ field: e.field, message: "w" })) };
    default:
      return w;
  }
}

/** Element names, attribute names and the shape of the text, for the whole document. */
function signature(e: FakeElement): string {
  const attrs = [...e.attrs.keys()].sort().join(",");
  const kids = e.nodes.map((n) => (n instanceof FakeText ? "T" : signature(n))).join("");
  return `<${e.localName}|${attrs}>${kids}</>`;
}

const HTML_TAGS = [
  "div",
  "p",
  "span",
  "strong",
  "ul",
  "li",
  "table",
  "caption",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
];
const SVG_TAGS = ["svg", "g", "rect", "line", "text", "title"];

function allowedTexts(r: Reply, fixedExtra: readonly string[]): Set<string> {
  const allowed = new Set<string>([...FIXED_TEXTS, ...fixedExtra]);
  const w = r.wire;
  if (r.mode !== "json" || w === undefined) return allowed;
  if (w.kind === "planner-error" || w.kind === "baseline-error")
    for (const l of w.lines) allowed.add(l);
  if (w.kind === "field-errors") for (const e of w.errors) allowed.add(e.message);
  if (w.kind === "result") {
    for (const x of w.rows) {
      allowed.add(x.heading);
      for (const a of [x.baseline, x.scenario, x.difference]) if (a !== null) allowed.add(a.text);
      allowed.add(`${x.heading}, Baseline: ${x.baseline?.text ?? ""}`);
      allowed.add(`${x.heading}, Scenario: ${x.scenario?.text ?? ""}`);
    }
    for (const [side, list] of [
      ["Baseline", w.lending.baseline],
      ["Scenario", w.lending.scenario],
    ] as const)
      for (const k of list) {
        allowed.add(k.heading);
        allowed.add(`${side}: ${k.status}`);
        allowed.add(`${k.heading}, ${side}: ${k.actual.text} (limit ${k.limit.text})`);
      }
    if (w.deduction !== null) allowed.add(w.deduction.text);
  }
  return allowed;
}

describe("P4 texts and P5 attributes", () => {
  let unworded: string[] = [];
  beforeAll(async () => {
    // The two texts the SPEC does not word: read from a fixed example, and nothing else may be new.
    const r = result();
    const c = await shown(r);
    const known = allowedTexts({ mode: "json", wire: r }, []);
    unworded = body(c)
      .texts()
      .filter((t) => t.trim() !== "" && !known.has(t));
    expect(unworded.length).toBe(2);
  });

  it("every shown text is allowed, markup stays text, and only listed attributes are set", async () => {
    const seen = { result: 0, other: 0, marks: 0, markupTitle: 0, nonJson: 0, rows: 0 };
    await fc.assert(
      fc.asyncProperty(typedArb, anyReply, async (typed, r) => {
        const c = await play(typed, r);
        const shownTexts = [
          ...body(c).texts(),
          ...c.doc.all(".field-error").flatMap((e) => e.texts()),
        ].filter((t) => t.trim() !== "");
        const allowed = allowedTexts(r, unworded);
        for (const t of shownTexts)
          expect(allowed.has(t), `unexpected text ${JSON.stringify(t)}`).toBe(true);
        const w = r.mode === "json" ? r.wire : undefined;
        const bodyTexts = body(c).texts();
        if (w === undefined) {
          seen.nonJson += 1;
          expect(bodyTexts).toEqual([NOT_AVAILABLE]);
        } else if (w.kind === "result") {
          seen.result += 1;
          expect(c.doc.all("[data-preview-body] table").length).toBe(1);
          if (w.rows.length > 0) seen.rows += 1;
          for (const x of w.rows) {
            expect(bodyTexts).toContain(x.heading);
            for (const a of [x.baseline, x.scenario, x.difference])
              if (a !== null) expect(bodyTexts).toContain(a.text);
          }
          for (const [side, list] of [
            ["Baseline", w.lending.baseline],
            ["Scenario", w.lending.scenario],
          ] as const)
            for (const k of list) expect(bodyTexts).toContain(`${side}: ${k.status}`);
          if (w.deduction !== null) expect(bodyTexts).toContain(w.deduction.text);
          for (const t of c.doc.all("title").map((e) => e.textContent))
            if (MARKUP.slice(0, 3).some((m) => t.includes(m))) seen.markupTitle += 1;
        } else {
          seen.other += 1;
          if (w.kind === "planner-error" || w.kind === "baseline-error")
            expect(c.doc.all("li").map((e) => e.textContent)).toEqual(w.lines);
          if (w.kind === "field-errors") {
            const want = w.errors
              .filter((e) => e.field !== "unknown.field" && typed.includes(e.field))
              .map((e) => e.message)
              .sort();
            const got = c.doc
              .all(".field-error")
              .map((e) => e.textContent)
              .sort();
            expect(got).toEqual(want);
            if (got.length > 0) seen.marks += 1;
          }
        }
        // Never elements: only the known element names, and the same tree for plain words.
        const names = c.doc.record.created.map((x) => x.name);
        for (const n of names) expect([...HTML_TAGS, ...SVG_TAGS]).toContain(n);
        const plainRun = await play(typed, sanitize(r));
        expect(signature(c.doc.documentElement)).toBe(signature(plainRun.doc.documentElement));
        // P5
        for (const s of c.doc.record.set) expect(ALLOWED_ATTRIBUTES).toContain(s.name);
        for (const s of c.doc.record.removed) expect(ALLOWED_ATTRIBUTES).toContain(s.name);
      }),
      { numRuns: 150 },
    );
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(0);
  });

  it("fixed example: markup in every string stays text", async () => {
    const evil = '<img src=x onerror="1">&amp;';
    const w: PreviewResponse = result({
      rows: [row("k", evil, [1, 2, 3], { inBudgetChart: true })],
    });
    const c = await shown(w);
    expect(c.doc.all("img").length).toBe(0);
    expect(body(c).texts()).toContain(evil);
  });
});

// ---- P6 paths ----

const SEGMENT = fc.stringMatching(/^[A-Za-z0-9._-]{1,8}$/);
const strictPath = fc.array(SEGMENT, { minLength: 1, maxLength: 3 }).map((s) => `/${s.join("/")}`);
const pathArb = fc.oneof(
  { weight: 4, arbitrary: strictPath },
  { weight: 1, arbitrary: strictPath.map((p) => `/${p}`) },
  { weight: 1, arbitrary: strictPath.map((p) => `/\\${p}`) },
  { weight: 1, arbitrary: strictPath.map((p) => `https://evil.example${p}`) },
  { weight: 1, arbitrary: strictPath.map((p) => p.slice(1)) },
  { weight: 1, arbitrary: strictPath.map((p) => `${p} x`) },
  { weight: 1, arbitrary: strictPath.map((p) => `${p}\t`) },
  { weight: 1, arbitrary: strictPath.map((p) => `${p}?q=1`) },
  { weight: 1, arbitrary: fc.constant("") },
  { weight: 2, arbitrary: fc.string({ maxLength: 12 }) },
);
const ORIGIN = "https://app.example.test";

describe("P6 same-origin paths", () => {
  it("a request goes only to a value with a single leading slash, exactly to that value", async () => {
    const seen = { getSent: 0, getRefused: 0, postSent: 0, postRefused: 0 };
    await fc.assert(
      fc.asyncProperty(pathArb, pathArb, async (source, preview) => {
        const c = startClient({ source, preview });
        await settle();
        if (c.net.calls.length > 0) reply(c, 0, tagged("result", 0, "internal"));
        if (c.doc.all("input[name=savings]").length === 1) typeAndSend(c, "5");
        await settle();
        const gets = c.net.calls.filter((x) => x.init.method === "GET");
        const posts = c.net.calls.filter((x) => x.init.method === "POST");
        expect(gets.length + posts.length).toBe(c.net.calls.length);
        for (const call of c.net.calls) {
          const want = call.init.method === "GET" ? source : preview;
          expect(call.path).toBe(want);
          expect(call.path.startsWith("/")).toBe(true);
          expect(call.path.startsWith("//") || call.path.startsWith("/\\")).toBe(false);
          expect(new URL(call.path, ORIGIN).origin).toBe(ORIGIN);
        }
        expect(gets.length).toBeLessThanOrEqual(1);
        expect(posts.length).toBeLessThanOrEqual(1);
        const strict = (p: string): boolean => /^\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(p);
        if (strict(source)) expect(gets.length).toBe(1);
        if (strict(source) && strict(preview)) expect(posts.length).toBe(1);
        if (!strict(source) && !source.startsWith("/")) expect(c.net.calls.length).toBe(0);
        seen[gets.length === 1 ? "getSent" : "getRefused"] += 1;
        seen[posts.length === 1 ? "postSent" : "postRefused"] += 1;
      }),
      { numRuns: 200 },
    );
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(0);
  });
});
