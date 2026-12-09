// T002 facts: getFact, allFacts, factOn and the typed accessors (src/facts/SPEC.md § Lookup;
// Acceptance criteria AC10–AC12 and AC19 (facts) of Facts (T002); synthetic examples).
import { describe, expect, it } from "vitest";
import { parseMoney, parsePercent, parseRate } from "../core/index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docOf, fact, factsDoc, valueOf } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reachable } from "../../tests/helpers/json.js";
import type { Fact, FactIndex, FactUnit, FactValueError, FactsResult } from "./index.js";
import {
  allFacts,
  asBoolean,
  asDate,
  asDecimal,
  asInteger,
  asMoney,
  asRate,
  asText,
  factOn,
  getFact,
  parseFacts,
  UnknownFactError,
} from "./index.js";

const FILE = "/synthetic/facts.json";
const index = (): FactIndex => valueOf(parseFacts(factsDoc(), FILE));
const rawFacts = () => factsDoc().facts as unknown as Fact[];

function ok<T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!r.ok) throw new Error(`test bug: core parse failed: ${JSON.stringify(r.error)}`);
  return r.value;
}

describe("AC10: getFact returns the stored record unchanged; an unknown id throws UnknownFactError", () => {
  it("every fact deep-equals its record in the file, label included", () => {
    const ix = index();
    for (const raw of rawFacts()) expect(getFact(ix, raw.id)).toEqual(raw);
  });

  it("the label is read as stored, never upgraded", () => {
    const ix = index();
    expect(getFact(ix, "example.percent").label).toBe("L");
    expect(getFact(ix, "example.factor").label).toBe("U");
    expect(getFact(ix, "example.open").label).toBe("?");
  });

  it("an unknown id throws UnknownFactError carrying the id", () => {
    const ix = index();
    let thrown: unknown;
    try {
      getFact(ix, "example.nothing");
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(UnknownFactError);
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as UnknownFactError).id).toBe("example.nothing");
  });

  it("a series prefix is not itself a fact id", () => {
    expect(() => getFact(index(), "example.rate")).toThrow(UnknownFactError);
  });

  it("allFacts returns every fact in file order", () => {
    expect(allFacts(index()).map((f) => f.id)).toEqual(rawFacts().map((f) => f.id));
  });

  it("allFacts of an empty document is empty", () => {
    expect(allFacts(valueOf(parseFacts(docOf([]), FILE)))).toEqual([]);
  });
});

