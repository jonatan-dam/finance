// T002 facts: tax-year files (src/facts/SPEC.md § Tax-year files; Acceptance criteria AC13–AC16 and AC19
// of Facts (T002); synthetic tax leaves).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { kroner, parseMoney, parsePercent } from "../core/index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectIssueWithin,
  fixtureDataDir,
  issuesOf,
  taxDoc,
  valueOf,
} from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  getAt,
  type Json,
  type JsonObject,
  pathOf,
  reachable,
  repoPath,
  setAt,
  tempDir,
  writeFile,
} from "../../tests/helpers/json.js";
import type { TaxValue, TaxYear } from "./index.js";
import { known, loadData, loadTaxYear, parseTaxYear, taxYear } from "./index.js";

const parse2030 = (doc: JsonObject = taxDoc(2030)) => parseTaxYear(doc, "/synthetic/tax/2030.json");
const parse2031 = (doc: JsonObject = taxDoc(2031)) => parseTaxYear(doc, "/synthetic/tax/2031.json");

function ok<T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!r.ok) throw new Error(`test bug: core parse failed: ${JSON.stringify(r.error)}`);
  return r.value;
}

/** Every leaf ({ value, unit, label }) of a raw tax-year document with its path, outside sources/pending_changes. */
function rawLeaves(
  node: Json,
  prefix: (string | number)[] = [],
): { path: string; leaf: JsonObject }[] {
  if (node === null || typeof node !== "object") return [];
  if (!Array.isArray(node) && "value" in node && "unit" in node && "label" in node) {
    return [{ path: pathOf(prefix), leaf: node }];
  }
  const entries: [string | number, Json][] = Array.isArray(node)
    ? node.map((v, i) => [i, v])
    : Object.entries(node);
  return entries
    .filter(([k]) => prefix.length > 0 || (k !== "sources" && k !== "pending_changes"))
    .flatMap(([k, v]) => rawLeaves(v, [...prefix, k]));
}

/** The parsed leaf at `path` of a TaxYear. */
function parsedLeaf(year: TaxYear, path: string): TaxValue<unknown> {
  return getAt(year as unknown as Json, path) as unknown as TaxValue<unknown>;
}

describe("AC13: the repository's own tax files", () => {
  it("2026 gives personal_allowance as known Money equal to kroner(<file value>)", () => {
    const path = repoPath("data/tax/2026.json");
    const raw = JSON.parse(readFileSync(path, "utf8")) as JsonObject;
    const fileValue = getAt(raw, "personal_allowance.value") as number;
    const year = valueOf(loadTaxYear(path));
    expect(year.personal_allowance).toMatchObject({
      known: true,
      value: kroner(fileValue),
      path: "personal_allowance",
    });
    expect(year.personal_allowance.label).toBe(getAt(raw, "personal_allowance.label"));
  });

  it('2027 "unknown" leaves are { known: false } and known() on them returns unknown-value with the path', () => {
    const path = repoPath("data/tax/2027.json");
    const raw = JSON.parse(readFileSync(path, "utf8")) as Json;
    const unknowns = rawLeaves(raw).filter((l) => l.leaf.value === "unknown");
    expect(unknowns.length).toBeGreaterThan(0);
    const year = valueOf(loadTaxYear(path));
    for (const { path: leafPath } of unknowns) {
      const leaf = parsedLeaf(year, leafPath);
      expect(leaf, leafPath).toMatchObject({ known: false, label: "?", path: leafPath });
      expect(known(leaf)).toEqual({ ok: false, error: { kind: "unknown-value", path: leafPath } });
    }
  });
});

