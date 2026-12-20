// The messages between the app and the library's process, and the checks of its answers (SPEC.md § The client ›
// Library process; ADR 0017). The process runs code that the app does not trust: nothing in a message is used
// before `checkAnswer` has accepted all of it.
import { isMoney } from "../core/index.js";
import { isValidDate } from "./dates.js";
import type {
  ActualAccount,
  ActualClientErrorKind,
  ActualEntry,
  ClientResult,
  EntryCreate,
  EntryDelete,
  EntryUpdate,
} from "./types.js";

// ---- Messages ----

/** The longest line that the app accepts from the process, in UTF-16 code units, without the line feed. */
export const MAX_MESSAGE_LENGTH = 16_777_216;

export type LibraryStart = {
  readonly serverUrl: string;
  readonly budgetId: string;
  readonly apiKey: string;
  readonly encryptionPassword: string | null;
  /** The work folder. */
  readonly dataDir: string;
};

/** One call. `id` is 1 for the first message and goes up by 1. */
export type ToLibrary = { readonly id: number } & (
  | { readonly call: "open"; readonly start: LibraryStart }
  | { readonly call: "accounts" }
  | { readonly call: "entries"; readonly actualAccountId: string }
  | {
      readonly call: "create";
      readonly actualAccountId: string;
      readonly creates: readonly EntryCreate[];
    }
  | { readonly call: "update"; readonly update: EntryUpdate }
  | { readonly call: "remove"; readonly entry: EntryDelete }
  | { readonly call: "sync" }
);

/** The kinds that the program may report. The app itself decides the other four. */
export type LibraryErrorKind = Exclude<
  ActualClientErrorKind,
  "timeout" | "busy" | "work-folder" | "cleanup-failed"
>;

/** The one answer to the call with the same `id`. */
export type FromLibrary = {
  readonly id: number;
  readonly result:
    | { readonly ok: true; readonly value: unknown }
    | { readonly ok: false; readonly error: LibraryErrorKind };
};

// ---- Checks ----

/** Whether a value from the process has the form of a `T`. */
export type Check<T> = (value: unknown) => value is T;

const isString: Check<string> = (value) => typeof value === "string";
const isStringOrNull: Check<string | null> = (value) => value === null || isString(value);
const isBoolean: Check<boolean> = (value) => typeof value === "boolean";
const isId: Check<string> = (value): value is string => isString(value) && value !== "";
const isDate: Check<string> = (value): value is string => isString(value) && isValidDate(value);
/** Anything that JSON can hold. */
const isAnything: Check<unknown> = (value): value is unknown => value !== undefined;

/** An object with exactly the keys of `T`, each with a value of the right form. */
function objectOf<T>(fields: { readonly [K in keyof T]-?: Check<T[K]> }): Check<T> {
  const checks = Object.entries<Check<unknown>>(fields);
  return (value): value is T => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const given = new Map<string, unknown>(Object.entries(value));
    return (
      given.size === checks.length &&
      checks.every(([key, isRight]) => given.has(key) && isRight(given.get(key)))
    );
  };
}

/** A list of items of the right form, each with an id of its own. */
function listOf<T>(isItem: Check<T>, idOf: (item: T) => string): Check<readonly T[]> {
  return (value): value is readonly T[] =>
    Array.isArray(value) && value.every(isItem) && new Set(value.map(idOf)).size === value.length;
}

// ---- The value of each call ----

export const isOpened = objectOf<{ readonly serverVersion: string | null }>({
  serverVersion: isStringOrNull,
});

export const isAccounts = listOf(
  objectOf<ActualAccount>({ actualAccountId: isId, closed: isBoolean }),
  (account) => account.actualAccountId,
);

export const isEntries = listOf(
  objectOf<ActualEntry>({
    actualId: isId,
    importedId: isStringOrNull,
    amount: isMoney,
    date: isDate,
    cleared: isBoolean,
    reconciled: isBoolean,
    split: isBoolean,
    transfer: isBoolean,
  }),
  (entry) => entry.actualId,
);

/** The value of every call that only changes something. */
export const isNull: Check<null> = (value) => value === null;

// ---- The whole answer ----

/** Complete by its type: a new kind has to be added here. */
const ERROR_KINDS: ReadonlySet<unknown> = new Set(
  Object.keys({
    unreachable: true,
    redirected: true,
    unauthorized: true,
    "budget-not-found": true,
    "password-required": true,
    "wrong-password": true,
    incompatible: true,
    "invalid-response": true,
    failed: true,
  } satisfies Record<LibraryErrorKind, true>),
);

const isMessage = objectOf<{ readonly id: unknown; readonly result: unknown }>({
  id: isAnything,
  result: isAnything,
});
const isSuccess = objectOf<{ readonly ok: true; readonly value: unknown }>({
  ok: (value) => value === true,
  value: isAnything,
});
const isFailure = objectOf<{ readonly ok: false; readonly error: LibraryErrorKind }>({
  ok: (value) => value === false,
  error: (value): value is LibraryErrorKind => ERROR_KINDS.has(value),
});

/** The result in an answer to call `id`, or null when the message is wrong in any way. */
export function checkAnswer<T>(
  message: unknown,
  id: number,
  isValue: Check<T>,
): ClientResult<T> | null {
  if (!isMessage(message) || message.id !== id) return null;
  const { result } = message;
  if (isSuccess(result)) return isValue(result.value) ? { ok: true, value: result.value } : null;
  return isFailure(result) ? { ok: false, error: result.error } : null;
}
