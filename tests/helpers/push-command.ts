// Helpers for the src/push-command tests (T061; src/push-command/SPEC.md § Synthetic examples). Test code
// only; nothing here is the implementation. Every test gets new temporary directories for the config, the
// secrets, the store, the records file, the work directory and a stand-in for the repository. The client is
// the in-memory fake of src/actual-sync's Connection tests (tests/helpers/actual-run.ts). All values are
// synthetic.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import type {
  ActualClient,
  ActualClientOptions,
  ClientResult,
} from "../../src/actual-sync/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/push-command
import { type PushCommandIo, runPushCommand } from "../../src/push-command/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import { openStore, type PushedListRepository } from "../../src/store/index.js";
import { type Fake, type FakeOptions, fakeActual, STARTING_BALANCE } from "./actual-run.js";
import { tempDir, writeWithMode } from "./files.js";
import { type Json, type JsonObject, readJson } from "./json.js";
import { listsOf, rowsText } from "./pushed-lists.js";

// ---- Markers (PC2, PC8) ----

/** Distinctive synthetic texts; no output line may hold one. */
export const MARK = {
  /** In every directory name of a marked setup. */
  path: "pathmark-pc8x",
  /** In record ids. */
  record: "recmark-pc8x",
  /** In descriptions. */
  description: "descmark-pc8x",
  /** In the Actual account ids. */
  actual: "actmark-pc8x",
  budget: "budgetmark-pc8x",
  apiKey: "keymark-pc8x",
  password: "passmark-pc8x",
  /** In the server address. */
  server: "servermark-pc8x",
  /** In arguments. */
  arg: "argmark-pc8x",
} as const;

/** A distinctive amount; its digits may not appear in any output line. */
export const MARK_AMOUNT = -9_876_543;
export const MARK_AMOUNT_DIGITS = "9876543";

/** Every marker text, for checks over all output. */
export const ALL_MARKS: readonly string[] = [...Object.values(MARK), MARK_AMOUNT_DIGITS];

// ---- Messages (§ Messages, § Output) ----

export const PREFIX = "finance push: ";
export const USAGE = `${PREFIX}usage: [--preview] [--records <absolute path>] [--show-amounts]`;
export const PATH_MESSAGE = `${PREFIX}the records file path must be absolute, without ..`;
export const UNEXPECTED = `${PREFIX}unexpected error`;
export const NOTHING_MAPPED = "no account is mapped to Actual";
export const STOPPED_BEFORE = `${PREFIX}stopped by a signal before the run`;
export const STOPPED = `${PREFIX}stopped by a signal`;
export const CLOSE_FAILED = (kind: string): string =>
  `${PREFIX}close failed: ${kind}; an unencrypted budget copy may be left in the work directory`;
export const SERVER_VERSION = "server version 26.12.0";

/** The technical limit of the records file (§ Records file). */
export const MAX_RECORDS_FILE_BYTES = 16_777_216;

// ---- The setup of § Synthetic examples ----

export type AccountId = "acc-001" | "acc-002";

export type Setup = {
  readonly base: string;
  readonly configPath: string;
  readonly secretsDir: string;
  readonly storePath: string;
  readonly recordsPath: string;
  readonly workDir: string;
  readonly repoDir: string;
  readonly env: Record<string, string | undefined>;
  /** The Actual account id of each mapped account. */
  readonly actualIds: Readonly<Record<AccountId, string>>;
  readonly secrets: {
    readonly budget: string;
    readonly apiKey: string;
    readonly password: string;
  };
  readonly serverUrl: string;
};

/** The store key of the examples: 64 times `7` in hex, so 32 bytes of 0x77. */
export const STORE_KEY_HEX = "7".repeat(64);
export const storeKey = (): Uint8Array => new Uint8Array(32).fill(0x77);

/**
 * The SPEC's setup: `acc-001` → `act-001` and `acc-002` → `act-002` from 2026-03-01, `acc-003` without
 * `actual`, `max_deletes_per_account` 10; the secrets `synthetic-budget` and `synthetic-key`, a store path and
 * the store key; the records file F. With `marked`, every directory name, the Actual account ids, the
 * secrets and the server address carry a marker.
 */
