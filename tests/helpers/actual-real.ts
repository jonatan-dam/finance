// Shared helpers for the tests of the client with the real library (src/actual-sync/create-client.*.test.ts,
// T058): the app's `actualLibraryProgram`, small servers on localhost that speak a little of the Actual server's
// protocol, test programs that make invented budgets with the library, and a zip writer with node:zlib only.
// Also the test programs of B17 (src/actual-sync/library-write-file.limits.test.ts, ADR 0018), which run without
// the library.
// Test code only; all data is invented, and nothing here uses the internet, a real key or Actual's server package.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { crc32 } from "node:zlib";
import { afterEach } from "vitest";
import { repoPath } from "./json.js";
import type { LibraryProgram } from "./library-types.js";
import type { Place } from "./work-folder.js";

// The file is not part of the module's public API, and does not exist before the implementation.
// `import.meta.glob` is declared in library.ts.
const APP_FILES = import.meta.glob(["../../src/actual-sync/create-client.ts"]);
const createClientFile = ((await APP_FILES["../../src/actual-sync/create-client.ts"]?.()) ??
  {}) as Record<string, unknown>;

/** The app's `actualLibraryProgram` from create-client.ts. */
export function actualLibraryProgram(): LibraryProgram {
  const found = createClientFile["actualLibraryProgram"];
  if (typeof found !== "function")
    throw new Error("src/actual-sync has no actualLibraryProgram yet");
  return (found as () => LibraryProgram)();
}

// ---- Time limits ----

/** The time limit of each test with the real library: generous, because the library is large. */
export const GENEROUS_MS = 180_000;
/** The client's limit per step: well below the test's, so that a hanging step fails the call and not the test. */
export const STEP_MS = 60_000;

// ---- Test programs that run the real library ----

/** The address of `@actual-app/api` in the repository's node_modules, as the test process resolves it. */
function actualLibraryUrl(): string {
  const resolve = createRequire(repoPath("package.json")).resolve;
  return pathToFileURL(resolve("@actual-app/api")).href;
}

const urlOf = (file: string) => pathToFileURL(repoPath(file)).href;

/** Runs before the code of a program: imports in src use `.js`, and Node.js runs the `.ts` files as they are. */
const RESOLVE_TS = `import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && specifier.endsWith(".js"))
        return nextResolve(specifier.slice(0, -3) + ".ts", context);
      throw e;
    }
  },
});
`;

/**
 * Loads the real library from its resolved address; the package may give its functions directly or as default.
 * Before that, as library-main.ts does, it calls the app's `removeFlush` with `node:fs`, because the permission
 * model refuses the fsync of `flush: true` (ADR 0018). Nothing else in `fs` is changed.
 */
const LOAD_API = `async function loadApi() {
  const fs = await import("node:fs");
  const { removeFlush } = await import(WRITE_FILE_URL);
  removeFlush(fs);
  const imported = await import(LIBRARY_URL);
  return typeof imported.init === "function" ? imported : imported.default;
}
`;

/**
 * Writes a test program in a directory of its own next to the work directory, with `others` as further files in
 * that directory. As the SPEC asks, it may read the `readable` of `actualLibraryProgram()` plus its own directory,
 * and nothing else.
 */
function testProgram(
  place: Place,
  name: string,
  code: string,
  others: Readonly<Record<string, string>> = {},
): LibraryProgram {
  const dir = join(place.root, name);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const [file, text] of Object.entries(others)) writeFileSync(join(dir, file), text);
  const entry = join(dir, "main.mjs");
  const constants = {
    LIBRARY_URL: actualLibraryUrl(),
    SERVE_URL: urlOf("src/actual-sync/library-serve.ts"),
    CALLS_URL: urlOf("src/actual-sync/library-calls.ts"),
    WRITE_FILE_URL: urlOf("src/actual-sync/library-write-file.ts"),
    MAIN_URL: urlOf("src/actual-sync/library-main.ts"),
    STAND_IN_URL: pathToFileURL(join(dir, STAND_IN_FILE)).href,
    FLUSH_FILE,
    MADE_FILE,
    SEED,
  };
  const declared = Object.entries(constants)
    .map(([key, value]) => `const ${key} = ${JSON.stringify(value)};\n`)
    .join("");
  writeFileSync(entry, RESOLVE_TS + declared + LOAD_API + code);
  return { entry, readable: [...actualLibraryProgram().readable, dir] };
}

