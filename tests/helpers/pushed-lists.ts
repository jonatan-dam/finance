// Helpers for the src/store Pushed lists tests (T061; src/store/SPEC.md § Pushed lists and § Encryption).
// Test code only; nothing here is the implementation. The test seals and opens blobs itself, by the
// SPEC's format, so it can build a version-1 store and documents that the store must refuse. Every id,
// key and document is synthetic.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { PushedListRepository, Store } from "../../src/store/index.js";
import { withRaw } from "./scenarios.js";

// ---- Sealing by the SPEC (§ Encryption) ----

/** HKDF-SHA256 of the data key, empty salt, 32 bytes. */
export function subkey(key: Uint8Array, info: string): Buffer {
  return Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), info, 32));
}

export const INFO = {
  keyCheck: "finance-store/key-check/v1",
  scenario: "finance-store/scenario/v1",
  pushedList: "finance-store/pushed-list/v1",
} as const;

/** `0x01 ‖ nonce ‖ ciphertext ‖ tag`, AES-256-GCM with a fresh 12-byte nonce. */
export function sealForTest(sub: Buffer, plaintext: string, aad: string): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sub, nonce, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const body = Buffer.concat([cipher.update(Buffer.from(plaintext, "utf8")), cipher.final()]);
  return Buffer.concat([Buffer.from([0x01]), nonce, body, cipher.getAuthTag()]);
}

/** The plain text of a blob, or null when it does not open. */
export function openForTest(sub: Buffer, blob: Uint8Array, aad: string): string | null {
  const b = Buffer.from(blob);
  if (b.length < 29 || b[0] !== 0x01) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", sub, b.subarray(1, 13), {
      authTagLength: 16,
    });
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(b.subarray(b.length - 16));
    return Buffer.concat([
      decipher.update(b.subarray(13, b.length - 16)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

/** The associated data of a pushed list: `"pushed-list\0" + accountId`. */
export const listAad = (accountId: string): string => `pushed-list\0${accountId}`;

/** A pushed-list blob sealed by the test for `accountId`, holding exactly `text`. */
export const sealList = (key: Uint8Array, accountId: string, text: string): Buffer =>
  sealForTest(subkey(key, INFO.pushedList), text, listAad(accountId));

/** The plain text of a stored pushed-list blob, opened by the test; null when it does not open. */
export const openList = (key: Uint8Array, accountId: string, blob: Uint8Array): string | null =>
  openForTest(subkey(key, INFO.pushedList), blob, listAad(accountId));

// ---- A version-1 store made by the test (§ Schema, migration 1) ----

export const MIGRATION_1_SQL = `
CREATE TABLE store_meta (name TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID;
CREATE TABLE scenarios (
  id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
`;

/**
 * A version-1 store at `path`: the SQL of migration 1, its key check sealed with `key`, one scenario
 * (`id`, revision 1, `document`) and any `extraSql`, all in one go; `user_version` 1.
 */
export function makeVersion1Store(
  path: string,
  key: Uint8Array,
  scenario: { readonly id: string; readonly document: unknown },
  extraSql = "",
): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  withRaw(path, (db) => {
    db.exec(MIGRATION_1_SQL);
    db.prepare("INSERT INTO store_meta (name, value) VALUES (?, ?)").run(
      "key-check",
      sealForTest(subkey(key, INFO.keyCheck), "finance-store key check v1", "key-check"),
    );
    db.prepare("INSERT INTO scenarios (id, revision, document) VALUES (?, 1, ?)").run(
      scenario.id,
      sealForTest(
        subkey(key, INFO.scenario),
        JSON.stringify(scenario.document),
        `scenario\0${scenario.id}\x001`,
      ),
    );
    if (extraSql !== "") db.exec(extraSql);
    db.exec("PRAGMA user_version = 1");
  });
}

// ---- Raw rows of pushed_lists ----

export type ListRow = { readonly accountId: string; readonly document: Uint8Array };

/** Every row of `pushed_lists`, ascending by account id, read through a separate connection. */
export function listRows(path: string): ListRow[] {
  return withRaw(
    path,
    (db) =>
      db
        .prepare("SELECT account_id, document FROM pushed_lists ORDER BY account_id")
        .all()
        .map((r) => ({
          accountId: r.account_id as string,
          document: Uint8Array.from(r.document as Uint8Array),
        })),
    true,
  );
}

/** The stored blob of one account. */
export function listBlob(path: string, accountId: string): Uint8Array {
  const row = listRows(path).find((r) => r.accountId === accountId);
  if (row === undefined) throw new Error(`no pushed list row for ${accountId}`);
  return row.document;
}

/** Writes (or replaces) the row of `accountId` with `blob`, through a separate connection. */
export function putListRow(path: string, accountId: string, blob: Uint8Array): void {
  withRaw(path, (db) => {
    db.prepare("INSERT OR REPLACE INTO pushed_lists (account_id, document) VALUES (?, ?)").run(
      accountId,
      blob,
    );
  });
}

/** The rows as hex text, for comparing before and after a call. */
export const rowsText = (path: string): string[] =>
  listRows(path).map((r) => `${r.accountId}=${Buffer.from(r.document).toString("hex")}`);

// ---- The repository ----

/** `store.pushedLists`; fails the test when the store has none (PL1). */
export function listsOf(store: Store): PushedListRepository {
  const lists = store.pushedLists;
  if (lists === undefined) throw new Error("the open store has no pushedLists");
  return lists;
}
