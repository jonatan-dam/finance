// Shared helpers for the tests of the library process (src/actual-sync/library.*.test.ts, T054): the app's
// functions, a table of the seven calls, a process in memory for fake timers, and real processes. Test code
// only; all data is invented, and nothing here uses the Actual library, the internet or a real key.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, expect, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import type {
  ActualAccount,
  ActualClient,
  ActualEntry,
  ClientResult,
} from "../../src/actual-sync/index.js";
import { bookedEntry, entry, m } from "./actual-sync.js";
import { repoPath } from "./json.js";
import type { AppReply, AppRequest } from "./library-app.js";
import {
  CALLS_FILE,
  type CallName,
  type Probe,
  probeId,
  type Received,
  type Report,
  type StandIn,
} from "./library-stand-in.js";
import type {
  ActualClientOptions,
  CreateLibraryClient,
  LibraryErrorKind,
  LibraryProgram,
  LibraryStarter,
  StartLibrary,
  ToLibrary,
} from "./library-types.js";
import { installCleanup, LOCK, optionsOf, type Place, RUN_NAME, tree } from "./work-folder.js";

// ---- The app's functions ----

declare global {
  interface ImportMeta {
    /** Vite's import by file name: only files that exist are in the result. */
    glob(patterns: readonly string[]): Record<string, () => Promise<unknown>>;
  }
}

// The files are not part of the module's public API, and do not exist before the implementation.
const APP_FILES = import.meta.glob([
  "../../src/actual-sync/library-client.ts",
  "../../src/actual-sync/library-messages.ts",
  "../../src/actual-sync/library-process.ts",
]);

async function load(name: string): Promise<Record<string, unknown>> {
  return ((await APP_FILES[`../../src/actual-sync/${name}.ts`]?.()) ?? {}) as Record<
    string,
    unknown
  >;
}

const clientFile = await load("library-client");
const processFile = await load("library-process");
const messagesFile = await load("library-messages");

function required(found: unknown, name: string): unknown {
  if (typeof found !== "function") throw new Error(`src/actual-sync has no ${name} yet`);
  return found;
}

export const createLibraryClient: CreateLibraryClient = (options, start) => {
  const create = required(clientFile["createLibraryClient"], "createLibraryClient");
  return (create as CreateLibraryClient)(options, start);
};

export const libraryStarter: LibraryStarter = (program) => {
  const starter = required(processFile["libraryStarter"], "libraryStarter");
  return (starter as LibraryStarter)(program);
};

/** The app's `MAX_MESSAGE_LENGTH`; undefined before the implementation. */
export const appMaxLength = (): unknown => messagesFile["MAX_MESSAGE_LENGTH"];

// ---- Options and values ----

/** The time limit in tests with fake timers. */
export const LIMIT_MS = 10_000;

/** Values that are easy to find again when they turn up in the wrong place. */
export const SECRETS = {
  serverUrl: "https://mark-server.example",
  budgetId: "MARK-budget",
  apiKey: "MARK-key",
  encryptionPassword: "MARK-password",
} as const;

export function clientOptions(
  place: Place,
  other: Partial<ActualClientOptions> = {},
): ActualClientOptions {
  return { ...SECRETS, ...optionsOf(place), stepTimeoutMs: LIMIT_MS, ...other };
}

export const failure = (error: string) => ({ ok: false, error });
export const success = (value: unknown) => ({ ok: true, value });

export const ACCOUNTS: readonly ActualAccount[] = [
  { actualAccountId: "act-001", closed: false },
  { actualAccountId: "act-002", closed: true },
];

export const ENTRIES: readonly ActualEntry[] = [
  entry({ actualId: "e1", importedId: "r1" }),
  bookedEntry({ actualId: "e2", importedId: null, amount: m(1_000_000) }),
  bookedEntry({ actualId: "e3", importedId: "r3", reconciled: true, split: true, transfer: true }),
];

/** Every kind that the program may report. */
export const LIBRARY_ERROR_KINDS = Object.keys({
  unreachable: 0,
  redirected: 0,
  unauthorized: 0,
  "budget-not-found": 0,
  "password-required": 0,
  "wrong-password": 0,
  incompatible: 0,
  "invalid-response": 0,
  failed: 0,
} satisfies Record<LibraryErrorKind, 0>);

/** One of the seven calls that send a message. */
export type CallCase = {
  readonly name: CallName;
  readonly make: (client: ActualClient) => Promise<ClientResult<unknown>>;
  /** The arguments, and the fields of the message next to `id` and `call`. Those of `open` depend on the folder. */
  readonly args: readonly unknown[];
  readonly fields: Readonly<Record<string, unknown>>;
  /** A value of the right form. */
  readonly value: unknown;
};