/** The invented entries that the test programs put into a new budget, as the library takes them (fact `actual.api.offline_budget`). */
export const SEED = {
  _synthetic: true,
  notes: '"_synthetic": true',
  handTyped: { date: "2026-03-02", amount: -12_300, cleared: false, payee: "Synthetic shop" },
  split: { date: "2026-03-03", amount: -50_000, parts: [-20_000, -30_000] },
  transfer: { date: "2026-03-04", amount: -70_000 },
  reconciled: { date: "2026-03-05", amount: -90_000 },
} as const;

/** The file in the work folder where the B11 program notes what it made. */
export const MADE_FILE = "t058-made.json";

/** What the B11 program made, and what the library read right after making it, before `open`. */
export type MadeBudget = {
  readonly _synthetic: true;
  readonly accounts: { readonly open: string; readonly other: string; readonly closed: string };
  readonly ids: {
    readonly handTyped: string;
    readonly split: string;
    readonly splitParts: readonly string[];
    readonly transfer: string;
    readonly transferOther: string;
    readonly reconciled: string;
  };
  readonly read: {
    readonly accounts: readonly Record<string, unknown>[];
    readonly entries: Readonly<
      Record<"open" | "other" | "closed", readonly Record<string, unknown>[]>
    >;
  };
};

/** The seeding, in the program: three accounts (one closed), a hand-typed entry, a split, a transfer, a reconciled entry. */
const MAKE_SEEDED_BUDGET = `async function makeSeededBudget(api) {
  const made = { _synthetic: true };
  const plain = { learnCategories: false, runTransfers: false };
  await api.runImport("Synthetic budget", async () => {
    const open = await api.createAccount({ name: "Synthetic checking", offbudget: false });
    const other = await api.createAccount({ name: "Synthetic savings", offbudget: false });
    const closed = await api.createAccount({ name: "Synthetic closed", offbudget: false, closed: true });
    const { handTyped, split, transfer, reconciled, notes } = SEED;
    await api.addTransactions(open, [
      { date: handTyped.date, amount: handTyped.amount, cleared: handTyped.cleared, payee_name: handTyped.payee, notes },
      {
        date: split.date,
        amount: split.amount,
        cleared: true,
        notes,
        subtransactions: split.parts.map((amount) => ({ amount, notes })),
      },
      { date: reconciled.date, amount: reconciled.amount, cleared: true, notes },
    ], plain);
    const toOther = (await api.getPayees()).find((payee) => payee.transfer_acct === other);
    await api.addTransactions(
      open,
      [{ date: transfer.date, amount: transfer.amount, cleared: true, payee: toOther.id, notes }],
      { learnCategories: false, runTransfers: true },
    );
    const only = async (account, amount) => {
      const found = (await api.getTransactions(account)).filter((t) => t.amount === amount);
      if (found.length !== 1) throw new Error("the invented budget is not as expected");
      return found[0];
    };
    const lock = await only(open, reconciled.amount);
    await api.updateTransaction(lock.id, { reconciled: true });
    const parent = await only(open, split.amount);
    made.accounts = { open, other, closed };
    made.ids = {
      handTyped: (await only(open, handTyped.amount)).id,
      split: parent.id,
      splitParts: (parent.subtransactions ?? []).map((part) => part.id),
      transfer: (await only(open, transfer.amount)).id,
      transferOther: (await only(other, -transfer.amount)).id,
      reconciled: lock.id,
    };
  });
  return made;
}
`;

