// Shared helpers for the tests of `openWorkFolder` (src/actual-sync/work-folder.*.test.ts, T052): real
// temporary directories with invented files, a description of what is on disk, and other processes.
// Test code only.
//
// While this process holds the lock, it must not open the lock file: on Linux, closing it again would drop
// the SQLite lock (fact `sqlite.lock_release`). `tree` therefore describes it without opening it.
import { type ChildProcess, spawn } from "node:child_process";
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { afterEach } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import {
  openWorkFolder,
  type WorkFolder,
  type WorkFolderOptions,
  type WorkFolderResult,
} from "../../src/actual-sync/index.js";
import { removeTempDirs, tempDir } from "./files.js";
import { repoPath } from "./json.js";
import type { Reply, Request } from "./work-folder-child.js";

// ---- Names ----

export const LOCK = "actual-lock";
export const RUN_NAME = /^actual-run-[0-9a-f]{32}$/;
/** Two leftover folders: A and B of the SPEC's examples. */
export const A = `actual-run-${"a".repeat(32)}`;
export const B = `actual-run-${"b".repeat(32)}`;

// ---- Directories ----

/** A work directory and a repository next to each other, in a temporary directory of their own. */
export type Place = {
  readonly root: string;
  /** Exists, empty, mode 0700. */
  readonly workDir: string;
  /** Exists, with one file. */
  readonly repoDir: string;
};

/** Tests of modes and of deletions that fail mean nothing for root, who may do everything. */
function requireOrdinaryUser(): void {
  if (process.getuid?.() === 0) throw new Error("run these tests as an ordinary user, not as root");
}

export function makePlace(marker = ""): Place {
  requireOrdinaryUser();
  const root = tempDir(marker);
  const place = { root, workDir: join(root, "work"), repoDir: join(root, "repo") };
  mkdirSync(place.workDir, { mode: 0o700 });
  put(place.repoDir, { "readme.txt": "invented repository" });
  return place;
}

/** Writes invented files below `dir`; a name that ends in "/" is an empty directory. */
export function put(dir: string, files: Readonly<Record<string, string>>): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const [name, text] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(name.endsWith("/") ? path : dirname(path), { recursive: true, mode: 0o700 });
    if (!name.endsWith("/")) writeFileSync(path, text, { mode: 0o600 });
  }
}

const octal = (mode: number) => (mode & 0o7777).toString(8).padStart(4, "0");

/**
 * Everything in `dir`, itself included as ".": the relative path with the kind, the mode and the content.
 * Symbolic links are not followed. Two equal trees mean that nothing changed. Empty when there is no `dir`.
 */
export function tree(dir: string): Record<string, string> {
  const found: Record<string, string> = {};
  const visit = (path: string, name: string): void => {
    const stat = lstatSync(path);
    const mode = octal(stat.mode);
    if (stat.isSymbolicLink()) found[name] = `link to ${readlinkSync(path)}`;
    else if (stat.isDirectory()) {
      found[name] = `directory ${mode}`;
      for (const item of readdirSync(path).sort())
        visit(join(path, item), name === "." ? item : `${name}/${item}`);
    } else if (!stat.isFile()) found[name] = `special file ${mode}`;
    else if (basename(path) === LOCK) found[name] = `lock file ${mode}, ${String(stat.size)} bytes`;
    else found[name] = `file ${mode}: ${readFileSync(path, "utf8")}`;
  };
  if (lstatSync(dir, { throwIfNoEntry: false })) visit(dir, ".");
  return found;
}

/** The description of a lock file as the app makes it. */
export const NEW_LOCK = "lock file 0600, 0 bytes";

/** `found` without the items at `names` and everything below them. */
export function without(
  found: Readonly<Record<string, string>>,
  ...names: readonly string[]
): Record<string, string> {
  const gone = (path: string) => names.some((n) => path === n || path.startsWith(`${n}/`));
  return Object.fromEntries(Object.entries(found).filter(([path]) => !gone(path)));
}

// ---- Opening ----

export const optionsOf = ({ workDir, repoDir }: Place): WorkFolderOptions => ({ workDir, repoDir });

/** The opened folder; throws when the result is a failure. */
export function opened(result: WorkFolderResult<WorkFolder>): WorkFolder {
  if (!result.ok) throw new Error(`expected an open work folder, got "${result.error}"`);
  return result.value;
}

/** Opens a folder in this process and expects success. */
export const openAt = (place: Place): WorkFolder => opened(openWorkFolder(optionsOf(place)));

// ---- Other processes ----

/** Time limit for a test that starts processes. */
export const PATIENCE_MS = 30_000;

export type OtherProcess = {
  ask(request: Request): Promise<Reply>;
  /** Opens a folder in the other process, expects success and returns its path. */
  openFolder(place: Place): Promise<string>;
  /** Ends it with SIGKILL and waits until it is gone. */
  kill(): Promise<void>;
  /** Lets it call `process.exit` and waits until it is gone. */
  exit(): Promise<void>;
  /** Everything it printed; complete once it is gone. */
  readonly output: { out: string; err: string };
};

const running = new Set<ChildProcess>();

export async function startProcess(): Promise<OtherProcess> {
  const child = spawn(
    process.execPath,
    ["--expose-gc", repoPath("tests/helpers/work-folder-child.ts")],
    { env: {}, stdio: ["ignore", "pipe", "pipe", "ipc"] },
  );
  running.add(child);
  const output = { out: "", err: "" };
  child.stdout?.setEncoding("utf8").on("data", (text: string) => (output.out += text));
  child.stderr?.setEncoding("utf8").on("data", (text: string) => (output.err += text));
  const gone = new Promise<void>((resolve) => {
    child.on("close", () => {
      running.delete(child);
      resolve();
    });
  });
  const nextReply = () =>
    new Promise<Reply>((resolve, reject) => {
      child.once("message", (reply) => {
        resolve(reply as Reply);
      });
      void gone.then(() => {
        reject(new Error(`the other process ended without an answer:\n${output.err}`));
      });
    });
  const ask = (request: Request) => {
    const reply = nextReply();
    child.send(request);
    return reply;
  };
  await nextReply();
  return {
    ask,
    openFolder: async (place) => {
      const reply = await ask({ do: "open", options: optionsOf(place) });
      if (!("ok" in reply) || !reply.ok || reply.path === undefined)
        throw new Error(`expected an open work folder, got ${JSON.stringify(reply)}`);
      return reply.path;
    },
    kill: () => {
      child.kill("SIGKILL");
      return gone;
    },
    exit: () => {
      child.send({ do: "exit" } satisfies Request);
      return gone;
    },
    output,
  };
}

/** What `openWorkFolder` gives in a new process that then ends: "ok" or the error. */
export async function openElsewhere(place: Place): Promise<string> {
  const other = await startProcess();
  const reply = await other.ask({ do: "open", options: optionsOf(place) });
  await other.kill();
  if ("threw" in reply) return `threw ${reply.threw}`;
  return reply.ok ? "ok" : reply.error;
}

/** After each test: ends the processes and deletes the temporary directories. */
export function installCleanup(): void {
  afterEach(async () => {
    await Promise.all(
      [...running].map(
        (child) =>
          new Promise((resolve) => {
            child.on("close", resolve);
            child.kill("SIGKILL");
          }),
      ),
    );
    removeTempDirs();
  });
}
