// The alerts for consents that end soon or have ended (SPEC.md § Consent that ends soon, § Wrong input; T098).
// Messages name the argument only, never a value.
import type { Alert, AlertConditions, ConsentEnd } from "./types.js";
import { consentEnded, consentEnding } from "./wording.js";

/** Local years that are accepted for `now`, the last one also for an end: technical bounds, not facts. */
const FIRST_LOCAL_YEAR = 1970;
const LAST_LOCAL_YEAR = 9999;
/** Every day of the UTC calendar has this many milliseconds. */
const MS_PER_UTC_DAY = 86_400_000;

/** A calendar day in the time zone: its year, and a whole number that goes up by one per day. */
type LocalDay = { readonly year: number; readonly dayNumber: number };

function dayFormat(timezone: string): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      calendar: "gregory",
      numberingSystem: "latn",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
  } catch {
    // The runtime's own message holds the time zone, so it is not passed on, not even as a cause.
    throw new RangeError("timezone must be a time zone that the runtime accepts");
  }
}

/** The calendar day of `date`. The year has no era, so the caller keeps dates before our era away. */
function localDay(date: Date, format: Intl.DateTimeFormat): LocalDay {
  const parts = format.formatToParts(date);
  const part = (type: "year" | "month" | "day"): number =>
    Number(parts.find((p) => p.type === type)?.value);
  const year = part("year");
  // Midnight UTC of that calendar day, so the division is exact and a change of the clock has no effect.
  return { year, dayNumber: Date.UTC(year, part("month") - 1, part("day")) / MS_PER_UTC_DAY };
}

function requireWarnDays(warnDays: readonly number[]): void {
  if (warnDays.length === 0) throw new RangeError("warnDays must not be empty");
  if (!warnDays.every((n) => Number.isSafeInteger(n) && n >= 1))
    throw new RangeError("warnDays must each be a safe integer from 1");
}

/** The calendar day of `now`; `RangeError` unless it is valid and within the supported years. */
function requireToday(now: Date, format: Intl.DateTimeFormat): LocalDay {
  // The UTC year refuses an invalid Date (NaN) and years before our era, before anything is formatted.
  if (now.getUTCFullYear() >= FIRST_LOCAL_YEAR - 1) {
    const today = localDay(now, format);
    if (today.year >= FIRST_LOCAL_YEAR && today.year <= LAST_LOCAL_YEAR) return today;
  }
  throw new RangeError("now must be a valid Date within the supported years");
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
