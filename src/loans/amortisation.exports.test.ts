// T017 loans Amortisation: exports and source boundaries (src/loans/SPEC.md § Public API ›
// Amortisation; acceptance criterion A16). These are static checks: they pass against the interface
// stubs too and guard the implementation.
// T033 (criterion M13) amended two tests: the runtime exports include scheduleInputFromConfig, and the
// allowed imports include ../config/index.js as types only.
// T034 (criterion N10) amended the same two tests: the runtime exports include resolveLoanRate and
// loanScheduleFromConfig, and the allowed imports include ../facts/index.js (at runtime only its lookup
// functions, so no file read).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { importSpecifiers, moduleSources, stripComments } from "../../tests/helpers/boundaries.js";
import * as loans from "./index.js";
// Type-only imports: these fail `pnpm typecheck` if a SPEC type is not exported from index.ts.
import type {
  Amortisation,
  LoanConventions,
  LoanTerms,
  LoanTermsError,
  ScheduleRow,
} from "./index.js";

const SPEC_FUNCTIONS = [
  "amortisationSchedule",
  "monthlyInterest",
  "scheduleFromPayment",
  "scheduleInputFromConfig", // T033, M13
  "resolveLoanRate", // T034, N10
  "loanScheduleFromConfig", // T034, N10
  "amortisationScheduleWithRateChanges", // T035, K17
  "scheduleFromPaymentWithRateChanges", // T035, K17
  "plannedAmortisationSchedule", // T037, B16
  "plannedScheduleFromPayment", // T037, B16
  "createLoanBalance", // T143, MB1
  "readLoanBalances", // T143, MB1
  "latestLoanBalance", // T143, MB1
  "yearEndLoanBalance", // T143, MB1
  "compareLoanBalances", // T143, MB1
  "findLoanPayments", // T147, LP1
  "divideLoanPayments", // T147, LP1
  "missingLoanPayments", // T147, LP1
  "totalLoanPayments", // T147, LP1
  "checkLoanYear", // T165, YC1
  "loanPaymentDays", // T212, DL1
];
const SPEC_VALUES = ["DEFAULT_LOAN_CONVENTIONS", "DEFAULT_SCHEDULE_PLAN"]; // T037 B16: DEFAULT_SCHEDULE_PLAN

describe("A16 src/loans/index.ts exports the Amortisation names, scheduleInputFromConfig (M13), resolveLoanRate and loanScheduleFromConfig (N10) and nothing else", () => {
  it("the runtime exports are exactly the six functions and DEFAULT_LOAN_CONVENTIONS", () => {
    expect(Object.keys(loans).sort()).toEqual([...SPEC_FUNCTIONS, ...SPEC_VALUES].sort());
    for (const name of SPEC_FUNCTIONS)
      expect(typeof (loans as Record<string, unknown>)[name], name).toBe("function");
    expect(typeof loans.DEFAULT_LOAN_CONVENTIONS).toBe("object");
  });

  it("exports the five SPEC types (checked by the type checker)", () => {
    type All = [Amortisation, LoanConventions, LoanTerms, LoanTermsError, ScheduleRow];
    const count: All["length"] = 5;
    expect(count).toBe(5);
  });

  it("Amortisation is exactly annuity and serial (checked by the type checker)", () => {
    const kinds: Record<Amortisation, true> = { annuity: true, serial: true };
    expect(Object.keys(kinds)).toHaveLength(2);
  });

  it("ScheduleRow has exactly the six SPEC fields (checked by the type checker)", () => {
    const fields: Record<keyof ScheduleRow, true> = {
      index: true,
      payment: true,
      interest: true,
      principal: true,
      fee: true,
      balanceAfter: true,
    };
    expect(Object.keys(fields)).toHaveLength(6);
  });
});

describe("A16 the module imports only src/core/index.ts, src/facts/index.ts (N10: lookup functions only) and, as types, src/config/index.ts (M13), and uses no clock, randomness, float money or rate literal", () => {
  const sources = moduleSources("loans");

  it("finds the module's source files", () => {
    expect(sources.map((s) => s.file)).toContain("src/loans/index.ts");
  });

  it("every import is one of the module's own files, ../core/index.js, ../facts/index.js (lookup functions only, N10) or ../config/index.js as types only", () => {
    const CONFIG = "../config/index.js";
    const FACTS = "../facts/index.js";
    // The lookup functions of src/facts (its SPEC § Lookup); nothing that loads or reads a file.
    const FACTS_LOOKUP = [
      "allFacts",
      "asBoolean",
      "asDate",
      "asDecimal",
      "asInteger",
      "asMoney",
      "asRate",
      "asText",
      "factOn",
      "getFact",
      "UnknownFactError",
    ];
    // A whole-statement type import. `import { type X }` does not count: with verbatimModuleSyntax it
    // still loads the module at run time.
    const typeOnly = /\bimport\s+type\s+\{[^}]*\}\s*from\s*["']\.\.\/config\/index\.js["']/g;
    // A named import from facts, as a type-only statement or not; `import * as` and default imports do
    // not match, so they fail the count below.
    const factsNamed = /\bimport\s+(type\s+)?\{([^}]*)\}\s*from\s*["']\.\.\/facts\/index\.js["']/g;
    for (const { file, text } of sources) {
      const specifiers = importSpecifiers(text);
      for (const spec of specifiers)
        expect(
          /^\.\/[A-Za-z0-9._-]+\.js$/.test(spec) ||
            spec === "../core/index.js" ||
            spec === CONFIG ||
            spec === FACTS,
          `${file} imports "${spec}"`,
        ).toBe(true);
      expect(
        stripComments(text).match(typeOnly)?.length ?? 0,
        `${file}: every import from ${CONFIG} is "import type { … }"`,
      ).toBe(specifiers.filter((spec) => spec === CONFIG).length);
      const factsImports = [...stripComments(text).matchAll(factsNamed)];
      expect(
        factsImports.length,
        `${file}: every import from ${FACTS} is "import { … }" or "import type { … }"`,
      ).toBe(specifiers.filter((spec) => spec === FACTS).length);
      for (const [, typeStatement, names = ""] of factsImports) {
        if (typeStatement !== undefined) continue;
        for (const part of names.split(",")) {
          const name = part.trim();
          if (name === "" || name.startsWith("type ")) continue;
          const imported = name.split(/\s+as\s+/)[0]?.trim() ?? "";
          expect(FACTS_LOOKUP, `${file} imports "${imported}" from ${FACTS} at run time`).toContain(
            imported,
          );
        }
      }
    }
  });

  it("no Date, no Math.random, no process, no globalThis", () => {
    for (const { file, text } of sources) {
      const code = stripComments(text);
      expect(code, file).not.toMatch(/\bDate\b|\bMath\.random\b|\bperformance\.now\b/);
      expect(code, file).not.toMatch(/\bprocess\b|\bglobalThis\b/);
    }
  });

  it("no floating-point helpers or decimal literals on money", () => {
    for (const { file, text } of sources) {
      const code = stripComments(text);
      expect(code, file).not.toMatch(/\bparseFloat\b|\.toFixed\b|\.toPrecision\b|\bMath\.round\b/);
      // A decimal number literal such as 0.06 or 1.5 (also catches a rate written as a factor).
      expect(code, file).not.toMatch(/(?<![\w."'`])\d+\.\d+(?![\w."'`])/);
    }
  });

  it("no rate literal: loans never parses a rate (rates come in as Rate arguments)", () => {
    for (const { file, text } of sources) {
      const code = stripComments(text);
      expect(code, file).not.toMatch(/\bparsePercent\b|\bparseRate\b/);
    }
  });
});
