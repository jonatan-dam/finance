// When an account may be fetched and which days to ask for (SPEC.md § When a fetch is due, § Which dates;
// T067). Pure: the caller passes `now` or `today`. Messages name the argument only, never a value.
import type { IsoDate } from "../core/index.js";
import { dateFromDayNumber, dayNumber, isValidDate } from "./dates.js";
import type {
  Consent,
  FetchDecision,
  FetchState,
  LocalMinute,
  ScheduleRules,
  SkipReason,
  WindowRules,
} from "./types.js";

/** First day that `YYYY-MM-DD` can hold: a technical bound, not a fact. */
export const FIRST_DAY_NUMBER = dayNumber("0000-01-01");

/** Local years that `decideFetch` accepts: technical bounds that keep a day in the form `YYYY-MM-DD`. */
const FIRST_LOCAL_YEAR = 1970;
const LAST_LOCAL_YEAR = 9999;
const NOW_MESSAGE = "now must be a valid Date within the supported years";

/** A time of day as `HH:MM`, from 00:00 to 23:59. */
export const TIME_SHAPE = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;

/** Throws `RangeError` unless `value` is a safe integer from `least`. */
export function requireInteger(value: number, least: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < least)
    throw new RangeError(`${name} must be a safe integer from ${String(least)}`);
}

/** `now` as a wall-clock minute in `timezone`; seconds are dropped. */
export function localMinute(now: Date, timezone: string): LocalMinute {
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      calendar: "gregory",
      numberingSystem: "latn",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    // The runtime's own message holds the time zone, so it is not passed on, not even as a cause.
    throw new RangeError("timezone must be a time zone that the runtime accepts");
  }
  // The formatted year has no era, so years before our era are refused by the UTC year first.
  // An invalid Date has the year NaN, which fails this comparison too.
  if (!(now.getUTCFullYear() >= FIRST_LOCAL_YEAR - 1)) throw new RangeError(NOW_MESSAGE);
  const parts = format.formatToParts(now);
  const part = (type: "year" | "month" | "day" | "hour" | "minute"): string =>
    parts.find((p) => p.type === type)?.value ?? "";
  const year = Number(part("year"));
  if (!(year >= FIRST_LOCAL_YEAR && year <= LAST_LOCAL_YEAR)) throw new RangeError(NOW_MESSAGE);
  return {
    day: `${part("year")}-${part("month")}-${part("day")}`,
    time: `${part("hour")}:${part("minute")}`,
  };
}

/** Throws `RangeError` unless `times` is not empty, each `HH:MM`, and strictly ascending. */
function requireTimes(times: readonly string[]): void {
  if (times.length === 0) throw new RangeError("times must not be empty");
  let previous = "";
  for (const time of times) {
    if (!TIME_SHAPE.test(time)) throw new RangeError("times must each be a time of day as HH:MM");
    if (time <= previous) throw new RangeError("times must be strictly ascending");
    previous = time;
  }
}

/** A minute as text; the code-unit order of these texts is the order in time. */
function minuteText(at: LocalMinute): string {
  return `${at.day} ${at.time}`;
}

/** The latest sync time that has passed at `at`, or null when there is none to catch up (rule 5). */
function latestSyncTime(at: LocalMinute, rules: ScheduleRules): LocalMinute | null {
  const passed = rules.times.filter((time) => time <= at.time).at(-1);
  if (passed !== undefined) return { day: at.day, time: passed };
  const last = rules.times.at(-1);
  if (last === undefined || rules.times.length >= rules.maxPerDay) return null;
  return { day: dateFromDayNumber(dayNumber(at.day) - 1), time: last };
}

function skip(reason: SkipReason): FetchDecision {
  return { kind: "skip", reason };
}

/** Whether an account may be fetched now. Pure. `RangeError` for wiring errors (SPEC § When a fetch is due). */
export function decideFetch(
  state: FetchState | null,
  consent: Consent | null,
  rules: ScheduleRules,
  now: Date,
): FetchDecision {
  // Wiring errors come before every rule, also when a rule would skip the account.
  const at = localMinute(now, rules.timezone);
  requireTimes(rules.times);
  requireInteger(rules.maxPerDay, 1, "maxPerDay");

  // A comparison with an invalid Date is false, so rules 2 and 4 ask for the opposite and negate it:
  // input that cannot be read never leads to a fetch.
  if (consent === null) return skip("no-consent");
  if (!(now < consent.validUntil) || state?.expiredConsent === consent.id)
    return skip("consent-expired");

  const last = state?.lastAttempt ?? null;
  if (last !== null && last.at.day > at.day) return skip("clock");

  const pausedUntil = state?.pausedUntil ?? null;
  if (pausedUntil !== null && !(now >= new Date(pausedUntil))) return skip("paused");

  if (last !== null) {
    const latest = latestSyncTime(at, rules);
    if (latest === null || minuteText(last.at) >= minuteText(latest)) return skip("not-due");
    if (last.at.day === at.day && last.countThatDay >= rules.maxPerDay) return skip("daily-limit");
  }
  return { kind: "fetch", at };
}

/** The days to ask for, both included. Pure. `RangeError` for arguments that are not valid (SPEC § Which dates). */
export function fetchWindow(
  importedTo: IsoDate | null,
  today: IsoDate,
  rules: WindowRules,
): { readonly from: IsoDate; readonly to: IsoDate } {
  if (!isValidDate(today)) throw new RangeError("today must be a valid date");
  if (importedTo !== null && !isValidDate(importedTo))
    throw new RangeError("importedTo must be a valid date or null");
  requireInteger(rules.overlapDays, 0, "overlapDays");
  requireInteger(rules.firstFetchDays, 1, "firstFetchDays");

  const todayNumber = dayNumber(today);
  const from =
    importedTo === null
      ? todayNumber - rules.firstFetchDays
      : dayNumber(importedTo) - rules.overlapDays;
  if (from < FIRST_DAY_NUMBER) {
    const name = importedTo === null ? "firstFetchDays" : "overlapDays";
    throw new RangeError(`${name} gives a start before the first supported year`);
  }
  return { from: dateFromDayNumber(Math.min(from, todayNumber)), to: today };
}
