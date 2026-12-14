// planImport (SPEC.md § Pending to booked, steps 1–5; § Keys › Record id and § Amounts, T024;
// ADR 0009). Pure: no I/O, no clock.
import type { FetchBatch, IsoDate, Money } from "../core/index.js";
import { abs, compare, sign, subtract, withinTolerance } from "../core/index.js";
import { daysBetween } from "./dates.js";
import { byCodeUnits, keyBooked, keyPending, recordId, stableIdOf, type Keyed } from "./keys.js";
import { validate } from "./validate.js";
import type {
  ImportPlan,
  IngestEvent,
  IngestRecord,
  IngestResult,
  IngestRules,
  TransactionSnapshot,
} from "./types.js";

const EVENT_ORDER: Readonly<Record<IngestEvent["kind"], number>> = {
  booked: 0,
  "booked-changed": 1,
  "pending-changed": 2,
  "pending-vanished": 3,
  "pending-revived": 4,
  "pending-stale": 5,
};

function snapshot(t: TransactionSnapshot): TransactionSnapshot {
  return {
    amount: t.amount,
    bookingDate: t.bookingDate,
    transactionDate: t.transactionDate,
    description: t.description,
  };
}

/** The delivered values a transition, insert or pending update copies into a record. */
function delivered(k: Keyed) {
  return {
    amount: k.item.amount,
    bookingDate: k.item.bookingDate,
    transactionDate: k.item.transactionDate,
    description: k.item.description,
    fields: k.item.fields,
    rawRef: k.item.rawRef,
    lastSeen: k.fp,
  };
}

/** Tie-break of SPEC step 2.3: smallest amount difference, earliest transactionDate, smallest id. */
function bestCandidate(
  candidates: readonly IngestRecord[],
  amount: Money,
): IngestRecord | undefined {
  const sorted = [...candidates].sort(
    (a, b) =>
      compare(abs(subtract(amount, a.amount)), abs(subtract(amount, b.amount))) ||
      byCodeUnits(a.transactionDate, b.transactionDate) ||
      byCodeUnits(a.id, b.id),
  );
  return sorted[0];
}

