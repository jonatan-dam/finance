// Shared helpers for the ingest dedup and pending-to-booked tests (src/ingest/dedup.*.test.ts, T019).
// Builders for synthetic transactions, batches and records, and a reference for the keys and the
// fingerprint written straight from src/ingest/SPEC.md § Keys. They are a test oracle, not the
// implementation. All data is synthetic (fixtures/ingest/shared-setup.json).
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { IsoDate } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { Money } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { ore } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type {
  FetchBatch,
  FetchedTransaction,
  ImportPlan,
  IngestEvent,
  IngestRecord,
  IngestResult,
  IngestRules,
} from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import { applyPlan, planImport } from "../../src/ingest/index.js";
import { readJson } from "./json.js";

type SharedSetup = {
  readonly accountId: string;
  readonly rules: IngestRules;
  readonly pendingComplete: boolean;
  readonly window: { readonly from: IsoDate; readonly to: IsoDate };
  readonly asOf: IsoDate;
  readonly rawRef: string;
};

/** The SPEC's shared setup (Synthetic examples), read from the synthetic fixture. */
export const SETUP = readJson("fixtures/ingest/shared-setup.json") as unknown as SharedSetup;
export const ACC = SETUP.accountId;
/** Shared rules: no stable id, window 5 days, tolerance 5000 øre, stale after 10 days. */
export const RULES: IngestRules = SETUP.rules;
/** Shared rules with a stable id in `entry_reference` (example E12). */
export const STABLE_RULES: IngestRules = {
  ...RULES,
  pendingHasStableId: true,
  stableIdField: "entry_reference",
};
export const WINDOW = SETUP.window;
export const AS_OF = SETUP.asOf;
export const RAW = SETUP.rawRef;

/** Money from a whole number of øre (synthetic amounts in the tests). */
export const m = (n: number): Money => ore(n);

/** "2026-03-DD", the month of the shared window. */
export function mar(day: number): IsoDate {
  return `2026-03-${String(day).padStart(2, "0")}`;
}

// ---- Transactions and batches ----

export type ItemOptions = {
  readonly transactionDate?: IsoDate;
  readonly entryReference?: string | null;
  readonly rawRef?: string;
  readonly accountId?: string;
  /** Replaces the whole `fields` record (for missing-field cases). */
  readonly fields?: Readonly<Record<string, string | null>>;
};

/** A booked item; `transactionDate` defaults to the booking date, `entry_reference` to null. */
export function booked(
  bookingDate: IsoDate,
  amount: number,
  description: string,
  o: ItemOptions = {},
): FetchedTransaction {
  return {
    accountId: o.accountId ?? ACC,
    status: "booked",
    amount: ore(amount),
    bookingDate,
    transactionDate: o.transactionDate ?? bookingDate,
    description,
    fields: o.fields ?? {
      entry_reference: o.entryReference ?? null,
      booking_date: bookingDate,
      amount: String(amount),
    },
    rawRef: o.rawRef ?? RAW,
  };
}

/** A pending item (booking date null); `entry_reference` defaults to null. */
export function pending(
  transactionDate: IsoDate,
  amount: number,
  description: string,
  o: ItemOptions = {},
): FetchedTransaction {
  return {
    accountId: o.accountId ?? ACC,
    status: "pending",
    amount: ore(amount),
    bookingDate: null,
    transactionDate,
    description,
    fields: o.fields ?? {
      entry_reference: o.entryReference ?? null,
      booking_date: null,
      amount: String(amount),
    },
    rawRef: o.rawRef ?? RAW,
  };
}

export type BatchOptions = {
  readonly window?: { readonly from: IsoDate; readonly to: IsoDate };
  readonly pendingComplete?: boolean;
  readonly accountId?: string;
};

/** A batch with the shared window and `pendingComplete: true` unless overridden. */
export function batch(
  transactions: readonly FetchedTransaction[],
  o: BatchOptions = {},
): FetchBatch {
  return {
    accountId: o.accountId ?? ACC,
    window: o.window ?? WINDOW,
    pendingComplete: o.pendingComplete ?? SETUP.pendingComplete,
    transactions,
  };
}

// ---- Reference keys and fingerprint (SPEC § Keys) ----

type Versioned = Pick<
  FetchedTransaction,
  "amount" | "bookingDate" | "transactionDate" | "description" | "fields"
>;

/** Code-unit order (the `<` operator), never locale order (SPEC § Keys, String order). */
export function byCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Canonical JSON of [amount, bookingDate, transactionDate, description, [name, value] pairs by name]. */
export function fingerprint(t: Versioned): string {
  const pairs = Object.keys(t.fields)
    .sort(byCodeUnits)
    .map((name) => [name, t.fields[name] ?? null]);
  return JSON.stringify([t.amount, t.bookingDate, t.transactionDate, t.description, pairs]);
}