describe("AC11: factOn returns the fact whose period covers the date", () => {
  const cases: [string, string][] = [
    ["2030-01-01", "example.rate.p1"], // first day of p1
    ["2030-03-15", "example.rate.p1"],
    ["2030-06-30", "example.rate.p1"], // last day of p1
    ["2030-07-01", "example.rate.p2"], // first day of p2
    ["2099-12-31", "example.rate.p2"], // open-ended applies_to covers every later date
  ];
  for (const [date, id] of cases) {
    it(`SPEC example: factOn(ix, "example.rate", "${date}") → ${id}`, () => {
      const ix = index();
      const result = factOn(ix, "example.rate", date);
      expect(result).toEqual({ ok: true, value: getFact(ix, id) });
    });
  }

  it('SPEC example: factOn(ix, "example.rate", "2029-12-31") → no-period (before all periods)', () => {
    expect(factOn(index(), "example.rate", "2029-12-31")).toEqual({
      ok: false,
      error: { kind: "no-period", prefix: "example.rate", date: "2029-12-31" },
    });
  });

  it("a date in a gap between two periods → no-period", () => {
    const ix = valueOf(
      parseFacts(
        docOf([
          fact("example.gap.p1", {
            unit: "percent",
            value: "1",
            applies_from: "2030-01-01",
            applies_to: "2030-03-31",
          }),
          fact("example.gap.p2", {
            unit: "percent",
            value: "2",
            applies_from: "2030-06-01",
            applies_to: "2030-12-31",
          }),
        ]),
        FILE,
      ),
    );
    for (const date of ["2030-04-01", "2030-05-31"]) {
      expect(factOn(ix, "example.gap", date)).toEqual({
        ok: false,
        error: { kind: "no-period", prefix: "example.gap", date },
      });
    }
    expect(factOn(ix, "example.gap", "2030-03-31").ok).toBe(true);
    expect(factOn(ix, "example.gap", "2030-06-01").ok).toBe(true);
  });

  it("a date after a closed last period → no-period", () => {
    const ix = valueOf(
      parseFacts(
        docOf([
          fact("example.closed.p1", {
            unit: "percent",
            value: "1",
            applies_from: "2030-01-01",
            applies_to: "2030-12-31",
          }),
        ]),
        FILE,
      ),
    );
    expect(factOn(ix, "example.closed", "2031-01-01")).toEqual({
      ok: false,
      error: { kind: "no-period", prefix: "example.closed", date: "2031-01-01" },
    });
  });

  it('SPEC example: factOn(ix, "example.nothing", "2030-01-01") throws UnknownFactError', () => {
    expect(() => factOn(index(), "example.nothing", "2030-01-01")).toThrow(UnknownFactError);
  });

  it("a prefix with only undated facts below it is not a series and throws UnknownFactError", () => {
    // "example" has undated children (example.wait, example.fee, …) and no dated ones.
    expect(() => factOn(index(), "example", "2030-01-01")).toThrow(UnknownFactError);
  });

  it("a full fact id used as a prefix throws UnknownFactError (series members are prefix.<segment>)", () => {
    expect(() => factOn(index(), "example.rate.p1", "2030-01-01")).toThrow(UnknownFactError);
  });

  it("undated facts sharing the prefix are ignored (example.rate.note never answers)", () => {
    const ix = index();
    for (const date of ["2029-12-31", "2030-01-01", "2030-07-01"]) {
      const result = factOn(ix, "example.rate", date);
      if (result.ok) expect(result.value.id).not.toBe("example.rate.note");
    }
  });

  it("an id that only starts with the prefix text is not part of the series", () => {
    const ix = valueOf(
      parseFacts(
        docOf([
          fact("example.rate.p1", {
            unit: "percent",
            value: "1",
            applies_from: "2030-01-01",
            applies_to: "2030-12-31",
          }),
          fact("example.rate_other.p1", {
            unit: "percent",
            value: "9",
            applies_from: "2031-01-01",
            applies_to: null,
          }),
        ]),
        FILE,
      ),
    );
    expect(factOn(ix, "example.rate", "2031-06-01").ok).toBe(false);
  });
});

// ---- Typed accessors ----

type Accessor = (f: Fact) => FactsResult<unknown, FactValueError>;
const accessors: { name: string; fn: Accessor; units: FactUnit[] }[] = [
  { name: "asRate", fn: asRate, units: ["percent", "percent_per_year"] },
  { name: "asDecimal", fn: asDecimal, units: ["factor", "months"] },
  { name: "asInteger", fn: asInteger, units: ["days", "minutes", "fetches_per_day"] },
  { name: "asMoney", fn: asMoney, units: ["NOK"] },
  { name: "asBoolean", fn: asBoolean, units: ["boolean"] },
  { name: "asDate", fn: asDate, units: ["date"] },
  { name: "asText", fn: asText, units: ["text", "account_number"] },
];

