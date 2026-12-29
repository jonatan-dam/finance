// T116 restore: exports (src/store/SPEC.md § Restore; § Acceptance criteria › Restore RS1). S3 (no new dependency, no
// import from another module) is checked for every source file of the module, a new one included, by
// tables.boundaries.test.ts and scenarios.exports.test.ts.
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards } from "../../tests/helpers/scenarios.js";
import type { MoneyResult } from "../core/index.js";
import type { Store, StoreRestore, StoreRestoreError, StoreRestoreOptions } from "./index.js";
import * as store from "./index.js";

installGuards();

describe("RS1 index.ts exports restoreStoreBackup and its three types; Store keeps its fields", () => {
  it("StoreRestoreOptions, StoreRestore and StoreRestoreError are those of the SPEC (type checker)", () => {
    expectTypeOf<StoreRestoreOptions>().toEqualTypeOf<{
      readonly backupPath: string;
      readonly storePath: string;
      readonly backupKey: Uint8Array;
      readonly storeKey: Uint8Array;
      readonly maxStoreBytes: number;
    }>();
    expectTypeOf<StoreRestore>().toEqualTypeOf<{ readonly bytes: number }>();
    expectTypeOf<StoreRestoreError["kind"]>().toEqualTypeOf<
      | "same-key"
      | "directory-missing"
      | "already-exists"
      | "journal-exists"
      | "backup-missing"
      | "backup-unreadable"
      | "backup-too-large"
      | "not-a-backup"
      | "backup-not-opened"
      | "not-a-store"
      | "wrong-store-key"
      | "damaged"
      | "write-failed"
      | "format-too-new"
      | "schema-too-new"
    >();
    expectTypeOf<Extract<StoreRestoreError, { kind: "format-too-new" }>>().toEqualTypeOf<{
      readonly kind: "format-too-new";
      readonly found: number;
      readonly supported: number;
    }>();
    expectTypeOf<Extract<StoreRestoreError, { kind: "schema-too-new" }>>().toEqualTypeOf<{
      readonly kind: "schema-too-new";
      readonly found: number;
      readonly supported: number;
    }>();
    expectTypeOf<
      keyof Exclude<StoreRestoreError, { kind: "format-too-new" | "schema-too-new" }>
    >().toEqualTypeOf<"kind">();
  });

  it("restoreStoreBackup is a function with the signature of the SPEC (type checker)", () => {
    expect(typeof store.restoreStoreBackup).toBe("function");
    expectTypeOf(store.restoreStoreBackup).parameters.toEqualTypeOf<[StoreRestoreOptions]>();
    expectTypeOf(store.restoreStoreBackup).returns.toEqualTypeOf<
      Promise<MoneyResult<StoreRestore, StoreRestoreError>>
    >();
  });

  it("Store has the same fields as before, loanBalances (T128) and investmentEntries (T137), in the type and in an open store", async () => {
    expectTypeOf<keyof Store>().toEqualTypeOf<
      | "scenarios"
      | "pushedLists"
      | "imports"
      | "consents"
      | "sentAlerts"
      | "loanBalances"
      | "investmentEntries"
      | "close"
    >();
    const { store: open } = await freshStore();
    expect(Object.keys(open).sort()).toEqual([
      "close",
      "consents",
      "imports",
      "investmentEntries",
      "loanBalances",
      "pushedLists",
      "scenarios",
      "sentAlerts",
    ]);
  });
});
