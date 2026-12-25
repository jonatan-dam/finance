// Reading and changing a bank's stored document (SPEC.md § Stored document, "Change" and its details, T074; § Revoke,
// T077). A change is always made on the newest document, so nothing that another process saved is lost.
import type { MoneyResult } from "../core/index.js";
import type { ConsentRecord, ConsentRepository, RepositoryError } from "../store/index.js";
import { MAX_CHANGE_TRIES } from "./limits.js";
import { checkStored, EMPTY, type StoredConsent } from "./stored-document.js";

export type LoadError = "storage" | "stored-invalid";
export type ChangeError = "conflict" | LoadError;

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

/** `stored` is null when the document is not valid. */
type Loaded = { readonly revision: number; readonly stored: StoredConsent | null };

/** True when the instant is after `now`: a session until then can still be open. */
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
  async function read(): Promise<MoneyResult<Loaded, "storage">> {
    let record: ConsentRecord;
    try {
      const got = await consents.get(bankId);
      if (!got.ok) return { ok: false, error: "storage" };
      record = got.value;
    } catch {
      return { ok: false, error: "storage" };
    }
    return { ok: true, value: { revision: record.revision, stored: checkStored(record) } };
  }

  async function save(
    revision: number,
    document: StoredConsent,
  ): Promise<"saved" | "revision-conflict" | "storage"> {
    try {
      const saved = await consents.save(bankId, revision, document);
      if (saved.ok) return "saved";
      return saved.error.kind === "revision-conflict" ? "revision-conflict" : "storage";
    } catch {
      return "storage";
    }
  }

  return {
    async load() {
      const loaded = await read();
      if (!loaded.ok) return loaded;
      const { stored } = loaded.value;
      return stored === null ? { ok: false, error: "stored-invalid" } : { ok: true, value: stored };
    },

    async change(edit) {
      for (let tries = 0; tries < MAX_CHANGE_TRIES; tries += 1) {
        const loaded = await read();
        if (!loaded.ok) return loaded;
        const { revision, stored } = loaded.value;
        if (stored === null) return { ok: false, error: "stored-invalid" };
        // Outside every `try`: an exception from the clock is not a storage error.
        const edited = edit(dropExpired(stored, now()));
        if (edited === "conflict") return { ok: false, error: "conflict" };
        // The revision it will get; never 0, which stands for the empty document.
        const checked = checkStored({ revision: revision + 1, document: edited });
        if (checked === null) return { ok: false, error: "stored-invalid" };
        const result = await save(revision, checked);
        if (result === "saved") return { ok: true, value: null };
        if (result === "storage") return { ok: false, error: "storage" };
      }
      return { ok: false, error: "conflict" };
    },

    async replace() {
      for (let tries = 0; tries < MAX_CHANGE_TRIES; tries += 1) {
        const loaded = await read();
        if (!loaded.ok) return loaded;
        const { revision, stored } = loaded.value;
        const at = now();
        const result = await save(revision, EMPTY);
        if (result === "saved") return { ok: true, value: { removed: stored, now: at } };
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
