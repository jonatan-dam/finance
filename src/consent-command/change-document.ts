// Reading, saving and changing the stored document of a bank, for both routes (SPEC.md § Stored document, "Change" and
// its details). A change is always made on the newest document, so nothing that another process saved is lost.
import type { MoneyResult } from "../core/index.js";
import type { ConsentRecord, ConsentRepository } from "../store/index.js";
import { MAX_CHANGE_TRIES } from "./limits.js";

export type LoadError = "storage" | "stored-invalid";
export type ChangeError = "conflict" | LoadError;

/** What an edit makes of the newest document; with `save` null nothing is saved, and `value` is the result. */
export type Edited<Document, Value> = { readonly save: Document | null; readonly value: Value };

/** The bank's row. An exception of the store counts as `storage`. */
export async function readRecord(
  consents: ConsentRepository,
  bankId: string,
): Promise<MoneyResult<ConsentRecord, "storage">> {
  try {
    const got = await consents.get(bankId);
    return got.ok ? got : { ok: false, error: "storage" };
  } catch {
    return { ok: false, error: "storage" };
  }
}

export async function saveDocument(
  consents: ConsentRepository,
  bankId: string,
  revision: number,
  document: object,
): Promise<"saved" | "revision-conflict" | "storage"> {
  try {
    const saved = await consents.save(bankId, revision, document);
    if (saved.ok) return "saved";
    return saved.error.kind === "revision-conflict" ? "revision-conflict" : "storage";
  } catch {
    return "storage";
  }
}

/**
 * Loads, checks, edits, checks again and saves; from the start again after a `revision-conflict`. `check` gives the
 * document as the caller sees it, or null when it is not valid. The error `conflict` means that every try had a
 * `revision-conflict`. An exception of `now` or `edit` is passed on.
 */
export async function changeDocument<Newest, Document extends object, Value>(
  consents: ConsentRepository,
  bankId: string,
  now: () => Date,
  check: (record: ConsentRecord) => Newest | null,
  edit: (newest: Newest, now: Date) => Edited<Document, Value>,
): Promise<MoneyResult<Value, ChangeError>> {
  for (let tries = 0; tries < MAX_CHANGE_TRIES; tries += 1) {
    const record = await readRecord(consents, bankId);
    if (!record.ok) return record;
    const { revision } = record.value;
    const newest = check(record.value);
    if (newest === null) return { ok: false, error: "stored-invalid" };
    // Outside every `try`: an exception from the clock is not a storage error.
    const { save, value } = edit(newest, now());
    if (save === null) return { ok: true, value };
    // The revision it will get; never 0, which stands for the empty document.
    if (check({ revision: revision + 1, document: save }) === null)
      return { ok: false, error: "stored-invalid" };
    const result = await saveDocument(consents, bankId, revision, save);
    if (result === "saved") return { ok: true, value };
    if (result === "storage") return { ok: false, error: "storage" };
  }
  return { ok: false, error: "conflict" };
}
