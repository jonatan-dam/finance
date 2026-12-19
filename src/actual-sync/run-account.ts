// One account of a run (SPEC.md § Connection › Order of a run, step 4, and › What a finished account
// returns): read, plan, write, send to the server and read back.
import { actualBalance } from "./balance.js";
import { attempt, type Attempt, type CallClient } from "./client-calls.js";
import { planPush } from "./plan.js";
import type {
  ActualClient,
  ActualEntry,
  PushAccountOutcome,
  PushCounts,
  PushPlan,
  PushRunAccount,
  PushRunOptions,
  PushTarget,
} from "./types.js";

/** Either the account is finished without a write, or there is a plan to carry out. */
type Planned =
  | { readonly outcome: PushAccountOutcome }
  | { readonly outcome: null; readonly plan: PushPlan };

const countsOf = (plan: PushPlan): PushCounts => ({
  creates: plan.creates.length,
  updates: plan.updates.length,
  deletes: plan.deletes.length,
});

const operations = ({ creates, updates, deletes }: PushCounts): number =>
  creates + updates + deletes;

/** Plans the account and decides whether anything is written. Only a push with changes gives a plan. */
function planAccount(
  target: PushTarget,
  account: PushRunAccount,
  entries: readonly ActualEntry[],
  { mode, maxDeletes }: PushRunOptions,
): Planned {
  const { accountId } = target;
  const planned = planPush(target, account.records, entries, account.pushed);
  if (!planned.ok) return { outcome: { accountId, status: "invalid", error: planned.error } };

  const plan = planned.value;
  const { kept, pushedAfter: pushed } = plan;
  const counts = countsOf(plan);
  if (counts.deletes > maxDeletes) {
    return { outcome: { accountId, status: "too-many-deletes", counts } };
  }
  if (mode !== "push") return { outcome: { accountId, status: "planned", counts, kept } };
  if (operations(counts) === 0) {
    const balance = actualBalance(entries);
    return {
      outcome: { accountId, status: "done", counts, kept, pushed, balance, differences: 0 },
    };
  }
  return { outcome: null, plan };
}

/** The outcome of a carried-out plan. `entries` is what the account holds after the sync. */
function finishedAccount(
  plan: PushPlan,
  account: PushRunAccount,
  entries: readonly ActualEntry[],
): PushAccountOutcome {
  const { target, creates, kept, pushedAfter } = plan;
  // A created id without an entry must not be saved: the next run would take it for one that the user
  // deleted, and the purchase would stay missing.
  const present = new Set(entries.map((e) => e.importedId));
  const missing = new Set(creates.map((c) => c.importedId).filter((id) => !present.has(id)));
  const pushed = pushedAfter.filter((id) => !missing.has(id));

  const again = planPush(target, account.records, entries, pushed);
  // The same records gave a plan before, so this stops the run as `unexpected`.
  if (!again.ok) throw new Error("no plan at the read-back");
  return {
    accountId: target.accountId,
    status: "done",
    counts: countsOf(plan),
    kept,
    pushed,
    balance: actualBalance(entries),
    differences: operations(countsOf(again.value)),
  };
}

/** Handles one target. Gives its outcome, or why the run has to stop. */
export async function runAccount(
  client: ActualClient,
  call: CallClient,
  target: PushTarget,
  account: PushRunAccount,
  options: PushRunOptions,
): Promise<Attempt<PushAccountOutcome>> {
  const { accountId, actualAccountId } = target;
  const readEntries = (step: "entries" | "read-back") =>
    call(
      step,
      accountId,
      () => client.entries(actualAccountId),
      (list) => list.length,
    );

  const before = await readEntries("entries");
  if (!before.ok) return before;
  const planned = attempt("plan", accountId, () =>
    planAccount(target, account, before.value, options),
  );
  if (!planned.ok) return planned;
  if (planned.value.outcome !== null) return { ok: true, value: planned.value.outcome };

  // Only a push gets here. Creates go first: a missing purchase is worse than one too many.
  const { plan } = planned.value;
  const { creates, updates, deletes } = plan;
  if (creates.length > 0) {
    const created = await call(
      "create",
      accountId,
      () => client.create(actualAccountId, creates),
      () => creates.length,
    );
    if (!created.ok) return created;
  }
  for (const update of updates) {
    const updated = await call(
      "update",
      accountId,
      () => client.update(update),
      () => 1,
    );
    if (!updated.ok) return updated;
  }
  for (const entry of deletes) {
    const removed = await call(
      "remove",
      accountId,
      () => client.remove(entry),
      () => 1,
    );
    if (!removed.ok) return removed;
  }
  const synced = await call(
    "sync",
    accountId,
    () => client.sync(),
    () => null,
  );
  if (!synced.ok) return synced;

  const after = await readEntries("read-back");
  if (!after.ok) return after;
  return attempt("read-back", accountId, () => finishedAccount(plan, account, after.value));
}
