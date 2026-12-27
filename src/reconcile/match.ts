// The pure matching of transfers (SPEC.md § Transfer matching, T092). Amounts are only compared, never added, and the
// order of the input never decides.
import { dayNumber, isValidDate } from "./dates.js";
import type { TransferMatches, TransferPair, TransferRecord } from "./types.js";

/** A record with the number of its booking day. */
type Dated = { readonly record: TransferRecord; readonly day: number };

/** The records of one absolute amount. */
type AmountClass = { readonly out: Dated[]; readonly into: Dated[] };

/** Two candidates: money out and money in. */
type Join = { readonly from: Dated; readonly to: Dated };

/** Records that are joined at one distance, directly or through others. */
type Group = { readonly out: readonly TransferRecord[]; readonly into: readonly TransferRecord[] };

/** Throws `RangeError` for the faults of SPEC § Wrong input to matching. A message names only the argument. */
function checkInput(records: readonly TransferRecord[], maxDays: number): void {
  if (!Number.isSafeInteger(maxDays) || maxDays < 0)
    throw new RangeError("maxDays: not a safe integer of at least 0");
  const seen = new Map<string, Set<string>>();
  for (const { accountId, id, bookingDate } of records) {
    if (!isValidDate(bookingDate)) throw new RangeError("records: a bookingDate is not valid");
    const ids = seen.get(accountId) ?? new Set<string>();
    if (ids.has(id)) throw new RangeError("records: two records have the same accountId and id");
    seen.set(accountId, ids.add(id));
  }
}

/** By UTF-16 code unit, never by locale. */
function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function compareRecords(a: TransferRecord, b: TransferRecord): number {
  return (
    compareText(a.bookingDate, b.bookingDate) ||
    compareText(a.accountId, b.accountId) ||
    compareText(a.id, b.id)
  );
}

/** The records by absolute amount. Those with amount 0 are left out: they are never a transfer. */
function amountClasses(records: readonly TransferRecord[]): Iterable<AmountClass> {
  const classes = new Map<number, AmountClass>();
  for (const record of records) {
    if (record.amount === 0) continue;
    const key = Math.abs(record.amount);
    const found = classes.get(key) ?? { out: [], into: [] };
    (record.amount < 0 ? found.out : found.into).push({
      record,
      day: dayNumber(record.bookingDate),
    });
    classes.set(key, found);
  }
  return classes.values();
}

/**
 * The candidates of one class by their distance in days, nearest first. Only distances that occur are here, so a very
 * large `maxDays` needs no more work.
 */
function joinsByDistance(
  { out, into }: AmountClass,
  maxDays: number,
): readonly (readonly Join[])[] {
  const joins = new Map<number, Join[]>();
  for (const from of out) {
    for (const to of into) {
      const distance = Math.abs(from.day - to.day);
      if (distance > maxDays || from.record.accountId === to.record.accountId) continue;
      const found = joins.get(distance);
      if (found === undefined) joins.set(distance, [{ from, to }]);
      else found.push({ from, to });
    }
  }
  return [...joins].sort(([a], [b]) => a - b).map(([, found]) => found);
}

/** The groups that the joins of one distance form. A work list, not recursion: a chain of joins can be long. */
function groupsOf(joins: readonly Join[]): readonly Group[] {
  const partners = new Map<Dated, Dated[]>();
  const link = (a: Dated, b: Dated) => {
    const found = partners.get(a);
    if (found === undefined) partners.set(a, [b]);
    else found.push(b);
  };
  for (const { from, to } of joins) {
    link(from, to);
    link(to, from);
  }
  const groups: Group[] = [];
  const reached = new Set<Dated>();
  for (const start of partners.keys()) {
    if (reached.has(start)) continue;
    reached.add(start);
    const members = [start];
    // The list grows while it is read, until no member has a new partner.
    for (const member of members) {
      for (const partner of partners.get(member) ?? []) {
        if (reached.has(partner)) continue;
        reached.add(partner);
        members.push(partner);
      }
    }
    const records = members.map(({ record }) => record);
    groups.push({
      out: records.filter(({ amount }) => amount < 0),
      into: records.filter(({ amount }) => amount > 0),
    });
  }
  return groups;
}

/** True when all records of one side have the same account and booking date. */
function isUniform(side: readonly TransferRecord[]): boolean {
  const first = side[0];
  return side.every(
    ({ accountId, bookingDate }) =>
      accountId === first?.accountId && bookingDate === first.bookingDate,
  );
}

/** The pairs of a group in which every choice gives the same transfers; null when it is ambiguous (step 2). */
function pairsOf({ out, into }: Group): readonly TransferPair[] | null {
  if (out.length !== into.length || !isUniform(out) || !isUniform(into)) return null;
  // Account and date are equal within a side, so this sorts by `id`.
  const receivers = [...into].sort(compareRecords);
  return [...out].sort(compareRecords).flatMap((from, index) => {
    const to = receivers[index];
    return to === undefined ? [] : [{ from, to }];
  });
}

function compareGroups(a: readonly TransferRecord[], b: readonly TransferRecord[]): number {
  const [first, other] = [a[0], b[0]];
  return first === undefined || other === undefined ? 0 : compareRecords(first, other);
}

/** Finds the transfers among the records of all accounts. Pure. `RangeError` as in §Wrong input to matching. */
export function matchTransfers(
  records: readonly TransferRecord[],
  maxDays: number,
): TransferMatches {
  checkInput(records, maxDays);
  const pairs: TransferPair[] = [];
  const ambiguous: (readonly TransferRecord[])[] = [];
  const used = new Set<TransferRecord>();
  for (const amountClass of amountClasses(records)) {
    for (const joins of joinsByDistance(amountClass, maxDays)) {
      // Records that a nearer distance has used are gone before the groups of this one are formed.
      const free = joins.filter(({ from, to }) => !used.has(from.record) && !used.has(to.record));
      for (const group of groupsOf(free)) {
        const members = [...group.out, ...group.into];
        for (const record of members) used.add(record);
        const found = pairsOf(group);
        if (found === null) ambiguous.push(members.sort(compareRecords));
        else for (const pair of found) pairs.push(pair);
      }
    }
  }
  return {
    pairs: pairs.sort((a, b) => compareRecords(a.from, b.from)),
    ambiguous: ambiguous.sort(compareGroups),
  };
}
