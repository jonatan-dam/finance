// The stored document of a bank and its check on read (SPEC.md § Stored document, T073, T077). Internal; not exported
// from index.ts. The check only answers yes or no: it never repairs, and gives no reason, because the document
// holds secret session ids.
import type { ConsentRecord } from "../store/index.js";

type StoredLink = {
  readonly accountId: string;
  readonly uid: string;
  readonly matchKey: string | null;
};

export type StoredCurrent = {
  /** 32 lower-case hex digits, new for every consent. */
  readonly id: string;
  /** Secret. */
  readonly sessionId: string;
  /** An instant, from the aggregator's answer. */
  readonly validUntil: string;
  readonly links: readonly StoredLink[];
};

type StoredSession = { readonly sessionId: string; readonly validUntil: string };

/** An instant is a text that equals `toISOString()` of the date it names. */
export type StoredConsent = {
  /** The consent that imports use. */
  readonly current: StoredCurrent | null;
  /** Sessions that the app does not use and still has to end. */
  readonly toEnd: readonly StoredSession[];
  /** For each code exchange without a known result: until when a session from it could be open. */
  readonly mayBeOpen: readonly string[];
};

export const EMPTY: StoredConsent = { current: null, toEnd: [], mayBeOpen: [] };

/** True when nothing is stored. An entry that has expired still counts (SPEC.md § Stored document, "Empty"). */
export const isEmpty = ({ current, toEnd, mayBeOpen }: StoredConsent): boolean =>
  current === null && toEnd.length === 0 && mayBeOpen.length === 0;

type Check = (value: unknown) => boolean;

/** True when `value` is an object with exactly the keys of `checks`, each with a valid value. */
function hasShape<T extends object>(
  value: unknown,
  checks: { readonly [K in keyof T]-?: Check },
): value is T {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const entries = Object.entries<Check>(checks);
  if (Object.keys(value).length !== entries.length) return false;
  const values = value as Readonly<Record<string, unknown>>;
  return entries.every(([key, check]) => Object.hasOwn(value, key) && check(values[key]));
}

const isListOf =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every((entry) => check(entry));

const isFilledText: Check = (value) => typeof value === "string" && value !== "";
const isTextOrNull: Check = (value) => value === null || typeof value === "string";
const isConsentId: Check = (value) => typeof value === "string" && /^[0-9a-f]{32}$/.test(value);

const isInstant: Check = (value) => {
  if (typeof value !== "string") return false;
  const date = new Date(value);
  // toISOString() throws for an invalid date.
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
};

const isLink: Check = (value) =>
  hasShape<StoredLink>(value, {
    accountId: isFilledText,
    uid: isFilledText,
    matchKey: isTextOrNull,
  });

const isCurrent: Check = (value) =>
  hasShape<StoredCurrent>(value, {
    id: isConsentId,
    sessionId: isFilledText,
    validUntil: isInstant,
    links: isListOf(isLink),
  });

const isSession: Check = (value) =>
  hasShape<StoredSession>(value, { sessionId: isFilledText, validUntil: isInstant });

const isUnique = (texts: readonly string[]): boolean => new Set(texts).size === texts.length;

/** The rules between values: `links` is not empty, and no account id, uid or session id occurs twice. */
function isConsistent({ current, toEnd }: StoredConsent): boolean {
  const toEndIds = toEnd.map((session) => session.sessionId);
  if (current === null) return isUnique(toEndIds);
  return (
    current.links.length > 0 &&
    isUnique(current.links.map((link) => link.accountId)) &&
    isUnique(current.links.map((link) => link.uid)) &&
    isUnique([current.sessionId, ...toEndIds])
  );
}

/** The bank's document, checked as a whole; null when it is not valid. Revision 0 is the empty document. */
export function checkStored({ revision, document }: ConsentRecord): StoredConsent | null {
  // By the revision and not by the document: a null that was saved is not valid.
  if (revision === 0) return EMPTY;
  const valid = hasShape<StoredConsent>(document, {
    current: (value) => value === null || isCurrent(value),
    toEnd: isListOf(isSession),
    mayBeOpen: isListOf(isInstant),
  });
  return valid && isConsistent(document) ? document : null;
}
