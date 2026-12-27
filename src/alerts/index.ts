// Public API of src/alerts (SPEC.md § Public API › Alert conditions, T098; › Tax-card gap, T104; › Import that fails or
// stops, T108).
import type { AccountImport, AlertConditions } from "./types.js";

export { balanceAlerts } from "./balances.js";
export { consentAlerts } from "./consents.js";
export { planAlerts } from "./plan.js";
export { taxCardAlerts } from "./tax-card.js";
export type {
  AccountImport,
  Alert,
  AlertConditions,
  AlertMessage,
  AlertPlan,
  ConsentEnd,
  ImportProgress,
} from "./types.js";

/* eslint-disable @typescript-eslint/no-unused-vars -- a stub: the parameters are used once it is implemented */
/** The alerts for accounts whose import fails or has stopped. Pure. `RangeError` as in SPEC § Import that fails or stops, "Wrong input". */
export function importAlerts(
  accounts: readonly AccountImport[],
  rules: { readonly maxAgeDays: number; readonly timezone: string },
  now: Date,
): AlertConditions {
  throw new Error("not implemented");
}
/* eslint-enable @typescript-eslint/no-unused-vars */
