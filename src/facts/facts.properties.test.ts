// T002 facts: property-test invariants (src/facts/SPEC.md § Invariants › Property-test invariants).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseMoney, parsePercent, parseRate } from "../core/index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docOf, fact, factsDoc, unknownFact, valueOf } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, type JsonObject, leafPaths, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { Fact, FactsData } from "./index.js";
import {
  asBoolean,
  asDate,
  asDecimal,
  asInteger,
  asMoney,
  asRate,
  asText,
  dueFacts,
  factOn,
  getFact,
  parseFacts,
} from "./index.js";

const FILE = "/synthetic/facts.json";

// ---- Dates as day numbers (UTC, no clock) ----

const DAY_MS = 86_400_000;
const BASE = Date.UTC(2030, 0, 1);
const isoOf = (day: number) => new Date(BASE + day * DAY_MS).toISOString().slice(0, 10);
const dayArb = fc.integer({ min: -400, max: 1200 });

// ---- Valid facts by unit ----

const decimal = (maxInt: number, maxFrac: number) =>
  fc
    .tuple(
      fc.integer({ min: 0, max: maxInt }),
      fc.option(fc.integer({ min: 0, max: 10 ** maxFrac - 1 }), { nil: undefined }),
    )
    .map(([i, f]) =>
      f === undefined ? String(i) : `${String(i)}.${String(f).padStart(maxFrac, "0")}`,
    );

const unitValueArb: fc.Arbitrary<[string, string]> = fc.oneof(
  fc.tuple(fc.constantFrom("percent", "percent_per_year"), decimal(100, 3)),
  fc.tuple(fc.constantFrom("factor", "months"), decimal(1000, 4)),
  fc.tuple(
    fc.constantFrom("days", "minutes", "fetches_per_day"),
    fc.integer({ min: 0, max: 1_000_000 }).map(String),
  ),
  fc.tuple(fc.constant("NOK"), decimal(10_000_000, 2)),
  fc.tuple(fc.constant("boolean"), fc.constantFrom("true", "false")),
  fc.tuple(fc.constant("date"), dayArb.map(isoOf)),
  fc.tuple(
    fc.constantFrom("text", "account_number"),
    fc.string({ maxLength: 20 }).filter((s) => s !== "unknown"),
  ),
);

const validFactArb = (id: string): fc.Arbitrary<JsonObject> =>
  fc.oneof(
    fc
      .tuple(
        unitValueArb,
        fc.constantFrom("V", "L", "U"),
        fc.option(dayArb, { nil: null }),
        fc.option(fc.string({ maxLength: 10 }), { nil: null }),
      )
      .map(([[unit, value], label, next, trigger]) =>
        fact(id, { unit, value, label, next_check: next === null ? null : isoOf(next), trigger }),
      ),
    unitValueArb.map(([unit]) => unknownFact(id, unit)),
  );

const validFactsArb = fc
  .integer({ min: 0, max: 12 })
  .chain((n) =>
    fc.tuple(...Array.from({ length: n }, (_, i) => validFactArb(`gen.f${String(i)}`))),
  );

describe("property: parseFacts never throws; it is ok or has non-empty issues", () => {
  const check = (input: unknown) => {
    const result = parseFacts(input, FILE);
    if (!result.ok) expect(result.error.issues.length).toBeGreaterThan(0);
  };

  it("for any JSON value", () => {
    fc.assert(fc.property(fc.jsonValue(), check));
  });

  it("for a facts list of arbitrary JSON values", () => {
    fc.assert(
      fc.property(fc.array(fc.jsonValue(), { maxLength: 5 }), (facts) => {
        check({ facts });
      }),
    );
  });

  it("for the synthetic facts with any one leaf replaced by any JSON value", () => {
    const leaves = leafPaths(factsDoc());
    fc.assert(
      fc.property(fc.constantFrom(...leaves), fc.jsonValue(), (path, value) => {
        check(setAt(factsDoc(), path, value as Json));
      }),
    );
  });

  it("for non-JSON JavaScript values a caller might pass by mistake", () => {
    for (const input of [
      undefined,
      Number.NaN,
      Symbol("x"),
      () => 1,
      new Date(0),
      10n,
      { facts: [undefined] },
    ]) {
      check(input);
    }
  });
});

describe("property: for every valid fact, getFact deep-equals the input record, label included", () => {
  it("generated valid facts of every unit", () => {
    fc.assert(
      fc.property(validFactsArb, (facts) => {
        const ix = valueOf(parseFacts(docOf(facts), FILE));
        for (const f of facts) expect(getFact(ix, f.id as string)).toEqual(f);
      }),
    );
  });
});

