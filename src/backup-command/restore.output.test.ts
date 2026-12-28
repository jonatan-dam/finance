// T121 restore command: restoreErrorLine (src/backup-command/SPEC.md § Restore command, "Internal"; § Messages of a
// restore; criterion BR7). The errors in a whole command are in restore.errors.test.ts and restore.wiring.test.ts.
import { beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  RESTORE_KINDS,
  RESTORE_TEXTS,
  restoreErrorOf,
} from "../../tests/helpers/restore-command.js";
import type { StoreRestoreError } from "../store/index.js";

/** The internal function, with the signature of the SPEC. */
type Module = { readonly restoreErrorLine: (error: StoreRestoreError) => string };
let restoreErrorLine: Module["restoreErrorLine"];
beforeAll(async () => {
  // Not part of the public API, so there is no stub of it: the function is found when the tests run.
  const file = new URL("./output.ts", import.meta.url).href;
  ({ restoreErrorLine } = (await import(/* @vite-ignore */ file)) as Module);
});

describe("BR7 restoreErrorLine", () => {
  it.each(RESTORE_KINDS)("%s: exactly the text of the SPEC, without the prefix", (kind) => {
    expect(restoreErrorLine(restoreErrorOf(kind))).toBe(
      `no store restored: ${kind}, ${RESTORE_TEXTS[kind]}`,
    );
  });

  it("the two versions are those of the error, each in its place", () => {
    expect(restoreErrorLine({ kind: "format-too-new", found: 12, supported: 7 })).toBe(
      "no store restored: format-too-new, the backup has format version 12, and this app knows up to version 7",
    );
    expect(restoreErrorLine({ kind: "schema-too-new", found: 12, supported: 7 })).toBe(
      "no store restored: schema-too-new, the store in the backup has version 12, and this app knows up to version 7",
    );
  });
});
