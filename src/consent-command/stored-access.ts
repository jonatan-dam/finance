// The stored document of an SB1 bank and its check on read (SPEC.md § Stored document of an SB1 bank, T155), and which
// of the two kinds a document is and what each route may use of it (T156). Internal; not exported from index.ts. The
// check gives no reason, because the document holds a secret refresh token.
import type { ConsentRecord } from "../store/index.js";
import {
  type Check,
  hasShape,
  isConsentId,
  isFilledText,
  isInstant,
  isListOf,
  isTextOrNull,
  isUnique,
} from "./document-shape.js";
import { MAX_REFRESH_TOKEN_LENGTH } from "./limits.js";
import { checkStored, EMPTY, isEmpty, type StoredConsent } from "./stored-document.js";

type StoredAccessLink = {
  readonly accountId: string;
  readonly accountKey: string;
  readonly matchKey: string | null;
};

type StoredAccessCurrent = {
  /** 32 lower-case hex digits. */
  readonly id: string;
  /** Secret; null once the bank has refused it. */
  readonly refreshToken: string | null;
  /** An instant: the end that the app counts. */
  readonly validUntil: string;
  readonly links: readonly StoredAccessLink[];
};

type StoredClaim = { readonly claim: string; readonly until: string };
type StoredLogin = { readonly refreshToken: string; readonly validUntil: string };

export type StoredAccess = {
  readonly route: "sb1";
  /** The access that imports use. */
  readonly current: StoredAccessCurrent | null;
  /** The claim of the process that refreshes now. */
  readonly refreshing: StoredClaim | null;
  /** A new login whose accounts are not linked yet. */
  readonly unlinked: StoredLogin | null;
  /** The latest possible end of each access that the app does not use or does not know. */
  readonly mayBeOpen: readonly string[];
};

const EMPTY_ACCESS: StoredAccess = {
  route: "sb1",
  current: null,
  refreshing: null,
  unlinked: null,
  mayBeOpen: [],
};

const orNull =
  (check: Check): Check =>
  (value) =>
    value === null || check(value);

const isRefreshToken: Check = (value) =>
  typeof value === "string" && value.length <= MAX_REFRESH_TOKEN_LENGTH && /^[!-~]+$/.test(value);

const isLink: Check = (value) =>
  hasShape<StoredAccessLink>(value, {
    accountId: isFilledText,
    accountKey: isFilledText,
    matchKey: isTextOrNull,
  });

const isCurrent: Check = (value) =>
  hasShape<StoredAccessCurrent>(value, {
    id: isConsentId,
    refreshToken: orNull(isRefreshToken),
    validUntil: isInstant,
    links: isListOf(isLink),
  });

const isClaim: Check = (value) =>
  hasShape<StoredClaim>(value, { claim: isConsentId, until: isInstant });

const isLogin: Check = (value) =>
  hasShape<StoredLogin>(value, { refreshToken: isRefreshToken, validUntil: isInstant });

/** The rules between values: a claim needs an access, `links` is not empty, and no account id or key occurs twice. */
function isConsistent({ current, refreshing }: StoredAccess): boolean {
  if (current === null) return refreshing === null;
  return (
    current.links.length > 0 &&
    isUnique(current.links.map((link) => link.accountId)) &&
    isUnique(current.links.map((link) => link.accountKey))
  );
}

/** The document, checked as a whole; null when it is not valid. */
function checkAccess(document: unknown): StoredAccess | null {
  const valid = hasShape<StoredAccess>(document, {
    route: (value) => value === "sb1",
    current: orNull(isCurrent),
    refreshing: orNull(isClaim),
    unlinked: orNull(isLogin),
    mayBeOpen: isListOf(isInstant),
  });
  return valid && isConsistent(document) ? document : null;
}

export type Stored =
  | { readonly kind: "sb1"; readonly document: StoredAccess }
  | { readonly kind: "aggregator"; readonly document: StoredConsent };

/** The document of either kind; null when it is not valid. The kind follows from an own key `route`, whatever its value. */
export function readStored(record: ConsentRecord): Stored | null {
  const { revision, document } = record;
  if (
    revision !== 0 &&
    typeof document === "object" &&
    document !== null &&
    Object.hasOwn(document, "route")
  ) {
    const access = checkAccess(document);
    return access === null ? null : { kind: "sb1", document: access };
  }
  const consent = checkStored(record);
  return consent === null ? null : { kind: "aggregator", document: consent };
}

/** True when nothing is stored. An entry that has expired still counts. */
export const isEmptyAccess = ({
  current,
  refreshing,
  unlinked,
  mayBeOpen,
}: StoredAccess): boolean =>
  current === null && refreshing === null && unlinked === null && mayBeOpen.length === 0;

export const isEmptyStored = (stored: Stored): boolean =>
  stored.kind === "sb1" ? isEmptyAccess(stored.document) : isEmpty(stored.document);

/** A stored document as a command for one route sees it. "other-route" may not be used or changed. */
export type View<Document extends object> = (stored: Stored) => Document | "other-route";

/** For the aggregator route. An empty document of either kind is empty for both. */
export const consentOf: View<StoredConsent> = (stored) => {
  if (stored.kind === "aggregator") return stored.document;
  return isEmptyAccess(stored.document) ? EMPTY : "other-route";
};

/** For the SB1 route. */
export const accessOf: View<StoredAccess> = (stored) => {
  if (stored.kind === "sb1") return stored.document;
  return isEmpty(stored.document) ? EMPTY_ACCESS : "other-route";
};

/** The document that a change on the route of `view` starts from; null is not valid. */
const toChange =
  <Document extends object>(view: View<Document>) =>
  (record: ConsentRecord): Document | "other-route" | null => {
    const stored = readStored(record);
    return stored === null ? null : view(stored);
  };

export const consentToChange = toChange(consentOf);
export const accessToChange = toChange(accessOf);