describe("property: factOn returns the unique covering fact, or no-period exactly when none covers", () => {
  /** Non-overlapping periods: sorted start days with optional gaps; the last may be open-ended. */
  const seriesArb = fc
    .record({
      start: fc.integer({ min: 0, max: 100 }),
      parts: fc.array(
        fc.record({
          length: fc.integer({ min: 1, max: 60 }),
          gap: fc.integer({ min: 0, max: 20 }),
        }),
        {
          minLength: 1,
          maxLength: 6,
        },
      ),
      openEnded: fc.boolean(),
    })
    .map(({ start, parts, openEnded }) => {
      let day = start;
      return parts.map((p, i) => {
        const from = day;
        const to = i === parts.length - 1 && openEnded ? null : from + p.length - 1;
        day = from + p.length + p.gap;
        return { from, to };
      });
    });

  it("for a generated non-overlapping series and any date", () => {
    fc.assert(
      fc.property(
        seriesArb,
        fc.integer({ min: -10, max: 600 }),
        fc.boolean(),
        (periods, query, shuffle) => {
          const facts = periods.map((p, i) =>
            fact(`gen.series.p${String(i)}`, {
              unit: "percent",
              value: String(i),
              applies_from: isoOf(p.from),
              applies_to: p.to === null ? null : isoOf(p.to),
            }),
          );
          facts.push(fact("gen.series.note", { unit: "text", value: "undated" }));
          const ordered = shuffle ? [...facts].reverse() : facts;
          const ix = valueOf(parseFacts(docOf(ordered), FILE));

          const covering = periods.findIndex(
            (p) => p.from <= query && (p.to === null || query <= p.to),
          );
          const result = factOn(ix, "gen.series", isoOf(query));
          if (covering === -1) {
            expect(result).toEqual({
              ok: false,
              error: { kind: "no-period", prefix: "gen.series", date: isoOf(query) },
            });
          } else {
            expect(result).toEqual({
              ok: true,
              value: getFact(ix, `gen.series.p${String(covering)}`),
            });
          }
        },
      ),
    );
  });
});

describe("property: dueFacts is monotone in today, and exact", () => {
  const dataOf = (facts: JsonObject[]): FactsData => ({
    facts: valueOf(parseFacts(docOf(facts), FILE)),
    taxYears: new Map(),
  });
  const key = (i: { kind: string; next_check: string } & ({ id: string } | { file: string })) =>
    "id" in i ? `fact:${i.id}` : `file:${i.file}`;

  it("every item due at t is due at any later date", () => {
    fc.assert(
      fc.property(validFactsArb, dayArb, fc.integer({ min: 0, max: 400 }), (facts, t, later) => {
        const data = dataOf(facts);
        const early = new Set(dueFacts(data, isoOf(t)).map(key));
        const late = new Set(dueFacts(data, isoOf(t + later)).map(key));
        for (const k of early) expect(late.has(k), k).toBe(true);
      }),
    );
  });

  it("the due facts are exactly those with next_check ≤ today, sorted by next_check then id", () => {
    fc.assert(
      fc.property(validFactsArb, dayArb, (facts, t) => {
        const today = isoOf(t);
        const expected = facts
          .filter((f) => typeof f.next_check === "string" && f.next_check <= today)
          .map((f) => ({ next: f.next_check as string, id: f.id as string }))
          .sort((a, b) => (a.next === b.next ? (a.id < b.id ? -1 : 1) : a.next < b.next ? -1 : 1))
          .map((f) => f.id);
        const got = dueFacts(dataOf(facts), today).map((i) => (i.kind === "fact" ? i.id : i.file));
        expect(got).toEqual(expected);
      }),
    );
  });
});

describe("property: typed accessors return the value parsed by core for the unit, or an error", () => {
  const coreValue = (f: Fact): unknown => {
    switch (f.unit) {
      case "percent":
      case "percent_per_year":
        return parsePercent(f.value);
      case "factor":
      case "months":
        return parseRate(f.value);
      case "NOK":
        return parseMoney(f.value);
      case "days":
      case "minutes":
      case "fetches_per_day":
        return { ok: true, value: Number.parseInt(f.value, 10) };
      case "boolean":
        return { ok: true, value: f.value === "true" };
      case "date":
      case "text":
      case "account_number":
        return { ok: true, value: f.value };
    }
  };
  const accessorFor: Record<string, (f: Fact) => unknown> = {
    percent: asRate,
    percent_per_year: asRate,
    factor: asDecimal,
    months: asDecimal,
    days: asInteger,
    minutes: asInteger,
    fetches_per_day: asInteger,
    NOK: asMoney,
    boolean: asBoolean,
    date: asDate,
    text: asText,
    account_number: asText,
  };
  const all = [asRate, asDecimal, asInteger, asMoney, asBoolean, asDate, asText];

  it("the matching accessor equals core's parse; every other accessor returns an error", () => {
    fc.assert(
      fc.property(validFactsArb, (facts) => {
        const ix = valueOf(parseFacts(docOf(facts), FILE));
        for (const raw of facts) {
          const f = getFact(ix, raw.id as string);
          const own = accessorFor[f.unit];
          if (own === undefined) throw new Error(`test bug: no accessor for ${f.unit}`);
          if (f.status === "unknown") {
            for (const fn of all)
              expect(fn(f)).toEqual({ ok: false, error: { kind: "unknown-value", id: f.id } });
            continue;
          }
          expect(own(f)).toEqual(coreValue(f));
          for (const fn of all.filter((g) => g !== own)) {
            const r = fn(f) as { ok: boolean; error?: { kind: string } };
            expect(r.ok).toBe(false);
            expect(r.error?.kind).toBe("unit-mismatch");
          }
        }
      }),
    );
  });
});
