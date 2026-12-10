// T009 withholding tables: src/store imports only src/core/index.ts, src/config/index.ts and node:
// built-ins (no facts, no tax, no new dependency), and reaches the network only through
// options.fetch, never the global fetch, http, https or net (src/store/SPEC.md § Acceptance criteria ›
// Withholding tables (T009) › Exports and boundaries, criterion 2; src/store/CLAUDE.md § Imports).
// Checked statically over the module's source. The run-time half (the global fetch is never called)
// is checked in every table test by the guards of tests/helpers/tables.ts.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  installGuards,
  okOf,
  ok200,
  optionsWith,
  scriptedFetch,
  sourceFor,
  tempDir,
  zipOf,
} from "../../tests/helpers/tables.js";
import { fetchWithholdingTables, loadWithholdingTables, verifyWithholdingZip } from "./index.js";

/** Allowed specifiers in src/store: its own files, the core and config indexes, node: built-ins. */
function isAllowedStoreSpecifier(spec: string): boolean {
  return (
    /^\.\/[^/]+$/.test(spec) ||
    /^\.\/[a-z0-9-]+\/[^/]+$/.test(spec) ||
    /^\.\.\/(core|config)\/index(\.js|\.ts)?$/.test(spec) ||
    spec.startsWith("node:")
  );
}

/** Built-ins through which the module could reach the network other than the injected fetch. */
const NETWORK_BUILTINS = [
  "node:http",
  "node:https",
  "node:http2",
  "node:net",
  "node:tls",
  "node:dgram",
  "node:dns",
  "node:dns/promises",
];

describe("Boundaries (static): src/store imports only core, config and node: built-ins", () => {
  const sources = moduleSources("store");

  it("the module has source files to check", () => {
    expect(sources.map((s) => s.file)).toContain("src/store/index.ts");
  });

  for (const { file, text } of sources) {
    it(`${file}: every import is the module's own file, ../core or ../config index, or node:`, () => {
      for (const spec of importSpecifiers(text))
        expect(isAllowedStoreSpecifier(spec), `import "${spec}"`).toBe(true);
    });

    it(`${file}: no computed import or require`, () => {
      expect(hasComputedImport(text)).toBe(false);
    });

    it(`${file}: no network built-in (http, https, net, tls, dns, ...)`, () => {
      for (const spec of importSpecifiers(text))
        expect(NETWORK_BUILTINS, `import "${spec}"`).not.toContain(spec);
    });

    it(`${file}: no global fetch or other browser network API`, () => {
      const code = stripComments(text);
      expect(code).not.toMatch(/\b(globalThis|global|self|window)\s*\.\s*fetch\b/);
      expect(code).not.toMatch(/\b(XMLHttpRequest|WebSocket|EventSource)\b/);
    });

    it(`${file}: no console output`, () => {
      expect(stripComments(text)).not.toMatch(/\bconsole\s*\./);
    });
  }
});

describe("Boundaries (run time): the network only through options.fetch", () => {
  installGuards();

  it("a fetch into an empty directory calls options.fetch once and never the global fetch", async () => {
    const zip = zipOf();
    const { fetch, calls } = scriptedFetch(ok200(zip));
    const r = await fetchWithholdingTables(tempDir(), sourceFor(zip), optionsWith(fetch));
    expect(okOf(r).status).toBe("fetched");
    expect(calls).toHaveLength(1);
    // The guard fails the test if globalThis.fetch was called.
  });

  it("verify and load (no file yet) never call the global fetch", async () => {
    const zip = zipOf();
    const dir = tempDir();
    expect(verifyWithholdingZip(zip, sourceFor(zip)).ok).toBe(true);
    expect((await loadWithholdingTables(dir, sourceFor(zip))).ok).toBe(false);
  });
});