/** Plans one batch against the stored records of the same account; `asOf` is today's date. */
export function planImport(
  stored: readonly IngestRecord[],
  batch: FetchBatch,
  rules: IngestRules,
  asOf: IsoDate,
): IngestResult<ImportPlan> {
  // Step 1: validate everything, including items step 1a leaves out.
  const error = validate(stored, batch, rules, asOf);
  if (error !== null) return { ok: false, error };

  // Working state: stored records plus this plan's inserts, by id.
  const work = new Map<string, IngestRecord>();
  for (const r of stored) work.set(r.id, r);
  const storedIds = new Set(work.keys());
  const changed = new Set<string>();
  const matched = new Set<string>();
  const events: IngestEvent[] = [];
  const put = (r: IngestRecord): void => {
    work.set(r.id, r);
    if (storedIds.has(r.id)) changed.add(r.id);
  };
  // A new record gets its key as id, or the reuse suffix when that id is taken by a stored record
  // or an earlier insert (T024). `work` holds exactly those, so an insert never collides.
  const insert = (r: Omit<IngestRecord, "id">, key: string): string => {
    const id = recordId(key, (taken) => work.has(taken));
    work.set(id, { id, ...r });
    return id;
  };
  const records = (): IngestRecord[] => [...work.values()];
  const isOpen = (r: IngestRecord): boolean => r.status === "pending" || r.status === "vanished";

  // Step 1a: booked items outside the window are left out before ordinals are numbered.
  const { from, to } = batch.window;
  const bookedItems = batch.transactions.filter(
    (t) =>
      t.status === "booked" &&
      t.bookingDate !== null &&
      t.bookingDate >= from &&
      t.bookingDate <= to,
  );
  const pendingItems = batch.transactions.filter((t) => t.status === "pending");

  const transition = (r: IngestRecord, k: Keyed): void => {
    const from = r.status === "vanished" ? "vanished" : "pending";
    put({ ...r, ...delivered(k), status: "booked", bookedKey: k.key });
    matched.add(r.id);
    events.push({ kind: "booked", id: r.id, from, amountDiff: subtract(k.item.amount, r.amount) });
  };

  // Step 2: booked items in (bookingDate, booked key) order.
  for (const k of keyBooked(bookedItems, rules)) {
    const duplicate = records().find((r) => r.bookedKey === k.key);
    if (duplicate !== undefined) {
      if (duplicate.lastSeen !== k.fp) {
        events.push({
          kind: "booked-changed",
          id: duplicate.id,
          stored: snapshot(duplicate),
          delivered: snapshot(k.item),
        });
        put({ ...duplicate, lastSeen: k.fp });
      }
      continue;
    }
    const sid = stableIdOf(k.item, rules);
    const sameStable =
      sid === null ? undefined : records().find((r) => isOpen(r) && r.stableId === sid);
    if (sameStable !== undefined) {
      transition(sameStable, k);
      continue;
    }
    if (!rules.pendingHasStableId) {
      const bookingDate = k.item.bookingDate ?? "";
      const candidate = bestCandidate(
        records().filter((r) => {
          if (!isOpen(r) || sign(r.amount) !== sign(k.item.amount)) return false;
          if (!withinTolerance(k.item.amount, r.amount, rules.amountToleranceOre)) return false;
          const days = daysBetween(r.transactionDate, bookingDate);
          return days >= 0 && days <= rules.matchWindowDays;
        }),
        k.item.amount,
      );
      if (candidate !== undefined) {
        transition(candidate, k);
        continue;
      }
    }
    insert(
      {
        accountId: k.item.accountId,
        status: "booked",
        pendingKey: null,
        bookedKey: k.key,
        stableId: sid,
        ...delivered(k),
        staleFlagged: false,
      },
      k.key,
    );
  }

  // Step 3: pending items in pending-key order. "Seen in this batch" is computed up front (D5).
  const keyedPending = keyPending(pendingItems, rules);
  const seenPendingKeys = new Set(keyedPending.map((k) => k.key));
  for (const k of keyedPending) {
    const own = records().find((r) => r.pendingKey === k.key);
    if (own !== undefined) {
      if (own.status === "vanished") {
        put({ ...own, status: "pending" });
        events.push({ kind: "pending-revived", id: own.id });
      } else if (own.status === "pending" && own.amount !== k.item.amount) {
        put({
          ...own,
          ...delivered(k),
          bookingDate: own.bookingDate,
          transactionDate: own.transactionDate,
        });
        events.push({
          kind: "pending-changed",
          id: own.id,
          before: own.amount,
          after: k.item.amount,
        });
      }
      matched.add(own.id);
      continue;
    }
    if (!rules.pendingHasStableId) {
      const candidate = bestCandidate(
        records().filter(
          (r) =>
            storedIds.has(r.id) &&
            r.status === "pending" &&
            !matched.has(r.id) &&
            (r.pendingKey === null || !seenPendingKeys.has(r.pendingKey)) &&
            r.transactionDate === k.item.transactionDate &&
            sign(r.amount) === sign(k.item.amount) &&
            withinTolerance(k.item.amount, r.amount, rules.amountToleranceOre),
        ),
        k.item.amount,
      );
      if (candidate !== undefined) {
        put({
          ...candidate,
          amount: k.item.amount,
          description: k.item.description,
          fields: k.item.fields,
          pendingKey: k.key,
          rawRef: k.item.rawRef,
          lastSeen: k.fp,
        });
        matched.add(candidate.id);
        events.push({
          kind: "pending-changed",
          id: candidate.id,
          before: candidate.amount,
          after: k.item.amount,
        });
        continue;
      }
    }
    const id = insert(
      {
        accountId: k.item.accountId,
        status: "pending",
        pendingKey: k.key,
        bookedKey: null,
        stableId: stableIdOf(k.item, rules),
        ...delivered(k),
        staleFlagged: false,
      },
      k.key,
    );
    // The new id, not the plain key: step 4 must not mark this insert, or the stored holder of
    // the plain key, by the wrong id (T024).
    matched.add(id);
  }

  // Step 4: vanished, only on a complete pending list.
  if (batch.pendingComplete) {
    for (const r of records()) {
      if (r.status === "pending" && !matched.has(r.id) && r.transactionDate >= from) {
        put({ ...r, status: "vanished" });
        events.push({ kind: "pending-vanished", id: r.id });
      }
    }
  }

  // Step 5: stale, once per record that is pending after step 4.
  for (const r of records()) {
    if (r.status !== "pending" || r.staleFlagged) continue;
    const ageDays = daysBetween(r.transactionDate, asOf);
    if (ageDays > rules.staleAfterDays) {
      put({ ...r, staleFlagged: true });
      events.push({ kind: "pending-stale", id: r.id, ageDays });
    }
  }

  const byId = (a: IngestRecord, b: IngestRecord): number => byCodeUnits(a.id, b.id);
  const inserts = records()
    .filter((r) => !storedIds.has(r.id))
    .sort(byId);
  const updates = records()
    .filter((r) => changed.has(r.id))
    .sort(byId);
  events.sort((a, b) => byCodeUnits(a.id, b.id) || EVENT_ORDER[a.kind] - EVENT_ORDER[b.kind]);
  return { ok: true, value: { accountId: batch.accountId, inserts, updates, events } };
}
