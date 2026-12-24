// The changes that an import run makes to an account's stored state (SPEC.md § Order of a run, steps 1, 3, 5
// and 6; T069). Internal and pure: the run reads the clock and the store, and commits what these return.
import type { IsoDate } from "../core/index.js";
import { dayNumber } from "./dates.js";
import type { FetchState, LocalMinute, RouteError } from "./types.js";

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
/** Longest pause after a rate limit, 31 days: a technical bound of the SPEC that keeps the date valid. */
const MAX_PAUSE_MS = 31 * 24 * 60 * MS_PER_MINUTE;

/** The state of an account for which nothing is saved yet (revision 0). */
export const EMPTY_STATE: FetchState = {
  attempts: 0,
  lastAttempt: null,
  pausedUntil: null,
  expiredConsent: null,
  importedTo: null,
  raws: [],
  pendingTransactions: null,
  pendingBalance: null,
};

/** The raw responses from before `today − retentionDays`, and the state without them; null when there are none. */
export function withoutOldRaws(
  state: FetchState,
  today: IsoDate,
  retentionDays: number,
): { readonly state: FetchState; readonly deleted: readonly number[] } | null {
  // Compared as day numbers, so that no date before the year 0000 is ever made.
  const firstKept = dayNumber(today) - retentionDays;
  const old = state.raws.filter(({ day }) => dayNumber(day) < firstKept);
  if (old.length === 0) return null;
  const deleted = old.map(({ number }) => number);
  const kept = (pointer: number | null): number | null =>
    pointer !== null && deleted.includes(pointer) ? null : pointer;
  return {
    state: {
      ...state,
      raws: state.raws.filter((entry) => !old.includes(entry)),
      pendingTransactions: kept(state.pendingTransactions),
      pendingBalance: kept(state.pendingBalance),
    },
    deleted,
  };
}

/** The state with one more attempt, made at `at`. */
export function withAttempt(state: FetchState, at: LocalMinute): FetchState {
  const last = state.lastAttempt;
  const countThatDay = last?.at.day === at.day ? last.countThatDay + 1 : 1;
  return { ...state, attempts: state.attempts + 1, lastAttempt: { at, countThatDay } };
}

/** The end of the longest pause that `errors` ask for, or null when none of them is a rate limit. */
export function pauseEnd(
  errors: readonly RouteError[],
  pauseMinutes: number,
  now: Date,
): string | null {
  const pauses = errors
    .filter((error) => error.kind === "rate-limited")
    .map(({ retryAfterSeconds: seconds }) =>
      // NaN and negative numbers fail the comparison.
      typeof seconds === "number" && seconds >= 0
        ? Math.ceil(seconds * MS_PER_SECOND)
        : pauseMinutes * MS_PER_MINUTE,
    );
  if (pauses.length === 0) return null;
  const pause = Math.min(Math.max(...pauses), MAX_PAUSE_MS);
  return new Date(now.getTime() + pause).toISOString();
}

/** What one answered attempt changes. */
export type Answered = {
  /** The attempt's number, which its raw response gets too. */
  readonly number: number;
  readonly day: IsoDate;
  /** Whether each part succeeded. */
  readonly transactions: boolean;
  readonly balances: boolean;
  readonly pausedUntil: string | null;
  /** The consent id, when the bank said that the consent has expired. */
  readonly expiredConsent: string | null;
};

/** True when another run has stored a newer response than `number` (SPEC: late response). */
export function isLate(state: FetchState, number: number): boolean {
  return state.raws.some((entry) => entry.number > number);
}

/** The state after an answered attempt; null when the answer changes nothing in it. */
export function withAnswer(state: FetchState, answered: Answered): FetchState | null {
  const { number, day, transactions, balances, pausedUntil, expiredConsent } = answered;
  let next = state;
  if (transactions || balances) {
    // A late response is stored, but never imported over newer data: the pointers stay.
    const late = isLate(state, number);
    next = {
      ...next,
      raws: [...state.raws, { number, day }].sort((a, b) => a.number - b.number),
      pendingTransactions: transactions && !late ? number : state.pendingTransactions,
      pendingBalance: balances && !late ? number : state.pendingBalance,
    };
  }
  if (
    pausedUntil !== null &&
    (state.pausedUntil === null || new Date(pausedUntil) > new Date(state.pausedUntil))
  )
    next = { ...next, pausedUntil };
  if (expiredConsent !== null && expiredConsent !== state.expiredConsent)
    next = { ...next, expiredConsent };
  return next === state ? null : next;
}
