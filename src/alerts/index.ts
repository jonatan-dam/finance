// Public API of src/alerts (SPEC.md § Public API › Alert conditions, T098; › Tax-card gap, T104; › Import that fails or
// stops, T108; › Sending by e-mail, T163).
import type { AlertMail, MailIo, MailResult } from "./mail-types.js";

export { balanceAlerts } from "./balances.js";
export { consentAlerts } from "./consents.js";
export { importAlerts } from "./import-stopped.js";
export { planAlerts } from "./plan.js";
export { taxCardAlerts } from "./tax-card.js";
export type {
  AlertMail,
  MailConnection,
  MailFailure,
  MailIo,
  MailResult,
  MailServer,
} from "./mail-types.js";
export type {
  AccountImport,
  Alert,
  AlertConditions,
  AlertMessage,
  AlertPlan,
  ConsentEnd,
  ImportProgress,
} from "./types.js";

/** Gives one message to the server, in one attempt. Never rejects. `sent` only after the server has accepted the whole message. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- a stub
export function sendAlertMail(_mail: AlertMail, _io: MailIo): Promise<MailResult> {
  throw new Error("not implemented");
}
