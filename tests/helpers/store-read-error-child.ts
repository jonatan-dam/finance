// A process of its own for the read errors of src/store/backup.read-error.test.ts (T200). Started by
// `callWithReadErrors` in store-read-error.ts, it calls the real `writeStoreBackup` and makes one page of the store
// unreadable for SQLite while a call runs. Test code only; all data is synthetic. It prints nothing.
//
// How one page becomes unreadable: inside the read transaction SQLite takes a page that is in its cache from there,
// and reads any other page from its descriptor of the store file. So this process first lets SQLite read every page
// but the one meant, and then puts a descriptor on which every read fails in the place of SQLite's. That descriptor
// belongs to this process only, and SQLite closes it with the connection. The file itself is never changed.
//
// The methods of `DatabaseSync` are wrapped to choose the moment, and pass each call and its result on unchanged.
// This depends on the order of the calls in src/store/backup.ts: `exec("BEGIN")` starts the read transaction, and
// `serialize()` makes the copy after the check of step 4.4. When that order changes, `evidence` is null or wrong and
// the tests fail; they cannot pass without a read error.
//
// Runs on Node's native type stripping. Imports in src use `.js` specifiers, so a resolve hook retries a
// failed relative one with `.ts`, as tests/helpers/work-folder-child.ts does.
import { closeSync, openSync, readdirSync, readlinkSync, readSync, realpathSync } from "node:fs";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { StoreBackupOptions, writeStoreBackup as Call } from "../../src/store/index.js";

/** The page that cannot be read, and from when until the connection is closed. */
export type ReadError = {
  readonly page: number;
  readonly pageSize: number;
  /**
   * - `last-page`: from the start of the read transaction; `page` is the last page of the only long document.
   * - `free-page`: from the start of the read transaction; `page` is the only free page outside the list of free pages.
   * - `after-check`: from the moment the copy is made, which is after the check of step 4.4.
   */
  readonly kind: "last-page" | "free-page" | "after-check";
};

/** What shows that the page was unreadable. */
export type Evidence = {
  /** Before the error, the page could be read from SQLite's descriptor and was not empty. */
  readonly readableBefore: boolean;
  /** The error code of reading the page from SQLite's descriptor, when the read error started. */
  readonly errorAtStart: string;
  /** The same just before the connection was closed; null when it was not closed. */
  errorAtEnd: string | null;
  /** `last-page` and `free-page`: SQLite's own integrity check of the store, right after the error started. */
  readonly report: readonly string[] | null;
  /** `after-check`: whether SQLite gives zeros for the page when it copies the store again with an empty cache. */
  zerosWithoutCache: boolean | null;
};

/** The calls to make, one after the other, all with the same options; null is a call without a read error. */
export type Request = {
  readonly options: StoreBackupOptions;
  readonly calls: readonly (ReadError | null)[];
};

export type Answer = {
  readonly result: Awaited<ReturnType<typeof Call>>;
  readonly evidence: Evidence | null;
};

export type Reply = "ready" | readonly Answer[];

const JS = ".js";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && specifier.endsWith(JS))
        return nextResolve(`${specifier.slice(0, -JS.length)}.ts`, context);
      throw e;
    }
  },
});

const { writeStoreBackup } = await import("../../src/store/index.js");

// ---- The page and the descriptor ----

/** How SQLite reads every page but the one meant, without a read error. */
const FILL_CACHE = {
  // `dbstat` follows the pages of a long document, but does not read the last one, because no page comes after it.
  "last-page": "SELECT * FROM dbstat",
  // The check reads every page in use and the list of free pages, but no other free page.
  "free-page": "PRAGMA integrity_check",
} as const;

// The state of the call that runs now.
let storePath = "";
let planned: ReadError | null = null;
let evidence: Evidence | null = null;
/** The connection that lost its descriptor, and the number of that descriptor. */
let broken: { readonly db: DatabaseSync; readonly fd: number } | null = null;

/** SQLite's descriptor of the store: the only one that this process has. */
function storeDescriptor(): number {
  const found = readdirSync("/proc/self/fd").filter((fd) => {
    try {
      return readlinkSync(`/proc/self/fd/${fd}`) === storePath;
    } catch {
      return false; // the descriptor with which the directory was listed
    }
  });
  if (found.length !== 1) throw new Error(`${String(found.length)} descriptors of the store`);
  return Number(found[0]);
}