describe("AC12: each typed accessor returns the parsed value for each of its units", () => {
  const ix = index();
  const cases: [string, Accessor, string, unknown][] = [
    ["asRate", asRate, "example.rate.p1", ok(parsePercent("4.0"))], // SPEC example, percent_per_year
    ["asRate", asRate, "example.percent", ok(parsePercent("4.5"))], // percent; "4.5" equals parsePercent("4.5")
    ["asDecimal", asDecimal, "example.months", ok(parseRate("10.5"))], // SPEC example: equals parseRate("10.5")
    ["asDecimal", asDecimal, "example.factor", ok(parseRate("1.25"))],
    ["asInteger", asInteger, "example.wait", 30], // SPEC example
    ["asInteger", asInteger, "example.minutes", 15],
    ["asInteger", asInteger, "example.fetches", 4],
    ["asMoney", asMoney, "example.fee", 4950], // SPEC example: "49.50" → 4950 øre
    ["asBoolean", asBoolean, "example.flag", false], // SPEC example
    ["asBoolean", asBoolean, "example.flag_on", true],
    ["asDate", asDate, "example.day", "2030-05-17"],
    ["asText", asText, "example.rate.note", "how the rate is set"],
    ["asText", asText, "example.account", "SYNTHETIC-ACCOUNT"],
  ];
  for (const [name, fn, id, expected] of cases) {
    const shown = typeof expected === "object" ? "core-parsed Rate" : JSON.stringify(expected);
    it(`${name}(${id}) → ${shown}`, () => {
      expect(fn(getFact(ix, id))).toEqual({ ok: true, value: expected });
    });
  }

  it("asMoney equals core parseMoney of the stored string", () => {
    expect(asMoney(getFact(ix, "example.fee"))).toEqual({
      ok: true,
      value: ok(parseMoney("49.50")),
    });
  });

  it("asInteger returns a JavaScript integer, not a string", () => {
    const r = asInteger(getFact(ix, "example.wait"));
    expect(r.ok && Number.isSafeInteger(r.value)).toBe(true);
  });

  it("every unit in the closed list is covered by exactly one accessor", () => {
    const all = accessors.flatMap((a) => a.units).sort();
    expect(all).toEqual(
      [
        "text",
        "account_number",
        "percent",
        "percent_per_year",
        "factor",
        "months",
        "days",
        "minutes",
        "fetches_per_day",
        "NOK",
        "boolean",
        "date",
      ].sort(),
    );
  });
});

describe("AC12: unknown-value for an unknown fact, whatever the unit", () => {
  for (const { name, fn } of accessors) {
    for (const id of ["example.open", "example.open_rate"]) {
      it(`${name}(${id}) → unknown-value`, () => {
        expect(fn(getFact(index(), id))).toEqual({
          ok: false,
          error: { kind: "unknown-value", id },
        });
      });
    }
  }

  it('SPEC example: asText of {unit text, value "unknown", label ?} → unknown-value', () => {
    expect(asText(getFact(index(), "example.open"))).toEqual({
      ok: false,
      error: { kind: "unknown-value", id: "example.open" },
    });
  });
});

describe("AC12: unit-mismatch (with expected) for any other unit", () => {
  const known = () => allFacts(index()).filter((f) => f.status !== "unknown");
  for (const { name, fn, units } of accessors) {
    it(`${name} on every known fact of another unit → unit-mismatch with expected ${JSON.stringify(units)}`, () => {
      const others = known().filter((f) => !units.includes(f.unit));
      expect(others.length).toBeGreaterThan(0);
      for (const f of others) {
        const result = fn(f);
        expect(result.ok, `${name}(${f.id})`).toBe(false);
        if (result.ok) continue;
        expect(result.error.kind).toBe("unit-mismatch");
        if (result.error.kind !== "unit-mismatch") continue;
        expect(result.error.id).toBe(f.id);
        expect(result.error.unit).toBe(f.unit);
        expect([...result.error.expected].sort()).toEqual([...units].sort());
      }
    });
  }

  it('SPEC example: asRate(example.rate.note) → unit-mismatch, expected ["percent", "percent_per_year"]', () => {
    const result = asRate(getFact(index(), "example.rate.note"));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({
      kind: "unit-mismatch",
      id: "example.rate.note",
      unit: "text",
    });
    if (result.error.kind === "unit-mismatch") {
      expect([...result.error.expected].sort()).toEqual(["percent", "percent_per_year"]);
    }
  });
});

describe("AC19 (facts): returned facts are deeply frozen", () => {
  it("getFact returns a deeply frozen record", () => {
    const f = getFact(index(), "example.rate.p1");
    for (const node of reachable(f)) expect(Object.isFrozen(node)).toBe(true);
    expect(() => {
      (f as { value: string }).value = "9.9";
    }).toThrow(TypeError);
    expect(() => {
      (f.source as { title: string }).title = "changed";
    }).toThrow(TypeError);
  });

  it("allFacts returns a frozen list of frozen records", () => {
    const list = allFacts(index());
    expect(Object.isFrozen(list)).toBe(true);
    for (const node of reachable(list)) expect(Object.isFrozen(node)).toBe(true);
  });

  it("parseFacts does not change the caller's input", () => {
    const doc = factsDoc();
    const before = JSON.stringify(doc);
    parseFacts(doc, FILE);
    expect(JSON.stringify(doc)).toBe(before);
  });
});