export function setUp(options: { readonly marked?: boolean } = {}): Setup {
  const marked = options.marked ?? false;
  const base = tempDir(marked ? `${MARK.path}-` : "t061-");
  const directory = (name: string): string => {
    const path = join(base, marked ? `${name}-${MARK.path}` : name);
    mkdirSync(path, { mode: 0o700 });
    return path;
  };
  const secretsDir = directory("secrets");
  const storeDir = join(directory("data"), marked ? `store-${MARK.path}` : "store");
  const setup: Setup = {
    base,
    configPath: join(directory("config"), "config.json"),
    secretsDir,
    storePath: join(storeDir, "app.db"),
    recordsPath: join(directory("records"), "records.json"),
    workDir: join(directory("work"), "actual"),
    repoDir: directory("repo"),
    env: {},
    actualIds: marked
      ? { "acc-001": `act-001-${MARK.actual}`, "acc-002": `act-002-${MARK.actual}` }
      : { "acc-001": "act-001", "acc-002": "act-002" },
    secrets: marked
      ? {
          budget: `budget-${MARK.budget}`,
          apiKey: `key-${MARK.apiKey}`,
          password: `password-${MARK.password}`,
        }
      : { budget: "synthetic-budget", apiKey: "synthetic-key", password: "synthetic-password" },
    serverUrl: marked ? `https://${MARK.server}.example` : "https://actual.example",
  };
  setup.env.FINANCE_CONFIG = setup.configPath;
  setup.env.FINANCE_SECRETS_DIR = secretsDir;
  writeConfig(setup);
  putSecret(setup, "actual-budget", `${setup.secrets.budget}\n`);
  putSecret(setup, "actual-key", `${setup.secrets.apiKey}\n`);
  putSecret(setup, "store-path", `${setup.storePath}\n`);
  putSecret(setup, "store-key", `${STORE_KEY_HEX}\n`);
  writeRecordsFile(setup, recordsF());
  return setup;
}

/** The config document of the setup, built from the valid config fixture. */
export function configOf(setup: Setup): JsonObject {
  const doc = readJson("fixtures/config/valid.json") as JsonObject;
  doc.accounts = [
    {
      id: "acc-001",
      bank: "bank-a",
      nickname: "everyday",
      kind: "checking",
      on_budget: true,
      actual: { account_id: setup.actualIds["acc-001"], start_date: "2026-03-01" },
    },
    {
      id: "acc-002",
      bank: "bank-b",
      nickname: "card",
      kind: "credit_card",
      on_budget: false,
      actual: { account_id: setup.actualIds["acc-002"], start_date: "2026-03-01" },
    },
    { id: "acc-003", bank: "bank-a", nickname: "savings", kind: "savings", on_budget: true },
  ];
  doc.actual = {
    server_url: setup.serverUrl,
    budget_ref: "secret:actual-budget",
    api_key_ref: "secret:actual-key",
    max_deletes_per_account: 10,
    work_dir: setup.workDir,
    step_timeout_ms: 60_000,
  };
  doc.store = { path_ref: "secret:store-path", key_ref: "secret:store-key" };
  return doc;
}

/** Writes the setup's config, after `edit` has changed it. */
export function writeConfig(setup: Setup, edit: (doc: JsonObject) => void = () => undefined): void {
  const doc = configOf(setup);
  edit(doc);
  writeWithMode(setup.configPath, `${JSON.stringify(doc, null, 2)}\n`);
}

/** The accounts of a config document, for editing. */
export const accountsIn = (doc: JsonObject): JsonObject[] => doc.accounts as JsonObject[];

/** A file in the secrets directory with mode 0600. */
export const putSecret = (setup: Setup, name: string, content: string): string =>
  writeWithMode(join(setup.secretsDir, name), content);

/** Adds `actual.encryption_password_ref` and its secret. */
export function usePassword(setup: Setup): void {
  writeConfig(setup, (doc) => {
    (doc.actual as JsonObject).encryption_password_ref = "secret:actual-password";
  });
  putSecret(setup, "actual-password", `${setup.secrets.password}\n`);
}

// ---- Records ----

export type RecordJson = {
  id: Json;
  accountId: Json;
  status: Json;
  amount: Json;
  bookingDate: Json;
  transactionDate: Json;
  description: Json;
  [key: string]: Json;
};

/** The file F of the examples: one booked record r1 for acc-001 (fixtures/push-command/records-f.json). */
export function recordsF(): JsonObject {
  return readJson("fixtures/push-command/records-f.json") as JsonObject;
}

/** r1 of src/actual-sync's shared setup, booked, with other fields where given. */
export function rec(over: Partial<RecordJson> = {}): RecordJson {
  return {
    id: "r1",
    accountId: "acc-001",
    status: "booked",
    amount: -12_000,
    bookingDate: "2026-03-12",
    transactionDate: "2026-03-10",
    description: "GROCERY 1",
    ...over,
  };
}

/** A records file with these records, marked synthetic. */
export const recordsDoc = (records: readonly Json[]): JsonObject => ({
  _synthetic: true,
  records: [...records],
});

/** Writes the records file: a JSON value, or the exact text. */
export function writeRecordsFile(setup: Setup, content: Json | { readonly text: string }): void {
  const isText = (c: unknown): c is { readonly text: string } =>
    typeof c === "object" &&
    c !== null &&
    !Array.isArray(c) &&
    typeof (c as { text?: unknown }).text === "string" &&
    Object.keys(c).length === 1;
  writeFileSync(
    setup.recordsPath,
    isText(content) ? content.text : `${JSON.stringify(content, null, 2)}\n`,
  );
}

