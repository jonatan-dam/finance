// T003 withholding: parsing the text-format wage tables with synthetic text fixtures
// (src/tax/SPEC.md § Acceptance criteria › Withholding (T003) › Parsing; § Rules › Parsing;
// synthetic examples 22 and 23).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  err,
  exampleLines,
  exampleText,
  line,
  m,
  ok,
  PERIODS,
  repoData,
  tableCard,
  YEAR,
} from "../../tests/helpers/tax.js";
import {
  type MonthWithholding,
  type PayPeriod,
  parseWithholdingTables,
  periodWithholding,
  type TableParseError,
  type Withholding,
  type WithholdingError,
  withholdingRules,
} from "./index.js";

type Lookup =
  { ok: true; value: Withholding | MonthWithholding } | { ok: false; error: WithholdingError };

/** Gross values (øre) probing the example table: every basis, ±1 øre around it, 0, and above the top. */
const PROBES = [
  0, 1, 99, 100, 1_999, 2_000, 2_001, 3_999, 4_000, 4_001, 5_000, 9_999, 10_000, 10_001,
].concat([14_999, 15_000, 19_999, 20_000, 20_001, 29_999, 30_000, 30_001, 1_000_000]);

/** Every lookup in tables 1234, 5678 and 4321, every period, every probe, from text parsed for 2026. */
function lookups(text: string, options?: { readonly tables?: readonly string[] }): Lookup[] {
  const tables = ok(parseWithholdingTables(text, YEAR, options));
  const rules = ok(withholdingRules(repoData(), YEAR, tables));
  const out: Lookup[] = [];
  for (const table of ["1234", "5678", "4321"])
    for (const period of PERIODS)
      for (const gross of PROBES)
        out.push(periodWithholding(rules, tableCard(table), period, m(gross)));
  return out;
}

/** The parse error of `text` (for 2026). */
function parseError(
  text: string,
  options?: { readonly tables?: readonly string[] },
): TableParseError {
  return err(parseWithholdingTables(text, YEAR, options));
}

/** The example lines with line `n` (1-based) replaced. */
function withLine(n: number, replacement: string): string[] {
  const lines = exampleLines();
  lines[n - 1] = replacement;
  return lines;
}

const LF = (lines: readonly string[]) => `${lines.join("\n")}\n`;

describe("Parsing: LF and CRLF, with and without a final newline, give identical lookups", () => {
  const lines = exampleLines();
  const variants: [string, string][] = [
    ["LF with final newline", `${lines.join("\n")}\n`],
    ["LF without final newline", lines.join("\n")],
    ["CRLF with final newline", `${lines.join("\r\n")}\r\n`],
    ["CRLF without final newline", lines.join("\r\n")],
  ];

  for (const [name, text] of variants) {
    it(`${name} parses with ok: true for year 2026`, () => {
      const parsed = parseWithholdingTables(text, YEAR);
      expect(parsed.ok).toBe(true);
      expect(ok(parsed).year).toBe(YEAR);
    });
  }

  it("all four variants give identical lookups for every table, period and probe", () => {
    const reference = lookups(variants[0]?.[1] ?? "");
    for (const [name, text] of variants.slice(1)) expect(lookups(text), name).toEqual(reference);
  });

  it("the parsed example table looks up SPEC example 1 (200 NOK → 15 NOK)", () => {
    const rules = ok(
      withholdingRules(repoData(), YEAR, ok(parseWithholdingTables(exampleText(), YEAR))),
    );
    const r = ok(periodWithholding(rules, tableCard("1234"), "month", m(20_000)));
    expect(r.amount).toBe(1_500);
    expect(r.basis.lineBasis).toBe(20_000);
  });
});

describe("Parsing: line order does not matter", () => {
  it("any shuffle of the lines gives identical lookups for every line", () => {
    const reference = lookups(exampleText());
    const lines = exampleLines();
    fc.assert(
      fc.property(
        fc.shuffledSubarray(lines, { minLength: lines.length, maxLength: lines.length }),
        (shuffled) => {
          expect(lookups(LF(shuffled))).toEqual(reference);
        },
      ),
      { numRuns: 50 },
    );
  });

  it("the reversed text gives identical lookups", () => {
    expect(lookups(LF(exampleLines().reverse()))).toEqual(lookups(exampleText()));
  });
});

