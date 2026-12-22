// Checks of a stored fetch state and a stored raw response (SPEC.md § Import of a stored response, "Checks on
// read", T068). Internal. Nothing that fails a check is repaired or described.
import type { IsoDate } from "../core/index.js";
import { TIME_SHAPE } from "./schedule.js";
import { type Checks, hasShape, isDate, isString, isStringOrNull } from "./shape.js";
import type { FetchState, LocalMinute, RawTransactionPages } from "./types.js";

/** A raw response as the store holds it; a part that could not be fetched is null. */
export type RawResponse = {
  /** The local day of the attempt. */
  readonly day: IsoDate;
  readonly transactions: RawTransactionPages | null;
  readonly balances: string | null;
};

const isIntegerFrom = (value: unknown, least: number): boolean =>
  Number.isSafeInteger(value) && (value as number) >= least;

/** True for a text in the exact form of `toISOString()`; `Date` also reads others, some as local time. */
function isInstant(value: unknown): boolean {
  if (!isString(value)) return false;
  const instant = new Date(value);
  // `toISOString` throws for an invalid Date.
  return !Number.isNaN(instant.getTime()) && instant.toISOString() === value;
}

// ---- State ----

const MINUTE: Checks<LocalMinute> = {
  day: isDate,
  time: (value) => isString(value) && TIME_SHAPE.test(value),
};
const LAST_ATTEMPT: Checks<NonNullable<FetchState["lastAttempt"]>> = {
  at: (value) => hasShape(value, MINUTE),
  countThatDay: (value) => isIntegerFrom(value, 1),
};
const RAW_ENTRY: Checks<FetchState["raws"][number]> = {
  number: (value) => isIntegerFrom(value, 1),
  day: isDate,
};
const isPointer = (value: unknown): boolean => value === null || isIntegerFrom(value, 1);

const STATE: Checks<FetchState> = {
  attempts: (value) => isIntegerFrom(value, 0),
  lastAttempt: (value) => value === null || hasShape(value, LAST_ATTEMPT),
  pausedUntil: (value) => value === null || isInstant(value),
  expiredConsent: isStringOrNull,
  importedTo: (value) => value === null || isDate(value),
  raws: (value) => Array.isArray(value) && value.every((entry) => hasShape(entry, RAW_ENTRY)),
  pendingTransactions: isPointer,
  pendingBalance: isPointer,
};

/** The rules between the fields of a state. */
function fieldsFit(state: FetchState): boolean {
  const { attempts, lastAttempt, raws } = state;
  if ((lastAttempt === null) !== (attempts === 0)) return false;
  if (lastAttempt !== null && lastAttempt.countThatDay > attempts) return false;
  let previous = 0;
  for (const { number } of raws) {
    if (number <= previous || number > attempts) return false;
    previous = number;
  }
  return [state.pendingTransactions, state.pendingBalance].every(
    (pointer) => pointer === null || raws.some(({ number }) => number === pointer),
  );
}

/** True when a saved state follows every rule of "Checks on read". Not for revision 0, which has no state. */
export function isFetchState(state: unknown): state is FetchState {
  return hasShape(state, STATE) && fieldsFit(state);
}

// ---- Raw response ----

const WINDOW: Checks<RawTransactionPages["window"]> = { from: isDate, to: isDate };
const PAGES: Checks<RawTransactionPages> = {
  window: (value) => hasShape(value, WINDOW) && value.from <= value.to,
  // Without a page, every pending item would look vanished.
  pages: (value) => Array.isArray(value) && value.length > 0 && value.every(isString),
};
const RAW_RESPONSE: Checks<RawResponse> = {
  day: isDate,
  transactions: (value) => value === null || hasShape(value, PAGES),
  balances: isStringOrNull,
};

/**
 * True when a stored raw response follows the rules of "Checks on read" and is from `day`, the day of its
 * entry in `raws`. The import itself checks, for each part, that the part its pointer names is not null.
 */
export function isRawResponse(raw: unknown, day: IsoDate | undefined): raw is RawResponse {
  return hasShape(raw, RAW_RESPONSE) && raw.day === day;
}
