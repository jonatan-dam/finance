// Helpers for the tests of pages that cannot be read (T200; src/store/SPEC.md § Backup › "Pages that cannot be read").
// Test code only. The read errors themselves are made in a process of their own: see store-read-error-child.ts.
// The test finds the pages by the file format of SQLite (https://www.sqlite.org/fileformat2.html), in the bytes of
// the closed store. Every key, id and document is synthetic.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { Store, StoreBackupOptions } from "../../src/store/index.js";
import { docOfBytes, okOf, withRaw } from "./scenarios.js";
import { type BackupSetup, closedStore, fillStore } from "./store-backup.js";
import type { Answer, ReadError, Reply, Request } from "./store-read-error-child.js";

// ---- A store with one long document ----

/**
 * The account and number of the long document. It is a raw response: for the rows of that table SQLite's integrity
 * check takes the pages of a long document from the cache. In the tables `WITHOUT ROWID` it reads them from the file
 * again, so there an error would not be in one page only.
 */
const LONG = { account: "acc-long", number: 1 } as const;

/** Bytes of a document that is deleted again. Then two pages are free, as the test checks with `freePages`. */
const DELETED_BYTES = 3_000;

/** A closed store with data in every repository and one document of `bytes` bytes. No page of it is free. */
export const storeWithLongDocument = (bytes: number): Promise<BackupSetup> =>
  closedStore(async (store) => {
    await fillStore(store);
    await putLongDocument(store, bytes);
  });

/** The same store, after a second document was saved and deleted: the pages that it took are free now. */
export const storeWithFreePages = (bytes: number): Promise<BackupSetup> =>
  closedStore(async (store) => {
    await fillStore(store);
    await putLongDocument(store, bytes);
    const { imports } = store;
    const state = { _synthetic: true };
    const putRaw = { number: LONG.number + 1, document: docOfBytes(DELETED_BYTES, "deleted") };
    okOf(await imports.commit(LONG.account, 1, { state, putRaw }));
    okOf(await imports.commit(LONG.account, 2, { state, deleteRaws: [putRaw.number] }));
  });

async function putLongDocument(store: Store, bytes: number): Promise<void> {
  const putRaw = { number: LONG.number, document: docOfBytes(bytes) };
  okOf(await store.imports.commit(LONG.account, 0, { state: { _synthetic: true }, putRaw }));
}

/** The long document as the repository of `store` reads it. */
export const readLongDocument = async (store: Store): Promise<unknown> =>
  okOf(await store.imports.raw(LONG.account, LONG.number));

/** The stored, sealed bytes of the long document in the database file at `path`. */
export function longBlob(path: string): Buffer {
  const row = withRaw(
    path,
    (db) =>
      db
        .prepare("SELECT document FROM raw_responses WHERE account_id = ? AND number = ?")
        .get(LONG.account, LONG.number),
    true,
  );
  if (!(row?.document instanceof Uint8Array)) throw new Error("no row of the long document");
  return Buffer.from(row.document);
}

// ---- Pages of the store file ----

export type Pages = { readonly file: Buffer; readonly pageSize: number };

/** The bytes of the closed store and its page size. */
export function pagesOf(path: string): Pages {
  const file = readFileSync(path);
  const pageSize = file.readUInt16BE(16);
  expect(file.length % pageSize, "the file is a whole number of pages").toBe(0);
  return { file, pageSize };
}

/** The bytes of page `page`; the first page has number 1. */
export const pageAt = (bytes: Uint8Array, page: number, pageSize: number): Buffer =>
  Buffer.from(bytes.subarray((page - 1) * pageSize, page * pageSize));

/** The last page of the long document: it holds the end of the sealed bytes, and no page comes after it. */
export function lastPageOfDocument(path: string): number {
  const { file, pageSize } = pagesOf(path);
  const blob = longBlob(path);
  expect(blob.length, "the document fills several pages").toBeGreaterThan(3 * pageSize);
  const end = blob.subarray(-32);
  const at = file.indexOf(end);
  expect(at, "the end of the document is in the file").toBeGreaterThan(0);
  expect(file.indexOf(end, at + 1), "the end of the document is there once").toBe(-1);
  const page = Math.floor(at / pageSize) + 1;
  // An overflow page starts with the number of the next one; 0 is the last.
  expect(pageAt(file, page, pageSize).readUInt32BE(0), "the page after the last").toBe(0);
  return page;
}

/** The free pages of the store: those that hold the list of free pages, and the others, which the list names. */
export function freePages(path: string): { readonly list: number[]; readonly others: number[] } {
  const { file, pageSize } = pagesOf(path);
  const list: number[] = [];
  const others: number[] = [];
  for (let next = file.readUInt32BE(32); next !== 0; ) {
    const page = pageAt(file, next, pageSize);
    list.push(next);
    const count = page.readUInt32BE(4);
    for (let i = 0; i < count; i += 1) others.push(page.readUInt32BE(8 + 4 * i));
    next = page.readUInt32BE(0);
  }
  expect(list.length + others.length, "the number of free pages").toBe(file.readUInt32BE(36));
  return { list, others };
}

// ---- Calls with a read error ----

/** Time after which the process is stopped, whatever happens to the test. */
const CHILD_LIMIT_MS = 60_000;

/**
 * Calls `writeStoreBackup` with the same options once for each entry of `calls`, all in one other process, with that
 * read error or, for null, without one. Fails when the process fails or prints anything.
 */
export async function callWithReadErrors(
  options: StoreBackupOptions,
  calls: readonly (ReadError | null)[],
): Promise<readonly Answer[]> {
  const program = fileURLToPath(new URL("./store-read-error-child.ts", import.meta.url));
  const child = spawn(process.execPath, [program], {
    env: {},
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    serialization: "advanced", // keeps the keys as bytes and `now` as a Date
    timeout: CHILD_LIMIT_MS,
  });
  let printed = "";
  for (const stream of [child.stdout, child.stderr])
    stream?.setEncoding("utf8").on("data", (text: string) => (printed += text));
  let answers: readonly Answer[] = [];
  child.on("message", (message) => {
    const reply = message as Reply;
    if (reply === "ready") child.send({ options, calls } satisfies Request);
    else answers = reply;
  });
  const status = await new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  expect(printed, "what the other process printed").toBe("");
  expect(status, "exit status of the other process").toBe(0);
  expect(answers).toHaveLength(calls.length);
  return answers;
}
