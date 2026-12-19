// Balance of one Actual account, read back for reconcile (SPEC.md § Public API › Push › Balances, P12).
import { sum } from "../core/index.js";
import type { ActualBalance, ActualEntry } from "./types.js";

/** Adds up all entries of one Actual account; a reconciled entry counts as cleared. Throws RangeError like core `sum`. Pure. */
export function actualBalance(entries: readonly ActualEntry[]): ActualBalance {
  const isCleared = (e: ActualEntry) => e.cleared || e.reconciled;
  return {
    cleared: sum(entries.filter(isCleared).map((e) => e.amount)),
    uncleared: sum(entries.filter((e) => !isCleared(e)).map((e) => e.amount)),
  };
}
