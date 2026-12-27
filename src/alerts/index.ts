// Public API of src/alerts (SPEC.md § Public API › Alert conditions, T098).
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs; the implementation uses the arguments */
import type { AccountBalanceCheck } from "../reconcile/index.js";
import type { AlertConditions, AlertPlan, ConsentEnd } from "./types.js";

export type { Alert, AlertConditions, AlertMessage, AlertPlan, ConsentEnd } from "./types.js";

/** The alerts for consents that end soon or have ended; null is a bank without a consent. Pure. `RangeError` as in SPEC § Wrong input. */
export function consentAlerts(
  consents: readonly (ConsentEnd | null)[],
  rules: { readonly warnDays: readonly number[]; readonly timezone: string },
  now: Date,
): AlertConditions {
  throw new Error("not implemented");
}

/** The alerts for the result of the balance check. Pure. */
export function balanceAlerts(checks: readonly AccountBalanceCheck[]): AlertConditions {
  throw new Error("not implemented");
}

/** Compares what the rules found with the keys of the alerts that were sent before. Pure. */
export function planAlerts(
  found: readonly AlertConditions[],
  sentKeys: readonly string[],
): AlertPlan {
  throw new Error("not implemented");
}
