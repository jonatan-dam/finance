// T003 withholding: src/tax imports only src/core/index.ts, src/config/index.ts and
// src/facts/index.ts, does no I/O, and has no rate, limit or tax literal (src/tax/SPEC.md §
// Acceptance criteria › Withholding (T003) › Exports and boundaries, criterion 2; § Invariants).
// Checked statically over the module's source, and at run time by recording every node:fs call.
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";

const fsCalls = vi.hoisted(() => [] as string[]);

// Every function of node:fs is wrapped to record its name, then calls the real one.
vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const wrapped: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(real)) {
    wrapped[name] =
      typeof value === "function" && /^[a-z]/.test(name)
        ? (...args: unknown[]) => {
            fsCalls.push(name);
            return (value as (...a: unknown[]) => unknown)(...args);
          }
        : value;
  }
  return { ...wrapped, default: wrapped };
});

// Loaded after the mock, so the helpers' own file reads are recorded too; the test clears the
// record after its setup and checks only the calls into src/tax.
const tax = await import("./index.js");
const h = await import("../../tests/helpers/tax.js");

beforeEach(() => {
  fsCalls.length = 0;
});

/** Allowed import specifiers in src/tax: its own files and the three public indexes. */
function isAllowedTaxSpecifier(spec: string): boolean {
  return (
    /^\.\/[^/]+$/.test(spec) ||
    /^\.\/[a-z0-9-]+\/[^/]+$/.test(spec) ||
    /^\.\.\/(core|config|facts)\/index(\.js|\.ts)?$/.test(spec)
  );
}

describe("Boundaries (static): src/tax imports only core, config and facts through their indexes", () => {
  const sources = moduleSources("tax");

  it("the module has source files to check", () => {
    expect(sources.map((s) => s.file)).toContain("src/tax/index.ts");
  });

  for (const { file, text } of sources) {
    it(`${file}: every import is the module's own file or ../core, ../config, ../facts index`, () => {
      for (const spec of importSpecifiers(text))
        expect(isAllowedTaxSpecifier(spec), `import "${spec}"`).toBe(true);
    });

    it(`${file}: no computed import or require`, () => {
      expect(hasComputedImport(text)).toBe(false);
    });

    it(`${file}: no I/O: no node: built-in, no process, no fetch, no timers or clock`, () => {
      const code = stripComments(text);
      for (const spec of importSpecifiers(text)) expect(spec).not.toMatch(/^node:|^fs$|^path$/);
      expect(code).not.toMatch(/\bprocess\./);
      expect(code).not.toMatch(/\bfetch\s*\(/);
      expect(code).not.toMatch(/\bDate\.now\b|\bnew Date\b|\bMath\.random\b/);
      expect(code).not.toMatch(/\bconsole\./);
    });
  }
});

describe("Boundaries (run time): src/tax touches no file", () => {
  it("parse, rules, card, period, month and year withholding make no node:fs call", () => {
    const data = h.repoData();
    const text = h.exampleText();
    fsCalls.length = 0;
    const tables = h.ok(tax.parseWithholdingTables(text, h.YEAR));
    const rules = h.ok(tax.withholdingRules(data, h.YEAR, tables));
    const card = h.tableCard("1234");
    tax.periodWithholding(rules, card, "month", h.m(20_000));
    tax.monthWithholding(rules, card, { month: 12, wages: h.m(20_000), holidayPay: h.m(0) });
    tax.yearWithholding(rules, card, { monthlyWages: h.m(20_000), holidayPay: h.m(30_000) });
    expect(fsCalls).toEqual([]);
  });
});

describe("Boundaries: no rate, limit or tax value appears as a literal in src/tax code", () => {
  /** Numeric values held in data/ (facts with a numeric unit, tax-year leaves) and the table limits. */
  function forbiddenValues(): Set<string> {
    const values = new Set<string>();
    const add = (v: unknown) => {
      if (typeof v === "number") values.add(String(v));
      if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v)) values.add(String(Number(v)));
    };
    const doc = JSON.parse(readFileSync(repoPath("data/facts.json"), "utf8")) as {
      facts: { id: string; unit: string; value: string }[];
    };
    for (const f of doc.facts) {
      if (!["text", "account_number", "date"].includes(f.unit)) add(f.value);
      // The income bands (steps and highest lines) are limits stated in text.
      if (f.id.startsWith("tax.withholding.income_bands."))
        for (const n of f.value.match(/\d+/g) ?? []) if (Number(n) > 100) add(n);
    }
    const walk = (node: unknown): void => {
      if (node === null || typeof node !== "object") return;
      if ("value" in node && "unit" in node) add((node as { value: unknown }).value);
      for (const v of Object.values(node)) walk(v);
    };
    for (const name of readdirSync(repoPath("data/tax")))
      if (name.endsWith(".json"))
        walk(JSON.parse(readFileSync(repoPath(`data/tax/${name}`), "utf8")));
    return values;
  }

  // Structural numbers that are not rates, limits or tax values: small counts and indices, the
  // øre-per-krone scale, the month bounds and the text-format layout (fact
  // tax.withholding.text_table_format: 18 digits per line).
  const STRUCTURAL = new Set([
    "0",
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
    "10",
    "11",
    "12",
    "18",
    "100",
  ]);

  it("no numeric literal in the code equals a numeric value from data/ or a table limit", () => {
    const forbidden = [...forbiddenValues()].filter((v) => !STRUCTURAL.has(v));
    expect(forbidden.length).toBeGreaterThan(0);
    for (const { file, text } of moduleSources("tax")) {
      const code = stripComments(text);
      const literals = [...code.matchAll(/(?<![\w.])(\d[\d_]*(?:\.\d+)?)(?![\w.])/g)].map((m) =>
        String(Number((m[1] ?? "").replace(/_/g, ""))),
      );
      const strings = [...code.matchAll(/["'`](-?\d+(?:\.\d+)?)["'`]/g)].map((m) =>
        String(Number(m[1])),
      );
      for (const lit of [...literals, ...strings])
        expect(forbidden, `${file}: literal ${lit}`).not.toContain(lit);
    }
  });

  it("no income year appears as a literal in the code (the year is always an argument)", () => {
    for (const { file, text } of moduleSources("tax")) {
      expect(stripComments(text), file).not.toMatch(/(?<![\w.])20[0-9]{2}(?![\w.])/);
    }
  });
});
