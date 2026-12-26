// Helpers for the tests of the import command's entry file (T081; src/import-command/SPEC.md § Entry file,
// § Acceptance criteria › Entry file, § Synthetic examples, E1 to E7). Test code only; nothing here is the
// implementation. All values are synthetic.
//
// No test may reach the aggregator, and the repository's own facts name it. So a test starts the repository's own
// main.ts only where the command ends before the store is opened. Every other test starts a copy of the program with a
// facts file of its own, whose base URL is a small TCP server of the test on localhost. That server never completes a
// TLS handshake, so no certificate is needed, and it never gives an answer.
import { cpSync, existsSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer, type Server, type Socket } from "node:net";
import { dirname, join } from "node:path";
import { afterEach, expect } from "vitest";
import { type Setup, setUp } from "./consent-give.js";
import { tempDir } from "./files.js";
import {
  adapterOf,
  configure,
  configureFacts,
  consentDoc,
  CONSENTS,
  type Edit,
  factOf,
  PREFIX,
  saveConsent,
  skipped,
  syncOf,
} from "./import-command.js";
import type { JsonObject } from "./json.js";
import { repoPath } from "./json.js";
import { type Command, type Ended, FLAG, startNode, waitUntil } from "./push-entry.js";

/** The entry file, relative to the repository or to a copy of it. */
export const MAIN = "src/import-command/main.ts";
export const NEEDS_FLAG = `start Node.js with ${FLAG}`;
/** The one line about the environment, whichever variable is set and whatever its value (T082). */
export const UNSET = "unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG";
/** `request_timeout_ms` of the examples E4 to E7. */
const REQUEST_TIMEOUT_MS = 2_000;
/** The most that may pass between the last line of the command and its end (IE6, IE11). */
export const GONE_WITHIN_MS = 5_000;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const BASE_URL_ID = "enable_banking.api.base_url";

// ---- Lines ----

/** The whole of stdout with these lines. */
export const outText = (...lines: readonly string[]): string =>
  lines.map((line) => `${line}\n`).join("");
/** The whole of stderr with these lines of the command, given without the prefix. */
export const errText = (...lines: readonly string[]): string =>
  outText(...lines.map((line) => PREFIX + line));

export const noAnswer = (id: string): string =>
  `${id}: fetched, transactions network, balance network`;
/** The two requests of an account that get no answer, without a retry. */
const NO_ANSWER_CALLS: readonly string[] = [
  "call transactions, status -, attempt 1",
  "call balances, status -, attempt 1",
];
export const callLines = (err: string): string[] =>
  err.split("\n").filter((line) => line.startsWith(`${PREFIX}call `));

/** What a test compares of a command that has ended: how it ended and the whole output. */
export type Outcome = Ended & { readonly out: string; readonly err: string };
export const E4: Outcome = {
  code: 2,
  signal: null,
  out: outText(noAnswer("acc-003"), noAnswer("acc-004")),
  err: errText(...NO_ANSWER_CALLS, ...NO_ANSWER_CALLS),
};
export const E5: Outcome = {
  code: 0,
  signal: null,
  out: outText(skipped("acc-003", "not-due"), skipped("acc-004", "not-due")),
  err: "",
};
/** Also E7. */
export const E6: Outcome = {
  code: 2,
  signal: null,
  out: outText(noAnswer("acc-003"), skipped("acc-004", "stopped")),
  err: errText(...NO_ANSWER_CALLS, "stopped by a signal"),
};
/** Refused with exit code 1 and only this line, given without the prefix. */
export const refusedWith = (line: string): Outcome => ({
  code: 1,
  signal: null,
  out: "",
  err: errText(line),
});

// ---- The servers of the test ----

export type TcpServer = {
  readonly port: number;
  /** How many connections it has got so far. */
  readonly connections: () => number;
  /** How many connections have sent at least one byte. */
  readonly asked: () => number;
};

const servers = new Map<Server, Set<Socket>>();

async function startTcp(onFirstBytes: (socket: Socket) => void): Promise<TcpServer> {
  let connections = 0;
  let asked = 0;
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    connections += 1;
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => undefined); // the command may be gone
    socket.once("data", () => {
      asked += 1;
      onFirstBytes(socket);
    });
    socket.resume();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.set(server, sockets);
  const { port } = server.address() as AddressInfo;
  return { port, connections: () => connections, asked: () => asked };
}

