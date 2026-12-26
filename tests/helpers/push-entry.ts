// Helpers for the tests of the push command's entry file (T062; src/push-command/SPEC.md § Entry file, § Synthetic
// examples, E1 to E7). Test code only; nothing here is the implementation. They start src/push-command/main.ts as
// a child process with the setup of push-command.ts and small servers on localhost, and look at processes through
// /proc. All values are synthetic; no server here is Actual's.
import { type ChildProcess, spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { afterAll, afterEach, expect } from "vitest";
import { type LocalServer, startServer } from "./fetch-server.js";
import { removeTempDirs, tempDir } from "./files.js";
import type { JsonObject } from "./json.js";
import { repoPath } from "./json.js";
import { exists, expectOnlyLock } from "./library.js";
import { openFiles } from "./library-channel.js";
import { argsFor, PREFIX, setUp, type Setup, writeConfig } from "./push-command.js";
import { RUN_NAME } from "./work-folder.js";

/** The entry file, relative to the repository or to a copy of it. */
export const MAIN = "src/push-command/main.ts";
/** The option that the command needs on Node's command line. */
export const FLAG = "--disable-sigusr1";
export const NEEDS_FLAG = `${PREFIX}start Node.js with ${FLAG}`;

/** The time limit of a test that starts the command: generous, because the real library is large. */
export const GENEROUS_MS = 120_000;
/** `step_timeout_ms` of the setup. A command that ends well before it did not wait for the limit. */
export const STEP_TIMEOUT_MS = 60_000;
/** The most that a stopped command may take: far below the step timeout, also on a slow machine. */
export const WELL_BEFORE_MS = 20_000;

// ---- Setup ----

/** The setup of the examples with an empty work directory and, when given, `actual.server_url` at this server. */
export function setUpEntry(server?: LocalServer): Setup {
  const setup = setUp();
  mkdirSync(setup.workDir, { mode: 0o700 });
  writeConfig(setup, (doc) => {
    const actual = doc.actual as JsonObject;
    expect(actual.step_timeout_ms).toBe(STEP_TIMEOUT_MS);
    // The config allows `http:` only for the host name localhost.
    if (server !== undefined) actual.server_url = `http://localhost:${String(server.port)}`;
  });
  return setup;
}

/** Answers every request with status 401 and the body of a refused key. */
export const refusingServer = (): Promise<LocalServer> =>
  startServer(() => ({
    status: 401,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status: "error", reason: "unauthorized" }),
  }));

/** Accepts requests and never answers. */
export const silentServer = (): Promise<LocalServer> => startServer(() => null);

// ---- The program files ----

/** Absolute path of the entry file in the repository; "not implemented" while there is no such file. */
export function mainFile(): string {
  const path = repoPath(MAIN);
  if (!existsSync(path)) throw new Error(`not implemented: ${MAIN} does not exist`);
  return path;
}

/** Copies the program files, without tests and without any package, and gives the path of the copy's entry file. */
export function copyProgram(to: string): string {
  mainFile();
  cpSync(repoPath("src"), join(to, "src"), {
    recursive: true,
    filter: (path) => !path.endsWith(".test.ts") && !path.includes("/.claude"),
  });
  cpSync(repoPath("package.json"), join(to, "package.json"));
  return join(to, MAIN);
}

/** Names of the packages in a `node_modules` directory, with the scope where there is one. */
const packagesIn = (dir: string): string[] =>
  readdirSync(dir)
    .filter((name) => !name.startsWith("."))
    .flatMap((name) =>
      name.startsWith("@")
        ? readdirSync(join(dir, name)).map((inner) => `${name}/${inner}`)
        : [name],
    );

/**
 * Copies these packages of the repository, and every package that they need, with pnpm's own layout. The budget
 * templates (`*.sqlite`) are left out: no test of the entry file gets as far as a budget.
 */
