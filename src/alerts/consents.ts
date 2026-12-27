// The alerts for consents that end soon or have ended (SPEC.md § Consent that ends soon, § Wrong input; T098).
// Messages name the argument only, never a value.
import { dayFormat, LAST_LOCAL_YEAR, localDay, requireToday } from "./days.js";
import type { Alert, AlertConditions, ConsentEnd } from "./types.js";
import { consentEnded, consentEnding } from "./wording.js";

function requireWarnDays(warnDays: readonly number[]): void {
  if (warnDays.length === 0) throw new RangeError("warnDays must not be empty");
  if (!warnDays.every((n) => Number.isSafeInteger(n) && n >= 1))
    throw new RangeError("warnDays must each be a safe integer from 1");
}

function requireConsent({ id, validUntil }: ConsentEnd): void {
  if (Number.isNaN(validUntil.getTime())) throw new RangeError("validUntil must be a valid Date");
  if (id === "") throw new RangeError("id must not be empty");
}

/** The lowest warning day that is not below `daysLeft`, or null. */
function nearestWarnDay(warnDays: readonly number[], daysLeft: number): number | null {
  let nearest: number | null = null;
  for (const n of warnDays) if (n >= daysLeft && (nearest === null || n < nearest)) nearest = n;
  return nearest;
}

/** The alerts for consents that end soon or have ended; null is a bank without a consent. Pure. `RangeError` as in SPEC § Wrong input. */
export function consentAlerts(
  consents: readonly (ConsentEnd | null)[],
  rules: { readonly warnDays: readonly number[]; readonly timezone: string },
  now: Date,
): AlertConditions {
  // Everything is checked before any rule, also when no alert would be due.
  requireWarnDays(rules.warnDays);
  const format = dayFormat(rules.timezone);
  const today = requireToday(now, format);
  const linked = consents.filter((consent) => consent !== null);
  linked.forEach(requireConsent);

  const due: Alert[] = [];
  for (const { id, validUntil } of linked) {
    // First, so that an end before our era is never formatted.
    if (now.getTime() >= validUntil.getTime()) {
      due.push(consentEnded(id));
      continue;
    }
    const end = localDay(validUntil, format);
    if (end.year > LAST_LOCAL_YEAR) continue;
    const warnDay = nearestWarnDay(rules.warnDays, end.dayNumber - today.dayNumber);
    if (warnDay !== null) due.push(consentEnding(warnDay, id));
  }
  return { due, over: [] };
}
