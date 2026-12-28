// T115 backup: exports (src/store/SPEC.md § Backup; § Acceptance criteria › Backup BU1). S3 (no new dependency, no
// import from another module) is checked for every source file of the module, a new one included, by
// tables.boundaries.test.ts and scenarios.exports.test.ts.
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards } from "../../tests/helpers/scenarios.js";
import type { MoneyResult } from "../core/index.js";
import type { Store, StoreBackup, StoreBackupError, StoreBackupOptions } from "./index.js";
import * as store from "./index.js";

installGuards();

describe("BU1 index.ts exports writeStoreBackup and its three types; Store keeps its fields", () => {
  it("StoreBackupOptions, StoreBackup and StoreBackupError are those of the SPEC (type checker)", () => {
    expectTypeOf<StoreBackupOptions>().toEqualTypeOf<{
      readonly storePath: string;
      readonly storeKey: Uint8Array;
      readonly backupDir: string;
      readonly backupKey: Uint8Array;
      readonly now: Date;
      readonly busyTimeoutMs: number;
      readonly maxStoreBytes: number;
    }>();
    expectTypeOf<StoreBackup>().toEqualTypeOf<{
      readonly fileName: string;
      readonly bytes: number;
    }>();
    expectTypeOf<StoreBackupError["kind"]>().toEqualTypeOf<
      | "same-key"
      | "directory-missing"
      | "store-missing"
      | "store-unreadable"
      | "not-a-store"
      | "store-too-large"
      | "wrong-key"
      | "damaged"
      | "already-exists"
      | "write-failed"
      | "schema-too-new"
    >();
    expectTypeOf<Extract<StoreBackupError, { kind: "schema-too-new" }>>().toEqualTypeOf<{
      readonly kind: "schema-too-new";
      readonly found: number;
      readonly supported: number;
    }>();
    expectTypeOf<
      keyof Exclude<StoreBackupError, { kind: "schema-too-new" }>
    >().toEqualTypeOf<"kind">();
  });

  it("writeStoreBackup is a function with the signature of the SPEC (type checker)", () => {
    expect(typeof store.writeStoreBackup).toBe("function");
    expectTypeOf(store.writeStoreBackup).parameters.toEqualTypeOf<[StoreBackupOptions]>();
    expectTypeOf(store.writeStoreBackup).returns.toEqualTypeOf<
      Promise<MoneyResult<StoreBackup, StoreBackupError>>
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
