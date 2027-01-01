// T200 backup: a page of the store that cannot be read (src/store/SPEC.md § Backup › Pages that cannot be read;
// § Acceptance criteria › Backup BU13 and BU14). "Cannot be read" means that reading the page gives an error. The
// calls run in a process of their own, in which SQLite's descriptor of the store stops working; how, and on which
// order of calls in backup.ts that depends, is in tests/helpers/store-read-error-child.ts. Each test first checks the
// evidence that the page it means was unreadable. Console is spied in every test, and the other process prints nothing.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docOfBytes,
  installGuards,
  okOf,
  openOk,
  optionsFor,
  withRaw,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backupOptions,
  describeDatabase,
  expectBackupError,
  namesIn,
  openBackup,
  tree,
  U1_NAME,
  writeDatabase,
} from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  callWithReadErrors,
  freePages,
  lastPageOfDocument,
  longBlob,
  pageAt,
  pagesOf,
  readLongDocument,
  storeWithFreePages,
  storeWithLongDocument,
} from "../../tests/helpers/store-read-error.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Answer, Evidence } from "../../tests/helpers/store-read-error-child.js";

installGuards();

/** Tests with another process get a time limit of their own. */
const SLOW = 120_000;

/** SQLite's descriptor is found under /proc, which only Linux has. */
const onLinux = it.skipIf(process.platform !== "linux");

/** Bytes of a document that fills several pages. */
const LONG_BYTES = 20_000;

/** Bytes of a document that is larger than the page cache that SQLite has by default (2,000 KiB). */
const ABOVE_DEFAULT_CACHE_BYTES = 4_000_000;

/** What reading from a directory gives: the descriptor that takes the place of SQLite's is one. */
const READ_FAILS = "EISDIR";

/** The page could be read before, and from the start of the error until the connection was closed it could not. */
function expectUnreadable(answer: Answer | undefined): Evidence {
  const evidence = answer?.evidence;
  if (evidence === null || evidence === undefined) throw new Error("there was no read error");
  expect(evidence.readableBefore, "the page could be read before the error").toBe(true);
  expect(evidence.errorAtStart).toBe(READ_FAILS);
  expect(evidence.errorAtEnd).toBe(READ_FAILS);
  return evidence;
}

/** SQLite's own check of the store finds one fault, and that is `page`: every other page in use can be read. */
function expectOnlyFault(evidence: Evidence, page: number): void {
  const faults = (evidence.report ?? [])
    .flatMap((finding) => finding.split("\n"))
    .filter((line) => !line.startsWith("***")); // the heading with the name of the database
  expect(faults).toHaveLength(1);
  expect(faults[0]).toMatch(new RegExp(`\\bpage ${String(page)}$`));
}

/** The one backup in `backupDir`, opened by the test: its bytes, and the path of a copy that SQLite can open. */
function openedCopy(backupDir: string): { readonly bytes: Buffer; readonly path: string } {
  expect(namesIn(backupDir)).toEqual([U1_NAME]);
  const bytes = openBackup(join(backupDir, U1_NAME));
  return { bytes, path: writeDatabase(bytes) };
}

/** The copy at `path` holds the row of the long document with every byte, and the store key opens it. */
async function expectLongDocument(path: string, storePath: string, bytes: number): Promise<void> {
  expect(longBlob(path).equals(longBlob(storePath)), "every byte of the row").toBe(true);
  const store = await openOk({ ...optionsFor("unused"), path });
  expect(await readLongDocument(store)).toStrictEqual(docOfBytes(bytes));
}

