// T058 Writing files without fsync under the limits of § Library process, without the library (src/actual-sync/
// SPEC.md § The client › Library calls, "The program" and "Writing files without fsync"; ADR 0018; acceptance
// criterion B17, example W20). Each test program is started with `libraryStarter` and may read the `readable` of
// `actualLibraryProgram()` plus its own directory, and nothing else. The work directories are temporary directories
// outside the repository. The unit tests of `withoutFlush` and `removeFlush` are in library-write-file.test.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  flushOutcomeIn,
  flushProgram,
  GENEROUS_MS,
  libraryMainProgram,
  STEP_MS,
  WRITES,
  WRITTEN_FILE,
} from "../../tests/helpers/actual-real.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectOnlyLock,
  failure,
  installLibraryCleanup,
  realClient,
  runFolder,
  success,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makePlace } from "../../tests/helpers/work-folder.js";

installLibraryCleanup();

describe("B17 under the limits of § Library process and without the library, a test program shows in the work folder", () => {
  it(
    "W20 plain fs.promises.writeFile succeeds, with flush: true it is rejected with ERR_ACCESS_DENIED, and after removeFlush the same call succeeds and the file holds the data",
    async () => {
      const place = makePlace();
      const client = realClient(place, flushProgram(place), { stepTimeoutMs: STEP_MS });
      expect(await client.open()).toStrictEqual(success({ serverVersion: null }));
      const runDir = runFolder(place);
      expect(flushOutcomeIn(runDir)).toStrictEqual({
        _synthetic: true,
        plain: "ok",
        flush: "ERR_ACCESS_DENIED",
        flushAfterRemove: "ok",
      });
      expect(readFileSync(join(runDir, WRITTEN_FILE), "utf8")).toBe(WRITES[2]);
      await client.close();
      expectOnlyLock(place);
    },
    GENEROUS_MS,
  );
});

describe("B17 library-main.ts calls removeFlush before it imports @actual-app/api", () => {
  it(
    "when library-main.ts loads the package, fetch is already replaced and a writeFile with flush: true works in the work folder",
    async () => {
      // The program runs library-main.ts as it is, with the package resolved to a stand-in whose `init` rejects
      // with `budget-not-found` only then, and with `unauthorized` when the write with flush is refused.
      const place = makePlace();
      const client = realClient(place, libraryMainProgram(place), { stepTimeoutMs: STEP_MS });
      expect(await client.open()).toStrictEqual(failure("budget-not-found"));
      await client.close();
      expectOnlyLock(place);
    },
    GENEROUS_MS,
  );
});