describe("Parsing: a line that is not exactly 18 ASCII digits gives bad-line with its 1-based number", () => {
  const cases: [string, string][] = [
    ["17 digits", "12341000010000000"],
    ["19 digits", "1234100001000000000"],
    ["a letter", "12341000010000000A"],
    ["an empty line in the middle", ""],
    ["a space inside", "1234 1000010000000"],
    ["a leading space", " 123410000100000000"],
    ["a trailing space", "123410000100000000 "],
    ["a tab", "123410000100000000\t"],
    ["a sign", "+23410000100000000"],
    ["full-width digits", "１２３４１００００１００００００００"],
    ["two trailing carriage returns", "123410000300000040\r\r"],
  ];

  for (const [what, bad] of cases) {
    it(`${what} on line 3 → { kind: "bad-line", line: 3 }`, () => {
      expect(parseError(LF(withLine(3, bad)))).toEqual({ kind: "bad-line", line: 3 });
    });
  }

  it("a bad first line and a bad last line are numbered 1 and 7", () => {
    expect(parseError(LF(withLine(1, "1234")))).toEqual({ kind: "bad-line", line: 1 });
    expect(parseError(LF(withLine(7, "1234")))).toEqual({ kind: "bad-line", line: 7 });
  });

  it('SPEC example 22: parseWithholdingTables("1234100001000000\\n", 2026) (16 digits) → bad-line 1', () => {
    expect(parseError("1234100001000000\n")).toEqual({ kind: "bad-line", line: 1 });
  });

  it("two empty lines at the end: only one is ignored, the other is an empty line → bad-line", () => {
    const lines = exampleLines();
    expect(parseError(`${lines.join("\n")}\n\n`)).toEqual({
      kind: "bad-line",
      line: lines.length + 1,
    });
  });

  it("an empty line in the middle of a CRLF text → bad-line", () => {
    expect(parseError(withLine(4, "").join("\r\n"))).toEqual({ kind: "bad-line", line: 4 });
  });

  it("the first error in file order is returned", () => {
    const lines = exampleLines();
    lines[1] = "1234";
    lines[4] = "x";
    expect(parseError(LF(lines))).toEqual({ kind: "bad-line", line: 2 });
  });
});

describe("Parsing: unknown period code and unknown table type name the line and the code", () => {
  for (const code of ["0", "8", "9"]) {
    it(`period code ${code} on line 3 → unknown-period-code`, () => {
      const bad = `1234${code}0000300000040`;
      expect(parseError(LF(withLine(3, bad)))).toEqual({
        kind: "unknown-period-code",
        line: 3,
        code,
      });
    });
  }

  it('SPEC example 23: a line with period code 8 on line 3 → { kind: "unknown-period-code", line: 3, code: "8" }', () => {
    expect(parseError(LF(withLine(3, "123480000300000040")))).toEqual({
      kind: "unknown-period-code",
      line: 3,
      code: "8",
    });
  });

  for (const code of ["1", "2", "5", "9"]) {
    it(`table type ${code} on line 2 → unknown-table-type`, () => {
      const bad = `12341${code}000200000015`;
      expect(parseError(LF(withLine(2, bad)))).toEqual({
        kind: "unknown-table-type",
        line: 2,
        code,
      });
    });
  }

  it("the first error in file order wins over a later bad line", () => {
    const lines = withLine(2, "123490000200000015");
    lines[5] = "short";
    expect(parseError(LF(lines))).toEqual({ kind: "unknown-period-code", line: 2, code: "9" });
  });

  it("every code 1–7 is accepted and maps to the PayPeriod in SPEC order", () => {
    const text = LF(PERIODS.map((p) => line("2468", p, 100, 7)));
    const rules = ok(withholdingRules(repoData(), YEAR, ok(parseWithholdingTables(text, YEAR))));
    for (const p of PERIODS) {
      const r = ok(periodWithholding(rules, tableCard("2468"), p, m(10_000)));
      expect(r.amount, p).toBe(700);
      expect(r.basis.period, p).toBe(p);
    }
  });

  it("period code 2 is 14 days and 3 is week (only those two periods present)", () => {
    const text = LF(["246820000100000011", "246830000100000022"]);
    const rules = ok(withholdingRules(repoData(), YEAR, ok(parseWithholdingTables(text, YEAR))));
    const amount = (p: PayPeriod) =>
      ok(periodWithholding(rules, tableCard("2468"), p, m(10_000))).amount;
    expect(amount("14-days")).toBe(1_100);
    expect(amount("week")).toBe(2_200);
  });
});

describe("Parsing: the same table, period and basis twice gives duplicate-line naming the second", () => {
  it("an exact repeat of line 2 appended as line 8 → duplicate-line 8", () => {
    const lines = exampleLines();
    lines.push(lines[1] ?? "");
    expect(parseError(LF(lines))).toEqual({ kind: "duplicate-line", line: 8 });
  });

  it("the same basis with another amount → duplicate-line on the second", () => {
    const lines = exampleLines();
    lines.splice(3, 0, "123410000200000016");
    expect(parseError(LF(lines))).toEqual({ kind: "duplicate-line", line: 4 });
  });

  it("the same basis in another period or another table is not a duplicate", () => {
    const lines = [...exampleLines(), "123420000200000015", "999910000200000015"];
    expect(parseWithholdingTables(LF(lines), YEAR).ok).toBe(true);
  });
});

