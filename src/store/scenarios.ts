// The scenario repository (SPEC.md § Scenarios › Rules › Repository calls, T015). Each call is one
// SQLite transaction; every database or crypto failure becomes `{ kind: "storage" }` with no
// library message. Order inside a call: arguments (throw), serialisation (throw), size, database.
import type { DatabaseSync } from "node:sqlite";
import type { MoneyResult } from "../core/index.js";
import { checkRevision, checkScenarioId, serialiseDocument } from "./args.js";
import { openBlob, scenarioAad, sealBlob } from "./seal.js";
import type { RepositoryError, ScenarioRecord, ScenarioRepository } from "./types.js";

/** Shared state of one open store; `closed` is set by `Store.close`. */
export type StoreState = {
  readonly db: DatabaseSync;
  readonly scenarioKey: Buffer;
  readonly maxScenarioBytes: number;
  closed: boolean;
};

type R<T> = MoneyResult<T, RepositoryError>;

type Failure = { readonly ok: false; readonly error: RepositoryError };

/** A fresh error result on every call. */
function fail(kind: RepositoryError["kind"]): Failure {
  return { ok: false, error: { kind } };
}

/** Thrown inside a call to end it with `storage` (never leaves this file). */
class StorageFailure extends Error {}

function isRevision(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 1;
}

function openRecord(key: Buffer, id: unknown, revision: unknown, blob: unknown): ScenarioRecord {
  if (typeof id !== "string" || !isRevision(revision) || !(blob instanceof Uint8Array))
    throw new StorageFailure();
  const plain = openBlob(key, blob, scenarioAad(id, revision));
  if (plain === null) throw new StorageFailure();
  let document: unknown;
  try {
    document = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain)) as unknown;
  } catch {
    throw new StorageFailure();
  } finally {
    plain.fill(0);
  }
  return { id, revision, document };
}

function serialiseWithin(document: unknown, max: number): string | null {
  const text = serialiseDocument(document);
  return Buffer.byteLength(text, "utf8") > max ? null : text;
}

export function createScenarioRepository(state: StoreState): ScenarioRepository {
  /** Runs `f` in a read; any error gives `storage`. */
  function read<T>(f: (db: DatabaseSync) => R<T>): R<T> {
    if (state.closed) return fail("storage");
    try {
      return f(state.db);
    } catch {
      return fail("storage");
    }
  }

  /** Runs `f` inside `BEGIN IMMEDIATE … COMMIT`; an error result or a throw rolls back. */
  function write<T>(f: (db: DatabaseSync) => R<T>): R<T> {
    if (state.closed) return fail("storage");
    const db = state.db;
    try {
      db.exec("BEGIN IMMEDIATE");
      const result = f(db);
      db.exec(result.ok ? "COMMIT" : "ROLLBACK");
      return result;
    } catch {
      try {
        if (db.isOpen && db.isTransaction) db.exec("ROLLBACK");
      } catch {
        // nothing more to undo; the call already fails with storage
      }
      return fail("storage");
    }
  }

  function storedRevision(db: DatabaseSync, id: string): number | null {
    const row = db.prepare("SELECT revision FROM scenarios WHERE id = ?").get(id) as
      | { revision: unknown }
      | undefined;
    if (row === undefined) return null;
    if (!isRevision(row.revision)) throw new StorageFailure();
    return row.revision;
  }

  /** The record of the stored text (a fresh parse, so later input mutation cannot leak in). */
  function recordOf(id: string, revision: number, text: string): ScenarioRecord {
    return { id, revision, document: JSON.parse(text) as unknown };
  }

  return {
    // eslint-disable-next-line @typescript-eslint/require-await -- async so the result is a promise
    async list() {
      return read((db) => {
        const rows = db.prepare("SELECT id, revision, document FROM scenarios ORDER BY id").all();
        const records = rows.map((r) =>
          openRecord(state.scenarioKey, r.id, r.revision, r.document),
        );
        return { ok: true, value: records };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async get(id) {
      checkScenarioId(id);
      return read((db) => {
        const row = db.prepare("SELECT id, revision, document FROM scenarios WHERE id = ?").get(id);
        if (row === undefined) return fail("not-found");
        return {
          ok: true,
          value: openRecord(state.scenarioKey, row.id, row.revision, row.document),
        };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async create(id, document) {
      checkScenarioId(id);
      const text = serialiseWithin(document, state.maxScenarioBytes);
      if (text === null) return fail("storage");
      return write((db) => {
        if (storedRevision(db, id) !== null) return fail("already-exists");
        const blob = sealBlob(state.scenarioKey, Buffer.from(text, "utf8"), scenarioAad(id, 1));
        db.prepare("INSERT INTO scenarios (id, revision, document) VALUES (?, 1, ?)").run(id, blob);
        return { ok: true, value: recordOf(id, 1, text) };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async update(id, revision, document) {
      checkScenarioId(id);
      checkRevision(revision);
      const text = serialiseWithin(document, state.maxScenarioBytes);
      if (text === null) return fail("storage");
      return write((db) => {
        const stored = storedRevision(db, id);
        if (stored === null) return fail("not-found");
        if (stored !== revision) return fail("revision-conflict");
        const next = revision + 1;
        if (!Number.isSafeInteger(next)) return fail("storage");
        const blob = sealBlob(state.scenarioKey, Buffer.from(text, "utf8"), scenarioAad(id, next));
        db.prepare("UPDATE scenarios SET revision = ?, document = ? WHERE id = ?").run(
          next,
          blob,
          id,
        );
        return { ok: true, value: recordOf(id, next, text) };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async remove(id, revision) {
      checkScenarioId(id);
      checkRevision(revision);
      return write((db) => {
        const stored = storedRevision(db, id);
        if (stored === null) return fail("not-found");
        if (stored !== revision) return fail("revision-conflict");
        db.prepare("DELETE FROM scenarios WHERE id = ?").run(id);
        return { ok: true, value: null };
      });
    },
  };
}
