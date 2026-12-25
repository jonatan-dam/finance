// Reading and changing a bank's stored document (SPEC.md § Stored document, "Change" and its details, T074). A
// change is always made on the newest document, so nothing that another process saved is lost.
import type { MoneyResult } from "../core/index.js";
import type { ConsentRecord, ConsentRepository } from "../store/index.js";
import { MAX_CHANGE_TRIES } from "./limits.js";
import { checkStored, type StoredConsent } from "./stored-document.js";

export type LoadError = "storage" | "stored-invalid";
export type ChangeError = "conflict" | LoadError;

/** Builds the changed document. "conflict": another command has acted in the meantime, and nothing is saved. */
export type Edit = (newest: StoredConsent) => StoredConsent | "conflict";

export type BankDocument = {
  load(): Promise<MoneyResult<StoredConsent, LoadError>>;
  /** Saves the newest document without its expired entries and with `edit`. */
  change(edit: Edit): Promise<MoneyResult<null, ChangeError>>;
};

type Loaded = { readonly revision: number; readonly stored: StoredConsent };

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
  async function read(): Promise<MoneyResult<Loaded, LoadError>> {
    let record: ConsentRecord;
    try {
      const got = await consents.get(bankId);
      if (!got.ok) return { ok: false, error: "storage" };
      record = got.value;
    } catch {
      return { ok: false, error: "storage" };
    }
    const stored = checkStored(record);
    return stored === null
      ? { ok: false, error: "stored-invalid" }
      : { ok: true, value: { revision: record.revision, stored } };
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
      return loaded.ok ? { ok: true, value: loaded.value.stored } : loaded;
    },

    async change(edit) {
      for (let tries = 0; tries < MAX_CHANGE_TRIES; tries += 1) {
        const loaded = await read();
        if (!loaded.ok) return loaded;
        const { revision, stored } = loaded.value;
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
  };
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
