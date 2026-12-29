// Reading and changing a bank's stored document (SPEC.md § Stored document, "Change" and its details, T074; § Revoke,
// T077; for both routes, T156). A change is always made on the newest document, so nothing that another process saved is
// lost, and never on a document of the other route.
import type { MoneyResult } from "../core/index.js";
import type { ConsentRecord, ConsentRepository, RepositoryError } from "../store/index.js";
import {
  type ChangeError,
  changeDocument,
  type Edited,
  type LoadError,
  readRecord,
  saveDocument,
} from "./change-document.js";
import { MAX_CHANGE_TRIES } from "./limits.js";
import {
  accessToChange,
  consentToChange,
  readStored,
  type Stored,
  type StoredAccess,
} from "./stored-access.js";
import { EMPTY, type StoredConsent } from "./stored-document.js";

/** Builds the changed document. "conflict": another command has acted in the meantime, and nothing is saved. */
export type Edit = (newest: StoredConsent) => StoredConsent | "conflict";
/** The same for an SB1 bank. */
export type AccessEdit = (newest: StoredAccess, now: Date) => StoredAccess;

export type BankDocument = {
  /** The document of either route. */
  load(): Promise<MoneyResult<Stored, LoadError>>;
  /** Saves the newest document without its expired entries and with `edit`. One of the other route is a `conflict`. */
  change(edit: Edit): Promise<MoneyResult<null, ChangeError>>;
  /** `change` for an SB1 bank. */
  changeAccess(edit: AccessEdit): Promise<MoneyResult<null, ChangeError>>;
  /** Replaces the newest document by the empty one, valid or not; only for `revoke --forget`. */
  replace(): Promise<MoneyResult<Replaced, "conflict" | "storage">>;
};

type Replaced = {
  /** The document that was replaced; null when it was not valid. */
  readonly removed: Stored | null;
  /** The clock just before the save. */
  readonly now: Date;
};

/** True when the instant is after `now`: a session or an access until then can still be open. */
export const isAfter = (instant: string, now: Date): boolean => Date.parse(instant) > now.getTime();

function dropExpired(stored: StoredConsent, now: Date): StoredConsent {
  return {
    current: stored.current,
    toEnd: stored.toEnd.filter((session) => isAfter(session.validUntil, now)),
    mayBeOpen: stored.mayBeOpen.filter((instant) => isAfter(instant, now)),
  };
}

/** The same for an SB1 bank. A claim that has run out stays. */
export function dropExpiredAccess(stored: StoredAccess, now: Date): StoredAccess {
  const { unlinked, mayBeOpen } = stored;
  return {
    ...stored,
    unlinked: unlinked !== null && isAfter(unlinked.validUntil, now) ? unlinked : null,
    mayBeOpen: mayBeOpen.filter((instant) => isAfter(instant, now)),
  };
}

export function bankDocument(
  consents: ConsentRepository,
  bankId: string,
  now: () => Date,
): BankDocument {
  /** One change on the route of `check`. */
  async function changeOnRoute<Document extends object>(
    check: (record: ConsentRecord) => Document | "other-route" | null,
    edit: (newest: Document, now: Date) => Document | "conflict",
  ): Promise<MoneyResult<null, ChangeError>> {
    const changed = await changeDocument(
      consents,
      bankId,
      now,
      check,
      (newest, at): Edited<Document, "saved" | "conflict"> => {
        const edited = newest === "other-route" ? "conflict" : edit(newest, at);
        return edited === "conflict"
          ? { save: null, value: "conflict" }
          : { save: edited, value: "saved" };
      },
    );
    if (!changed.ok) return changed;
    return changed.value === "conflict"
      ? { ok: false, error: "conflict" }
      : { ok: true, value: null };
  }

  return {
    async load() {
      const record = await readRecord(consents, bankId);
      if (!record.ok) return record;
      const stored = readStored(record.value);
      return stored === null ? { ok: false, error: "stored-invalid" } : { ok: true, value: stored };
    },

    change: (edit) => changeOnRoute(consentToChange, (newest, at) => edit(dropExpired(newest, at))),

    changeAccess: (edit) =>
      changeOnRoute(accessToChange, (newest, at) => edit(dropExpiredAccess(newest, at), at)),

    async replace() {
      for (let tries = 0; tries < MAX_CHANGE_TRIES; tries += 1) {
        const record = await readRecord(consents, bankId);
        if (!record.ok) return record;
        const removed = readStored(record.value);
        const at = now();
        const result = await saveDocument(consents, bankId, record.value.revision, EMPTY);
        if (result === "saved") return { ok: true, value: { removed, now: at } };
        if (result === "storage") return { ok: false, error: "storage" };
      }
      return { ok: false, error: "conflict" };
    },
  };
}

/** Every bank id with a stored document; the error is the kind of the store's, and `storage` for an exception. */
export async function storedBankIds(
  consents: ConsentRepository,
): Promise<MoneyResult<readonly string[], RepositoryError["kind"]>> {
  try {
    const ids = await consents.bankIds();
    return ids.ok ? ids : { ok: false, error: ids.error.kind };
  } catch {
    return { ok: false, error: "storage" };
  }
}

// ---- Edits: each builds a new document ----

export function addPossibleSession(newest: StoredConsent, instant: string): StoredConsent {
  return { ...newest, mayBeOpen: [...newest.mayBeOpen, instant] };
}

/** Removes one entry with this instant, not all of them; none when it is already gone. */
export function removePossibleSession(newest: StoredConsent, instant: string): StoredConsent {
  const at = newest.mayBeOpen.indexOf(instant);
  return { ...newest, mayBeOpen: newest.mayBeOpen.filter((_, i) => i !== at) };
}

export function removeSession(newest: StoredConsent, sessionId: string): StoredConsent {
  return { ...newest, toEnd: newest.toEnd.filter((s) => s.sessionId !== sessionId) };
}

/** Takes the consent out of use; its session goes to the end of `toEnd`, also when it has expired. */
export function stopUsing(newest: StoredConsent): StoredConsent {
  const { current, toEnd } = newest;
  if (current === null) return newest;
  // Only these two fields: the check on read refuses other keys.
  const { sessionId, validUntil } = current;
  return { ...newest, current: null, toEnd: [...toEnd, { sessionId, validUntil }] };
}

/** Until when each access in the document may last at the bank, as far as the app knows; only ends after `now`. */
export function accessEnds({ current, mayBeOpen }: StoredAccess, now: Date): readonly string[] {
  // A refresh token that is null was refused by the bank, so that access has ended.
  const own = current === null || current.refreshToken === null ? [] : [current.validUntil];
  return [...mayBeOpen, ...own].filter((instant) => isAfter(instant, now));
}

/** Takes the access of an SB1 bank out of use: no token stays, only until when it may last. */
export const stopUsingAccess: AccessEdit = (newest, now) => ({
  ...newest,
  current: null,
  refreshing: null,
  unlinked: null,
  mayBeOpen: accessEnds(newest, now),
});
