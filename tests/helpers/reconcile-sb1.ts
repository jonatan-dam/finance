// Helpers for the tests of the balance check on the SB1 route (T189; src/reconcile/SPEC.md § Balance check on the SB1
// route). Test code only; nothing here is the implementation. The examples Q1 to Q16 by stage, the names of the two
// balances, and the profile of § Settings. All data is synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/reconcile
import type {
  ActualComparison,
  ActualComparisonInput,
  BalanceCheckInput,
  BalanceCheckRules,
  BalanceComparison,
  BalanceUnknown,
} from "../../src/reconcile/index.js";
import { actualInput } from "./actual-comparison.js";
import { type Json, type JsonObject, readJson } from "./json.js";
import { bal, inputOf, rec } from "./reconcile.js";

/** The names that this route gives to the two balances. */
export const BALANCE = "balance";
export const AVAILABLE = "availableBalance";
export const BALANCE_NAMES = [BALANCE, AVAILABLE] as const;
export type BalanceName = (typeof BALANCE_NAMES)[number];

/** The synthetic profile of § Settings; `over` replaces fields, and `undefined` takes a field out. */
export function ownProfile(over: Readonly<Record<string, Json | undefined>> = {}): JsonObject {
  const profile: Record<string, Json | undefined> = {
    consent_days: 20,
    dedup_fields: ["transaction_date", "amount"],
    pending_has_stable_id: false,
    amount_sign: "debit_negative",
    booking_date_field: "transaction_date",
    balance_type: BALANCE,
    balance_check: { includes_pending: false, sign: "owed_negative" },
    ...over,
  };
  return Object.fromEntries(
    Object.entries(profile).flatMap(([key, value]) => (value === undefined ? [] : [[key, value]])),
  );
}

// ---- Examples Q1 to Q16 ----

type RawExample<S> = {
  readonly name: string;
  readonly balances: readonly number[];
  readonly records: readonly (readonly [number, IsoDate, number])[];
  readonly sign?: BalanceCheckRules["sign"];
  readonly stages: readonly S[];
};
type RawLagStage = {
  /** The number of the last balance that is stored. */
  readonly after: number;
  readonly importedTo?: IsoDate;
  readonly from?: IsoDate;
  readonly expected: BalanceComparison | BalanceUnknown;
};
type RawPushStage = {
  readonly after: number;
  readonly cleared: number;
  readonly expected: ActualComparison;
  readonly balanceCheck?: BalanceComparison;
};

export const LAG_FILE = "fixtures/reconcile/sb1-lag-examples.json";
export const PUSH_FILE = "fixtures/reconcile/sb1-push-examples.json";
const LAGS = readJson(LAG_FILE) as unknown as {
  readonly examples: readonly RawExample<RawLagStage>[];
};
const PUSHES = readJson(PUSH_FILE) as unknown as {
  readonly examples: readonly RawExample<RawPushStage>[];
};

/** The balances and records that are stored after fetch `after`. */
const storedAfter = ({ balances, records }: RawExample<unknown>, after: number) => {
  if (after < 1 || after > balances.length) throw new Error(`no balance ${String(after)}`);
  return [
    balances.slice(0, after).map((amount, i) => bal(i + 1, amount, { balanceType: BALANCE })),
    records.filter(([number]) => number <= after).map((record) => rec(...record)),
  ] as const;
};

export type LagStage = {
  readonly name: string;
  readonly input: BalanceCheckInput;
  readonly expected: BalanceComparison | BalanceUnknown;
};
/** Every stage of Q1 to Q13. */
export const LAG_STAGES: readonly LagStage[] = LAGS.examples.flatMap((e) =>
  e.stages.map(({ after, importedTo, from, expected }) => ({
    name: `${e.name}, after ${String(after)}${from === undefined ? "" : ` with from ${from}`}`,
    input: inputOf(...storedAfter(e, after), {
      ...(importedTo === undefined ? {} : { importedTo }),
      rules: { balanceType: BALANCE, sign: e.sign ?? "owed_negative", from: from ?? null },
    }),
    expected,
  })),
);

export type PushStage = {
  readonly name: string;
  readonly input: ActualComparisonInput;
  readonly expected: ActualComparison;
  /** What `compareBalances` gives, where the example names it. */
  readonly balanceCheck: BalanceComparison | null;
};
/** Every stage of Q14 to Q16. */
export const PUSH_STAGES: readonly PushStage[] = PUSHES.examples.flatMap((e) =>
  e.stages.map(({ after, cleared, expected, balanceCheck }) => ({
    name: `${e.name}, after ${String(after)}`,
    input: actualInput(...storedAfter(e, after), cleared, { rules: { balanceType: BALANCE } }),
    expected,
    balanceCheck: balanceCheck ?? null,
  })),
);

/** The numbers of the examples in these stages, each once: "Q11a signs ..." is Q11. */
export const idsOf = (stages: readonly { readonly name: string }[]): string[] => [
  ...new Set(stages.map(({ name }) => /^Q\d+/.exec(name)?.[0] ?? name)),
];