/**
 * B11: a program whose `load` makes an invented budget in the work folder with the real library, without a
 * server, and gives `libraryCalls` the real library with only `init`, `downloadBudget`, `getBudgets` and `sync`
 * replaced. `getBudgets` lists the budget as the library would after a download (fact `actual.api.budget_list`):
 * the item on disk with the library's own id, and the server's item without one. It notes what it made in
 * `MADE_FILE` in the work folder.
 */
export function offlineBudgetProgram(place: Place): LibraryProgram {
  return testProgram(
    place,
    "offline-budget",
    `${MAKE_SEEDED_BUDGET}
const { writeFileSync } = await import("node:fs");
const { join } = await import("node:path");
const { serveLibrary } = await import(SERVE_URL);
const { libraryCalls } = await import(CALLS_URL);

serveLibrary(
  libraryCalls(async (start) => {
    const api = await loadApi();
    await api.init({ dataDir: start.dataDir, verbose: false });
    const made = await makeSeededBudget(api);
    const onDisk = (await api.getBudgets()).filter((b) => typeof b.id === "string" && b.id !== "");
    if (onDisk.length !== 1) throw new Error("expected one budget on disk");
    const localId = onDisk[0].id;
    made.read = {
      accounts: await api.getAccounts(),
      entries: {
        open: await api.getTransactions(made.accounts.open),
        other: await api.getTransactions(made.accounts.other),
        closed: await api.getTransactions(made.accounts.closed),
      },
    };
    writeFileSync(join(start.dataDir, MADE_FILE), JSON.stringify(made));
    const library = {
      init: async () => undefined,
      downloadBudget: async () => undefined,
      getBudgets: async () => [
        { id: localId, groupId: start.budgetId, name: "Synthetic budget" },
        { cloudFileId: "synthetic-file", groupId: start.budgetId, name: "Synthetic budget", state: "remote" },
      ],
      sync: async () => undefined,
      loadBudget: api.loadBudget,
      getServerVersion: api.getServerVersion,
      getAccounts: api.getAccounts,
      getTransactions: api.getTransactions,
      addTransactions: api.addTransactions,
      updateTransaction: api.updateTransaction,
      deleteTransaction: api.deleteTransaction,
    };
    return { library, refused: () => null };
  }),
);
`,
  );
}

/**
 * B14: a program whose `open` makes an invented budget in the work folder with the real library, without a
 * server, and shuts the library down so that the budget's files are complete. Its other calls give `failed`.
 */
export function budgetFileProgram(place: Place): LibraryProgram {
  return testProgram(
    place,
    "budget-file",
    `const { serveLibrary } = await import(SERVE_URL);
const FAILED = { ok: false, error: "failed" };
const failed = async () => FAILED;

serveLibrary({
  async open(start) {
    const api = await loadApi();
    await api.init({ dataDir: start.dataDir, verbose: false });
    const { handTyped, notes } = SEED;
    await api.runImport("Synthetic budget", async () => {
      const account = await api.createAccount({ name: "Synthetic checking", offbudget: false });
      await api.addTransactions(
        account,
        [{ date: handTyped.date, amount: handTyped.amount, cleared: handTyped.cleared, payee_name: handTyped.payee, notes }],
        { learnCategories: false, runTransfers: false },
      );
    });
    await api.shutdown();
    return { ok: true, value: { serverVersion: null } };
  },
  accounts: failed,
  entries: failed,
  create: failed,
  update: failed,
  remove: failed,
  sync: failed,
});
`,
  );
}

// ---- B17: writing files without fsync, under the limits and without the library ----

/** The file in the work folder where the W20 program notes how each write ended. */
export const FLUSH_FILE = "t058-flush.json";

/** The file that the W20 program writes three times in the work folder, each time with other data. */
export const WRITTEN_FILE = "b.json";