/** Ends each connection after the first bytes, so it gets one connection per request. */
export const closingServer = (): Promise<TcpServer> => startTcp((socket) => socket.destroy());
/** Keeps each connection open and never answers. */
export const silentServer = (): Promise<TcpServer> => startTcp(() => undefined);

/** Closes the servers after each test. */
export function installTcpCleanup(): void {
  afterEach(async () => {
    for (const [server, sockets] of servers) {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    }
    servers.clear();
  });
}

// ---- Setup ----

const TIMEZONE = "Europe/Oslo";

/** The local time about 12 hours from now, as `sync.times` wants it. */
const inTwelveHours = (): string =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: TIMEZONE,
  }).format(new Date(Date.now() + 12 * HOUR_MS));

/**
 * The config, the secrets and the variables of the examples E1 to E7, after `edits` have changed the config. There is
 * no store and no consent: for commands that end before that.
 */
export function setUpEntry(...edits: readonly Edit[]): Setup {
  const setup = setUp();
  configure(
    setup,
    syncOf({ times: [inTwelveHours()], timezone: TIMEZONE }),
    adapterOf({ request_timeout_ms: REQUEST_TIMEOUT_MS, max_retries: 0 }),
    ...edits,
  );
  return setup;
}

/** As `setUpEntry`, with a store that has a consent of `bank-b` for the next 30 days, so both accounts are due. */
export async function setUpDue(...edits: readonly Edit[]): Promise<Setup> {
  const setup = setUpEntry(...edits);
  const validUntil = new Date(Date.now() + 30 * DAY_MS).toISOString();
  await saveConsent(setup, "bank-b", consentDoc({ ...CONSENTS["bank-b"], validUntil }));
  return setup;
}

// ---- The program files ----

/** Absolute path of an entry file in the repository; "not implemented" while there is no such file. */
export function mainFile(main: string = MAIN): string {
  const path = repoPath(main);
  if (!existsSync(path)) throw new Error(`not implemented: ${main} does not exist`);
  return path;
}

/** Writes a synthetic facts file, `data/facts.json` in this directory, whose base URL is the server of the test. */
export function writeFactsFor(server: TcpServer, root: string): void {
  mkdirSync(join(root, "data"), { recursive: true });
  const value = `https://127.0.0.1:${String(server.port)} (synthetic)`;
  configureFacts({ factsPath: join(root, "data/facts.json") }, factOf(BASE_URL_ID, { value }));
}

export type Copy = { readonly root: string; readonly main: string };
export type CopyOptions = {
  /** The module whose entry file is started; `import-command` unless given. */
  readonly module?: string;
  /** False leaves out the link to the installed packages. */
  readonly packages?: boolean;
  /** False leaves out `data/facts.json`. */
  readonly facts?: boolean;
  /** Replaces the text of the module's index file. */
  readonly index?: string;
};

/** The program files in a new directory, with the server of the test as the aggregator. */
export function copyProgram(server: TcpServer, o: CopyOptions = {}): Copy {
  const module = `src/${o.module ?? "import-command"}`;
  mainFile(`${module}/main.ts`);
  const root = tempDir("t081-program-");
  cpSync(repoPath("src"), join(root, "src"), {
    recursive: true,
    filter: (path) => !path.endsWith(".test.ts") && !path.includes("/.claude"),
  });
  cpSync(repoPath("package.json"), join(root, "package.json"));
  if (o.packages !== false)
    symlinkSync(realpathSync(repoPath("node_modules")), join(root, "node_modules"));
  if (o.facts !== false) writeFactsFor(server, root);
  if (o.index !== undefined) writeFileSync(join(root, module, "index.ts"), o.index);
  return { root, main: join(root, module, "main.ts") };
}

/** Copies an entry file, given relative to the repository, to a new directory that holds no other file of the app. */
export function copyOnlyMain(main: string = MAIN): string {
  const root = tempDir("t082-only-main-");
  mkdirSync(dirname(join(root, main)), { recursive: true });
  cpSync(mainFile(main), join(root, main));
  cpSync(repoPath("package.json"), join(root, "package.json"));
  return join(root, main);
}

/**
 * The text of an index file with a stand-in for `runImportCommand`. `body` is its JavaScript: it can use `io`,
 * `pause(ms)`, and `say(value)`, which writes the value as one line of JSON on `io.out`.
 */
