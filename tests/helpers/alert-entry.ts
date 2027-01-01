// Helpers for the tests of the alert command's entry file (T193; src/alert-command/SPEC.md § Entry file, § Acceptance
// criteria › Entry file, § Synthetic examples, X17 to X24). Test code only; nothing here is the implementation. All
// values are synthetic.
//
// No test contacts a mail server outside the machine. The host in every config is a name under `invalid`, which never
// exists, and every start of the program gets a start file (`--import`) that sends the lookup of that name to 127.0.0.1
// and refuses every other name. Only where the start file says so, it also makes `connect` of `node:tls` accept the test
// authority. The program itself is never changed and has no switch for tests.
import { cpSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { type AddressInfo, connect, createServer as createTcpServer, type Socket } from "node:net";
import { join } from "node:path";
import { createServer as createTlsServer } from "node:tls";
import { afterEach, expect } from "vitest";
import {
  alertMachine,
  alertsOf,
  CONSENT_A,
  E,
  importedTo,
  type List,
  MAIL,
  NO_LIST,
  PREFIX,
} from "./alert-command.js";
import { newAuthority } from "./certificates.js";
import type { Edit } from "./check-command.js";
import { type DataChange, writeData } from "./check-tax-card.js";
import { type Setup, withoutBankB } from "./consent-give.js";
import { tempDir, writeWithMode } from "./files.js";
import {
  type Copy,
  type EntryCommand,
  installTcpCleanup,
  mainFile,
  type Outcome,
  outText,
  silentServer,
  startImport,
  type StartOptions,
} from "./import-entry.js";
import { type JsonObject, readJson, repoPath } from "./json.js";
import { CRLF, linesOf } from "./mail.js";
import { FLAG, installEntryCleanup, waitUntil } from "./push-entry.js";

/** The entry file, relative to the repository or to a copy of it. */
export const MAIN = "src/alert-command/main.ts";
export const NEEDS_FLAG = `start Node.js with ${FLAG}`;
/** The one line about the environment, whichever variable is set and whatever its value. */
export const UNSET = "unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG";
/** The configured mail server. Names under `invalid` never exist. */
export const HOST = "mail.example.invalid";

// ---- The outcome ----

type Expected = {
  readonly out: readonly string[];
  /** Without the prefix. */
  readonly err: readonly string[];
  readonly exit: number | null;
  readonly signal?: NodeJS.Signals | null;
};
/** The whole outcome of a command: how it ended and everything that it wrote. */
export const outcomeOf = ({ out, err, exit, signal = null }: Expected): Outcome => ({
  code: exit,
  signal,
  out: outText(...out),
  err: outText(...err.map((line) => PREFIX + line)),
});
/** Refused with exit code 1, nothing on stdout and only this line on stderr, given without the prefix. */
export const refusedWith = (line: string): Outcome => outcomeOf({ out: [], err: [line], exit: 1 });

// ---- The examples X17 to X24 ----

type RawExample = Expected & {
  readonly name: string;
  readonly flag: boolean;
  readonly env: Readonly<Record<string, string>>;
  readonly due: boolean;
  readonly server: "accepting" | "unknown-authority" | "none" | "silent";
  readonly commands: number;
  readonly signal: NodeJS.Signals | null;
  readonly list: List | null;
  readonly mails: number;
};
export type EntryExample = Omit<RawExample, "list"> & {
  /** As `listOf` of alert-command.ts gives it. */
  readonly list: List;
  readonly outcome: Outcome;
};
export const ENTRY_EXAMPLES: readonly EntryExample[] = (
  readJson("fixtures/alert-command/entry-examples.json") as unknown as {
    readonly examples: readonly RawExample[];
  }
).examples.map((example) => ({
  ...example,
  outcome: outcomeOf(example),
  list:
    example.list === null
      ? NO_LIST
      : { ...example.list, keys: example.list.keys.map((key) => (key === "E" ? E : key)) },
}));

/** One of the examples, such as "X20". */
export function example(id: string): EntryExample {
  const found = ENTRY_EXAMPLES.find(({ name }) => name.startsWith(`${id} `));
  if (found === undefined) throw new Error(`no example ${id}`);
  return found;
}

// ---- The machine ----

const DAY_MS = 86_400_000;
/** This many days from now, as the store holds a time. */
const inDays = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString();
/** The calendar day of that time in the time zone of the config. */
const dayOf = (time: string): string =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Oslo" }).format(new Date(time));

export type EntryMachine = {
  /** `E` is due: the consent ends after 10 days instead of 90. */
  readonly due?: boolean;
  /** How many days ago `acc-001` was imported for the last time; 0 unless given. */
  readonly importedDaysAgo?: number;
  /** False: no store file is made. */
  readonly store?: boolean;
  readonly edits?: readonly Edit[];
};

/** Writes the port of the mail server into the config. */
export function usePort(setup: Setup, port: number): void {
  const doc = JSON.parse(readFileSync(setup.configPath, "utf8")) as JsonObject;
  const alerts = doc.alerts as JsonObject;
  (alerts.mail_server as JsonObject).port = port;
  writeWithMode(setup.configPath, JSON.stringify(doc, null, 2));
}

/** The setup of X17 to X24. Unless `usePort` changes it, the port is one on which nothing listens. */
export const entryMachine = (o: EntryMachine = {}): Promise<Setup> =>
  alertMachine({
    accounts: [{ id: "acc-001", bank: "bank-a" }],
    edits: [
      withoutBankB,
      alertsOf({
        mail_server: { ...MAIL, host: HOST, port: 1, password_ref: "secret:mail-password" },
      }),
      ...(o.edits ?? []),
    ],
    data: { "acc-001": importedTo(dayOf(inDays(-(o.importedDaysAgo ?? 0)))) },
    consents: {
      "bank-a": { id: CONSENT_A, end: inDays(o.due === true ? 10 : 90) },
      "bank-b": "none",
    },
    ...(o.store === undefined ? {} : { store: o.store }),
  });

// ---- The servers of the test ----

const closers = new Set<() => Promise<void>>();

/** The authority of the accepting server, made for this run. */
export const AUTHORITY = newAuthority();

export type MailServerOfTest = {
  readonly port: number;
  /** How many TCP connections it has got so far. */
  readonly connections: () => number;
  /** How many mails it has taken. */
  readonly mails: () => number;
  /** Everything that it has received on all connections, decrypted. */
  readonly received: () => string;
};

/** "The accepting server": speaks TLS with a certificate of the test authority for this name, and takes every mail. */
export async function acceptingServer(name: string = HOST): Promise<MailServerOfTest> {
  let connections = 0;
  let mails = 0;
  let received = "";
  const sockets = new Set<Socket>();
  const server = createTlsServer(AUTHORITY.identity(name), (socket) => {
    let inMessage = false;
    let text = "";
    socket.on("error", () => undefined); // the command may be gone
    socket.on("data", (bytes) => {
      received += bytes.toString("latin1");
      text += bytes.toString("latin1");
      if (!text.endsWith(inMessage ? `${CRLF}.${CRLF}` : CRLF)) return;
      const command = text;
      text = "";
      if (inMessage) {
        mails += 1;
        inMessage = false;
        socket.write(linesOf("250 taken"));
      } else if (command.startsWith("EHLO")) socket.write(linesOf("250-hello", "250 AUTH PLAIN"));
      else if (command.startsWith("AUTH")) socket.write(linesOf("235 accepted"));
      else if (command.startsWith("DATA")) {
        inMessage = true;
        socket.write(linesOf("354 go on"));
      } else if (command.startsWith("QUIT")) socket.end(linesOf("221 bye"));
      else socket.write(linesOf("250 ok"));
    });
    socket.write(linesOf("220 ready"));
  });
  server.on("connection", (socket: Socket) => {
    connections += 1;
    sockets.add(socket);
    socket.on("error", () => undefined);
    socket.on("close", () => sockets.delete(socket));
  });
  server.on("tlsClientError", () => undefined);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closers.add(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  const { port } = server.address() as AddressInfo;
  return {
    port,
    connections: () => connections,
    mails: () => mails,
    received: () => received,
  };
}

/**
 * A port on which nothing listens. It is the local port of a connection that stays open until the end of the test, so
 * that no other program can get it in the meantime.
 */
export async function closedPort(): Promise<number> {
  const server = createTcpServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const accepted = new Promise<Socket>((resolve) => server.once("connection", resolve));
  const client = connect(port, "127.0.0.1");
  await new Promise<void>((resolve) => client.once("connect", resolve));
  const other = await accepted;
  closers.add(async () => {
    client.destroy();
    other.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  const { localPort } = client;
  if (localPort === undefined) throw new Error("test helper: the connection has no port");
  return localPort;
}

/** After each test: ends every process that is left, closes the servers and deletes the temporary directories. */
export function installAlertEntryCleanup(): void {
  installEntryCleanup();
  installTcpCleanup();
  afterEach(async () => {
    for (const close of closers) await close();
    closers.clear();
  });
}

// ---- The start file ----

/**
 * Writes the test's start file, which Node.js loads before `main.ts`. It prints nothing. With `authority`, the real
 * `connect` of `node:tls` gets the same options but this certificate as the only authority.
 */
function startFile(authority: string | null): string {
  const path = join(tempDir("t193-start-"), "start.mjs");
  const replaceConnect = `
const realConnect = tls.connect;
tls.connect = (options, ...rest) =>
  realConnect({ ...options, ca: [${JSON.stringify(authority)}] }, ...rest);
`;
  writeFileSync(
    path,
    `
import dns from "node:dns";
import { syncBuiltinESMExports } from "node:module";
import tls from "node:tls";
dns.lookup = (name, options, callback) => {
  const done = callback ?? options;
  if (name !== ${JSON.stringify(HOST)})
    process.nextTick(done, Object.assign(new Error("synthetic"), { code: "ENOTFOUND" }));
  else if (options?.all === true) process.nextTick(done, null, [{ address: "127.0.0.1", family: 4 }]);
  else process.nextTick(done, null, "127.0.0.1", 4);
};
${authority === null ? "" : replaceConnect}
syncBuiltinESMExports();
`,
  );
  return path;
}

// ---- The program files ----

export type CopyOptions = {
  /** False leaves out the link to the installed packages. */
  readonly packages?: boolean;
  /** Replaces the text of the module's index file. */
  readonly index?: string;
  /** "missing": it has no directory `data`. Otherwise that holds the synthetic files of the examples. */
  readonly data?: DataChange | "missing";
};

/** The program files, without tests, in a new directory, with synthetic files in its directory `data`. */
export function copyAlert(o: CopyOptions = {}): Copy {
  mainFile(MAIN);
  const root = tempDir("t193-program-");
  cpSync(repoPath("src"), join(root, "src"), {
    recursive: true,
    filter: (path) => !path.endsWith(".test.ts") && !path.includes("/.claude"),
  });
  cpSync(repoPath("package.json"), join(root, "package.json"));
  if (o.data !== "missing") writeData(join(root, "data"), o.data);
  if (o.packages !== false)
    symlinkSync(realpathSync(repoPath("node_modules")), join(root, "node_modules"));
  if (o.index !== undefined) writeFileSync(join(root, "src/alert-command/index.ts"), o.index);
  return { root, main: join(root, MAIN) };
}

/**
 * The text of an index file with a stand-in for `runAlertCommand`. `body` is its JavaScript: it can use `io`, `connect`
 * and `randomBytes` as the stand-in imports them, `pause(ms)`, and `say(value)`, which writes the value as one line of
 * JSON on `io.out`.
 */
const standIn = (body: string): string => `
import { randomBytes } from "node:crypto";
import { connect } from "node:tls";
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
export async function runAlertCommand(io) {
  const say = (value) => { io.out(JSON.stringify(value)); };
  ${body}
}
`;

// ---- The command ----

export type AlertStart = StartOptions & {
  /** False: the program does not know the test authority, only the public ones. */
  readonly knowsAuthority?: boolean;
};

/**
 * Starts the entry file, always with the test's start file; the repository's own unless `main` is given. `nodeOptions`
 * are the options besides that file: only the needed flag unless given.
 */
export const startAlert = (setup: Pick<Setup, "env">, o: AlertStart = {}): EntryCommand => {
  const { knowsAuthority = true, nodeOptions = [FLAG], ...start } = o;
  const program = o.main ?? mainFile(MAIN);
  const file = startFile(knowsAuthority ? AUTHORITY.cert : null);
  return startImport(setup, {
    ...start,
    main: program,
    nodeOptions: [...nodeOptions, "--import", file],
  });
};

/** Starts the entry file and waits for its end. */
export const runAlertEntry = (setup: Pick<Setup, "env">, o: AlertStart = {}): Promise<Outcome> =>
  startAlert(setup, o).outcome;

/** Starts a copy with this stand-in. */
export function startStandIn(
  body: string,
  o: Omit<AlertStart, "main"> = {},
): { readonly copy: Copy; readonly command: EntryCommand } {
  const copy = copyAlert({ index: standIn(body) });
  return { copy, command: startAlert({ env: {} }, { ...o, main: copy.main }) };
}

/** Starts the command with the silent server and waits until the first bytes of TLS have reached that server. */
export async function startWaiting(
  setup: Setup,
  nodeOptions: readonly string[] = [FLAG],
): Promise<EntryCommand> {
  const server = await silentServer();
  usePort(setup, server.port);
  const command = startAlert(setup, { nodeOptions });
  await waitUntil("the command waits for the silent server", () => {
    if (command.hasEnded()) throw new Error(`the command ended too early:\n${command.err()}`);
    return server.asked() > 0;
  });
  expect(server.connections()).toBe(1);
  return command;
}
