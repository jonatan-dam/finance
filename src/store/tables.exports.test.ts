// T009 withholding tables: src/store/index.ts exports the Withholding tables names of the SPEC, and
// the five pinned facts exist in data/facts.json (src/store/SPEC.md § Acceptance criteria ›
// Withholding tables (T009) › Exports and boundaries, criterion 1; › Facts).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson } from "../../tests/helpers/json.js";
import * as store from "./index.js";
// Type-only imports: these fail `pnpm typecheck` if a SPEC type is not exported from index.ts.
import type {
  FetchLike,
  FetchTablesOptions,
  PinnedTablesSource,
  TablesError,
  TablesPart,
  TablesResult,
} from "./index.js";

const TABLE_FUNCTIONS = [
  "fetchWithholdingTables",
  "loadWithholdingTables",
  "verifyWithholdingZip",
  "withholdingTablesPath",
];

describe("Exports: src/store/index.ts exports the Withholding tables names of the SPEC", () => {
  it("exports the four table functions (other store sections may add more later)", () => {
    expect(Object.keys(store)).toEqual(expect.arrayContaining(TABLE_FUNCTIONS));
    for (const name of TABLE_FUNCTIONS)
      expect(typeof (store as Record<string, unknown>)[name], name).toBe("function");
  });

  it("calling each table function does not throw 'not implemented'", async () => {
    const zip = new Uint8Array([0]);
    const source: PinnedTablesSource = {
      year: 2026,
      url: "https://tables.example/2026/tables.zip",
      zipSha256: "0".repeat(64),
      zipBytes: 1,
      entryName: "tables.txt",
      entrySha256: "0".repeat(64),
      entryBytes: 1,
    };
    const fetch: FetchLike = () => Promise.reject(new Error("synthetic"));
    expect(() => store.withholdingTablesPath("/d", 2026)).not.toThrow();
    expect(() => store.verifyWithholdingZip(zip, source)).not.toThrow();
    await expect(store.loadWithholdingTables("relative", source)).resolves.toBeDefined();
    await expect(
      store.fetchWithholdingTables("relative", source, { fetch, timeoutMs: 1, maxRedirects: 0 }),
    ).resolves.toBeDefined();
  });

  it("exports the six SPEC types (checked by the type checker)", () => {
    type All = [
      PinnedTablesSource,
      FetchLike,
      FetchTablesOptions,
      TablesPart,
      TablesError,
      TablesResult<string>,
    ];
    const count: All["length"] = 6;
    expect(count).toBe(6);
  });

  it("TablesError has exactly the twelve SPEC kinds, TablesPart the two parts (type checker)", () => {
    const kinds: Record<TablesError["kind"], true> = {
      "invalid-source": true,
      "invalid-dir": true,
      missing: true,
      unreadable: true,
      "size-mismatch": true,
      "checksum-mismatch": true,
      "bad-zip": true,
      "http-status": true,
      "redirect-refused": true,
      network: true,
      timeout: true,
      "write-failed": true,
    };
    const parts: Record<TablesPart, true> = { zip: true, entry: true };
    expect(Object.keys(kinds)).toHaveLength(12);
    expect(Object.keys(parts)).toHaveLength(2);
  });

  it("invalid-source names a field of PinnedTablesSource (type checker)", () => {
    const fields: Record<Extract<TablesError, { kind: "invalid-source" }>["field"], true> = {
      year: true,
      url: true,
      zipSha256: true,
      zipBytes: true,
      entryName: true,
      entrySha256: true,
      entryBytes: true,
    };
    expect(Object.keys(fields)).toHaveLength(7);
  });
});

describe("Facts: data/facts.json has the five pinned text-table facts for 2026 (values not asserted)", () => {
  const ids = (readJson("data/facts.json") as { facts: { id: string }[] }).facts.map((f) => f.id);
  for (const suffix of ["zip_sha256", "zip_bytes", "entry_name", "entry_sha256", "entry_bytes"]) {
    it(`tax.text_tables.2026.${suffix} exists`, () => {
      expect(ids).toContain(`tax.text_tables.2026.${suffix}`);
    });
  }
});