describe("tax leaves convert by unit (synthetic tax leaves)", () => {
  const year = () => valueOf(parse2030());

  it('SPEC example: {"value": 100000, "unit": "NOK", "label": "V"} → known, 10000000 øre', () => {
    expect(year().personal_allowance).toMatchObject({ known: true, value: 10000000, label: "V" });
    expect(known(year().personal_allowance)).toEqual({ ok: true, value: kroner(100000) });
  });

  it('SPEC example: {"value": "unknown", "unit": "percent", "label": "?"} → known: false', () => {
    const y = valueOf(parse2031());
    expect(y.standard_deduction_wages.rate).toMatchObject({ known: false, label: "?" });
  });

  it("percent leaves equal core parsePercent of the string", () => {
    const y = year();
    expect(known(y.ordinary_income.rate)).toEqual({ ok: true, value: ok(parsePercent("20")) });
    expect(known(y.ordinary_income.rate_finnmark_nord_troms)).toEqual({
      ok: true,
      value: ok(parsePercent("15.5")),
    });
    expect(known(y.bracket_tax[2]?.rate as TaxValue<unknown>)).toEqual({
      ok: true,
      value: ok(parsePercent("13.5")),
    });
  });

  it("NOK_per_km is a decimal string converted with parseMoney", () => {
    expect(known(year().commuting.rate_per_km)).toEqual({
      ok: true,
      value: ok(parseMoney("1.50")),
    });
  });

  it("text leaves are strings", () => {
    const y = year();
    expect(known(y.wealth_tax_primary_home?.debt_deductible as TaxValue<string>)).toEqual({
      ok: true,
      value: "fully",
    });
    expect(known(y.bracket_tax_finnmark_note as TaxValue<string>)).toEqual({
      ok: true,
      value: "A synthetic note",
    });
  });

  it("every leaf carries its path, its label and its note when given", () => {
    const y = year();
    for (const { path, leaf } of rawLeaves(taxDoc(2030))) {
      const parsed = parsedLeaf(y, path);
      expect(parsed.path, path).toBe(path);
      expect(parsed.label, path).toBe(leaf.label);
      if ("note" in leaf) expect(parsed.note, path).toBe(leaf.note);
    }
    expect(y.union_fees_max).toMatchObject({ known: true, label: "L", note: "Synthetic note" });
    expect(y.bracket_tax[1]?.threshold.path).toBe("bracket_tax[1].threshold");
  });

  it("top-level fields are carried: year, status, label, checked_on, next_check, trigger, sources", () => {
    const y = valueOf(parse2031());
    expect(y).toMatchObject({
      year: 2031,
      status: "proposal",
      label: "V",
      checked_on: "2030-01-01",
      next_check: "2030-01-15",
    });
    expect(y.trigger).toBe("Synthetic trigger");
    expect(y.sources).toEqual(getAt(taxDoc(2031), "sources"));
  });

  it("optional keys may be absent (the 2031 fixture has no wealth_tax_primary_home or finnmark note)", () => {
    const y = valueOf(parse2031());
    expect(y.wealth_tax_primary_home).toBeUndefined();
    expect(y.bracket_tax_finnmark_note).toBeUndefined();
  });

  it("known() returns the value of a known leaf", () => {
    expect(known(year().ips_max)).toEqual({ ok: true, value: kroner(20000) });
  });
});

