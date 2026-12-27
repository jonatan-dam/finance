// The pure comparison of Actual's cleared balance with the bank's stored balance (T113). The rules are in
// src/push-command/SPEC.md § Balance in Actual. All sums are `bigint`, as in compare.ts.
import type { Money } from "../core/index.js";
import {
  byNumber,
  checkInput,
  exactMoney,
  signedAmount,
  type UsedBalance,
  usedBalances,
  within,
} from "./compare.js";
import type { ActualComparison, ActualComparisonInput, ActualUnknown } from "./types.js";

const ARGUMENTS = "balances, records and cleared";

/** Compares Actual's cleared balance of one account with the newest usable balance of the bank. Pure. `RangeError` as in "Wrong input". */
export function compareWithActual(input: ActualComparisonInput): ActualComparison | ActualUnknown {
  checkInput(input);
  const { importedTo, rules, startDate, cleared } = input;
  if (!Number.isSafeInteger(cleared)) throw new RangeError("cleared: not a safe integer");

  // Rule 5 only removes balances: a record from before `startDate` counts, because the starting balance holds it.
  const usable = usedBalances(
    byNumber(input.balances),
    byNumber(input.records),
    importedTo,
    rules,
  ).filter(({ balance }) => balance.day >= startDate);
  const newest = usable.at(-1);
  const previous = usable.at(-2);
  if (newest === undefined) return { kind: "unknown", reason: "no-usable-balance" };

  const total = input.records.reduce((sum, { amount }) => sum + BigInt(amount), 0n);
  /** The bank's side minus Actual's. The bank's side is the balance plus the records with a higher number. */
  const differenceOf = ({ balance, records }: UsedBalance): Money => {
    const bank = signedAmount(balance, rules.sign) + (total - records);
    exactMoney(bank, ARGUMENTS);
    return exactMoney(bank - BigInt(cleared), ARGUMENTS);
  };
  const isEqual = (difference: Money) => within(BigInt(difference), BigInt(rules.toleranceOre));

  const { day } = newest.balance;
  const difference = differenceOf(newest);
  if (isEqual(difference)) return { kind: "equal", day, difference };
  // Only now is the balance before it needed, so a value of it that is out of range is no fault above.
  const confirmed = previous !== undefined && !isEqual(differenceOf(previous));
  return { kind: confirmed ? "mismatch" : "unconfirmed", day, difference };
}