/** The data of the three writes of W20, in order: plain, with `flush: true`, with `flush: true` after `removeFlush`. */
export const WRITES = [1, 2, 3].map((step) => JSON.stringify({ _synthetic: true, step }));

/** How each write of W20 ended: "ok", or the error's `code`. */
export type FlushOutcome = {
  readonly _synthetic: true;
  readonly plain: string;
  readonly flush: string;
  readonly flushAfterRemove: string;
};

/**
 * W20: a program whose `open` writes `WRITTEN_FILE` in the work folder with the real `fs.promises.writeFile`:
 * plain, then with `flush: true`, then with `flush: true` after the app's `removeFlush(fs)`. It notes how each
 * write ended in `FLUSH_FILE` and gives `ok`; its other calls give `failed`. It does not load the library.
 */
export function flushProgram(place: Place): LibraryProgram {
  return testProgram(
    place,
    "flush",
    `const fs = await import("node:fs");
const { join } = await import("node:path");
const { serveLibrary } = await import(SERVE_URL);
const WRITES = ${JSON.stringify(WRITES)};
const FAILED = { ok: false, error: "failed" };
const failed = async () => FAILED;
const outcome = (promise) => promise.then(() => "ok", (e) => String(e?.code ?? "no code"));

serveLibrary({
  async open(start) {
    const file = join(start.dataDir, ${JSON.stringify(WRITTEN_FILE)});
    const noted = { _synthetic: true };
    noted.plain = await outcome(fs.promises.writeFile(file, WRITES[0]));
    noted.flush = await outcome(fs.promises.writeFile(file, WRITES[1], { flush: true }));
    const { removeFlush } = await import(WRITE_FILE_URL);
    removeFlush(fs);
    noted.flushAfterRemove = await outcome(fs.promises.writeFile(file, WRITES[2], { flush: true }));
    fs.writeFileSync(join(start.dataDir, FLUSH_FILE), JSON.stringify(noted));
    return { ok: true, value: { serverVersion: null } };
  },
  accounts: failed,
  entries: failed,
  create: failed,
  update: failed,
  remove: failed,
  sync: failed,
});
`,
  );
}

/** What the W20 program noted in the work folder `runDir`. */
export function flushOutcomeIn(runDir: string): FlushOutcome {
  return JSON.parse(readFileSync(join(runDir, FLUSH_FILE), "utf8")) as FlushOutcome;
}

/** The stand-in for `@actual-app/api` of the B17 program for library-main.ts, in the program's directory. */
const STAND_IN_FILE = "stand-in-api.mjs";

/**
 * A stand-in for the package. It notes, when library-main.ts loads it, whether the global `fetch` is already
 * replaced and takes `fs.promises.writeFile` as it is then. Its `init` writes in the work folder with that
 * `writeFile` and `flush: true`, and rejects with the code `budget-not-found` when the write works, `unauthorized`
 * when the permission model refuses it, and `missing-key` when `fetch` was not replaced. Nothing else is called.
 */
const STAND_IN_API = `import fs from "node:fs";
import { join } from "node:path";
const writeFileAtLoad = fs.promises.writeFile;
const fetchReplacedAtLoad = globalThis.fetch !== globalThis[Symbol.for("t058.original-fetch")];
const reject = (code) => Promise.reject(Object.assign(new Error("synthetic"), { code }));
export async function init(config) {
  if (!fetchReplacedAtLoad) return reject("missing-key");
  try {
    await writeFileAtLoad(join(config.dataDir, "probe.json"), '{"_synthetic": true}', { flush: true });
  } catch {
    return reject("unauthorized");
  }
  return reject("budget-not-found");
}
const never = async () => reject("network");
export const downloadBudget = never;
export const getBudgets = never;
export const loadBudget = never;
export const sync = never;
export const getServerVersion = never;
export const getAccounts = never;
export const getTransactions = never;
export const addTransactions = never;
export const updateTransaction = never;
export const deleteTransaction = never;
`;

