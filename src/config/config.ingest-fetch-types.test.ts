// T066 config, criterion FS9 (src/config/SPEC.md § Acceptance criteria › Ingest fetch options):
// IngestFetchConfig is exported from src/config/index.ts with exactly the SPEC shape, SyncConfig is exactly
// times, timezone and the optional max_fetches_per_day, and in a loaded config ingest.fetch is frozen.
// The exact type of IngestConfig is checked in config.ingest-types.test.ts (FS1). The type assertions are
// compiled at test time against the project's tsconfig, so a type that differs from the SPEC fails this test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";
import { parseConfig } from "./index.js";

const VIRTUAL_FILE = "src/config/fs9-type-check.virtual.ts";

/** Compiles one check; only the types it needs are imported, so each check fails for its own reason. */
const errorsOf = (typeName: string, check: string) =>
  typeErrors(
    VIRTUAL_FILE,
    `import type { ${typeName} } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
${check}
export {};`,
  );

describe("FS9: the T066 types are exactly those of the SPEC", () => {
  it("IngestFetchConfig is exported from src/config/index.ts and has exactly the three required readonly number fields", () => {
    expect(
      errorsOf(
        "IngestFetchConfig",
        `const a: Equal<IngestFetchConfig, {
           readonly overlap_days: number;
           readonly first_fetch_days: number;
           readonly raw_retention_days: number;
         }> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);

  it("SyncConfig is exactly times, timezone and the optional max_fetches_per_day, all readonly", () => {
    expect(
      errorsOf(
        "SyncConfig",
        `const b: Equal<SyncConfig, {
           readonly times: readonly string[];
           readonly timezone: string;
           readonly max_fetches_per_day?: number;
         }> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);
});

describe("FS9: freezing", () => {
  it("in a loaded config with F, ingest.fetch is frozen", () => {
    const input = setAt(validConfig(), "ingest.fetch", {
      overlap_days: 10,
      first_fetch_days: 90,
      raw_retention_days: 30,
    });
    const { fetch } = valueOf(parseConfig(input, "/synthetic/instance.json")).ingest;
    expect(fetch).toBeDefined();
    expect(Object.isFrozen(fetch)).toBe(true);
  });
});
