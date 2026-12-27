// Helpers for the tests of the comparison with Actual in src/reconcile (T113; src/push-command/SPEC.md § Balance in
// Actual). Test code only; nothing here is the implementation. Builders for the input of compareWithActual and for
// what was pushed, the examples J1 to J20, and texts that are no valid `rawRef`. The balances, records, configs and
// the repository that notes its calls are those of reconcile.ts. All data is synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type { IngestRecord } from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/reconcile
import type {
  ActualComparison,
  ActualComparisonInput,
  ActualUnknown,
  BalanceCheckRules,
  BookedAmount,
  PushedAccount,
  SavedBalance,
  StoredBalances,
} from "../../src/reconcile/index.js";
import { booked, bookedRecord, m, mar, pending, pendingRecord } from "./ingest.js";
import { readJson } from "./json.js";
import { bal, inputOf, rawRef, rec, TYPE } from "./reconcile.js";

// ---- Input and expected results of compareWithActual ----

/** An input with the defaults of the examples: `importedTo` is the latest day of a balance, `startDate` 2026-03-01. */
export function actualInput(
  balances: readonly SavedBalance[],
  records: readonly BookedAmount[],
  cleared: number,
  over: {
    readonly importedTo?: IsoDate | null;
    readonly startDate?: IsoDate;
    readonly rules?: Partial<BalanceCheckRules>;
  } = {},
): ActualComparisonInput {
  const { startDate = mar(1), ...rest } = over;
  return { ...inputOf(balances, records, rest), startDate, cleared: m(cleared) };
}

/** The result for the balance of 2026-03-`day`. */
export const compared = (
  kind: ActualComparison["kind"],
  day: number,
  difference: number,
): ActualComparison => ({ kind, day: mar(day), difference: m(difference) });

export const NO_USABLE: ActualUnknown = { kind: "unknown", reason: "no-usable-balance" };

/** `input` without the balance of this number; fails the test when there is no such balance. */
export function withoutBalance(
  input: ActualComparisonInput,
  number: number,
): ActualComparisonInput {
  const balances = input.balances.filter((balance) => balance.number !== number);
  if (balances.length !== input.balances.length - 1)
    throw new Error(`not exactly one balance ${String(number)}`);
  return { ...input, balances };
}

// ---- Examples J1 to J20 ----

type RawActualExample = {
  readonly name: string;
  readonly balances: readonly number[];
  readonly types?: readonly string[];
  readonly referenceDates?: readonly IsoDate[];
  readonly records: readonly (readonly [number, IsoDate, number])[];
  readonly cleared: number;
  readonly importedTo?: IsoDate;
  readonly startDate?: IsoDate;
  readonly tolerance?: number;
  readonly sign?: BalanceCheckRules["sign"];
  readonly expected: ActualComparison | ActualUnknown;
};

export type ActualExample = {
  readonly name: string;
  readonly input: ActualComparisonInput;
  readonly expected: ActualComparison | ActualUnknown;
};

export const ACTUAL_EXAMPLES_FILE = "fixtures/reconcile/actual-examples.json";

const FILE = readJson(ACTUAL_EXAMPLES_FILE) as unknown as {
  readonly examples: readonly RawActualExample[];
};

export const ACTUAL_EXAMPLES: readonly ActualExample[] = FILE.examples.map((e) => ({
  name: e.name,
  input: actualInput(
    e.balances.map((amount, i) =>
      bal(i + 1, amount, {
        balanceType: e.types?.[i] ?? TYPE,
        referenceDate: e.referenceDates?.[i] ?? null,
      }),
    ),
    e.records.map((record) => rec(...record)),
    e.cleared,
    {
      ...(e.importedTo === undefined ? {} : { importedTo: e.importedTo }),
      ...(e.startDate === undefined ? {} : { startDate: e.startDate }),
      rules: { toleranceOre: m(e.tolerance ?? 0), sign: e.sign ?? "owed_negative" },
    },
  ),
  expected: e.expected,
}));

/** The example whose name starts with `id`, for example "J3". */
export function actualExample(id: string): ActualExample {
  const found = ACTUAL_EXAMPLES.find(({ name }) => name.startsWith(`${id} `));
  if (found === undefined) throw new Error(`no example ${id}`);
  return found;
}

// ---- What was read, and what was pushed ----

/** The part of `input` that readStoredBalances gives. */
export const storedPart = (input: ActualComparisonInput): StoredBalances => ({
  balances: input.balances,
  importedTo: input.importedTo,
  rules: input.rules,
});

/** A booked record as storedRecords gives it; `index` makes its id unique. */
export const bookedIngest = (
  accountId: string,
  record: BookedAmount,
  index: number,
): IngestRecord =>
  bookedRecord(
    booked(record.bookingDate, record.amount, `SYNTHETIC ${String(index)}`, {
      accountId,
      rawRef: rawRef(accountId, record.number),
      entryReference: `synthetic-ref-${String(index)}`,
    }),
  );

/** A pending or vanished record as storedRecords gives it, with any text as its `rawRef`. */
export const unbookedIngest = (
  accountId: string,
  status: "pending" | "vanished",
  amount: number,
  ref: string,
): IngestRecord =>
  pendingRecord(pending(mar(1), amount, `SYNTHETIC ${status}`, { accountId, rawRef: ref }), {
    status,
  });

/** The part of `input` that the push gives for this account. */
export const pushedOf = (accountId: string, input: ActualComparisonInput): PushedAccount => ({
  accountId,
  startDate: input.startDate,
  records: input.records.map((record, i) => bookedIngest(accountId, record, i)),
  cleared: input.cleared,
});

/** Texts that are not "raw:<accountId>:" and a safe integer from 1 in decimal digits without leading zeros. */
export const wrongRefs = (accountId: string): readonly string[] => [
  "",
  "2",
  "raw:2",
  `raw:${accountId}`,
  `raw:${accountId}:`,
  "raw:acc-other:2",
  `RAW:${accountId}:2`,
  ` raw:${accountId}:2`,
  `raw:${accountId}:2 `,
  `raw:${accountId}:2\n`,
  `raw:${accountId}: 2`,
  `raw:${accountId}:0`,
  `raw:${accountId}:02`,
  `raw:${accountId}:-2`,
  `raw:${accountId}:+2`,
  `raw:${accountId}:2.0`,
  `raw:${accountId}:2e0`,
  `raw:${accountId}:0x2`,
  `raw:${accountId}:\u0662`,
  `raw:${accountId}:2:2`,
  `raw:${accountId}:9007199254740992`,
];
