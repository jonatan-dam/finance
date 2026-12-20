// T050 Actual connection: the types and signatures of src/actual-sync/SPEC.md § Public API › Connection
// (acceptance criteria C1 and, for `redirected`, L1). The checks are made by the type checker (`pnpm typecheck`), so they pass
// against the interface stubs too and guard the implementation. Which names are exported is checked in
// push.boundaries.test.ts.
import { describe, expect, it } from "vitest";
import type {
  ActualAccount,
  ActualBalance,
  ActualClient,
  ActualClientErrorKind,
  ActualEntry,
  ClientResult,
  EntryCreate,
  EntryDelete,
  EntryUpdate,
  KeptEntry,
  PushAccountConfig,
  PushAccountIssue,
  PushAccountOutcome,
  PushCounts,
  PushError,
  PushLogEntry,
  PushRecord,
  PushRun,
  PushRunAccount,
  PushRunOptions,
  PushStep,
  runPush,
} from "./index.js";

// True only for identical types, readonly and optional modifiers included.
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T defers the comparison
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("C1 the Connection types are exactly those of the SPEC (checked by the type checker)", () => {
  it("ActualClientErrorKind (with redirected, L1), ClientResult and PushStep", () => {
    const kind: Equal<
      ActualClientErrorKind,
      | "unreachable"
      | "redirected"
      | "timeout"
      | "unauthorized"
      | "budget-not-found"
      | "password-required"
      | "wrong-password"
      | "incompatible"
      | "invalid-response"
      | "busy"
      | "work-folder"
      | "cleanup-failed"
      | "failed"
    > = true;
    const result: Equal<
      ClientResult<number>,
      | { readonly ok: true; readonly value: number }
      | { readonly ok: false; readonly error: ActualClientErrorKind }
    > = true;
    const step: Equal<
      PushStep,
      | "open"
      | "accounts"
      | "entries"
      | "plan"
      | "create"
      | "update"
      | "remove"
      | "sync"
      | "read-back"
      | "close"
    > = true;
    expect([kind, result, step]).toEqual([true, true, true]);
  });

  it("ActualClient", () => {
    const client: Equal<
      ActualClient,
      {
        open(): Promise<ClientResult<{ readonly serverVersion: string | null }>>;
        accounts(): Promise<ClientResult<readonly ActualAccount[]>>;
        entries(actualAccountId: string): Promise<ClientResult<readonly ActualEntry[]>>;
        create(
          actualAccountId: string,
          creates: readonly EntryCreate[],
        ): Promise<ClientResult<null>>;
        update(update: EntryUpdate): Promise<ClientResult<null>>;
        remove(entry: EntryDelete): Promise<ClientResult<null>>;
        sync(): Promise<ClientResult<null>>;
        close(): Promise<ClientResult<null>>;
      }
    > = true;
    expect(client).toBe(true);
  });

  it("PushRunAccount, PushRunOptions and PushCounts", () => {
    const account: Equal<
      PushRunAccount,
      {
        readonly config: PushAccountConfig;
        readonly records: readonly PushRecord[];
        readonly pushed: readonly string[];
      }
    > = true;
    const options: Equal<
      PushRunOptions,
      { readonly mode: "push" | "preview"; readonly maxDeletes: number }
    > = true;
    const counts: Equal<
      PushCounts,
      { readonly creates: number; readonly updates: number; readonly deletes: number }
    > = true;
    expect([account, options, counts]).toEqual([true, true, true]);
  });

  it("PushAccountOutcome", () => {
    const outcome: Equal<
      PushAccountOutcome,
      | {
          readonly accountId: string;
          readonly status: "done";
          readonly counts: PushCounts;
          readonly kept: readonly KeptEntry[];
          readonly pushed: readonly string[];
          readonly balance: ActualBalance;
          readonly differences: number;
        }
      | {
          readonly accountId: string;
          readonly status: "planned";
          readonly counts: PushCounts;
          readonly kept: readonly KeptEntry[];
        }
      | { readonly accountId: string; readonly status: "invalid"; readonly error: PushError }
      | {
          readonly accountId: string;
          readonly status: "too-many-deletes";
          readonly counts: PushCounts;
        }
      | { readonly accountId: string; readonly status: "not-done" }
    > = true;
    expect(outcome).toBe(true);
  });

  it("PushRun and PushLogEntry", () => {
    const run: Equal<
      PushRun,
      {
        readonly serverVersion: string | null;
        readonly stopped: {
          readonly step: PushStep;
          readonly accountId: string | null;
          readonly error: ActualClientErrorKind | "unexpected";
        } | null;
        readonly closeError: ActualClientErrorKind | "unexpected" | null;
        readonly issues: readonly PushAccountIssue[];
        readonly accounts: readonly PushAccountOutcome[];
      }
    > = true;
    const entry: Equal<
      PushLogEntry,
      {
        readonly step: PushStep;
        readonly accountId: string | null;
        readonly count: number | null;
        readonly error: ActualClientErrorKind | "unexpected" | null;
      }
    > = true;
    expect([run, entry]).toEqual([true, true]);
  });

  it("the signature of runPush", () => {
    const signature: Equal<
      typeof runPush,
      (
        client: ActualClient,
        accounts: readonly PushRunAccount[],
        options: PushRunOptions,
        log?: (entry: PushLogEntry) => void,
      ) => Promise<PushRun>
    > = true;
    expect(signature).toBe(true);
  });
});
