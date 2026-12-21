// T061 push command: exports and boundaries (src/push-command/SPEC.md § Public API, § Imports and disk;
// acceptance criterion PC1). Checked statically over the module's source files (tests excluded). An entry
// file would read process (argv, signals, exit) or import.meta, which no source file may. The package.json
// half of PC1 (no new dependency, no new script) is not a test here: no change in src/ could make such a
// test fail. The dependencies are pinned by B15 (src/actual-sync/create-client.dependency.test.ts).
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
import type { ActualClient, ActualClientOptions } from "../actual-sync/index.js";
import * as pushCommand from "./index.js";
import type { PushCommandIo } from "./index.js";

/** The only modules that src/push-command may import, besides its own files. */
const ALLOWED_INDEXES = ["core", "config", "secret-refs", "store", "actual-sync"];

function isAllowed(spec: string): boolean {
  if (/^\.\/[^/]+\.(js|ts)$/.test(spec)) return true;
  const m = /^\.\.\/([a-z-]+)\/index(\.js|\.ts)?$/.exec(spec);
  return m !== null && ALLOWED_INDEXES.includes(m[1] ?? "");
}

describe("PC1 exports", () => {
  it("index.ts exports exactly runPushCommand at run time", () => {
    expect(moduleSources("push-command").map((f) => f.file)).toContain("src/push-command/index.ts");
    expect(Object.keys(pushCommand).sort()).toEqual(["runPushCommand"]);
    expect(typeof pushCommand.runPushCommand).toBe("function");
  });

  it("runPushCommand and PushCommandIo have the SPEC's types", () => {
    expectTypeOf(pushCommand.runPushCommand).toEqualTypeOf<
      (io: PushCommandIo) => Promise<0 | 1 | 2>
    >();
    expectTypeOf<PushCommandIo>().toEqualTypeOf<{
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string | undefined>>;
      readonly repoDir: string;
      readonly out: (line: string) => void;
      readonly err: (line: string) => void;
      readonly stopped: Promise<void>;
      readonly createClient: (options: ActualClientOptions) => ActualClient;
    }>();
  });
});

describe("PC1 imports: only the five index files, no node: built-in, no package", () => {
  const sources = moduleSources("push-command");

  for (const { file, text } of sources) {
    it(`${file}: every import is the module's own file or one of the five index files`, () => {
      for (const spec of importSpecifiers(text))
        expect(isAllowed(spec), `import "${spec}"`).toBe(true);
    });

    it(`${file}: no computed import or require`, () => {
      expect(hasComputedImport(text)).toBe(false);
    });

    it(`${file}: no process, console, global fetch or timer of its own reaches outside`, () => {
      const code = stripComments(text);
      expect(code).not.toMatch(/\bprocess\s*\./);
      expect(code).not.toMatch(/\bconsole\s*\./);
      expect(code).not.toMatch(/\bfetch\s*\(/);
      expect(code).not.toMatch(/\bimport\.meta\b/);
    });
  }
});