/**
 * B17: a program that runs the app's library-main.ts as it is, with `@actual-app/api` resolved to the stand-in
 * above. Its `open` gives `budget-not-found` only when library-main.ts had replaced the global `fetch` and called
 * `removeFlush` before it imported the package.
 */
export function libraryMainProgram(place: Place): LibraryProgram {
  return testProgram(
    place,
    "library-main",
    `globalThis[Symbol.for("t058.original-fetch")] = globalThis.fetch;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@actual-app/api") return { url: STAND_IN_URL, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
await import(MAIN_URL);
`,
    { [STAND_IN_FILE]: STAND_IN_API },
  );
}

/** What the B11 program noted in the work folder `runDir`. */
export function madeIn(runDir: string): MadeBudget {
  return JSON.parse(readFileSync(join(runDir, MADE_FILE), "utf8")) as MadeBudget;
}

// ---- The budget file ----

export type BudgetFiles = { readonly db: Buffer; readonly metadata: Buffer };

/** The one budget below `runDir`: its `db.sqlite` and `metadata.json`, with `"_synthetic": true` added to the metadata. */
export function budgetFilesIn(runDir: string): BudgetFiles {
  const found = readdirSync(runDir, { recursive: true, encoding: "utf8" }).filter(
    (path) => path === "db.sqlite" || path.endsWith("/db.sqlite"),
  );
  if (found.length !== 1)
    throw new Error(`expected one budget file, found ${String(found.length)}`);
  const dir = join(runDir, found[0] ?? "", "..");
  const metadata = JSON.parse(readFileSync(join(dir, "metadata.json"), "utf8")) as object;
  return {
    db: readFileSync(join(dir, "db.sqlite")),
    metadata: Buffer.from(JSON.stringify({ ...metadata, _synthetic: true })),
  };
}

/** Runs `change` on a copy of the database in `scratchDir` and gives the changed file. */
function changed(db: Buffer, scratchDir: string, change: (opened: DatabaseSync) => void): Buffer {
  mkdirSync(scratchDir, { recursive: true, mode: 0o700 });
  const path = join(scratchDir, "db.sqlite");
  writeFileSync(path, db);
  const opened = new DatabaseSync(path);
  try {
    change(opened);
  } finally {
    opened.close();
  }
  return readFileSync(path);
}

/**
 * The same database with one more applied migration, with id 1: unknown to the library and older than any cutoff,
 * so that the list of migrations does not fit the library (fact `actual.api.version_compatibility`).
 */
export function withUnknownOldMigration(db: Buffer, scratchDir: string): Buffer {
  return changed(db, scratchDir, (opened) => {
    opened.exec("INSERT INTO __migrations__ (id) VALUES (1)");
  });
}

/** The merkle tree of the database's clock as text, for the server's answer to a sync; "{}" when it has none. */
export function clockMerkle(db: Buffer, scratchDir: string): string {
  let merkle = "{}";
  changed(db, scratchDir, (opened) => {
    const row = opened.prepare("SELECT clock FROM messages_clock").get() as
      | { readonly clock?: unknown }
      | undefined;
    if (typeof row?.clock === "string")
      merkle = JSON.stringify((JSON.parse(row.clock) as { merkle?: unknown }).merkle ?? {});
  });
  return merkle;
}

// ---- A zip, stored without compression ----

/** 1980-01-01, the first day a zip can hold, in MS-DOS form. */
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

/** A zip archive of `files`, each stored uncompressed, with the CRC-32 checksum from node:zlib. */
export function storedZip(
  files: readonly { readonly name: string; readonly data: Buffer }[],
): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBytes = Buffer.from(name, "utf8");
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // local file header
    local.writeUInt16LE(20, 4); // version needed: 2.0
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(0, 8); // method: stored
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18); // compressed size
    local.writeUInt32LE(data.length, 22); // size
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28); // extra field length
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); // central directory header
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0, 8); // flags
    central.writeUInt16LE(0, 10); // method: stored
    central.writeUInt16LE(0, 12); // time
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    // extra, comment, disk, internal and external attributes stay 0
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); // end of central directory
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

