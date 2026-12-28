// T119 backup command: backupErrorLine (src/backup-command/SPEC.md § Backup command, "Internal"; § Messages; criterion
// BC7, first half). The errors in a whole command are in run.errors.test.ts and run.wiring.test.ts.
import { beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ERROR_TEXTS, errorOf, KINDS } from "../../tests/helpers/backup-command.js";
import type { StoreBackupError } from "../store/index.js";

/** The internal function, with the signature of the SPEC. */
type Module = { readonly backupErrorLine: (error: StoreBackupError) => string };
let backupErrorLine: Module["backupErrorLine"];
beforeAll(async () => {
  // Not part of the public API, so there is no stub of it: the file is found when the tests run.
  const file = new URL("./output.ts", import.meta.url).href;
  ({ backupErrorLine } = (await import(/* @vite-ignore */ file)) as Module);
});

describe("BC7 backupErrorLine", () => {
  it.each(KINDS)("%s: exactly the text of the SPEC, without the prefix", (kind) => {
    expect(backupErrorLine(errorOf(kind))).toBe(`no backup written: ${kind}, ${ERROR_TEXTS[kind]}`);
  });

  it("schema-too-new: the two versions are those of the error, each in its place", () => {
    expect(backupErrorLine({ kind: "schema-too-new", found: 12, supported: 7 })).toBe(
      "no backup written: schema-too-new, the store has version 12, and this app knows up to version 7",
    );
  });
});
