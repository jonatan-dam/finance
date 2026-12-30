// T019 ingest dedup: exports and boundaries (src/ingest/SPEC.md § Public API, § Dates; acceptance
// criteria D18 and D23; src/ingest/CLAUDE.md § Imports). The static checks pass against the
// interface stubs too and guard the implementation; the run-time check needs the implementation.
import { readFileSync } from "node:fs";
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
// Type-only imports: these fail `pnpm typecheck` if a SPEC type is not exported from index.ts.
import type {
  FetchBatch,
  FetchedTransaction,
  ImportPlan,
  IngestError,
  IngestEvent,
  IngestRecord,
  IngestResult,
  IngestRules,
  IngestStatus,
  TransactionSnapshot,
} from "./index.js";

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

// Loaded after the mock; the helpers read the shared fixture, so the record is cleared afterwards.
const ingest = await import("./index.js");
const h = await import("../../tests/helpers/ingest.js");

beforeEach(() => {
  fsCalls.length = 0;
});

describe("D23 src/ingest/index.ts exports exactly the names in § Public API", () => {
  // T067 (F28) adds decideFetch, fetchWindow and storedRecords; T068 (F36) adds createEnableBankingRoute;
  // T069 (F37) adds runImport; T088 (F42) adds storedImportedTo; T105 (F48) adds
  // storedImportProgress; T184 (SX1) adds createSb1Route.
  it("the runtime exports are exactly the eleven functions of § Public API (no date helper, no importStored)", () => {
    expect(Object.keys(ingest).sort()).toEqual([
      "applyPlan",
      "createEnableBankingRoute",
      "createSb1Route",
      "decideFetch",
      "fetchWindow",
      "ingestRules",
      "planImport",
      "runImport",
      "storedImportProgress",
      "storedImportedTo",
      "storedRecords",
    ]);
    for (const name of Object.keys(ingest))
      expect(typeof (ingest as Record<string, unknown>)[name], name).toBe("function");
  });

  it("exports the ten SPEC types (checked by the type checker)", () => {
    type All = [
      FetchedTransaction,
      FetchBatch,
      IngestRules,
      IngestStatus,
      IngestRecord,
      TransactionSnapshot,
      IngestEvent,
      ImportPlan,
      IngestError,
      IngestResult<null>,
    ];
    const count: All["length"] = 10;
    expect(count).toBe(10);
  });

  it("IngestEvent has exactly the six SPEC kinds (checked by the type checker)", () => {
    const kinds: Record<IngestEvent["kind"], true> = {
      booked: true,
      "booked-changed": true,
      "pending-changed": true,
      "pending-vanished": true,
      "pending-revived": true,
      "pending-stale": true,
    };
    expect(Object.keys(kinds)).toHaveLength(6);
  });

  it("IngestError has exactly the seven SPEC kinds (checked by the type checker; T024 adds amount-out-of-range)", () => {
    const kinds: Record<IngestError["kind"], true> = {
      "account-mismatch": true,
      "missing-booking-date": true,
      "missing-field": true,
      "invalid-window": true,
      "plan-mismatch": true,
      "invalid-date": true,
      "amount-out-of-range": true,
    };
    expect(Object.keys(kinds)).toHaveLength(7);
  });
});

/** Allowed import specifiers in src/ingest (CLAUDE.md § Imports): own files and six public indexes. */
function isAllowedIngestSpecifier(spec: string): boolean {
  return (
    /^\.\/[A-Za-z0-9._-]+\.js$/.test(spec) ||
    /^\.\.\/(core|config|facts|store)\/index\.js$/.test(spec) ||
    /^\.\.\/adapters\/(sb1|enable-banking)\/index\.js$/.test(spec)
  );
}

describe("D18 and D23 src/ingest imports only the allowed indexes and adds no dependency", () => {
  const sources = moduleSources("ingest");

  it("finds the module's source files", () => {
    expect(sources.map((s) => s.file)).toContain("src/ingest/index.ts");
  });

  for (const { file, text } of sources) {
    it(`${file}: every import is the module's own file or an allowed index (no package, no node: built-in)`, () => {
      for (const spec of importSpecifiers(text))
        expect(isAllowedIngestSpecifier(spec), `import "${spec}"`).toBe(true);
    });

    it(`${file}: no computed import or require`, () => {
      expect(hasComputedImport(text)).toBe(false);
    });

    it(`${file}: no I/O, clock or randomness: no process, fetch, timers, Date.now, new Date(), Math.random, console`, () => {
      const code = stripComments(text);
      expect(code).not.toMatch(/\bprocess\b|\bglobalThis\b/);
      expect(code).not.toMatch(/\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b/);
      expect(code).not.toMatch(/\bsetTimeout\b|\bsetInterval\b|\bsetImmediate\b/);
      expect(code).not.toMatch(/\bDate\.now\b|\bnew Date\s*\(\s*\)|\bperformance\.now\b/);
      expect(code).not.toMatch(/\bMath\.random\b|\bcrypto\b/);
      expect(code).not.toMatch(/\bconsole\./);
    });

    // T067 (F28): Intl.DateTimeFormat is allowed, for the time zone; every other use of Intl is not.
    it(`${file}: strings are never compared with localeCompare or Intl`, () => {
      const code = stripComments(text);
      expect(code).not.toMatch(/\blocaleCompare\b|\bIntl\b(?!\.DateTimeFormat\b)/);
    });

    it(`${file}: no floating-point helpers on money`, () => {
      const code = stripComments(text);
      expect(code).not.toMatch(/\bparseFloat\b|\.toFixed\b|\.toPrecision\b/);
    });
  }

  it("package.json dependencies are unchanged by this task (no runtime dependency for dates)", () => {
    const pkg = JSON.parse(readFileSync(repoPath("package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    const names = Object.keys(pkg.dependencies ?? {});
    for (const name of names)
      expect(name, name).not.toMatch(/date|time|moment|luxon|dayjs|temporal/i);
  });
});

describe("D18 planImport and applyPlan perform no I/O (run time)", () => {
  it("ingestRules, planImport and applyPlan make no node:fs call", () => {
    const record = h.pendingRecord(h.pending(h.mar(10), -12000, "GROCERY 1"));
    const item = h.booked(h.mar(12), -12000, "GROCERY 1");
    const b = h.batch([item, h.pending(h.mar(15), -3000, "SHOP 1")]);
    fsCalls.length = 0;
    ingest.ingestRules(
      {
        consent_days: 30,
        dedup_fields: ["entry_reference", "booking_date", "amount"],
        pending_has_stable_id: false,
        amount_sign: "debit_negative",
        booking_date_field: "booking_date",
      },
      {
        pending_match_window_days: 5,
        pending_amount_tolerance_ore: h.m(5000),
        pending_stale_after_days: 10,
      },
    );
    const p = h.ok(ingest.planImport([record], b, h.RULES, h.AS_OF));
    h.ok(ingest.applyPlan([record], p));
    expect(fsCalls).toEqual([]);
  });
});