export const standIn = (body: string): string => `
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
export async function runImportCommand(io) {
  const say = (value) => { io.out(JSON.stringify(value)); };
  ${body}
}
`;

// ---- The unsafe environment (T082) ----

export type Unsafe = { readonly how: string; readonly env: Readonly<Record<string, string>> };
const unsafe = (env: Readonly<Record<string, string>>): Unsafe => ({
  how: Object.entries(env)
    .map(([name, value]) => `${name}=${value === "" ? "(empty)" : value}`)
    .join(" and "),
  env,
});
/** Each of the two variables alone, as in the examples E8 and E9 of both SPECs. */
export const EACH_UNSAFE: readonly Unsafe[] = [
  unsafe({ NODE_TLS_REJECT_UNAUTHORIZED: "0" }),
  unsafe({ NODE_DEBUG: "http" }),
];
/** Every value that the criteria name, and both variables together. Node.js itself prints nothing with these. */
export const ALL_UNSAFE: readonly Unsafe[] = [
  ...EACH_UNSAFE,
  unsafe({ NODE_TLS_REJECT_UNAUTHORIZED: "1" }),
  unsafe({ NODE_TLS_REJECT_UNAUTHORIZED: "" }),
  unsafe({ NODE_DEBUG: "tls" }),
  unsafe({ NODE_DEBUG: "undici" }),
  unsafe({ NODE_DEBUG: "" }),
  unsafe({ NODE_TLS_REJECT_UNAUTHORIZED: "0", NODE_DEBUG: "http" }),
  unsafe({ NODE_TLS_REJECT_UNAUTHORIZED: "1", NODE_DEBUG: "" }),
  unsafe({ NODE_TLS_REJECT_UNAUTHORIZED: "", NODE_DEBUG: "" }),
];

// ---- The command ----

export type StartOptions = {
  /** The entry file of a copy; the repository's own when it is left out. */
  readonly main?: string | undefined;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Node's options; only the needed flag unless given. */
  readonly nodeOptions?: readonly string[] | undefined;
  readonly cwd?: string;
  /** Standard input: /dev/null unless given, or a pipe that stays open. */
  readonly stdin?: "ignore" | "pipe";
};

export type EntryCommand = Command & {
  /** Resolves with the outcome when the process is gone and its output is complete. */
  readonly outcome: Promise<Outcome>;
  /** Milliseconds from the last piece of output to the end of the process; only after `outcome`. */
  readonly lingered: () => number;
  /** Milliseconds from the start to the end of the process; only after `outcome`. */
  readonly took: () => number;
};

/** Starts an entry file with the setup; the one of the import command unless given. */
export function startImport(setup: Pick<Setup, "env">, o: StartOptions = {}): EntryCommand {
  const since = performance.now();
  const command = startNode(
    [...(o.nodeOptions ?? [FLAG]), o.main ?? mainFile(), ...(o.args ?? [])],
    o.env ?? setup.env,
    o.cwd,
    o.stdin,
  );
  let lastOutput = Number.NaN;
  let gone = Number.NaN;
  const note = (): void => {
    lastOutput = performance.now();
  };
  command.child.stdout?.on("data", note);
  command.child.stderr?.on("data", note);
  command.child.on("exit", () => {
    gone = performance.now();
  });
  const outcome = command.ended.then((ended) => ({
    ...ended,
    out: command.out(),
    err: command.err(),
  }));
  return { ...command, outcome, lingered: () => gone - lastOutput, took: () => gone - since };
}

/** Starts the entry file and waits for its end. */
export const runImportEntry = (setup: Pick<Setup, "env">, o: StartOptions = {}): Promise<Outcome> =>
  startImport(setup, o).outcome;

/** Starts a copy with the silent server and waits until the first request has reached that server. */
export async function startWaiting(
  o: { readonly nodeOptions?: readonly string[]; readonly adapter?: JsonObject } = {},
): Promise<EntryCommand> {
  const server = await silentServer();
  const { main } = copyProgram(server);
  const setup = await setUpDue(adapterOf(o.adapter ?? {}));
  const command = startImport(setup, { main, nodeOptions: o.nodeOptions });
  await waitUntil("the first request reached the silent server", () => {
    if (command.hasEnded()) throw new Error(`the command ended too early:\n${command.err()}`);
    return server.asked() > 0;
  });
  expect(command.err(), "the first request has not ended yet").toBe("");
  return command;
}