const CREATES = [
  { importedId: "r1", date: "2026-03-10", amount: m(-12_000), payeeName: "GROCERY 1" },
  { importedId: "r2", date: "2026-03-12", amount: m(5_000), payeeName: null },
].map((c, i) => ({ ...c, cleared: i === 1 }));
const UPDATE = { actualId: "e1", importedId: "r1", changes: { amount: m(-12_550), cleared: true } };
const DELETE = { actualId: "e1", importedId: "r1" };

export const OPEN: CallCase = {
  name: "open",
  make: (c) => c.open(),
  args: [],
  fields: {},
  value: { serverVersion: "26.12.0" },
};

/** The six calls that need an open client. */
export const LATER_CALLS: readonly CallCase[] = [
  { name: "accounts", make: (c) => c.accounts(), args: [], fields: {}, value: ACCOUNTS },
  {
    name: "entries",
    make: (c) => c.entries("act-001"),
    args: ["act-001"],
    fields: { actualAccountId: "act-001" },
    value: ENTRIES,
  },
  {
    name: "create",
    make: (c) => c.create("act-001", CREATES),
    args: ["act-001", CREATES],
    fields: { actualAccountId: "act-001", creates: CREATES },
    value: null,
  },
  {
    name: "update",
    make: (c) => c.update(UPDATE),
    args: [UPDATE],
    fields: { update: UPDATE },
    value: null,
  },
  {
    name: "remove",
    make: (c) => c.remove(DELETE),
    args: [DELETE],
    fields: { entry: DELETE },
    value: null,
  },
  { name: "sync", make: (c) => c.sync(), args: [], fields: {}, value: null },
];

export const ALL_CALLS: readonly CallCase[] = [OPEN, ...LATER_CALLS];

// ---- Results ----

/** A promise whose state can be read at any moment. */
export type Tracked = { readonly state: () => unknown };

/** The state is "pending", the result, or `{ rejected }`. */
export function track(promise: Promise<unknown>): Tracked {
  let state: unknown = "pending";
  promise.then(
    (result) => (state = result),
    (rejected: unknown) => (state = { rejected }),
  );
  return { state: () => state };
}

/** Lets everything happen that does not need time to pass. With fake timers only. */
export const settle = () => vi.advanceTimersByTimeAsync(0);
/** Lets time pass. With fake timers only. */
export const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

// ---- The work directory ----

/** Names of the run folders in the work directory. */
export const runFolders = (place: Place): string[] =>
  readdirSync(place.workDir).filter((name) => RUN_NAME.test(name));

/** The path of the only run folder. */
export function runFolder(place: Place): string {
  const names = runFolders(place);
  expect(names).toHaveLength(1);
  return join(realpathSync(place.workDir), names[0] ?? "");
}

/** Only the lock file is left in the work directory. */
export function expectOnlyLock(place: Place): void {
  expect(Object.keys(tree(place.workDir))).toEqual([".", LOCK]);
}

// ---- A process in memory ----

export type FakeProcess = {
  readonly folder: string;
  /** Copies of the messages so far. */
  readonly sent: readonly ToLibrary[];
  readonly kills: () => number;
  readonly exists: () => boolean;
  /** Sends any message to the app. */
  readonly say: (message: unknown) => void;
  /** Answers the last message with a result. */
  readonly answer: (result: unknown) => void;
  /** The process ends, by itself or at last after a `kill`. */
  readonly end: () => void;
};

export type FakeLibrary = { readonly start: StartLibrary; readonly started: FakeProcess[] };

/** Starts processes that do nothing by themselves. With `survives`, one outlives `kill` until `end`. */
export function fakeLibrary(survives = false): FakeLibrary {
  const started: FakeProcess[] = [];
  const start: StartLibrary = (folder, onMessage) => {
    const sent: ToLibrary[] = [];
    let kills = 0;
    let exists = true;
    let resolve: () => void = () => undefined;
    const gone = new Promise<void>((r) => (resolve = r));
    const end = () => {
      exists = false;
      resolve();
    };
    started.push({
      folder,
      sent,
      kills: () => kills,
      exists: () => exists,
      say: onMessage,
      answer: (result) => {
        onMessage({ id: sent.at(-1)?.id, result });
      },
      end,
    });
    return {
      send: (message) => {
        if (exists) sent.push(structuredClone(message));
      },
      kill: () => {
        kills += 1;
        if (!survives) end();
      },
      gone,
    };
  };
  return { start, started };
}

/** The only process that was started. */
export function only({ started }: FakeLibrary): FakeProcess {
  const [first] = started;
  if (first === undefined || started.length !== 1)
    throw new Error(`expected one process, got ${String(started.length)}`);
  return first;
}

