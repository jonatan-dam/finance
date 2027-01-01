// T032 secret-refs: exports and boundaries (src/secret-refs/SPEC.md, criterion SR1; CLAUDE.md § Imports).
// Most of these are static checks: they also pass against the interface stubs and guard the
// implementation.
import { posix } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  FS_WRITE_CALLS,
  fsNamesUsed,
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
import type { MoneyResult } from "../core/index.js";
import * as secretRefs from "./index.js";
import type { SecretError, Secrets, SecretsDirError } from "./index.js";

describe("SR1 src/secret-refs/index.ts exports exactly the names of the SPEC", () => {
  it("SECRETS_DIR_ENV, openSecrets and formatSecretError at run time", () => {
    expect(Object.keys(secretRefs).sort()).toEqual([
      "SECRETS_DIR_ENV",
      "formatSecretError",
      "openSecrets",
    ]);
    expect(secretRefs.SECRETS_DIR_ENV).toBe("FINANCE_SECRETS_DIR");
  });

  it("with the SPEC's signatures (type checker)", () => {
    expectTypeOf<typeof secretRefs.SECRETS_DIR_ENV>().toEqualTypeOf<"FINANCE_SECRETS_DIR">();
    expectTypeOf(secretRefs.openSecrets).parameters.toEqualTypeOf<
      [Readonly<Record<string, string | undefined>>, string]
    >();
    expectTypeOf(secretRefs.openSecrets).returns.toEqualTypeOf<
      MoneyResult<Secrets, SecretsDirError>
    >();
    expectTypeOf(secretRefs.formatSecretError).parameters.toEqualTypeOf<
      [SecretsDirError | SecretError]
    >();
    expectTypeOf(secretRefs.formatSecretError).returns.toEqualTypeOf<string>();
    expectTypeOf<Secrets["key"]>().toEqualTypeOf<
      (ref: string, bytes: number) => MoneyResult<Uint8Array, SecretError>
    >();
  });
});

describe("SR1 what src/secret-refs may use", () => {
  const sources = moduleSources("secret-refs");

  it("imports only its own files, the index files of core and config, node:fs and node:path", () => {
    expect(sources.map((s) => s.file)).toContain("src/secret-refs/index.ts");
    for (const { file, text } of sources) {
      expect(hasComputedImport(text), file).toBe(false);
      for (const spec of importSpecifiers(text))
        expect(
          /^\.\/[^/]+\.js$/.test(spec) ||
            ["../core/index.js", "../config/index.js", "node:fs", "node:path"].includes(spec),
          `${file} imports "${spec}"`,
        ).toBe(true);
    }
  });

  it("calls no function that writes, has no network access, no console call and no process access", () => {
    for (const { file, text } of sources) {
      for (const name of fsNamesUsed(text)) expect(FS_WRITE_CALLS, file).not.toContain(name);
      const code = stripComments(text);
      expect(code, file).not.toMatch(/\bfetch\b|\bconsole\b|\bprocess\b|\bglobalThis\b/);
      expect(code, file).not.toMatch(/\bO_(?:WRONLY|RDWR|CREAT|TRUNC|APPEND)\b/);
    }
  });
});

describe("SR1 who uses src/secret-refs", () => {
  /** The files of src/consent-command that T073 built; they get ready values as arguments. */
  const T073_FILES = [
    "src/consent-command/aggregator-options.ts",
    "src/consent-command/index.ts",
    "src/consent-command/read-bank-consent.ts",
    "src/consent-command/stored-document.ts",
    "src/consent-command/types.ts",
  ];
  const importers = moduleSources(".")
    .map(({ file, text }) => ({ file: posix.normalize(file), text }))
    .filter(
      ({ file, text }) =>
        !file.startsWith("src/secret-refs/") &&
        importSpecifiers(text).some((spec) => spec.includes("secret-refs")),
    )
    .map(({ file }) => file)
    .sort();

  it("outside src/consent-command, only src/alert-command/start.ts, src/backup-command/start.ts, src/check-command/start.ts, src/import-command/start.ts, src/loan-command/start.ts, src/planner-web/run.ts and src/push-command/command.ts import it", () => {
    expect(importers.filter((file) => !file.startsWith("src/consent-command/"))).toEqual([
      "src/alert-command/start.ts",
      "src/backup-command/start.ts",
      "src/check-command/start.ts",
      "src/import-command/start.ts",
      "src/loan-command/start.ts",
      "src/planner-web/run.ts",
      "src/push-command/command.ts",
    ]);
  });

  it("in src/consent-command at least one file imports it, and none of the files of T073", () => {
    expect(importers.some((file) => file.startsWith("src/consent-command/"))).toBe(true);
    expect(importers.filter((file) => T073_FILES.includes(file))).toEqual([]);
  });
});
