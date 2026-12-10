// T009 withholding tables: argument checks of withholdingTablesPath, verifyWithholdingZip,
// loadWithholdingTables and fetchWithholdingTables (src/store/SPEC.md § Withholding tables › Rules ›
// Arguments; § Acceptance criteria › Withholding tables (T009) › Arguments; synthetic examples 1, 6, 16).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  errOf,
  installGuards,
  ok200,
  optionsWith,
  scriptedFetch,
  sourceFor,
  tempDir,
  zipOf,
} from "../../tests/helpers/tables.js";
import {
  fetchWithholdingTables,
  loadWithholdingTables,
  type PinnedTablesSource,
  verifyWithholdingZip,
  withholdingTablesPath,
} from "./index.js";

installGuards();

const Z = zipOf();
const S = sourceFor(Z);

/** The fields of PinnedTablesSource in type order (SPEC: checked in this order). */
const FIELD_ORDER: readonly (keyof PinnedTablesSource)[] = [
  "year",
  "url",
  "zipSha256",
  "zipBytes",
  "entryName",
  "entrySha256",
  "entryBytes",
];

/** Bad values per field, from the acceptance criterion (and the rule text for the second digest and size). */
const BAD: { [K in keyof PinnedTablesSource]: [string, PinnedTablesSource[K]][] } = {
  year: [
    ["1999", 1999],
    ["2101", 2101],
    ["2026.5", 2026.5],
    ["NaN", Number.NaN],
  ],
  url: [
    ["an http: URL", "http://tables.example/x.zip"],
    ["a URL with a user name", "https://user@tables.example/2026/tables.zip"],
    ["a URL with a password", "https://:secret@tables.example/2026/tables.zip"],
    ["an unparsable URL", "not a url"],
    ["an empty string", ""],
  ],
  zipSha256: [
    ["63 hex digits", "a".repeat(63)],
    ["65 hex digits", "a".repeat(65)],
    ["upper case", "A".repeat(64)],
    ["not hex", "g".repeat(64)],
  ],
  zipBytes: [
    ["0", 0],
    ["-1", -1],
    ["1.5", 1.5],
    ["2^53", 2 ** 53],
  ],
  entryName: [
    ["empty", ""],
    ["with /", "dir/tables.txt"],
    ["with \\", "dir\\tables.txt"],
    ["with NUL", "tables\0.txt"],
  ],
  entrySha256: [
    ["63 hex digits", "b".repeat(63)],
    ["upper case", "B".repeat(64)],
    ["not hex", "z".repeat(64)],
  ],
  entryBytes: [
    ["0", 0],
    ["-1", -1],
    ["1.5", 1.5],
    ["2^53", 2 ** 53],
  ],
};

function withField<K extends keyof PinnedTablesSource>(
  base: PinnedTablesSource,
  field: K,
  value: PinnedTablesSource[K],
): PinnedTablesSource {
  return { ...base, [field]: value };
}

describe("Arguments: withholdingTablesPath joins dir and the file name with node:path", () => {
  it('("/d", 2026) → "/d/withholding-tables-2026.zip"', () => {
    expect(withholdingTablesPath("/d", 2026)).toBe(join("/d", "withholding-tables-2026.zip"));
  });

  it('example 1: ("/srv/tables", 2026) → "/srv/tables/withholding-tables-2026.zip"', () => {
    expect(withholdingTablesPath("/srv/tables", 2026)).toBe(
      join("/srv/tables", "withholding-tables-2026.zip"),
    );
  });

  it("a trailing separator on dir is joined like node:path join", () => {
    expect(withholdingTablesPath("/d/", 2027)).toBe(join("/d/", "withholding-tables-2027.zip"));
  });

  it("does not touch disk: a directory that does not exist is not created", () => {
    const dir = join(tempDir(), "absent");
    withholdingTablesPath(dir, 2026);
    expect(existsSync(dir)).toBe(false);
  });
});

describe("Arguments: a relative dir or one with a .. segment gives invalid-dir for load and fetch", () => {
  const badDirs: [string, () => string][] = [
    ['"tables" (example 16)', () => "tables"],
    ['"./tables"', () => "./tables"],
    ['"" (empty)', () => ""],
    ["an absolute path with a .. segment in the middle", () => `${tempDir()}/../tables`],
    ["an absolute path ending in ..", () => `${tempDir()}/sub/..`],
  ];

  for (const [what, dirOf] of badDirs) {
    it(`load: ${what} → invalid-dir`, async () => {
      expect(errOf(await loadWithholdingTables(dirOf(), S))).toEqual({ kind: "invalid-dir" });
    });

    it(`fetch: ${what} → invalid-dir, and no request is made`, async () => {
      const { fetch, calls } = scriptedFetch(ok200(Z));
      expect(errOf(await fetchWithholdingTables(dirOf(), S, optionsWith(fetch)))).toEqual({
        kind: "invalid-dir",
      });
      expect(calls).toHaveLength(0);
    });
  }

  it("dir is checked before source: a relative dir and a bad year → invalid-dir", async () => {
    const bad = withField(S, "year", 1999);
    expect(errOf(await loadWithholdingTables("tables", bad))).toEqual({ kind: "invalid-dir" });
    const { fetch } = scriptedFetch();
    expect(errOf(await fetchWithholdingTables("tables", bad, optionsWith(fetch)))).toEqual({
      kind: "invalid-dir",
    });
  });

  it("a name that merely starts with two dots is not a .. segment: load gives missing", async () => {
    const dir = join(tempDir(), "..tables");
    expect(errOf(await loadWithholdingTables(dir, S)).kind).toBe("missing");
  });
});