function copyPackages(to: string, names: readonly string[]): void {
  const modules = realpathSync(repoPath("node_modules"));
  const store = join(modules, ".pnpm") + sep;
  const target = join(to, "node_modules");
  const copied = new Set<string>();
  const copyWithNeeds = (link: string): void => {
    const real = realpathSync(link);
    if (!real.startsWith(store)) throw new Error(`not in pnpm's store: ${link}`);
    const [entry = ""] = real.slice(store.length).split(sep);
    if (copied.has(entry)) return;
    copied.add(entry);
    cpSync(join(store, entry), join(target, ".pnpm", entry), {
      recursive: true,
      verbatimSymlinks: true,
      filter: (path) => !path.endsWith(".sqlite"),
    });
    const inside = join(store, entry, "node_modules");
    for (const name of packagesIn(inside)) copyWithNeeds(join(inside, name));
  };
  for (const name of names) {
    copyWithNeeds(join(modules, name));
    mkdirSync(dirname(join(target, name)), { recursive: true });
    symlinkSync(readlinkSync(join(modules, name)), join(target, name));
  }
}

let withLibrary: { readonly main: string; readonly copy: string | null } | null = null;

/**
 * The entry file for tests that load the real library: the repository's own. The library's process may read only
 * `node_modules` next to `src`. Where that is a link to a directory outside the repository, as in the copy that
 * `pnpm test:prove` makes, the library could not be read, so the tests then run a copy of the program with
 * packages of its own. It is made once per test file.
 */
export function mainWithLibrary(): string {
  if (withLibrary !== null) return withLibrary.main;
  const main = mainFile();
  const root = realpathSync(repoPath("."));
  if (realpathSync(repoPath("node_modules")).startsWith(root + sep)) {
    withLibrary = { main, copy: null };
  } else {
    const copy = mkdtempSync(join(realpathSync(tmpdir()), "finance-t062-program-"));
    withLibrary = { main: copyProgram(copy), copy };
    copyPackages(copy, ["@actual-app/api", "zod"]);
  }
  return withLibrary.main;
}

// ---- The command ----

export type Ended = {
  readonly code: number | null;
  /** The signal that ended the process; null when it ended by itself. */
  readonly signal: NodeJS.Signals | null;
};

export type Command = {
  readonly child: ChildProcess;
  readonly pid: number;
  readonly out: () => string;
  readonly err: () => string;
  /** Resolves when the process is gone and its output is complete. */
  readonly ended: Promise<Ended>;
  readonly hasEnded: () => boolean;
};

const commands = new Set<Command>();

/**
 * Starts Node.js with exactly these arguments and this environment, in a process group of its own. The working
 * directory is a new one, unrelated to the repository, unless given. Standard input is /dev/null, or a pipe that the
 * test writes to and that stays open.
 */
export function startNode(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>> = {},
  cwd: string = tempDir(),
  stdin: "ignore" | "pipe" = "ignore",
): Command {
  const options = { cwd, env, detached: true };
  const child =
    stdin === "pipe"
      ? spawn(process.execPath, args, { ...options, stdio: ["pipe", "pipe", "pipe"] })
      : spawn(process.execPath, args, { ...options, stdio: ["ignore", "pipe", "pipe"] });
  const { pid } = child;
  if (pid === undefined) throw new Error("the command could not be started");
  let out = "";
  let err = "";
  let done = false;
  child.stdout.setEncoding("utf8").on("data", (text: string) => (out += text));
  child.stderr.setEncoding("utf8").on("data", (text: string) => (err += text));
  const ended = new Promise<Ended>((resolve) => {
    child.on("close", (code: number | null, signal: NodeJS.Signals | null) => {
      done = true;
      resolve({ code, signal });
    });
  });
  const command = { child, pid, out: () => out, err: () => err, ended, hasEnded: () => done };
  commands.add(command);
  return command;
}

export type StartOptions = {
  /** The entry file; the repository's own unless given. */
  readonly main?: string;
  /** The arguments after the program; `--records` with the setup's file unless given. */
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Node's options; only the needed flag unless given. */
  readonly nodeOptions?: readonly string[];
};

/** Starts the entry file with the setup. */
export function startPush(setup: Setup, o: StartOptions = {}): Command {
  const program = o.main ?? mainFile();
  return startNode(
    [...(o.nodeOptions ?? [FLAG]), program, ...(o.args ?? argsFor(setup))],
    o.env ?? setup.env,
  );
}

/** Starts the entry file and waits for its end. */
export async function runPush(
  setup: Setup,
  o: StartOptions = {},
): Promise<Ended & { readonly out: string; readonly err: string }> {
  const command = startPush(setup, o);
  const ended = await command.ended;
  return { ...ended, out: command.out(), err: command.err() };
}

