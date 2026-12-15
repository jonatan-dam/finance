// Keys, fingerprint and string order (SPEC.md § Dedup › Keys; ADR 0009).
import type { FetchedTransaction } from "../core/index.js";
import type { IngestRules } from "./types.js";

/** Code-unit order (the `<` operator), never locale order. */
export function byCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

type Versioned = Pick<
  FetchedTransaction,
  "amount" | "bookingDate" | "transactionDate" | "description" | "fields"
>;

/** Canonical JSON of [amount, bookingDate, transactionDate, description, [name, value] pairs by name]. */
export function fingerprint(t: Versioned): string {
  const pairs = Object.keys(t.fields)
    .sort(byCodeUnits)
    .map((name) => [name, t.fields[name] ?? null]);
  return JSON.stringify([t.amount, t.bookingDate, t.transactionDate, t.description, pairs]);
}

/** The value of `stableIdField` when the rules have a stable id and the item gives it; else null. */
export function stableIdOf(t: FetchedTransaction, rules: IngestRules): string | null {
  if (!rules.pendingHasStableId || rules.stableIdField === null) return null;
  return t.fields[rules.stableIdField] ?? null;
}

type KeyPart = string | number | null;

/** Canonical JSON of [...key, "r", n]: the reuse-suffixed id of SPEC § Keys › Record id (T024). */
function reuseId(key: string, n: number): string {
  return JSON.stringify([...(JSON.parse(key) as KeyPart[]), "r", n]);
}

/**
 * The id of a new record with this key (SPEC § Keys › Record id, T024): the key itself when it is
 * free, else the reuse-suffixed id with the smallest free n ≥ 1. Ends because the taken set is finite.
 */
export function recordId(key: string, isTaken: (id: string) => boolean): string {
  if (!isTaken(key)) return key;
  let n = 1;
  while (isTaken(reuseId(key, n))) n += 1;
  return reuseId(key, n);
}

/** ["b", accountId, bookingDate, ...dedupFields values], without the ordinal. */
function bookedBase(t: FetchedTransaction, rules: IngestRules): KeyPart[] {
  return ["b", t.accountId, t.bookingDate, ...rules.dedupFields.map((f) => t.fields[f] ?? null)];
}

/** ["p", accountId, transactionDate, amount, description], without the ordinal. */
function pendingBase(t: FetchedTransaction): KeyPart[] {
  return ["p", t.accountId, t.transactionDate, t.amount, t.description];
}

/** One batch item with its key and fingerprint. */
export type Keyed = {
  readonly item: FetchedTransaction;
  readonly key: string;
  readonly fp: string;
};

function byFingerprintThenRawRef(a: Keyed, b: Keyed): number {
  return byCodeUnits(a.fp, b.fp) || byCodeUnits(a.item.rawRef, b.item.rawRef);
}

/**
 * Appends ordinals 0, 1, … within each group of items with the same key-without-ordinal; a group is
 * sorted by fingerprint, then by rawRef, so the result does not depend on input order.
 */
function withOrdinals(
  items: readonly FetchedTransaction[],
  baseOf: (t: FetchedTransaction) => KeyPart[],
): Keyed[] {
  const groups = new Map<string, { base: KeyPart[]; members: Keyed[] }>();
  for (const item of items) {
    const base = baseOf(item);
    const groupId = JSON.stringify(base);
    const group = groups.get(groupId) ?? { base, members: [] };
    group.members.push({ item, key: "", fp: fingerprint(item) });
    groups.set(groupId, group);
  }
  const out: Keyed[] = [];
  for (const { base, members } of groups.values()) {
    members.sort(byFingerprintThenRawRef);
    members.forEach((k, ordinal) => {
      out.push({ ...k, key: JSON.stringify([...base, ordinal]) });
    });
  }
  return out;
}

/** Booked items keyed with ordinals, sorted by (bookingDate, booked key). */
export function keyBooked(items: readonly FetchedTransaction[], rules: IngestRules): Keyed[] {
  return withOrdinals(items, (t) => bookedBase(t, rules)).sort(
    (a, b) =>
      byCodeUnits(a.item.bookingDate ?? "", b.item.bookingDate ?? "") || byCodeUnits(a.key, b.key),
  );
}

/**
 * Pending items keyed, sorted by pending key. Stable-id items get ["s", accountId, stableId] and no
 * ordinal; of several items with the same "s" key only the first in (fingerprint, rawRef) order is
 * kept (T019 plan decision [L]).
 */
export function keyPending(items: readonly FetchedTransaction[], rules: IngestRules): Keyed[] {
  const plain: FetchedTransaction[] = [];
  const stable = new Map<string, Keyed>();
  for (const item of items) {
    const sid = stableIdOf(item, rules);
    if (sid === null) {
      plain.push(item);
      continue;
    }
    const k: Keyed = {
      item,
      key: JSON.stringify(["s", item.accountId, sid]),
      fp: fingerprint(item),
    };
    const first = stable.get(k.key);
    if (first === undefined || byFingerprintThenRawRef(k, first) < 0) stable.set(k.key, k);
  }
  return [...withOrdinals(plain, pendingBase), ...stable.values()].sort((a, b) =>
    byCodeUnits(a.key, b.key),
  );
}
