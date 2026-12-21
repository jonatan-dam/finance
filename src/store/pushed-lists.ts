// The pushed-list repository (SPEC.md § Pushed lists, T061). One row per account id; the sealed
// document holds the Actual account id and the record ids. Each call is one SQLite transaction; every
// database or crypto failure becomes `{ kind: "storage" }`. Nothing here logs, and no error carries an
// id, an Actual account id or a document.
import { fail, read, StorageFailure, write, type StoreState } from "./calls.js";
import { openBlob, pushedListAad, sealBlob } from "./seal.js";
import type { PushedListRepository } from "./types.js";

/** Account ids as in `src/config/SPEC.md` § Validation rules. */
const ACCOUNT_ID = /^[a-z0-9][a-z0-9-]*$/;

function checkAccountId(accountId: unknown): asserts accountId is string {
  if (typeof accountId !== "string" || !ACCOUNT_ID.test(accountId))
    throw new RangeError("accountId must match ^[a-z0-9][a-z0-9-]*$");
}

function checkActualAccountId(actualAccountId: unknown): asserts actualAccountId is string {
  if (typeof actualAccountId !== "string" || actualAccountId === "")
    throw new RangeError("actualAccountId must be a non-empty string");
}

/** An array of strings in strictly ascending code-unit order (sorted, no repeats). */
function isIdList(ids: unknown): ids is readonly string[] {
  if (!Array.isArray(ids)) return false;
  let previous: string | null = null;
  for (const id of ids as readonly unknown[]) {
    if (typeof id !== "string") return false;
    if (previous !== null && !(previous < id)) return false;
    previous = id;
  }
  return true;
}

function checkIds(ids: unknown): void {
  if (!isIdList(ids))
    throw new RangeError("ids must be an array of strings in strictly ascending order");
}

type ListDocument = { readonly actualAccountId: string; readonly ids: readonly string[] };

/** Opens and checks a stored document; anything but exactly the two valid keys throws. */
function openDocument(key: Buffer, accountId: string, blob: unknown): ListDocument {
  if (!(blob instanceof Uint8Array)) throw new StorageFailure();
  const plain = openBlob(key, blob, pushedListAad(accountId));
  if (plain === null) throw new StorageFailure();
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain)) as unknown;
  } catch {
    throw new StorageFailure();
  } finally {
    plain.fill(0);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new StorageFailure();
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes("actualAccountId") || !keys.includes("ids"))
    throw new StorageFailure();
  const doc = value as { actualAccountId: unknown; ids: unknown };
  if (typeof doc.actualAccountId !== "string" || doc.actualAccountId === "")
    throw new StorageFailure();
  if (!isIdList(doc.ids)) throw new StorageFailure();
  return { actualAccountId: doc.actualAccountId, ids: doc.ids };
}

export function createPushedListRepository(state: StoreState): PushedListRepository {
  return {
    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async get(accountId, actualAccountId) {
      checkAccountId(accountId);
      checkActualAccountId(actualAccountId);
      return read(state, (db) => {
        const row = db
          .prepare("SELECT document FROM pushed_lists WHERE account_id = ?")
          .get(accountId);
        if (row === undefined) return { ok: true, value: [] };
        const doc = openDocument(state.pushedListKey, accountId, row.document);
        if (doc.actualAccountId !== actualAccountId) return { ok: true, value: [] };
        return { ok: true, value: [...doc.ids] };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async save(accountId, actualAccountId, ids) {
      checkAccountId(accountId);
      checkActualAccountId(actualAccountId);
      checkIds(ids);
      // Built before anything else, so a later change to `ids` cannot reach the store.
      const text = JSON.stringify({ actualAccountId, ids: [...ids] });
      if (state.closed) return fail("storage");
      return write(state, (db) => {
        const blob = sealBlob(
          state.pushedListKey,
          Buffer.from(text, "utf8"),
          pushedListAad(accountId),
        );
        db.prepare(
          "INSERT INTO pushed_lists (account_id, document) VALUES (?, ?) " +
            "ON CONFLICT(account_id) DO UPDATE SET document = excluded.document",
        ).run(accountId, blob);
        return { ok: true, value: null };
      });
    },
  };
}
