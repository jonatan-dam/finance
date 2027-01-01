// Public API of src/alerts (SPEC.md § Public API › Alert conditions, T098; › Tax-card gap, T104; › Import that fails or
// stops, T108; › Sending by e-mail, T163).
export { balanceAlerts } from "./balances.js";
export { consentAlerts } from "./consents.js";
export { importAlerts } from "./import-stopped.js";
export { sendAlertMail } from "./mail-send.js";
export type {
  AlertMail,
  MailConnection,
  MailFailure,
  MailIo,
  MailResult,
  MailServer,
} from "./mail-types.js";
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