describe("AC14: tax-file rejections", () => {
  const reject = (edit: (d: JsonObject) => void, within: string, base: 2030 | 2031 = 2030) => {
    const doc = taxDoc(base);
    edit(doc);
    expectIssueWithin(base === 2030 ? parse2030(doc) : parse2031(doc), "invalid-schema", within);
  };

  it("a wrong unit for a key is rejected (NOK amount given unit percent)", () => {
    reject((d) => setAt(d, "personal_allowance.unit", "percent"), "personal_allowance");
  });

  it("a wrong unit for a key is rejected (rate given unit NOK)", () => {
    reject(
      (d) => setAt(d, "ordinary_income.rate", { value: 20, unit: "NOK", label: "V" }),
      "ordinary_income.rate",
    );
  });

  it("a wrong unit for a key is rejected (commuting.rate_per_km given unit NOK)", () => {
    reject(
      (d) => setAt(d, "commuting.rate_per_km", { value: 2, unit: "NOK", label: "V" }),
      "commuting.rate_per_km",
    );
  });

  it("a wrong unit for a key is rejected (text note given unit NOK)", () => {
    reject((d) => setAt(d, "bracket_tax_finnmark_note.unit", "NOK"), "bracket_tax_finnmark_note");
  });

  it("an unknown unit is rejected", () => {
    reject((d) => setAt(d, "ips_max.unit", "EUR"), "ips_max");
  });

  it("a NOK value given as a string is rejected", () => {
    reject((d) => setAt(d, "personal_allowance.value", "100000"), "personal_allowance");
  });

  it("a NOK value given as a fraction is rejected", () => {
    reject((d) => setAt(d, "personal_allowance.value", 100000.5), "personal_allowance");
  });

  it("a NOK value that is not a safe amount is rejected", () => {
    reject(
      (d) => setAt(d, "personal_allowance.value", Number.MAX_SAFE_INTEGER),
      "personal_allowance",
    );
  });

  it("a percent given as a number is rejected", () => {
    reject((d) => setAt(d, "ordinary_income.rate.value", 20), "ordinary_income.rate");
  });

  it("a percent string that does not parse is rejected", () => {
    reject((d) => setAt(d, "ordinary_income.rate.value", "20,5"), "ordinary_income.rate");
  });

  it("a NOK_per_km value that does not parse is rejected", () => {
    reject((d) => setAt(d, "commuting.rate_per_km.value", "1.555"), "commuting.rate_per_km");
  });

  for (const label of ["V", "L", "U"]) {
    it(`"unknown" with label ${label} is rejected`, () => {
      reject(
        (d) => setAt(d, "union_fees_max", { value: "unknown", unit: "NOK", label }),
        "union_fees_max",
      );
    });
  }

  it('label "?" with a known value is rejected', () => {
    reject((d) => setAt(d, "union_fees_max.label", "?"), "union_fees_max");
  });

  it("equal bracket thresholds are rejected (strictly increasing)", () => {
    reject((d) => setAt(d, "bracket_tax[1].threshold.value", 200000), "bracket_tax");
  });

  it("decreasing bracket thresholds are rejected", () => {
    reject((d) => setAt(d, "bracket_tax[2].threshold.value", 250000), "bracket_tax");
  });

  it("known thresholds are compared across an unknown one (2031: 200000, unknown, 700000 is accepted)", () => {
    expect(parse2031().ok).toBe(true);
    reject((d) => setAt(d, "bracket_tax[2].threshold.value", 150000), "bracket_tax", 2031);
  });

  it("an empty bracket_tax is rejected", () => {
    reject((d) => setAt(d, "bracket_tax", []), "bracket_tax");
  });

  it("proposal without next_check is rejected", () => {
    reject((d) => setAt(d, "next_check", null), "", 2031);
  });

  it("adopted with next_check null is accepted", () => {
    expect(parse2030().ok).toBe(true);
  });

  it("status other than adopted or proposal is rejected", () => {
    reject((d) => setAt(d, "status", "draft"), "status");
  });

  it("an unknown top-level key is rejected", () => {
    reject((d) => setAt(d, "extra", "synthetic"), "extra");
  });

  it("an unknown key in a leaf is rejected (leaves are strict)", () => {
    reject((d) => setAt(d, "ips_max.source", "synthetic"), "ips_max");
  });

  it("an unknown key in a group is rejected", () => {
    reject((d) => setAt(d, "commuting.extra", { value: 1, unit: "NOK", label: "V" }), "commuting");
  });

  for (const key of [
    "personal_allowance",
    "ordinary_income",
    "bracket_tax",
    "commuting",
    "ips_max",
    "sources",
    "checked_on",
    "year",
  ]) {
    it(`a missing required key ${key} is rejected`, () => {
      reject((d) => deleteAt(d, key), "");
    });
  }

  it("a missing required leaf inside a group is rejected", () => {
    reject((d) => deleteAt(d, "commuting.max"), "commuting");
  });

  it("an invalid checked_on date is rejected", () => {
    reject((d) => setAt(d, "checked_on", "2030-02-30"), "checked_on");
  });

  it("several broken leaves are all reported, each with its path", () => {
    const doc = taxDoc(2030);
    setAt(doc, "personal_allowance.value", "100000");
    setAt(doc, "ordinary_income.rate.value", 20);
    setAt(doc, "union_fees_max.label", "?");
    const issues = issuesOf(parse2030(doc));
    for (const p of ["personal_allowance", "ordinary_income.rate", "union_fees_max"]) {
      expect(
        issues.some((i) => i.path.startsWith(p)),
        p,
      ).toBe(true);
    }
  });

  it("two problems in one leaf are both reported (wrong unit and label ? with a known value)", () => {
    const doc = taxDoc(2030);
    setAt(doc, "ips_max", { value: 20000, unit: "percent", label: "?" });
    const issues = issuesOf(parse2030(doc)).filter((i) => i.path.startsWith("ips_max"));
    expect(issues.length).toBeGreaterThanOrEqual(2);
  });

  it("a file name not matching year is rejected by loadTaxYear", () => {
    const path = writeFile(tempDir(), "2032.json", taxDoc(2030));
    expect(issuesOf(loadTaxYear(path)).every((i) => i.file === path)).toBe(true);
  });

  it("a file named <year>.json matching year is accepted by loadTaxYear", () => {
    const path = writeFile(tempDir(), "2030.json", taxDoc(2030));
    expect(loadTaxYear(path).ok).toBe(true);
  });

  it("loadData rejects a tax file whose name does not match its year", () => {
    const dir = tempDir();
    writeFile(dir, "facts.json", { _synthetic: true, facts: [] });
    writeFile(dir, "tax/2033.json", taxDoc(2030));
    expect(loadData(dir).ok).toBe(false);
  });

  it("_comment and _synthetic are accepted at the top level only", () => {
    expect(parse2030().ok).toBe(true);
    reject((d) => setAt(d, "ips_max._comment", "synthetic"), "ips_max");
  });
});