describe("Parsing: an amount that falls as the basis rises gives not-monotone naming table and period", () => {
  it("table 1234, month: 300 NOK → 10 NOK below 200 NOK → 15 NOK", () => {
    expect(parseError(LF(withLine(3, "123410000300000010")))).toEqual({
      kind: "not-monotone",
      tableNumber: "1234",
      period: "month",
    });
  });

  it("detected whatever the line order (the falling line first in the file)", () => {
    const lines = withLine(5, "123430000040000000").reverse();
    lines.push("123430000030000001");
    expect(parseError(LF(lines))).toEqual({
      kind: "not-monotone",
      tableNumber: "1234",
      period: "week",
    });
  });

  it("equal amounts on rising bases are monotone", () => {
    const text = LF([
      line("2468", "month", 100, 5),
      line("2468", "month", 200, 5),
      line("2468", "month", 300, 5),
    ]);
    expect(parseWithholdingTables(text, YEAR).ok).toBe(true);
  });

  it("not-monotone is checked after all lines: a later bad line wins", () => {
    const lines = withLine(3, "123410000300000010");
    lines.push("bad");
    expect(parseError(LF(lines))).toEqual({ kind: "bad-line", line: 8 });
  });

  it("the first offending series in table order, then period order, is named", () => {
    const lines = [
      line("5678", "month", 100, 9),
      line("5678", "month", 200, 1),
      line("1234", "week", 20, 9),
      line("1234", "week", 40, 1),
      line("1234", "month", 100, 9),
      line("1234", "month", 200, 1),
    ];
    expect(parseError(LF(lines))).toEqual({
      kind: "not-monotone",
      tableNumber: "1234",
      period: "month",
    });
    expect(parseError(LF(lines.slice(0, 4)))).toEqual({
      kind: "not-monotone",
      tableNumber: "1234",
      period: "week",
    });
  });
});

describe('Parsing: an empty text gives { kind: "empty" }', () => {
  it('"" → empty', () => {
    expect(parseError("")).toEqual({ kind: "empty" });
  });

  it('"\\n" (only a newline) → empty', () => {
    expect(parseError("\n")).toEqual({ kind: "empty" });
  });
});

describe("Parsing: options.tables keeps only the listed tables; every line is still validated", () => {
  it('with tables ["1234"], a lookup in 1234 works', () => {
    const tables = ok(parseWithholdingTables(exampleText(), YEAR, { tables: ["1234"] }));
    const rules = ok(withholdingRules(repoData(), YEAR, tables));
    const r = ok(periodWithholding(rules, tableCard("1234"), "month", m(20_000)));
    expect(r.amount).toBe(1_500);
  });

  it('with tables ["1234"], a lookup in table 5678 of the same text gives unknown-table', () => {
    const tables = ok(parseWithholdingTables(exampleText(), YEAR, { tables: ["1234"] }));
    const rules = ok(withholdingRules(repoData(), YEAR, tables));
    expect(err(periodWithholding(rules, tableCard("5678"), "month", m(10_000)))).toEqual({
      kind: "unknown-table",
      tableNumber: "5678",
    });
  });

  it('with tables ["1234"], lookups in 1234 equal those of the unfiltered text', () => {
    const all = lookups(exampleText());
    const filtered = lookups(exampleText(), { tables: ["1234"] });
    const per = PERIODS.length * PROBES.length;
    expect(filtered.slice(0, per)).toEqual(all.slice(0, per));
  });

  it("a bad line in a filtered-out table still fails the parse", () => {
    const text = LF(withLine(6, "56781000010000010"));
    expect(parseError(text, { tables: ["1234"] })).toEqual({ kind: "bad-line", line: 6 });
  });

  it("an unknown period code in a filtered-out table still fails the parse", () => {
    const text = LF(withLine(7, "567880000200000150"));
    expect(parseError(text, { tables: ["1234"] })).toEqual({
      kind: "unknown-period-code",
      line: 7,
      code: "8",
    });
  });

  it("a listed table with no lines is not a parse error", () => {
    expect(parseWithholdingTables(exampleText(), YEAR, { tables: ["1234", "9999"] }).ok).toBe(true);
  });
});

describe("Parsing: the result carries the year it was parsed for", () => {
  it("parsed for 2025, the tables say 2025", () => {
    expect(ok(parseWithholdingTables(exampleText(), 2025)).year).toBe(2025);
  });
});
