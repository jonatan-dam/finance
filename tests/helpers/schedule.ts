// Shared helpers for the ingest schedule tests (src/ingest/schedule.*.test.ts, T067): the shared setup of
// src/ingest/SPEC.md § Synthetic examples › Schedule, and builders for fetch states and instants.
// Test code only; nothing here is the implementation. All data is synthetic
// (fixtures/ingest/schedule-setup.json).
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type {
  Consent,
  FetchDecision,
  FetchState,
  LocalMinute,
  ScheduleRules,
  SkipReason,
  WindowRules,
} from "../../src/ingest/index.js";
import { readJson } from "./json.js";

type ScheduleSetup = {
  readonly rules: ScheduleRules;
  readonly consent: { readonly id: string; readonly validUntil: string };
  readonly window: WindowRules;
};

const SETUP = readJson("fixtures/ingest/schedule-setup.json") as unknown as ScheduleSetup;

/** Shared rules: 06:00 and 16:00 in Europe/Oslo, at most 4 attempts a day. */
export const SCHEDULE: ScheduleRules = SETUP.rules;
/** Shared window rules: 10 days of overlap, 90 days for the first fetch. */
export const WINDOW_RULES: WindowRules = SETUP.window;

/** The shared rules with some fields replaced. */
export const rulesWith = (over: Partial<ScheduleRules>): ScheduleRules => ({
  ...SCHEDULE,
  ...over,
});

/** The shared consent "c1", valid until 2026-12-31T00:00:00Z, with some fields replaced. */
export const consentWith = (over: Partial<Consent> = {}): Consent => ({
  id: SETUP.consent.id,
  validUntil: new Date(SETUP.consent.validUntil),
  ...over,
});

/** The shared consent, valid until the last instant that `Date` can hold. */
export const endlessConsent = (): Consent => consentWith({ validUntil: new Date(8.64e15) });

// ---- States ----

/** The state of an account without any attempt. */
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

/** A state whose last attempt was at `day` `time`, the `count`th of that day. */
export function lastAt(
  day: string,
  time: string,
  count = 1,
  over: Partial<FetchState> = {},
): FetchState {
  return {
    ...EMPTY_STATE,
    attempts: count,
    lastAttempt: { at: { day, time }, countThatDay: count },
    ...over,
  };
}

/** The state after an attempt at `at`, as SPEC § Order of a run, step 5, saves it. */
export function afterAttempt(state: FetchState | null, at: LocalMinute): FetchState {
  const before = state ?? EMPTY_STATE;
  const last = before.lastAttempt;
  const countThatDay = last !== null && last.at.day === at.day ? last.countThatDay + 1 : 1;
  return { ...before, attempts: before.attempts + 1, lastAttempt: { at, countThatDay } };
}

// ---- Instants ----

/** An Oslo wall-clock time in winter (UTC+1); `time` is `HH:MM` or `HH:MM:SS.sss`. */
export const winter = (day: string, time: string): Date => new Date(`${day}T${time}+01:00`);
/** An Oslo wall-clock time in summer (UTC+2). */
export const summer = (day: string, time: string): Date => new Date(`${day}T${time}+02:00`);

// The clock changes of 2026 in Europe/Oslo: summer time from the first instant until the second.
const SUMMER_FROM = Date.UTC(2026, 2, 29, 1);
const SUMMER_TO = Date.UTC(2026, 9, 25, 1);

/** Reference: the local minute in Europe/Oslo of an instant in 2026, without a time zone database. */
export function osloMinute(now: Date): LocalMinute {
  const t = now.getTime();
  const hours = t >= SUMMER_FROM && t < SUMMER_TO ? 2 : 1;
  const text = new Date(t + hours * 3_600_000).toISOString();
  return { day: text.slice(0, 10), time: text.slice(11, 16) };
}

// ---- Expected answers ----

export const fetchAt = (day: string, time: string): FetchDecision => ({
  kind: "fetch",
  at: { day, time },
});

export const skip = (reason: SkipReason): FetchDecision => ({ kind: "skip", reason });

// ---- Thrown errors ----

/**
 * `f` throws a `RangeError`. Its message, and that of any `cause`, holds none of `values`; the message
 * holds `name`, the argument at fault, when one is given.
 */
export function expectRangeError(
  f: () => unknown,
  name: string | null = null,
  values: readonly string[] = [],
): void {
  let caught: unknown;
  try {
    f();
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(RangeError);
  if (name !== null) expect((caught as Error).message).toContain(name);
  for (let e = caught; e instanceof Error; e = e.cause)
    for (const value of values) expect(e.message).not.toContain(value);
}