/** After each test: ends every process that is left and deletes the temporary directories. */
export function installEntryCleanup(): void {
  afterEach(async () => {
    for (const { pid, ended } of commands) {
      try {
        process.kill(-pid, "SIGKILL"); // the whole group, so the library's process too
      } catch {
        // Nothing of it is left.
      }
      await ended;
    }
    commands.clear();
    removeTempDirs();
  });
  afterAll(() => {
    const copy = withLibrary?.copy ?? null;
    withLibrary = null;
    if (copy !== null) rmSync(copy, { recursive: true, force: true });
  });
}

// ---- Looking at processes and files ----

/** Waits in real time until something is true. */
export async function waitUntil(what: string, isTrue: () => boolean): Promise<void> {
  const end = performance.now() + STEP_TIMEOUT_MS / 2;
  while (!isTrue()) {
    if (performance.now() > end) throw new Error(`waited too long until ${what}`);
    await pause(5);
  }
}

export const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** The ids of the processes that this process has started and that still exist. */
export function childrenOf(pid: number): number[] {
  return readdirSync("/proc")
    .filter((name) => /^[0-9]+$/.test(name))
    .map(Number)
    .filter((candidate) => {
      try {
        const stat = readFileSync(`/proc/${String(candidate)}/stat`, "utf8");
        // The name of the program is in brackets and may hold anything; the state and the parent come after it.
        const [, parent] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
        return Number(parent) === pid && exists(candidate);
      } catch {
        return false; // gone since the listing
      }
    });
}

/** The TCP ports on which this process listens. */
export function listeningPorts(pid: number): number[] {
  const sockets = new Set(openFiles(pid).values());
  const LISTEN = "0A";
  return ["tcp", "tcp6"].flatMap((table) =>
    readFileSync(`/proc/${String(pid)}/net/${table}`, "utf8")
      .split("\n")
      .slice(1)
      .map((line) => line.trim().split(/\s+/))
      .filter((f) => f[3] === LISTEN && sockets.has(`socket:[${f[9] ?? ""}]`))
      .map((f) => Number.parseInt(f[1]?.split(":").at(-1) ?? "", 16)),
  );
}

/** Only `actual-lock` is left in the setup's work directory, so no copy of a budget. */
export const expectOnlyLockIn = (setup: Setup): void => {
  expectOnlyLock({ root: setup.base, workDir: setup.workDir, repoDir: setup.repoDir });
};

/** Names of the run folders in the setup's work directory; each may hold a budget copy. */
export const runFoldersIn = (setup: Setup): string[] =>
  readdirSync(setup.workDir).filter((name) => RUN_NAME.test(name));

/** The command's own lines on stderr, without any warning of Node.js. */
export const ownLines = (err: string): string[] =>
  err.split("\n").filter((line) => line.startsWith("finance"));

export type Waiting = {
  readonly setup: Setup;
  readonly command: Command;
  /** The process that the client started for the library. */
  readonly library: number;
};

/**
 * Starts the command with the silent server and waits until it waits for that server: the library has asked, its
 * process runs, and there is a run folder that the clean-up must remove.
 */
export async function startWaiting(nodeOptions: readonly string[] = [FLAG]): Promise<Waiting> {
  const main = mainWithLibrary();
  const server = await silentServer();
  const setup = setUpEntry(server);
  const command = startPush(setup, { main, nodeOptions });
  await waitUntil("the library asked the silent server", () => {
    if (command.hasEnded()) throw new Error(`the command ended too early:\n${command.err()}`);
    return server.got.length > 0;
  });
  const [library, ...others] = childrenOf(command.pid);
  if (library === undefined) throw new Error("the command has started no process");
  expect(others).toEqual([]);
  expect(runFoldersIn(setup)).toHaveLength(1);
  return { setup, command, library };
}

/**
 * The command ended by itself with exit code 2, well before the step timeout; `since` is the time of the first
 * signal. Only the lock is left, and the library's process is gone.
 */
export async function expectCleanStop(waiting: Waiting, since: number): Promise<void> {
  const { setup, command, library } = waiting;
  expect(await command.ended).toEqual({ code: 2, signal: null });
  expect(performance.now() - since).toBeLessThan(WELL_BEFORE_MS);
  expectOnlyLockIn(setup);
  expect(exists(library), "the library's process").toBe(false);
  expect(childrenOf(command.pid)).toEqual([]);
}