describe("BU13 the last page of a long document cannot be read", () => {
  onLinux(
    "the call gives exactly store-unreadable, both directories are unchanged, and no file is created",
    async () => {
      const { dir, storePath, backupDir } = await storeWithLongDocument(LONG_BYTES);
      expect(freePages(storePath)).toEqual({ list: [], others: [] });
      const page = lastPageOfDocument(storePath);
      const { pageSize } = pagesOf(storePath);
      const before = tree(dir);

      const [answer] = await callWithReadErrors(backupOptions(dir), [
        { kind: "last-page", page, pageSize },
      ]);

      expectOnlyFault(expectUnreadable(answer), page);
      if (answer === undefined) throw new Error("no answer");
      expectBackupError(answer.result, "store-unreadable");
      expect(tree(dir)).toEqual(before);
      expect(namesIn(backupDir)).toEqual([]);
    },
    SLOW,
  );

  onLinux(
    "afterwards, when the page can be read again, the same call gives ok with every byte of the document",
    async () => {
      const { dir, storePath, backupDir } = await storeWithLongDocument(LONG_BYTES);
      const page = lastPageOfDocument(storePath);
      const { pageSize } = pagesOf(storePath);

      const [failed, repeated] = await callWithReadErrors(backupOptions(dir), [
        { kind: "last-page", page, pageSize },
        null,
      ]);

      expectOnlyFault(expectUnreadable(failed), page);
      if (failed === undefined || repeated === undefined) throw new Error("no answer");
      expectBackupError(failed.result, "store-unreadable");
      expect(repeated.evidence, "a read error in the second call").toBeNull();
      expect(okOf(repeated.result).fileName).toBe(U1_NAME);
      await expectLongDocument(openedCopy(backupDir).path, storePath, LONG_BYTES);
    },
    SLOW,
  );

  // From the copy on, no page can be read from the file any more, the last page of the document among them. That is
  // more than the criterion asks. The document is larger than SQLite's default cache: with that cache, pages that the
  // check had read would be read again for the copy.
  onLinux(
    "when it can no longer be read only after the check of step 4.4, the call gives ok with every byte of the document",
    async () => {
      const { dir, storePath, backupDir } = await storeWithLongDocument(ABOVE_DEFAULT_CACHE_BYTES);
      const page = lastPageOfDocument(storePath);
      const { pageSize } = pagesOf(storePath);

      const [answer] = await callWithReadErrors(backupOptions(dir), [
        { kind: "after-check", page, pageSize },
      ]);

      const evidence = expectUnreadable(answer);
      expect(evidence.zerosWithoutCache, "SQLite gives zeros for the page without its cache").toBe(
        true,
      );
      if (answer === undefined) throw new Error("no answer");
      expect(okOf(answer.result).fileName).toBe(U1_NAME);
      await expectLongDocument(openedCopy(backupDir).path, storePath, ABOVE_DEFAULT_CACHE_BYTES);
    },
    SLOW,
  );
});

describe("BU14 a free page that is not part of the list of free pages cannot be read", () => {
  onLinux(
    "the call gives ok, and the copy has the version, tables and rows of the store and passes the integrity check",
    async () => {
      const { dir, storePath, backupDir } = await storeWithFreePages(LONG_BYTES);
      const { list, others } = freePages(storePath);
      expect(list).toHaveLength(1);
      expect(others).toHaveLength(1);
      const [page = 0] = others;
      const { file, pageSize } = pagesOf(storePath);

      const [answer] = await callWithReadErrors(backupOptions(dir), [
        { kind: "free-page", page, pageSize },
      ]);

      // SQLite's check does not read a free page, so it finds no fault: every page in use can be read.
      expect(expectUnreadable(answer).report).toEqual(["ok"]);
      if (answer === undefined) throw new Error("no answer");
      expect(okOf(answer.result).fileName).toBe(U1_NAME);
      const copy = openedCopy(backupDir);

      // The copy was made while the page was unreadable: it has zeros there, and every other page of the store.
      const expected = Buffer.from(file);
      expected.fill(0, (page - 1) * pageSize, page * pageSize);
      expect(pageAt(file, page, pageSize).equals(Buffer.alloc(pageSize))).toBe(false);
      expect(copy.bytes.equals(expected), "the store with zeros for the free page").toBe(true);

      expect(describeDatabase(copy.path)).toEqual(describeDatabase(storePath));
      const check = withRaw(copy.path, (db) => db.prepare("PRAGMA integrity_check").all(), true);
      expect(check.map((row) => ({ ...row }))).toEqual([{ integrity_check: "ok" }]);
      await expectLongDocument(copy.path, storePath, LONG_BYTES);
    },
    SLOW,
  );
});