// ---- The fake client ----

/** The fake of the examples: acc-001's Actual account holds the starting balance, acc-002's is empty. */
export function fakeFor(setup: Setup, over: FakeOptions = {}): Fake {
  return fakeActual({
    entries: { [setup.actualIds["acc-001"]]: [STARTING_BALANCE], [setup.actualIds["acc-002"]]: [] },
    ...over,
  });
}

/** A fake that starts with the server state of `fake` (and the same other options). */
export function continued(fake: Fake, over: FakeOptions = {}): Fake {
  return fakeActual({ entries: fake.snapshot(), ...over });
}

const NEVER: Promise<void> = new Promise<void>(() => undefined);

export type RunOptions = {
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly repoDir?: string;
  readonly fake?: Fake;
  /** The client that createClient returns; the fake's own unless given. */
  readonly client?: ActualClient;
  /** Whether stdout is a terminal; false unless given. */
  readonly stdoutIsTerminal?: boolean;
  readonly stopped?: Promise<void> | undefined;
  readonly createClient?: PushCommandIo["createClient"];
  readonly out?: (line: string) => void;
  readonly err?: (line: string) => void;
};

export type Ran = {
  readonly code: 0 | 1 | 2;
  readonly out: readonly string[];
  readonly err: readonly string[];
  /** The options of every createClient call. */
  readonly created: readonly ActualClientOptions[];
  readonly fake: Fake;
  /** The fake's calls when the command had resolved. */
  readonly trace: readonly string[];
};

/** The default arguments: `--records` with the setup's file. */
export const argsFor = (setup: Setup): string[] => ["--records", setup.recordsPath];

/** Runs the command with the setup; `stopped` never resolves unless given. */
export async function runCommand(setup: Setup, o: RunOptions = {}): Promise<Ran> {
  const out: string[] = [];
  const err: string[] = [];
  const created: ActualClientOptions[] = [];
  const fake = o.fake ?? fakeFor(setup);
  const io: PushCommandIo = {
    args: o.args ?? argsFor(setup),
    env: o.env ?? setup.env,
    repoDir: o.repoDir ?? setup.repoDir,
    out: (line) => {
      out.push(line);
      o.out?.(line);
    },
    err: (line) => {
      err.push(line);
      o.err?.(line);
    },
    stdoutIsTerminal: o.stdoutIsTerminal ?? false,
    stopped: o.stopped ?? NEVER,
    createClient:
      o.createClient ??
      ((options) => {
        created.push(options);
        return o.client ?? fake.client;
      }),
  };
  const code = await runPushCommand(io);
  return { code, out, err, created, fake, trace: fake.trace() };
}

// ---- The store ----

/** Opens the setup's store with the example key and runs `f` on its pushed lists; closes it after. */
export async function withLists<T>(
  setup: Setup,
  f: (lists: PushedListRepository) => Promise<T>,
): Promise<T> {
  const opened = await openStore({
    path: setup.storePath,
    key: storeKey(),
    busyTimeoutMs: 1_000,
    maxScenarioBytes: 65_536,
  });
  if (!opened.ok) throw new Error(`the test could not open the store: ${opened.error.kind}`);
  try {
    return await f(listsOf(opened.value));
  } finally {
    opened.value.close();
  }
}

/** The list saved for `accountId`, as `get` with `actualId` gives it. */
export function savedList(setup: Setup, accountId: string, actualId: string): Promise<string[]> {
  return withLists(setup, async (lists) => {
    const r = await lists.get(accountId, actualId);
    if (!r.ok) throw new Error(`get failed: ${r.error.kind}`);
    return [...r.value];
  });
}

/** Saves a list before the command runs (this also creates the store). */
export function saveList(
  setup: Setup,
  accountId: string,
  actualId: string,
  ids: readonly string[],
): Promise<void> {
  return withLists(setup, async (lists) => {
    const r = await lists.save(accountId, actualId, ids);
    if (!r.ok) throw new Error(`save failed: ${r.error.kind}`);
  });
}

/** Every row of `pushed_lists` as `account=blob hex`, read through a raw connection. */
export const rowsOf = (setup: Setup): string[] => rowsText(setup.storePath);

// ---- A client call that waits (PC7) ----

export type Held = {
  readonly client: ActualClient;
  /** "close" for each close call, "answer <call>" when the held call answered. */
  readonly events: readonly string[];
};

const textOf = (method: string, actualAccountId?: string): string =>
  actualAccountId === undefined ? method : `${method} ${actualAccountId}`;