export type Session = {
  readonly client: ActualClient;
  readonly library: FakeLibrary;
  readonly process: FakeProcess;
};

/** A client with a process in memory that has opened the budget. */
export async function openSession(place: Place, survives = false): Promise<Session> {
  const library = fakeLibrary(survives);
  const client = createLibraryClient(clientOptions(place), library.start);
  const opening = track(client.open());
  await settle();
  const process = only(library);
  process.answer(success(OPEN.value));
  await settle();
  expect(opening.state()).toStrictEqual(success(OPEN.value));
  return { client, library, process };
}

/** A client with a process in memory, and `call` in progress. */
export async function duringCall(
  call: CallCase,
  place: Place,
  survives = false,
): Promise<Session & { readonly result: Tracked }> {
  if (call.name !== "open") {
    const session = await openSession(place, survives);
    const result = track(call.make(session.client));
    await settle();
    return { ...session, result };
  }
  const library = fakeLibrary(survives);
  const client = createLibraryClient(clientOptions(place), library.start);
  const result = track(client.open());
  await settle();
  return { client, library, process: only(library), result };
}

/** Every call but `close` gives `failed`, and no message is sent. */
export async function expectEnded({ client, process }: Session): Promise<void> {
  const before = process.sent.length;
  for (const call of ALL_CALLS) {
    const result = track(call.make(client));
    await settle();
    expect(result.state(), call.name).toStrictEqual(failure("failed"));
  }
  expect(process.sent).toHaveLength(before);
}

// ---- Real processes ----

/** Runs before the code of a program: imports in src use `.js`, and Node.js runs the `.ts` files as they are. */
const RESOLVE_TS = `
import { registerHooks } from "node:module";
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

const urlOf = (file: string) => JSON.stringify(pathToFileURL(repoPath(file)).href);

/** Writes a program file outside the work directory and returns its path. */
function writeProgram(place: Place, name: string, code: string): string {
  const dir = join(place.root, name);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, "main.mjs");
  writeFileSync(path, RESOLVE_TS + code);
  return path;
}

/** The directories with the app's and the tests' own code, which every stand-in may read. */
const CODE = ["src", "tests/helpers", "package.json"].map(repoPath);

/** The program for a stand-in, in the directory `program` next to the work directory. */
export function standIn(place: Place, config: StandIn = {}): LibraryProgram {
  const entry = writeProgram(
    place,
    "program",
    `const { runStandIn } = await import(${urlOf("tests/helpers/library-stand-in.ts")});
const { serveLibrary } = await import(${urlOf("src/actual-sync/library-serve.ts")});
runStandIn(${JSON.stringify(config)}, serveLibrary);\n`,
  );
  return { entry, readable: [join(place.root, "program"), ...CODE] };
}

/** The program of library-raw.ts, which talks over the two pipes by itself. */
export function rawProgram(place: Place): LibraryProgram {
  const entry = writeProgram(
    place,
    "program",
    `const { runRawProgram } = await import(${urlOf("tests/helpers/library-raw.ts")});
runRawProgram();\n`,
  );
  return { entry, readable: [join(place.root, "program"), ...CODE] };
}

/** More than any call needs, and more than any test may take: nothing in a test should wait for it. */
export const NO_LIMIT_MS = 600_000;

const clients = new Set<ActualClient>();

/** A client with a real process; it is closed after the test. */
export function realClient(
  place: Place,
  program: LibraryProgram = standIn(place),
  other: Partial<ActualClientOptions> = {},
): ActualClient {
  const options = clientOptions(place, { stepTimeoutMs: NO_LIMIT_MS, ...other });
  const client = createLibraryClient(options, libraryStarter(program));
  clients.add(client);
  return client;
}

/** A real client with a stand-in that has opened the budget. */
export async function openReal(
  place: Place,
  config: StandIn = {},
  other: Partial<ActualClientOptions> = {},
): Promise<ActualClient> {
  const client = realClient(place, standIn(place, config), other);
  expect(await client.open()).toStrictEqual(success(OPEN.value));
  return client;
}

/** What the stand-in of this client gets when it tries something: "ok", an error code, or a report. */
export async function probe(client: Pick<ActualClient, "entries">, what: Probe): Promise<string> {
  const result = await client.entries(probeId(what));
  if (!result.ok) throw new Error(`the stand-in gave no outcome: ${result.error}`);
  return result.value[0]?.importedId ?? "";
}

export const reportOf = async (client: Pick<ActualClient, "entries">): Promise<Report> =>
  JSON.parse(await probe(client, { try: "report" })) as Report;

/** The calls that have reached the stand-in. */
export function received(place: Place): Received[] {
  const [name] = runFolders(place);
  if (name === undefined) return [];
  try {
    return readFileSync(join(place.workDir, name, CALLS_FILE), "utf8")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as Received);
  } catch {
    return []; // the stand-in has not been called yet
  }
}

/** Waits in real time until something is true. */
export async function until(what: string, isTrue: () => boolean): Promise<void> {
  const end = performance.now() + 10_000;
  while (!isTrue()) {
    if (performance.now() > end) throw new Error(`waited too long until ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** Waits until the stand-in has got a call with this name. */
