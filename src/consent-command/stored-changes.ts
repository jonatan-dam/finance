// Reading and changing a bank's stored document (SPEC.md § Stored document, "Change" and its details, T074; § Revoke,
// T077). A change is always made on the newest document, so nothing that another process saved is lost.
import type { MoneyResult } from "../core/index.js";
import type { ConsentRepository, RepositoryError } from "../store/index.js";
import {
  type ChangeError,
  changeDocument,
  type Edited,
  type LoadError,
  readRecord,
  saveDocument,
} from "./change-document.js";
import { MAX_CHANGE_TRIES } from "./limits.js";
import { checkStored, EMPTY, type StoredConsent } from "./stored-document.js";

/** Builds the changed document. "conflict": another command has acted in the meantime, and nothing is saved. */
export type Edit = (newest: StoredConsent) => StoredConsent | "conflict";

export type BankDocument = {
  load(): Promise<MoneyResult<StoredConsent, LoadError>>;
  /** Saves the newest document without its expired entries and with `edit`. */
  change(edit: Edit): Promise<MoneyResult<null, ChangeError>>;
  /** Replaces the newest document by the empty one, valid or not; only for `revoke --forget`. */
  replace(): Promise<MoneyResult<Replaced, "conflict" | "storage">>;
};

type Replaced = {
  /** The document that was replaced; null when it was not valid. */
  readonly removed: StoredConsent | null;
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

export function bankDocument(
  consents: ConsentRepository,
  bankId: string,
  now: () => Date,
): BankDocument {
  return {
    async load() {
      const record = await readRecord(consents, bankId);
      if (!record.ok) return record;
      const stored = checkStored(record.value);
      return stored === null ? { ok: false, error: "stored-invalid" } : { ok: true, value: stored };
    },

    async change(edit) {
      const changed = await changeDocument(
        consents,
        bankId,
        now,
        checkStored,
        (newest, at): Edited<StoredConsent, "saved" | "conflict"> => {
          const edited = edit(dropExpired(newest, at));
          return edited === "conflict"
            ? { save: null, value: "conflict" }
            : { save: edited, value: "saved" };
        },
      );
      if (!changed.ok) return changed;
      return changed.value === "conflict"
        ? { ok: false, error: "conflict" }
        : { ok: true, value: null };
    },

    async replace() {
      for (let tries = 0; tries < MAX_CHANGE_TRIES; tries += 1) {
        const record = await readRecord(consents, bankId);
        if (!record.ok) return record;
        const removed = checkStored(record.value);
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