// ---- A server on localhost that hands out one budget ----

/** One request as it reached the budget server. */
export type BudgetRequest = {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
};

export type BudgetServer = { readonly origin: string; readonly got: readonly BudgetRequest[] };

/** The server's own id of the budget file; invented. */
export const FILE_ID = "synthetic-file-0001";

const servers = new Set<Server>();

/** An answer to a sync with no messages and the given merkle tree: field 2 of Actual's `SyncResponse`. */
function syncAnswer(merkle: string): Buffer {
  const text = Buffer.from(merkle, "utf8");
  const length: number[] = [];
  let rest = text.length;
  while (rest > 0x7f) {
    length.push((rest & 0x7f) | 0x80);
    rest >>>= 7;
  }
  length.push(rest);
  return Buffer.concat([Buffer.from([0x12, ...length]), text]);
}

const json = (status: number, body: unknown) => ({
  status,
  type: "application/json",
  body: Buffer.from(JSON.stringify(body)),
});

/**
 * A server on localhost that accepts only `apiKey`, lists one invented budget with the group id `budgetId`, and
 * hands out `zip` as its file (fact `actual.api.open_methods`). Any other key gets 401 with
 * `{"status": "error", "reason": "unauthorized"}`. It is closed after the test.
 */
export async function startBudgetServer(given: {
  readonly apiKey: string;
  readonly budgetId: string;
  readonly zip: Buffer;
  readonly merkle: string;
}): Promise<BudgetServer> {
  const got: BudgetRequest[] = [];
  const file = {
    deleted: 0,
    fileId: FILE_ID,
    groupId: given.budgetId,
    name: "Synthetic budget",
    encryptKeyId: null,
    owner: "synthetic-user",
    usersWithAccess: [],
  };
  const answer = (method: string, path: string, headers: IncomingHttpHeaders) => {
    if (headers["x-actual-token"] !== given.apiKey)
      return json(401, { status: "error", reason: "unauthorized" });
    const route = `${method} ${path.split("?")[0] ?? ""}`;
    if (route === "GET /account/validate")
      return json(200, {
        status: "ok",
        data: {
          validated: true,
          userName: "synthetic",
          permission: "ADMIN",
          userId: "synthetic-user",
        },
      });
    if (route === "GET /info")
      return json(200, { build: { name: "synthetic", description: "", version: "26.12.0" } });
    if (route === "GET /sync/list-user-files") return json(200, { status: "ok", data: [file] });
    const forFile = headers["x-actual-file-id"] === FILE_ID;
    if (route === "GET /sync/get-user-file-info" && forFile)
      return json(200, { status: "ok", data: { ...file, encryptMeta: null } });
    if (route === "GET /sync/download-user-file" && forFile)
      return { status: 200, type: "application/octet-stream", body: given.zip };
    if (route === "POST /sync/sync")
      return { status: 200, type: "application/actual-sync", body: syncAnswer(given.merkle) };
    return json(404, { status: "error", reason: "not-found" });
  };
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      const { method = "", url: path = "", headers } = request;
      got.push({ method, path, headers });
      const { status, type, body } = answer(method, path, headers);
      response.writeHead(status, { "content-type": type, "content-length": body.length });
      response.end(body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.add(server);
  const { port } = server.address() as AddressInfo;
  return { origin: `http://127.0.0.1:${String(port)}`, got };
}

/** After each test: closes the budget servers. */
export function installBudgetServerCleanup(): void {
  afterEach(async () => {
    const open = [...servers];
    servers.clear();
    await Promise.all(
      open.map(
        (server) =>
          new Promise((resolve) => {
            server.closeAllConnections();
            server.close(resolve);
          }),
      ),
    );
  });
}