/**
 * The fake's client, except that the `nth` call (from 1) whose text starts with `start` ("entries act-002",
 * "sync", ...) first runs `onStart`, and then holds its answer until `close` is called or `holdMs` has
 * passed. When `close` came first, the held call answers `failed`, as the real client's call in progress
 * does when it is closed.
 */
export function holdCall(
  fake: Fake,
  start: string,
  onStart: () => void,
  nth = 1,
  holdMs = 1_000,
): Held {
  const events: string[] = [];
  let closed = false;
  let seen = 0;
  let wake: (() => void) | null = null;
  const inner = fake.client;

  async function maybeHold<T>(
    text: string,
    call: () => Promise<ClientResult<T>>,
  ): Promise<ClientResult<T>> {
    if (!text.startsWith(start) || ++seen !== nth) return call();
    onStart();
    const answer = call();
    await new Promise<void>((resolve) => {
      wake = resolve;
      setTimeout(resolve, holdMs);
    });
    const result = await answer;
    events.push(`answer ${text}`);
    return closed ? { ok: false, error: "failed" } : result;
  }

  const client: ActualClient = {
    open: () => maybeHold("open", () => inner.open()),
    accounts: () => maybeHold("accounts", () => inner.accounts()),
    entries: (id) => maybeHold(textOf("entries", id), () => inner.entries(id)),
    create: (id, creates) => maybeHold(textOf("create", id), () => inner.create(id, creates)),
    update: (u) => maybeHold("update", () => inner.update(u)),
    remove: (e) => maybeHold("remove", () => inner.remove(e)),
    sync: () => maybeHold("sync", () => inner.sync()),
    close: () => {
      events.push("close");
      closed = true;
      wake?.();
      return inner.close();
    },
  };
  return { client, events };
}

/** A promise with its resolve function. */
export function signal(): { readonly stopped: Promise<void>; readonly fire: () => void } {
  let fire: () => void = () => undefined;
  const stopped = new Promise<void>((resolve) => {
    fire = resolve;
  });
  return { stopped, fire };
}

// ---- Output forms (§ Output, § Messages) ----

const ID = "[a-z0-9][a-z0-9-]*";
const N = "(0|[1-9][0-9]*)";
const KEPT = `( \\((duplicate|locked|split|transfer|deleted) ${N}(, (duplicate|locked|split|transfer|deleted) ${N})*\\))?`;
const KIND = "[a-z][a-z-]*";
const STEP = "(open|accounts|entries|plan|create|update|remove|sync|read-back|close)";

/** Every allowed form of a line on `out` without `--show-amounts`. */
export const OUT_FORMS: readonly RegExp[] = [
  /^server version [0-9A-Za-z.+-]{1,32}$/,
  new RegExp(
    `^${ID}: done, created ${N}, updated ${N}, deleted ${N}, kept ${N}, differences ${N}${KEPT}$`,
  ),
  new RegExp(`^${ID}: planned, create ${N}, update ${N}, delete ${N}, kept ${N}${KEPT}$`),
  new RegExp(`^${ID}: invalid, ${KIND}, record ${N}$`),
  new RegExp(`^${ID}: invalid, invalid-date, start date$`),
  new RegExp(`^${ID}: too many deletes, delete ${N}, limit ${N}$`),
  new RegExp(`^${ID}: not done$`),
  new RegExp(`^${ID}: not pushed, (unmapped|not-found|closed)$`),
  new RegExp(`^${ID}: not pushed, records not read$`),
  /^no account is mapped to Actual$/,
  new RegExp(`^balance of ${ID}: (equal|mismatch|unconfirmed)$`),
  new RegExp(
    `^balance of ${ID}: unknown, (not-configured|balance-includes-pending|no-usable-balance|not-pushed)$`,
  ),
  new RegExp(`^balance of ${ID}: error, (storage|stored-invalid|amount-out-of-range)$`),
];

/** Every allowed form of a line on `err` after a client was made, and of the line for records that cannot be read. */
export const ERR_FORMS: readonly RegExp[] = [
  new RegExp(
    `^finance push: ${ID}: stored records not read: (stored-invalid|not-found|already-exists|revision-conflict|storage)$`,
  ),
  new RegExp(`^finance push: call ${STEP}, account (${ID}|-), count (${N}|-), error (${KIND}|-)$`),
  new RegExp(`^finance push: run stopped at ${STEP}, account (${ID}|-): ${KIND}$`),
  new RegExp(
    `^finance push: close failed: ${KIND}; an unencrypted budget copy may be left in the work directory$`,
  ),
  new RegExp(`^finance push: ${ID}: pushed list not saved: ${KIND}$`),
  /^finance push: stopped by a signal$/,
  /^finance push: unexpected error$/,
];

/** Reads the records file back, for tests that change it in place. */
export const recordsText = (setup: Setup): string => readFileSync(setup.recordsPath, "utf8");
