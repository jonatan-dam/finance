// Public API of src/alerts (SPEC.md § Public API › Alert conditions, T098; › Tax-card gap, T104).
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stub; the implementation uses the arguments */
import type { Money } from "../core/index.js";
import type { TaxCardGap } from "../tax/index.js";
import type { AlertConditions } from "./types.js";

export { balanceAlerts } from "./balances.js";
export { consentAlerts } from "./consents.js";
export { planAlerts } from "./plan.js";
export type { Alert, AlertConditions, AlertMessage, AlertPlan, ConsentEnd } from "./types.js";

/** The alert for a gap in yearly tax that is larger than `threshold`, in either direction. Pure. `RangeError` for a wrong threshold. */
export function taxCardAlerts(gap: TaxCardGap, threshold: Money): AlertConditions {
  throw new Error("not implemented");
}
