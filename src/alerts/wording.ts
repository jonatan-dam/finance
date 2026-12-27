// The subject, the keys and the texts of the alerts (SPEC.md § Keys, § Texts; T098).
// Only this file makes them. The form of a key is stored data: changing it needs a plan for stored keys.
// A text holds no id, day, code or amount: its only variable is the warning day.
import type { Alert } from "./types.js";

/** The subject of every message. */
export const SUBJECT = "Finance: something needs attention";

/** Consent ends soon: `warnDay` is the nearest warning day. */
export function consentEnding(warnDay: number, consentId: string): Alert {
  const days = String(warnDay);
  const unit = warnDay === 1 ? "day" : "days";
  return {
    key: `consent-ending:${days}:${consentId}`,
    text: `The consent of at least one bank ends in ${days} ${unit} or less. To see which: pnpm finance:consent status`,
  };
}

/** Consent ended. */
export function consentEnded(consentId: string): Alert {
  return {
    key: `consent-ended:${consentId}`,
    text: "The consent of at least one bank has ended, so its accounts are not imported. To see which: pnpm finance:consent status",
  };
}

/** Balance gap: `to` is the last day of the gap as `YYYY-MM-DD`. */
export function balanceGap(to: string, accountId: string): Alert {
  return {
    key: `balance-gap:${to}:${accountId}`,
    text: "The stored transactions of at least one account do not explain a change of its balance. To see it: pnpm finance:check --show-amounts",
  };
}

/** The key of "check failed", which is also needed when the condition is over. */
export function checkFailedKey(accountId: string): string {
  return `balance-check-failed:${accountId}`;
}

/** Check failed. */
export function checkFailed(accountId: string): Alert {
  return {
    key: checkFailedKey(accountId),
    text: "The balance of at least one account could not be checked. To see which: pnpm finance:check",
  };
}
