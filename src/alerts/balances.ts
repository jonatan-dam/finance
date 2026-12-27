// The alerts for the result of the balance check (SPEC.md § Balance that does not match; T098).
import type { AccountBalanceCheck } from "../reconcile/index.js";
import type { Alert, AlertConditions } from "./types.js";
import { balanceGap, checkFailed, checkFailedKey } from "./wording.js";

/** The alerts for the result of the balance check. Pure. */
export function balanceAlerts(checks: readonly AccountBalanceCheck[]): AlertConditions {
  const due: Alert[] = [];
  const over: string[] = [];
  for (const { accountId, result } of checks) {
    if (result.kind === "error") {
      due.push(checkFailed(accountId));
      continue;
    }
    over.push(checkFailedKey(accountId));
    if (result.kind !== "mismatch") continue;
    for (const gap of result.gaps) if (gap.confirmed) due.push(balanceGap(gap.to, accountId));
  }
  return { due, over };
}
