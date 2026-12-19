// T048 Actual push: the types and signatures of src/actual-sync/SPEC.md § Public API › Push (acceptance
// criterion P13). The checks are made by the type checker (`pnpm typecheck`), so they pass against the
// interface stubs too and guard the implementation. Which names are exported is checked in
// push.boundaries.test.ts.
import { describe, expect, it } from "vitest";
import type { AccountConfig } from "../config/index.js";
import type { IsoDate, Money } from "../core/index.js";
import type { IngestRecord } from "../ingest/index.js";
import type {
  ActualAccount,
  ActualBalance,
  actualBalance,
  ActualEntry,
  EntryCreate,
  EntryDelete,
  EntryUpdate,
  KeptEntry,
  planPush,
  PushAccountConfig,
  PushAccountIssue,
  PushError,
  PushPlan,
  PushRecord,
  PushResult,
  PushTarget,
  resolvePushTargets,
} from "./index.js";

// True only for identical types, readonly and optional modifiers included.
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T defers the comparison
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("P13 the exported types are exactly those of the SPEC (checked by the type checker)", () => {
  it("PushAccountConfig, ActualAccount, PushTarget and PushAccountIssue", () => {
    const config: Equal<
      PushAccountConfig,
      {
        readonly id: string;
        readonly actual?: { readonly account_id: string; readonly start_date: IsoDate };
      }
    > = true;
    const account: Equal<
      ActualAccount,
      { readonly actualAccountId: string; readonly closed: boolean }
    > = true;
    const target: Equal<
      PushTarget,
      {
        readonly accountId: string;
        readonly actualAccountId: string;
        readonly startDate: IsoDate;
      }
    > = true;
    const issue: Equal<
      PushAccountIssue,
      { readonly accountId: string; readonly reason: "unmapped" | "not-found" | "closed" }
    > = true;
    expect([config, account, target, issue]).toEqual([true, true, true, true]);
  });

  it("PushRecord and ActualEntry", () => {
    const record: Equal<
      PushRecord,
      {
        readonly id: string;
        readonly accountId: string;
        readonly status: "pending" | "booked" | "vanished";
        readonly amount: Money;
        readonly bookingDate: IsoDate | null;
        readonly transactionDate: IsoDate;
        readonly description: string;
      }
    > = true;
    const entry: Equal<
      ActualEntry,
      {
        readonly actualId: string;
        readonly importedId: string | null;
        readonly amount: Money;
        readonly date: IsoDate;
        readonly cleared: boolean;
        readonly reconciled: boolean;
        readonly split: boolean;
        readonly transfer: boolean;
      }
    > = true;
    expect([record, entry]).toEqual([true, true]);
  });

  it("EntryCreate, EntryUpdate, EntryDelete and KeptEntry", () => {
    const create: Equal<
      EntryCreate,
      {
        readonly importedId: string;
        readonly date: IsoDate;
        readonly amount: Money;
        readonly payeeName: string | null;
        readonly cleared: boolean;
      }
    > = true;
    const update: Equal<
      EntryUpdate,
      {
        readonly actualId: string;
        readonly importedId: string;
        readonly changes: {
          readonly date?: IsoDate;
          readonly amount?: Money;
          readonly cleared?: boolean;
        };
      }
    > = true;
    const remove: Equal<EntryDelete, { readonly actualId: string; readonly importedId: string }> =
      true;
    const kept: Equal<
      KeptEntry,
      {
        readonly importedId: string;
        readonly reason: "duplicate" | "locked" | "split" | "transfer" | "deleted";
      }
    > = true;
    expect([create, update, remove, kept]).toEqual([true, true, true, true]);
  });

  it("PushPlan, PushError, PushResult and ActualBalance", () => {
    const plan: Equal<
      PushPlan,
      {
        readonly target: PushTarget;
        readonly creates: readonly EntryCreate[];
        readonly updates: readonly EntryUpdate[];
        readonly deletes: readonly EntryDelete[];
        readonly kept: readonly KeptEntry[];
        readonly pushedAfter: readonly string[];
      }
    > = true;
    const error: Equal<
      PushError,
      | { readonly kind: "account-mismatch"; readonly index: number }
      | { readonly kind: "duplicate-record"; readonly index: number }
      | { readonly kind: "missing-booking-date"; readonly index: number }
      | {
          readonly kind: "invalid-date";
          readonly source: "record" | "target";
          readonly index: number | null;
        }
    > = true;
    const result: Equal<
      PushResult<PushPlan>,
      | { readonly ok: true; readonly value: PushPlan }
      | { readonly ok: false; readonly error: PushError }
    > = true;
    const balance: Equal<ActualBalance, { readonly cleared: Money; readonly uncleared: Money }> =
      true;
    expect([plan, error, result, balance]).toEqual([true, true, true, true]);
  });

  it("the signatures of resolvePushTargets, planPush and actualBalance", () => {
    const resolve: Equal<
      typeof resolvePushTargets,
      (
        accounts: readonly PushAccountConfig[],
        actualAccounts: readonly ActualAccount[],
      ) => { readonly targets: readonly PushTarget[]; readonly issues: readonly PushAccountIssue[] }
    > = true;
    const plan: Equal<
      typeof planPush,
      (
        target: PushTarget,
        records: readonly PushRecord[],
        entries: readonly ActualEntry[],
        pushed: readonly string[],
      ) => PushResult<PushPlan>
    > = true;
    const balance: Equal<typeof actualBalance, (entries: readonly ActualEntry[]) => ActualBalance> =
      true;
    expect([resolve, plan, balance]).toEqual([true, true, true]);
  });

  it("an AccountConfig is a PushAccountConfig, and ingest's IngestRecord is a PushRecord", () => {
    const account: AccountConfig extends PushAccountConfig ? true : false = true;
    const record: IngestRecord extends PushRecord ? true : false = true;
    expect([account, record]).toEqual([true, true]);
  });
});
