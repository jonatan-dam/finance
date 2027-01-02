// Helpers for the tests of the tables command's entry file (T208; src/tables-command/SPEC.md § Entry file, § Acceptance
// criteria › Entry file, § Synthetic examples, E13 to E20). Test code only; nothing here is the implementation. All
// values are synthetic.
//
// No test contacts the publisher or any other machine. The repository's own facts name the publisher, so every start of
// the program gets a start file (`--import`) that sends the lookup of `localhost` to 127.0.0.1 and refuses every other
// name. The repository's own main.ts can only be started with `runRecorded`, where the start file also replaces the
// global `fetch` by one that writes the address to a file and rejects. Every other test starts a copy of the program,
// whose facts name the test server on localhost, with the real `fetch`. The program itself is never changed.
import { cpSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { createServer } from "node:https";
import type { AddressInfo, Socket } from "node:net";
import { join } from "node:path";
import { afterEach, expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import { fetchWithholdingTables } from "../../src/store/index.js";
import { installAlertEntryCleanup } from "./alert-entry.js";
import { newAuthority, type ServerIdentity } from "./certificates.js";
import { tempDir } from "./files.js";
import {
  type Copy,
  type EntryCommand,
  mainFile,
  type Outcome,
  outText,
  startImport,
  type StartOptions,
} from "./import-entry.js";
import { readJson, repoPath } from "./json.js";
import { FLAG, pause, waitUntil } from "./push-entry.js";
import { ok200, optionsWith, scriptedFetch, sha256, sourceFor, zipOf } from "./tables.js";
import { PREFIX, type World, world, writePins } from "./tables-command.js";

/** The entry file, relative to the repository or to a copy of it. */
export const MAIN = "src/tables-command/main.ts";
export const NEEDS_FLAG = `start Node.js with ${FLAG}`;
/** The one line about the environment, whichever variable is set and whatever its value. */
export const UNSET = "unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG";
/** What follows the year in the line of an error `network`. */
export const NETWORK = "network, the server cannot be reached, or the connection was lost";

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
/** Exit code 0 with only this line on stdout. */
export const doneWith = (line: string): Outcome => outcomeOf({ out: [line], err: [], exit: 0 });
/** Exit code 1 with only this line on stderr, given without the prefix. */
export const refusedWith = (line: string): Outcome => outcomeOf({ out: [], err: [line], exit: 1 });
/** Exit code 2 with only this line on stderr, given without the prefix. */
export const failedWith = (line: string): Outcome => outcomeOf({ out: [], err: [line], exit: 2 });
/** Ended by this signal, with nothing on stdout and stderr. */
export const endedBy = (signal: NodeJS.Signals): Outcome =>
  outcomeOf({ out: [], err: [], exit: null, signal });

// ---- The zip ----

/** Text that hardly gets smaller in a zip: a zip of it has more than half as many bytes. Always the same. */
const textOf = (lines: number): string =>
  Array.from({ length: lines }, (_, n) => `${sha256(`synthetic line ${String(n)}`)}\n`).join("");
/** The text of `Z`. Its zip is longer than the part that the half server sends. */
const SMALL_TEXT = textOf(200);
/** For TE9: its zip has more than 1 MiB. */
export const LARGE_TEXT = textOf(40_000);

// ---- The test server ----

const closers = new Set<() => Promise<void>>();

/** The authority of the test server, made for this run. */
const AUTHORITY = newAuthority();
/** A certificate of the test authority for this name. */
export const certificateFor = (host: string, state?: "valid" | "expired"): ServerIdentity =>
  AUTHORITY.identity(host, state);

export type Got = {
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: string;
};
export type Answer = (response: ServerResponse) => void;

/** How many bytes of the body the half server sends. */
const HALF_BYTES = 1_000;
const lengthOf = (zip: Uint8Array) => ({ "content-length": String(zip.length) });

export const ANSWER = {
  /** 200 with these bytes. */
  whole:
    (zip: Uint8Array): Answer =>
    (response) => {
      response.writeHead(200, lengthOf(zip)).end(zip);
    },
  /** 200 with these bytes and without a `content-length`. */
  withoutLength:
    (bytes: Uint8Array): Answer =>
    (response) => {
      response.writeHead(200);
      response.write(bytes);
      response.end();
    },
  /** "The half server": the headers, the first 1000 bytes, and then nothing more. Calls `sent` when they are sent. */
  half:
    (zip: Uint8Array, sent: () => void): Answer =>
    (response) => {
      response.writeHead(200, lengthOf(zip));
      response.write(zip.subarray(0, HALF_BYTES), sent);
    },
  /** As the half server, but it closes the connection after the first 1000 bytes. */
  cut:
    (zip: Uint8Array): Answer =>
    (response) => {
      response.writeHead(200, lengthOf(zip));
      response.write(zip.subarray(0, HALF_BYTES), () => response.socket?.destroy());
    },
  status:
    (status: number): Answer =>
    (response) => {
      response.writeHead(status).end("synthetic body");
    },
  redirect:
    (location: string): Answer =>
    (response) => {
      response.writeHead(302, { location }).end("synthetic body");
    },
} as const;

export type TablesServer = {
  readonly port: number;
  /** How many TCP connections it has got so far. */
  readonly connections: () => number;
  /** The requests so far, each with its whole body. */
  readonly requests: readonly Got[];
  /** From now on each request gets this answer. Until then every request gets status 500. */
  readonly reply: (answer: (got: Got) => Answer) => void;
};

/** A server on 127.0.0.1 that speaks TLS. It never closes a connection that an answer has left open. */
export async function startTablesServer(
  identity: ServerIdentity = certificateFor("localhost"),
): Promise<TablesServer> {
  let connections = 0;
  let answerTo: (got: Got) => Answer = () => ANSWER.status(500);
  const requests: Got[] = [];
  const sockets = new Set<Socket>();
  const server = createServer({ ...identity, keepAliveTimeout: 0 }, (request, response) => {
    let body = "";
    response.on("error", () => undefined); // the command may be gone
    request.on("error", () => undefined);
    request.setEncoding("latin1").on("data", (text: string) => (body += text));
    request.on("end", () => {
      const { method = "", url: path = "", headers } = request;
      const got = { method, path, headers, body };
      requests.push(got);
      answerTo(got)(response);
    });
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
  return {
    port: (server.address() as AddressInfo).port,
    connections: () => connections,
    requests,
    reply: (answer) => {
      answerTo = answer;
    },
  };
}

/** After each test: ends every process that is left, closes the servers and deletes the temporary directories. */
export function installTablesEntryCleanup(): void {
  installAlertEntryCleanup();
  afterEach(async () => {
    for (const close of closers) await close();
    closers.clear();
  });
}

// ---- The program files ----

export type CopyOptions = {
  /** False leaves out the link to the installed packages. */
  readonly packages?: boolean;
  /** False leaves out `data/facts.json`. */
  readonly facts?: boolean;
  /** Replaces the text of the module's index file. */
  readonly index?: string;
};

/** Writes the facts of this world as `data/facts.json` in a directory. */
export function writeFactsIn(root: string, w: World): void {
  mkdirSync(join(root, "data"), { recursive: true });
  writePins({ ...w, factsPath: join(root, "data/facts.json") }, w.pins);
}

/** The program files, without tests, in a new directory, with the facts of this world. */
export function copyTables(w: World, o: CopyOptions = {}): Copy {
  mainFile(MAIN);
  const root = tempDir("t208-program-");
  cpSync(repoPath("src"), join(root, "src"), {
    recursive: true,
    filter: (path) => !path.endsWith(".test.ts") && !path.includes("/.claude"),
  });
  cpSync(repoPath("package.json"), join(root, "package.json"));
  if (o.facts !== false) writeFactsIn(root, w);
  if (o.packages !== false)
    symlinkSync(realpathSync(repoPath("node_modules")), join(root, "node_modules"));
  if (o.index !== undefined) writeFileSync(join(root, "src/tables-command/index.ts"), o.index);
  return { root, main: join(root, MAIN) };
}

// ---- The start file ----

type StartFile = {
  readonly path: string;
  /** Every name that the program has looked up so far. */
  readonly lookups: () => string[];
};
const linesIn = (path: string): string[] => readFileSync(path, "utf8").split("\n").slice(0, -1);

/** Writes the test's start file. It prints nothing. With `recording`, it replaces the global `fetch`. */
function startFile(recording: string | null): StartFile {
  const dir = tempDir("t208-start-");
  const path = join(dir, "start.mjs");
  const names = join(dir, "names.txt");
  writeFileSync(names, "");
  const replaceFetch = `
globalThis.fetch = (address) => {
  appendFileSync(${JSON.stringify(recording)}, String(address?.url ?? address) + "\\n");
  return Promise.reject(new Error("synthetic"));
};
`;
  writeFileSync(
    path,
    `
import dns from "node:dns";
import { appendFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
dns.lookup = (name, options, callback) => {
  appendFileSync(${JSON.stringify(names)}, name + "\\n");
  const done = callback ?? options;
  if (name !== "localhost")
    process.nextTick(done, Object.assign(new Error("synthetic"), { code: "ENOTFOUND" }));
  else if (options?.all === true) process.nextTick(done, null, [{ address: "127.0.0.1", family: 4 }]);
  else process.nextTick(done, null, "127.0.0.1", 4);
};
syncBuiltinESMExports();
${recording === null ? "" : replaceFetch}
`,
  );
  return { path, lookups: () => linesIn(names) };
}

// ---- The command ----

const envOf = (w: World) => ({ FINANCE_CONFIG: w.configPath });

/** As an outcome, with the addresses that the program asked for, in order. */
export type Recorded = Outcome & { readonly addresses: readonly string[] };

/**
 * Starts an entry file with the recording fetch and waits for its end: the repository's own unless `main` is given.
 * `nodeOptions` are the options besides the start file: only the needed flag unless given.
 */
export async function runRecorded(w: World, o: StartOptions = {}): Promise<Recorded> {
  const { nodeOptions = [FLAG], main = mainFile(MAIN), ...start } = o;
  const recording = join(tempDir("t208-recording-"), "addresses.txt");
  writeFileSync(recording, "");
  const options = [...nodeOptions, "--import", startFile(recording).path];
  const { outcome } = startImport({ env: envOf(w) }, { ...start, main, nodeOptions: options });
  const ended = await outcome;
  return { ...ended, addresses: linesIn(recording) };
}

export type CopyStart = Pick<StartOptions, "args" | "cwd" | "nodeOptions"> & {
  /** More variables. */
  readonly env?: Readonly<Record<string, string>>;
  /** False: the copy does not know the test authority, only the public ones. */
  readonly knowsAuthority?: boolean;
};

/** Starts a copy, with the real `fetch`. */
export function startCopy(
  w: World,
  copy: Copy,
  o: CopyStart = {},
): EntryCommand & Pick<StartFile, "lookups"> {
  const { knowsAuthority = true, nodeOptions = [FLAG], env, ...start } = o;
  const extra: Record<string, string> = {};
  if (knowsAuthority) {
    const file = join(tempDir("t208-authority-"), "authority.txt");
    writeFileSync(file, AUTHORITY.cert);
    extra.NODE_EXTRA_CA_CERTS = file;
  }
  const { path, lookups } = startFile(null);
  const command = startImport(
    { env: {} },
    {
      ...start,
      main: copy.main,
      env: { ...envOf(w), ...extra, ...env },
      nodeOptions: [...nodeOptions, "--import", path],
    },
  );
  return { ...command, lookups };
}

/** Starts a copy and waits for its end. */
export const runCopy = (w: World, copy: Copy, o: CopyStart = {}): Promise<Outcome> =>
  startCopy(w, copy, o).outcome;

// ---- A machine with a copy and the test server ----

const urlAt = (port: number): string => `https://localhost:${String(port)}/2030/tables.zip`;

/** The setup of § Synthetic examples with the address of this port. */
export const entryWorld = (port: number, text: string = SMALL_TEXT): World =>
  world({ text, zip: zipOf(text), url: urlAt(port) });

export type Machine = {
  readonly w: World;
  readonly copy: Copy;
  readonly server: TablesServer;
};

/** The setup of E15: a copy whose facts name a new test server, which sends the whole zip. */
export async function machine(
  o: { readonly identity?: ServerIdentity; readonly text?: string } = {},
): Promise<Machine> {
  const server = await startTablesServer(o.identity);
  const w = entryWorld(server.port, o.text);
  server.reply(() => ANSWER.whole(w.zip));
  return { w, copy: copyTables(w), server };
}

/** Starts the copy and waits until it has got the first part of the zip from the half server. */
export async function startWaiting(
  { w, copy, server }: Machine,
  nodeOptions: readonly string[] = [FLAG],
): Promise<EntryCommand> {
  const before = server.requests.length;
  let sent = 0;
  server.reply(() => ANSWER.half(w.zip, () => (sent += 1)));
  const command = startCopy(w, copy, { nodeOptions });
  await waitUntil("the half server has sent its part", () => {
    if (command.hasEnded()) throw new Error(`the command ended too early:\n${command.err()}`);
    return sent > 0;
  });
  await pause(100); // the part is on its way
  expect(server.requests).toHaveLength(before + 1);
  expect(command.hasEnded(), "the command waits for the rest").toBe(false);
  return command;
}

/** Starts a copy with a stand-in for `runTablesCommand`. `body` is its JavaScript: it can use `io`, and `say(value)`, which writes the value as one line of JSON on `io.out`. */
export function startStandIn(
  body: string,
  o: Pick<CopyStart, "args" | "env"> = {},
): { readonly copy: Copy; readonly command: EntryCommand } {
  const w = world();
  const index = `
export async function runTablesCommand(io) {
  const say = (value) => { io.out(JSON.stringify(value)); };
  ${body}
}
`;
  const copy = copyTables(w, { index });
  return { copy, command: startCopy(w, copy, o) };
}

/** The `user-agent` that `src/store` gives a request. */
export async function userAgentOfStore(): Promise<string> {
  const zip = zipOf();
  const { fetch, calls } = scriptedFetch(ok200(zip));
  await fetchWithholdingTables(tempDir(), sourceFor(zip), optionsWith(fetch));
  const value = new Headers(calls[0]?.init.headers).get("user-agent");
  if (value === null) throw new Error("src/store sets no user-agent");
  return value;
}

// ---- The examples E13 to E20 ----

type RawExample = Expected & {
  readonly name: string;
  readonly program: "own" | "copy";
  readonly flag: boolean;
  readonly env: Readonly<Record<string, string>>;
  readonly year: number;
  readonly server: "whole" | "unknown-authority" | "half" | null;
  readonly commands: number;
  readonly signal: NodeJS.Signals | null;
  readonly requests: number;
  readonly stored: boolean;
};
export type EntryExample = Omit<RawExample, "out" | "err" | "exit"> & {
  /** The outcome with a zip of this many bytes. */
  readonly outcome: (zipBytes: number) => Outcome;
};
export const ENTRY_EXAMPLES: readonly EntryExample[] = (
  readJson("fixtures/tables-command/entry-examples.json") as unknown as {
    readonly examples: readonly RawExample[];
  }
).examples.map((example) => ({
  ...example,
  outcome: (zipBytes) => {
    const outcome = outcomeOf(example);
    return { ...outcome, out: outcome.out.replace("<N>", String(zipBytes)) };
  },
}));
