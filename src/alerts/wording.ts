// The subject, the keys and the texts of the alerts (SPEC.md § Keys, § Texts, T098; § Tax-card gap, T104; § Import that
// fails or stops, T108).
// Only this file makes them. The form of a key is stored data: changing it needs a plan for stored keys.
// A text holds no id, day, code or amount: its only variable is the warning day.
import type { Money } from "../core/index.js";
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

/** The key of "import stopped", which is also needed when the condition is over. */
export function importStoppedKey(accountId: string): string {
  return `import-stopped:${accountId}`;
}

/** Import stopped: the same text for every cause. */
export function importStopped(accountId: string): Alert {
  return {
    key: importStoppedKey(accountId),
    text: "The import of at least one account fails or has stopped, so new transactions are missing. To see which: pnpm finance:check --show-imports",
  };
}

/** What names the condition of a tax-card gap:the income year, the interest that the card counts on and the expected interest. */
type TaxCardInterest = {
  readonly year: number;
  readonly cardInterest: Money;
  readonly expectedInterest: Money;
};

/** The key of both alerts for the tax-card gap. It holds amounts, so it is never sent, printed or logged. */
function taxCardGapKey({ year, cardInterest, expectedInterest }: TaxCardInterest): string {
  return `tax-card-gap:${String(year)}:${String(cardInterest)}:${String(expectedInterest)}`;
}

/** Too much withheld: the card counts on less interest than expected. */
export function tooMuchWithheld(interest: TaxCardInterest): Alert {
  return {
    key: taxCardGapKey(interest),
    text: "The tax card counts on less interest than expected, so it may withhold too much tax. To see it: pnpm finance:check --show-amounts",
  };
}

/** Too little withheld: the card counts on more interest than expected. */
export function tooLittleWithheld(interest: TaxCardInterest): Alert {
  return {
    key: taxCardGapKey(interest),
    text: "The tax card counts on more interest than expected, so it may withhold too little tax. To see it: pnpm finance:check --show-amounts",
  };
}
