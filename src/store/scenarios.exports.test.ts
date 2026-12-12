// T015 scenarios: exports, port-type compatibility, boundaries and the placeholder fact
// (src/store/SPEC.md § Acceptance criteria › Scenarios, Schema and Encryption (T015) › Exports and
// boundaries S1–S3; › Facts S39). The import half of S3 (node:sqlite allowed, no planner or
// planner-web import) is checked over every store source by tables.boundaries.test.ts.
import { readFileSync } from "node:fs";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { MoneyResult } from "../core/index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { moduleSources, importSpecifiers } from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson, repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, keyK, tempDir } from "../../tests/helpers/scenarios.js";
import * as store from "./index.js";
// Type-only imports: these fail `pnpm typecheck` if a SPEC type is not exported from index.ts (S1).
import type {
  BaselineReadError,
  BaselineSource,
  BaselineSourceOptions,
  OpenStoreOptions,
  RepositoryError,
  ScenarioRecord,
  ScenarioRepository,
  Store,
  StoreOpenError,
} from "./index.js";

installGuards();

// ---- S2: local copies of the five port types of src/planner-web/SPEC.md § Local server ----
// Copied by hand with a "Pw" prefix; this file imports nothing from planner or planner-web.

export type PwScenarioRecord = {
  readonly id: string;
  readonly revision: number;
  readonly document: unknown;
};

export type PwRepositoryError =
  | { readonly kind: "not-found" }
  | { readonly kind: "already-exists" }
  | { readonly kind: "revision-conflict" }
  | { readonly kind: "storage" };

export type PwScenarioRepository = {
  list(): Promise<MoneyResult<readonly PwScenarioRecord[], PwRepositoryError>>;
  get(id: string): Promise<MoneyResult<PwScenarioRecord, PwRepositoryError>>;
  create(id: string, document: unknown): Promise<MoneyResult<PwScenarioRecord, PwRepositoryError>>;
  update(
    id: string,
    revision: number,
    document: unknown,
  ): Promise<MoneyResult<PwScenarioRecord, PwRepositoryError>>;
  remove(id: string, revision: number): Promise<MoneyResult<null, PwRepositoryError>>;
};

export type PwBaselineReadError =
  | { readonly kind: "missing" }
  | { readonly kind: "unreadable" }
  | { readonly kind: "invalid-json" };

export type PwBaselineSource = () => Promise<MoneyResult<unknown, PwBaselineReadError>>;

/** Compiles only if A and B are assignable to each other. */
function mutuallyAssignable<A, B>(
  check: [A] extends [B] ? ([B] extends [A] ? true : never) : never,
): true {
  return check;
}

describe("S1 Exports: src/store/index.ts exports the Scenarios names of the SPEC", () => {
  it("exports openStore and createBaselineSource as functions", () => {
    expect(typeof store.openStore).toBe("function");
    expect(typeof store.createBaselineSource).toBe("function");
  });

  it("exports the nine Scenarios types (checked by the type checker)", () => {
    type All = [
      ScenarioRecord,
      RepositoryError,
      ScenarioRepository,
      BaselineReadError,
      BaselineSource,
      OpenStoreOptions,
      StoreOpenError,
      Store,
      BaselineSourceOptions,
    ];
    const count: All["length"] = 9;
    expect(count).toBe(9);
  });

  it("StoreOpenError has exactly the four SPEC kinds and corrupt the two reasons (type checker)", () => {
    const kinds: Record<StoreOpenError["kind"], true> = {
      "open-failed": true,
      "schema-too-new": true,
      "wrong-key": true,
      corrupt: true,
    };
    const reasons: Record<Extract<StoreOpenError, { kind: "corrupt" }>["reason"], true> = {
      "unknown-tables": true,
      "missing-key-check": true,
    };
    expect(Object.keys(kinds)).toHaveLength(4);
    expect(Object.keys(reasons)).toHaveLength(2);
  });

  it("the store functions have the SPEC signatures (type checker)", () => {
    expectTypeOf(store.openStore).parameters.toEqualTypeOf<[OpenStoreOptions]>();
    expectTypeOf(store.openStore).returns.toEqualTypeOf<
      Promise<MoneyResult<Store, StoreOpenError>>
    >();
    expectTypeOf(store.createBaselineSource).parameters.toEqualTypeOf<[BaselineSourceOptions]>();
    expectTypeOf(store.createBaselineSource).returns.toEqualTypeOf<BaselineSource>();
    expectTypeOf<Store["scenarios"]>().toEqualTypeOf<ScenarioRepository>();
    expectTypeOf<Store["close"]>().toEqualTypeOf<() => void>();
  });

  it("calling the store functions does not throw 'not implemented'", async () => {
    const dir = tempDir();
    const r = await store.openStore({
      path: `${dir}/store/app.db`,
      key: keyK(),
      busyTimeoutMs: 1_000,
      maxScenarioBytes: 65_536,
    });
    if (r.ok) r.value.close();
    expect(
      typeof store.createBaselineSource({ path: `${dir}/baseline.json`, maxBytes: 1_024 }),
    ).toBe("function");
  });
});

describe("S2 Port types: each of the five is mutually assignable with planner-web's copy", () => {
  it("ScenarioRecord, RepositoryError, ScenarioRepository, BaselineReadError, BaselineSource", () => {
    // Each call compiles only if the two types are assignable both ways (`pnpm typecheck`).
    expect(mutuallyAssignable<ScenarioRecord, PwScenarioRecord>(true)).toBe(true);
    expect(mutuallyAssignable<RepositoryError, PwRepositoryError>(true)).toBe(true);
    expect(mutuallyAssignable<ScenarioRepository, PwScenarioRepository>(true)).toBe(true);
    expect(mutuallyAssignable<BaselineReadError, PwBaselineReadError>(true)).toBe(true);
    expect(mutuallyAssignable<BaselineSource, PwBaselineSource>(true)).toBe(true);
  });

  it("a Store's scenarios fit where planner-web expects its ScenarioRepository (type checker)", () => {
    const accept = (repo: PwScenarioRepository): PwScenarioRepository => repo;
    const fromStore = (s: Store): PwScenarioRepository => accept(s.scenarios);
    expect(typeof fromStore).toBe("function");
  });
});

describe("S3 Boundaries: no planner or planner-web import, no new dependency", () => {
  it("no store source imports planner or planner-web, by any relative path", () => {
    for (const { file, text } of moduleSources("store"))
      for (const spec of importSpecifiers(text))
        expect(spec, `${file}: import "${spec}"`).not.toMatch(/planner/);
  });

  it("this test file declares the port types itself and imports nothing from planner or planner-web", () => {
    const self = readFileSync(repoPath("src/store/scenarios.exports.test.ts"), "utf8");
    for (const spec of importSpecifiers(self)) expect(spec).not.toMatch(/planner/);
  });

  it("package.json has no SQLite or crypto dependency (node:sqlite and node:crypto are built in)", () => {
    const pkg = readJson("package.json") as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const names = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ];
    for (const name of names)
      expect(name).not.toMatch(/sqlite|sqlcipher|better-sqlite|crypto|sodium/i);
  });
});

describe("S39 Facts: data/facts.json has the placeholder fact node.sqlite.stability", () => {
  it("node.sqlite.stability exists (value and label not asserted)", () => {
    const ids = (readJson("data/facts.json") as { facts: { id: string }[] }).facts.map((f) => f.id);
    expect(ids).toContain("node.sqlite.stability");
  });
});
