// Plans the push of one account (SPEC.md § Push › Planning rules; ADR 0014). Rule numbers refer to that
// section. Pure: nothing here talks to the Actual server.
import type { IsoDate, Money } from "../core/index.js";
import type {
  ActualEntry,
  EntryCreate,
  EntryDelete,
  EntryUpdate,
  KeptEntry,
  PushPlan,
  PushRecord,
  PushResult,
  PushTarget,
} from "./types.js";
import { validate } from "./validate.js";

/** What to do for one record. */
type Decision =
  | { readonly op: "nothing" }
  | { readonly op: "create"; readonly create: EntryCreate }
  | { readonly op: "update"; readonly update: EntryUpdate }
  | { readonly op: "delete"; readonly delete: EntryDelete }
  | { readonly op: "keep"; readonly reason: KeptEntry["reason"] };

/** The fields of an entry that the app owns. */
type OwnedFields = { readonly date: IsoDate; readonly amount: Money; readonly cleared: boolean };

const NOTHING: Decision = { op: "nothing" };

/** The values a pending or booked record has in Actual (§ Values). */
function ownedFields(record: PushRecord): OwnedFields {
  const cleared = record.status === "booked";
  // `validate` has refused a booked record without a booking date; the null check is for the type checker.
  const date = cleared && record.bookingDate !== null ? record.bookingDate : record.transactionDate;
  return { date, amount: record.amount, cleared };
}

/** The fields of `entry` that differ from `wanted`; a field that is equal has no key. */
function differences(entry: ActualEntry, wanted: OwnedFields): EntryUpdate["changes"] {
  return {
    ...(entry.date !== wanted.date && { date: wanted.date }),
    ...(entry.amount !== wanted.amount && { amount: wanted.amount }),
    ...(entry.cleared !== wanted.cleared && { cleared: wanted.cleared }),
  };
}

/** Rule 2 for one record. The order of the branches is the behaviour: the first that applies decides. */
function decide(
  record: PushRecord,
  entries: readonly ActualEntry[],
  startDate: IsoDate,
  wasPushed: boolean,
): Decision {
  const importedId = record.id;
  const [entry] = entries;

  // 2.1 Several entries.
  if (entries.length > 1) return { op: "keep", reason: "duplicate" };

  // 2.2 One entry, vanished record.
  if (entry !== undefined && record.status === "vanished") {
    if (entry.reconciled) return { op: "keep", reason: "locked" };
    if (entry.split) return { op: "keep", reason: "split" };
    if (entry.transfer) return { op: "keep", reason: "transfer" };
    return { op: "delete", delete: { actualId: entry.actualId, importedId } };
  }

  // 2.3 One entry, pending or booked record.
  if (entry !== undefined) {
    const changes = differences(entry, ownedFields(record));
    if (Object.keys(changes).length === 0) return NOTHING;
    if (entry.reconciled) return { op: "keep", reason: "locked" };
    if (entry.split) return { op: "keep", reason: "split" };
    if (entry.transfer && changes.amount !== undefined) return { op: "keep", reason: "transfer" };
    return { op: "update", update: { actualId: entry.actualId, importedId, changes } };
  }

  // 2.4 No entry, vanished record.
  if (record.status === "vanished") return NOTHING;

  // 2.5 No entry, before the start date.
  const { date, amount, cleared } = ownedFields(record);
  if (date < startDate) return NOTHING;

  // 2.6 No entry, but pushed before: the user deleted or moved it.
  if (wasPushed) return { op: "keep", reason: "deleted" };

  // 2.7 No entry otherwise.
  const payeeName = record.description === "" ? null : record.description;
  return { op: "create", create: { importedId, date, amount, payeeName, cleared } };
}

/** The entries by `importedId`; entries without one never belong to the app. */
function groupByImportedId(entries: readonly ActualEntry[]): ReadonlyMap<string, ActualEntry[]> {
  const groups = new Map<string, ActualEntry[]>();
  for (const entry of entries) {
    if (entry.importedId === null) continue;
    const group = groups.get(entry.importedId);
    if (group === undefined) groups.set(entry.importedId, [entry]);
    else group.push(entry);
  }
  return groups;
}

/** Code-unit order; the ids compared here are distinct. */
const byCodeUnit = (a: string, b: string) => (a < b ? -1 : 1);

/** Plans one account. `entries` is every entry in the Actual account; `pushed` is the last list saved for this target. Pure. */
export function planPush(
  target: PushTarget,
  records: readonly PushRecord[],
  entries: readonly ActualEntry[],
  pushed: readonly string[],
): PushResult<PushPlan> {
  const error = validate(target, records);
  if (error !== null) return { ok: false, error };

  const entriesById = groupByImportedId(entries);
  const pushedBefore = new Set(pushed);
  const pushedAfter = new Set(pushed);
  const creates: EntryCreate[] = [];
  const updates: EntryUpdate[] = [];
  const deletes: EntryDelete[] = [];
  const kept: KeptEntry[] = [];

  // Sorted by id, so that every list in the plan is too.
  for (const record of [...records].sort((a, b) => byCodeUnit(a.id, b.id))) {
    const { id } = record;
    const own = entriesById.get(id) ?? [];
    const decision = decide(record, own, target.startDate, pushedBefore.has(id));

    if (decision.op === "create") creates.push(decision.create);
    else if (decision.op === "update") updates.push(decision.update);
    else if (decision.op === "delete") deletes.push(decision.delete);
    else if (decision.op === "keep") kept.push({ importedId: id, reason: decision.reason });

    // Rule 3: the next `pushed` list.
    const isGone = decision.op === "delete" || (own.length === 0 && record.status === "vanished");
    if (isGone) pushedAfter.delete(id);
    else if (own.length > 0 || decision.op === "create") pushedAfter.add(id);
  }

  return {
    ok: true,
    value: {
      target,
      creates,
      updates,
      deletes,
      kept,
      pushedAfter: [...pushedAfter].sort(byCodeUnit),
    },
  };
}