/** Reads the page from `fd`, at its place in the store file. */
function readPage(fd: number, { page, pageSize }: ReadError): Buffer {
  const bytes = Buffer.alloc(pageSize);
  const read = readSync(fd, bytes, 0, pageSize, (page - 1) * pageSize);
  return bytes.subarray(0, read);
}

/** The error code of reading the page from `fd`, or "none". */
function readErrorOf(fd: number, error: ReadError): string {
  try {
    readPage(fd, error);
    return "none";
  } catch (e) {
    return (e as NodeJS.ErrnoException).code ?? "unknown";
  }
}

/** Puts a descriptor of a directory, on which every read fails, in the place of `fd`. */
function breakDescriptor(fd: number): void {
  closeSync(fd);
  const opened = openSync("/", "r"); // gets the lowest number that is free
  if (opened !== fd) throw new Error("the descriptor did not get the number of SQLite's");
}

const isEmpty = (bytes: Uint8Array): boolean => bytes.every((byte) => byte === 0);

/** The read error of this call when `db` is the connection to the store and the error has not started yet. */
function dueOn(db: DatabaseSync): ReadError | null {
  return broken === null && db.location() === storePath ? planned : null;
}

/** Starts the read error on `db`. An error in here leaves `evidence` null, so that the test fails. */
function start(db: DatabaseSync, error: ReadError): void {
  const { kind } = error;
  if (kind !== "after-check") db.prepare(FILL_CACHE[kind]).all();
  const fd = storeDescriptor();
  const readableBefore = !isEmpty(readPage(fd, error));
  breakDescriptor(fd);
  broken = { db, fd };
  const errorAtStart = readErrorOf(fd, error);
  const check = () => db.prepare("PRAGMA integrity_check").all();
  const report = kind === "after-check" ? null : check().map((row) => String(row.integrity_check));
  evidence = { readableBefore, errorAtStart, errorAtEnd: null, report, zerosWithoutCache: null };
}

// ---- The wrapped methods ----

type Method<A extends unknown[], R> = (this: DatabaseSync, ...args: A) => R;

const methods = DatabaseSync.prototype as {
  exec: Method<[sql: string], void>;
  serialize: Method<[dbName?: string], Uint8Array>;
  close: Method<[], void>;
};
const { exec, serialize, close } = methods;

methods.exec = function (...args) {
  exec.apply(this, args);
  const error = dueOn(this);
  if (error !== null && error.kind !== "after-check" && /^\s*BEGIN\b/i.test(args[0]))
    start(this, error);
};

methods.serialize = function (...args) {
  const error = dueOn(this);
  if (error?.kind !== "after-check") return serialize.apply(this, args);
  start(this, error);
  const copy = serialize.apply(this, args);
  // The copy is made. Now the same read once more, without the cache.
  exec.call(this, "PRAGMA shrink_memory");
  const again = serialize.apply(this, args);
  const { page, pageSize } = error;
  if (evidence !== null)
    evidence.zerosWithoutCache = isEmpty(again.subarray((page - 1) * pageSize, page * pageSize));
  return copy;
};

methods.close = function () {
  if (broken?.db === this && planned !== null && evidence !== null)
    evidence.errorAtEnd = readErrorOf(broken.fd, planned);
  close.call(this);
};

// ---- The calls ----

const reply = (message: Reply, sent: () => void = () => undefined): void => {
  process.send?.(message, undefined, undefined, sent);
};

async function answer({ options, calls }: Request): Promise<void> {
  storePath = realpathSync(options.storePath);
  const answers: Answer[] = [];
  for (const error of calls) {
    planned = error;
    evidence = null;
    broken = null;
    const result = await writeStoreBackup(options);
    answers.push({ result, evidence });
  }
  reply(answers, () => {
    process.disconnect?.();
  });
}

// An error here ends the process with a status that is not 0, and `callWithReadErrors` then fails.
process.once("message", (request: Request) => void answer(request));
reply("ready");