describe("Arguments: each bad source field gives invalid-source naming that field", () => {
  for (const field of FIELD_ORDER) {
    for (const [what, value] of BAD[field]) {
      const bad = withField(S, field, value);

      it(`verify: ${field} ${what} → invalid-source ${field}`, () => {
        expect(errOf(verifyWithholdingZip(Z, bad))).toEqual({ kind: "invalid-source", field });
      });

      it(`load: ${field} ${what} → invalid-source ${field}`, async () => {
        expect(errOf(await loadWithholdingTables(tempDir(), bad))).toEqual({
          kind: "invalid-source",
          field,
        });
      });

      it(`fetch: ${field} ${what} → invalid-source ${field}, no request`, async () => {
        const { fetch, calls } = scriptedFetch(ok200(Z));
        expect(errOf(await fetchWithholdingTables(tempDir(), bad, optionsWith(fetch)))).toEqual({
          kind: "invalid-source",
          field,
        });
        expect(calls).toHaveLength(0);
      });
    }
  }

  it("example 6: an http: URL → invalid-source url", () => {
    expect(errOf(verifyWithholdingZip(Z, { ...S, url: "http://tables.example/x.zip" }))).toEqual({
      kind: "invalid-source",
      field: "url",
    });
  });

  it("with two bad fields, the first in type order is named (every pair)", () => {
    for (const [i, first] of FIELD_ORDER.entries()) {
      for (const second of FIELD_ORDER.slice(i + 1)) {
        const [, v1] = BAD[first][0] ?? [];
        const [, v2] = BAD[second][0] ?? [];
        const bad = { ...S, [first]: v1, [second]: v2 };
        expect(errOf(verifyWithholdingZip(Z, bad)), `${first} and ${second}`).toEqual({
          kind: "invalid-source",
          field: first,
        });
      }
    }
  });
});

describe("Arguments: boundary values that are valid pass the source check", () => {
  it("year 2000 and 2100 are accepted: verify of Z returns ok", () => {
    for (const year of [2000, 2100])
      expect(verifyWithholdingZip(Z, { ...S, year }).ok, `year ${String(year)}`).toBe(true);
  });

  it("zipBytes 2^53 − 1 is a valid size: the result is size-mismatch, not invalid-source", () => {
    const max = Number.MAX_SAFE_INTEGER;
    expect(errOf(verifyWithholdingZip(Z, { ...S, zipBytes: max }))).toEqual({
      kind: "size-mismatch",
      year: 2026,
      part: "zip",
      expected: max,
      actual: Z.length,
    });
  });

  it("a URL with a port and a query string is accepted", () => {
    const url = "https://tables.example:8443/2026/tables.zip?v=1";
    expect(verifyWithholdingZip(Z, { ...S, url }).ok).toBe(true);
  });
});

describe("Arguments: timeoutMs 0 or maxRedirects −1 throws RangeError (programmer errors)", () => {
  const badOptions: [string, { timeoutMs?: number; maxRedirects?: number }][] = [
    ["timeoutMs 0", { timeoutMs: 0 }],
    ["timeoutMs -1", { timeoutMs: -1 }],
    ["timeoutMs 1.5", { timeoutMs: 1.5 }],
    ["timeoutMs NaN", { timeoutMs: Number.NaN }],
    ["timeoutMs Infinity", { timeoutMs: Number.POSITIVE_INFINITY }],
    ["timeoutMs 2^53", { timeoutMs: 2 ** 53 }],
    ["maxRedirects -1", { maxRedirects: -1 }],
    ["maxRedirects 1.5", { maxRedirects: 1.5 }],
    ["maxRedirects NaN", { maxRedirects: Number.NaN }],
    ["maxRedirects 2^53", { maxRedirects: 2 ** 53 }],
  ];

  for (const [what, over] of badOptions) {
    it(`${what} → RangeError, and no request is made`, async () => {
      const { fetch, calls } = scriptedFetch(ok200(Z));
      await expect(async () =>
        fetchWithholdingTables(tempDir(), S, optionsWith(fetch, over)),
      ).rejects.toThrow(RangeError);
      expect(calls).toHaveLength(0);
    });
  }

  it("maxRedirects 0 and timeoutMs 1 are valid: a 200 is fetched", async () => {
    const { fetch } = scriptedFetch(ok200(Z));
    const r = await fetchWithholdingTables(
      tempDir(),
      S,
      optionsWith(fetch, { timeoutMs: 1, maxRedirects: 0 }),
    );
    // timeoutMs 1 with real timers may time out; either way it is a result, not a throw.
    expect(r.ok || r.error.kind === "timeout").toBe(true);
  });

  it("options are checked after dir and source: a bad source with timeoutMs 0 → invalid-source", async () => {
    const { fetch } = scriptedFetch();
    const r = await fetchWithholdingTables(
      tempDir(),
      { ...S, year: 1999 },
      optionsWith(fetch, { timeoutMs: 0 }),
    );
    expect(errOf(r)).toEqual({ kind: "invalid-source", field: "year" });
  });
});
