// Accounting helpers on Money: credit notes, debit/credit columns, running balances
// (SPEC.md § Money, T001). Exact; nothing here rounds.

import { add, negate, subtract, ZERO } from "./money.js";
import type { CreditError, DebitCreditError, Money, MoneyResult } from "./types.js";

/** Remaining amount after a full or partial credit note: original − credit. Both are non-negative magnitudes; over-credit is an error. */
export function applyCredit(original: Money, credit: Money): MoneyResult<Money, CreditError> {
  if (original < 0 || credit < 0) return { ok: false, error: { kind: "negative-amount" } };
  // Both are non-negative safe integers, so either difference is a safe integer.
  if (credit > original) {
    return { ok: false, error: { kind: "over-credit", excess: subtract(credit, original) } };
  }
  return { ok: true, value: subtract(original, credit) };
}

/** Split a signed amount into debit (money out) and credit (money in) columns; both ≥ 0, at most one non-zero. */
export function toDebitCredit(m: Money): { readonly debit: Money; readonly credit: Money } {
  if (m < 0) return { debit: negate(m), credit: ZERO };
  if (m > 0) return { debit: ZERO, credit: m };
  return { debit: ZERO, credit: ZERO };
}

/** Combine non-negative debit and credit columns into a signed amount: credit − debit. */
export function fromDebitCredit(cols: {
  readonly debit: Money;
  readonly credit: Money;
}): MoneyResult<Money, DebitCreditError> {
  if (cols.debit < 0 || cols.credit < 0) return { ok: false, error: { kind: "negative-amount" } };
  // Non-negative safe columns: credit − debit stays in the safe range.
  return { ok: true, value: subtract(cols.credit, cols.debit) };
}

/** Balance after each delta: element i = opening + deltas[0] + … + deltas[i]; empty for no deltas. Throws RangeError if a balance leaves the safe range. */
export function runningBalance(opening: Money, deltas: readonly Money[]): Money[] {
  const balances: Money[] = [];
  let balance = opening;
  for (const delta of deltas) {
    balance = add(balance, delta);
    balances.push(balance);
  }
  return balances;
}