describe("AC15: pending_changes is returned as data and does not change any leaf value", () => {
  it("pending_changes equals the file's pending_changes", () => {
    const y = valueOf(parse2031());
    expect(y.pending_changes).toEqual(getAt(taxDoc(2031), "pending_changes"));
  });

  it("every leaf is the same with or without pending_changes", () => {
    const without = taxDoc(2031);
    deleteAt(without, "pending_changes");
    const a = valueOf(parse2031());
    const b = valueOf(parse2031(without));
    expect({ ...a, pending_changes: undefined }).toEqual(b);
    expect(a.personal_allowance).toMatchObject({ known: true, value: kroner(100000) });
    expect(known(a.national_insurance_wages.rate)).toEqual({
      ok: true,
      value: ok(parsePercent("8.0")),
    });
  });

  it("a year without pending_changes has none", () => {
    expect(valueOf(parse2030()).pending_changes).toBeUndefined();
  });
});

describe("AC16: taxYear(data, y)", () => {
  it("returns the year when loaded", () => {
    const data = valueOf(loadData(fixtureDataDir()));
    const result = taxYear(data, 2030);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(data.taxYears.get(2030));
      expect(result.value.year).toBe(2030);
    }
  });

  it("returns missing-year otherwise", () => {
    const data = valueOf(loadData(fixtureDataDir()));
    expect(taxYear(data, 2099)).toEqual({ ok: false, error: { kind: "missing-year", year: 2099 } });
  });
});

describe("AC19 (facts): returned tax years are deeply frozen", () => {
  it("parseTaxYear returns a deeply frozen TaxYear", () => {
    const y = valueOf(parse2031());
    for (const node of reachable(y)) expect(Object.isFrozen(node)).toBe(true);
    expect(() => {
      (y.personal_allowance as { label: string }).label = "?";
    }).toThrow(TypeError);
    expect(() => {
      (y.bracket_tax as unknown[]).push({});
    }).toThrow(TypeError);
  });

  it("tax years from loadData are deeply frozen", () => {
    const data = valueOf(loadData(fixtureDataDir()));
    for (const y of data.taxYears.values()) {
      for (const node of reachable(y)) expect(Object.isFrozen(node)).toBe(true);
    }
  });
});