/** ["b", accountId, bookingDate, ...dedupFields.map(f => fields[f]), ordinal]. */
export function bookedKey(t: FetchedTransaction, rules: IngestRules = RULES, ordinal = 0): string {
  return JSON.stringify([
    "b",
    t.accountId,
    t.bookingDate,
    ...rules.dedupFields.map((f) => t.fields[f] ?? null),
    ordinal,
  ]);
}

/** The stable id of an item under the rules, or null. */
export function stableIdOf(t: FetchedTransaction, rules: IngestRules): string | null {
  if (!rules.pendingHasStableId || rules.stableIdField === null) return null;
  return t.fields[rules.stableIdField] ?? null;
}

/** ["s", accountId, stableId] with a stable id, else ["p", accountId, transactionDate, amount, description, ordinal]. */
export function pendingKey(t: FetchedTransaction, rules: IngestRules = RULES, ordinal = 0): string {
  const stable = stableIdOf(t, rules);
  if (stable !== null) return JSON.stringify(["s", t.accountId, stable]);
  return JSON.stringify(["p", t.accountId, t.transactionDate, t.amount, t.description, ordinal]);
}

// ---- Records ----

export type RecordOptions = {
  readonly rules?: IngestRules;
  readonly ordinal?: number;
  readonly status?: "pending" | "vanished";
  readonly staleFlagged?: boolean;
};

function copyOf(t: FetchedTransaction) {
  return {
    accountId: t.accountId,
    amount: t.amount,
    bookingDate: t.bookingDate,
    transactionDate: t.transactionDate,
    description: t.description,
    fields: t.fields,
    rawRef: t.rawRef,
    lastSeen: fingerprint(t),
  };
}

/** The record a pending item becomes when inserted (SPEC step 3.3); status `pending` or `vanished`. */
export function pendingRecord(t: FetchedTransaction, o: RecordOptions = {}): IngestRecord {
  const rules = o.rules ?? RULES;
  const key = pendingKey(t, rules, o.ordinal ?? 0);
  return {
    id: key,
    status: o.status ?? "pending",
    pendingKey: key,
    bookedKey: null,
    stableId: stableIdOf(t, rules),
    ...copyOf(t),
    staleFlagged: o.staleFlagged ?? false,
  };
}

/** The record a booked item becomes when inserted as new (SPEC step 2.4). */
export function bookedRecord(t: FetchedTransaction, o: RecordOptions = {}): IngestRecord {
  const rules = o.rules ?? RULES;
  const key = bookedKey(t, rules, o.ordinal ?? 0);
  return {
    id: key,
    status: "booked",
    pendingKey: null,
    bookedKey: key,
    stableId: stableIdOf(t, rules),
    ...copyOf(t),
    staleFlagged: false,
  };
}

/**
 * The record after a transition to `booked` (SPEC step 2): status and bookedKey set; amount, dates,
 * description, fields and rawRef copied from the booked item; lastSeen its fingerprint; id,
 * pendingKey, stableId and staleFlagged kept.
 */
export function transitioned(
  r: IngestRecord,
  t: FetchedTransaction,
  rules: IngestRules = RULES,
  ordinal = 0,
): IngestRecord {
  return {
    ...r,
    ...copyOf(t),
    accountId: r.accountId,
    status: "booked",
    bookedKey: bookedKey(t, rules, ordinal),
  };
}

// ---- Running the API ----

/** The value of an ok result; fails the test with the error otherwise. */
export function ok<T>(r: IngestResult<T>): T {
  if (!r.ok) expect.fail(`expected ok, got error ${JSON.stringify(r.error)}`);
  return r.value;
}

/** planImport with the shared rules and asOf unless given; fails the test on an error. */
export function plan(
  stored: readonly IngestRecord[],
  b: FetchBatch,
  rules: IngestRules = RULES,
  asOf: IsoDate = AS_OF,
): ImportPlan {
  return ok(planImport(stored, b, rules, asOf));
}

/** applyPlan; fails the test on an error. */
export function apply(stored: readonly IngestRecord[], p: ImportPlan): IngestRecord[] {
  return ok(applyPlan(stored, p));
}

/** A plan with no inserts, updates or events. */
export function emptyPlan(accountId: string = ACC): ImportPlan {
  return { accountId, inserts: [], updates: [], events: [] };
}

/** Event kinds in the order of the `IngestEvent` union (the plan's secondary event order). */
export const EVENT_KIND_ORDER: readonly IngestEvent["kind"][] = [
  "booked",
  "booked-changed",
  "pending-changed",
  "pending-vanished",
  "pending-revived",
  "pending-stale",
];

// ---- Calendar reference (test oracle for SPEC § Dates; uses UTC days, years 1970–2199) ----

const DAY_MS = 86_400_000;

function utcDay(date: IsoDate): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1) / DAY_MS;
}

/** The date `n` calendar days after `date` (negative n: before). */
export function addDays(date: IsoDate, n: number): IsoDate {
  return new Date((utcDay(date) + n) * DAY_MS).toISOString().slice(0, 10);
}

/** Calendar days from `a` to `b` (b − a). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return utcDay(b) - utcDay(a);
}
