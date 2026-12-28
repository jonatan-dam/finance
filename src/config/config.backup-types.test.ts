// T117 config, criterion BK10 (src/config/SPEC.md § Acceptance criteria › Backup options):
// BackupConfig is exported from src/config/index.ts with exactly the SPEC shape, InstanceConfig has the
// new optional readonly field, and in a loaded config the section is frozen.
// The type assertions are compiled at test time against the project's tsconfig, so a type that differs
// from the SPEC fails this test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";
import { parseConfig } from "./index.js";

const VIRTUAL_FILE = "src/config/bk10-type-check.virtual.ts";

/** Compiles one check; only the types it needs are imported, so each check fails for its own reason. */
const errorsOf = (typeNames: string, check: string) =>
  typeErrors(
    VIRTUAL_FILE,
    `import type { ${typeNames} } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
${check}
export {};`,
  );

describe("BK10: the T117 types are exactly those of the SPEC", () => {
  it("BackupConfig is exported from src/config/index.ts and is exactly { readonly dir: string; readonly key_ref: SecretRef }", () => {
    expect(
      errorsOf(
        "BackupConfig, SecretRef",
        `const a: Equal<BackupConfig, { readonly dir: string; readonly key_ref: SecretRef }> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);

  // With exactOptionalPropertyTypes, Pick keeps "readonly" and "?", so Equal sees both.
  it("InstanceConfig has readonly backup?: BackupConfig", () => {
    expect(
      errorsOf(
        "BackupConfig, InstanceConfig",
        `const b: Equal<Pick<InstanceConfig, "backup">, { readonly backup?: BackupConfig }> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);
});

describe("BK10: freezing", () => {
  it("in a loaded config with B, the returned backup is frozen", () => {
    const input = setAt(validConfig(), "backup", {
      dir: "/var/lib/example-app/backups",
      key_ref: "secret:backup-key",
    });
    const { backup } = valueOf(parseConfig(input, "/synthetic/instance.json"));
    expect(backup).toBeDefined();
    expect(Object.isFrozen(backup)).toBe(true);
  });
});