export const untilReceived = (place: Place, name: CallName) =>
  until(`the stand-in got ${name}`, () => received(place).some(({ call }) => call === name));

/** Whether a process exists. One that has ended but that nobody has asked about yet counts as gone. */
export function exists(pid: number): boolean {
  try {
    const stat = readFileSync(`/proc/${String(pid)}/stat`, "utf8");
    return !/^.*\) [ZX] /s.test(stat);
  } catch {
    return false;
  }
}

// ---- An app process ----

export type App = {
  /** Makes one call of the client in the app and gives its result. */
  readonly call: (name: AppRequest["call"], ...args: readonly unknown[]) => Promise<unknown>;
  /** The client in the app, as far as `probe` needs it. */
  readonly client: Pick<ActualClient, "entries">;
  /** Ends the app with SIGKILL and waits until it is gone. */
  readonly kill: () => Promise<void>;
  /** The exit code, once the app has ended and its output is complete. */
  readonly ended: Promise<number | null>;
  readonly output: () => string;
};

const apps = new Set<ChildProcess>();
/** Processes whose app may be gone, to end after the test. */
const orphans = new Set<number>();
export const endAfterTest = (pid: number) => orphans.add(pid);

/**
 * Starts an app process with a client and a stand-in, with its own environment and Node.js options. With
 * `program`, the client starts that instead of the stand-in.
 */
export async function startApp(
  place: Place,
  config: StandIn = {},
  given: {
    readonly env?: Record<string, string>;
    readonly nodeOptions?: readonly string[];
    readonly program?: LibraryProgram;
  } = {},
): Promise<App> {
  const program = given.program ?? standIn(place, config);
  const options = clientOptions(place, { stepTimeoutMs: NO_LIMIT_MS });
  const main = writeProgram(
    place,
    "app",
    `const { runApp } = await import(${urlOf("tests/helpers/library-app.ts")});
const { createLibraryClient } = await import(${urlOf("src/actual-sync/library-client.ts")});
const { libraryStarter } = await import(${urlOf("src/actual-sync/library-process.ts")});
runApp(${JSON.stringify({ options, program })}, createLibraryClient, libraryStarter);\n`,
  );
  const child = spawn(process.execPath, [...(given.nodeOptions ?? []), main], {
    env: given.env ?? {},
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  apps.add(child);
  let output = "";
  child.stdout?.setEncoding("utf8").on("data", (text: string) => (output += text));
  child.stderr?.setEncoding("utf8").on("data", (text: string) => (output += text));
  const ended = new Promise<number | null>((resolve) => {
    child.on("close", (code) => {
      apps.delete(child);
      resolve(code);
    });
  });
  const replyTo = (id: number) =>
    new Promise<unknown>((resolve, reject) => {
      child.on("message", (message) => {
        const reply = message as AppReply;
        if (reply.id !== id) return;
        if ("threw" in reply) reject(new Error(`the app's call threw ${reply.threw}`));
        else resolve(reply.result);
      });
      void ended.then(() => {
        reject(new Error(`the app ended without an answer:\n${output}`));
      });
    });
  let requests = 0;
  const call: App["call"] = (name, ...args) => {
    requests += 1;
    const reply = replyTo(requests);
    child.send({ id: requests, call: name, args } satisfies AppRequest);
    return reply;
  };
  await replyTo(0);
  return {
    call,
    client: { entries: (id) => call("entries", id) as ReturnType<ActualClient["entries"]> },
    kill: async () => {
      child.kill("SIGKILL");
      await ended;
    },
    ended,
    output: () => output,
  };
}

/** After each test: closes the clients, ends all processes and deletes the temporary directories. */
export function installLibraryCleanup(): void {
  installCleanup(); // runs last: hooks run in reverse order
  afterEach(async () => {
    vi.useRealTimers();
    await Promise.all([...clients].map((client) => client.close()));
    clients.clear();
    for (const child of apps) child.kill("SIGKILL");
    for (const pid of orphans) if (exists(pid)) process.kill(pid, "SIGKILL");
    orphans.clear();
  });
}
