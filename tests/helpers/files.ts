// File-system helpers for the T032 tests (secret references, access link file, planner page startup).
// Test code only. The app runs on Linux, so modes, named pipes and /proc are used as they are there.
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const created: string[] = [];

/** A new empty directory with mode 0700 and no symbolic link in its path; `removeTempDirs` deletes it. */
export function tempDir(marker = ""): string {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), `finance-t032-${marker}`));
  created.push(dir);
  return dir;
}

function makeAccessible(dir: string): void {
  chmodSync(dir, 0o700);
  for (const entry of readdirSync(dir, { withFileTypes: true }))
    if (entry.isDirectory()) makeAccessible(join(dir, entry.name));
}

/** Deletes every directory that `tempDir` made, also when a test took away its permissions. */
export function removeTempDirs(): void {
  for (const dir of created.splice(0)) {
    if (existsSync(dir)) makeAccessible(dir);
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Writes a file and sets exactly this mode, whatever the umask is. */
export function writeWithMode(
  path: string,
  content: string | Uint8Array,
  mode: number = 0o600,
): string {
  writeFileSync(path, content);
  chmodSync(path, mode);
  return path;
}

/** Permission bits of the entry itself (a symbolic link is not followed). */
export const modeOf = (path: string): number => lstatSync(path).mode & 0o7777;

/** How long the rescuer below waits before it opens the pipe. */
const RESCUE_SECONDS = 3;

/**
 * Makes a named pipe at `path` and runs `call`, which must not wait for a writer. Opening a pipe for
 * reading blocks until someone writes to it. A call that does block is freed by a writer after a few
 * seconds, so that the test fails here instead of hanging.
 */
export function withNamedPipe<T>(path: string, call: () => T): T {
  execFileSync("mkfifo", ["-m", "600", path]);
  const rescuer = spawn(
    "sh",
    ["-c", `sleep ${String(RESCUE_SECONDS)}; echo rescued > "$1"`, "sh", path],
    { stdio: "ignore", detached: true },
  );
  rescuer.unref();
  try {
    const started = performance.now();
    const result = call();
    if (performance.now() - started > (RESCUE_SECONDS - 1) * 1_000)
      throw new Error("the call blocked on a named pipe");
    return result;
  } finally {
    // The whole process group: the shell and its sleep.
    if (rescuer.pid !== undefined) process.kill(-rescuer.pid, "SIGKILL");
  }
}

/** How long the rescuer of `withUnwrittenPipe` waits, and the longest its call may take. */
const PIPE_RESCUE_SECONDS = 5;
const PIPE_LIMIT_MS = 4_000;
/** Time limit of a test that uses `withUnwrittenPipe`: longer than the rescue, so the call ends first. */
export const PIPE_TEST_MS = 20_000;

/**
 * As `withNamedPipe`, for a call that returns a promise, and without a writer: nothing here writes to the
 * pipe. If the call still waits after a few seconds, another process opens the pipe for reading and
 * writing, which never waits, and closes it. That ends the wait for a writer, also one that holds up this
 * whole process, and the test then fails here instead of hanging.
 */
export async function withUnwrittenPipe<T>(path: string, call: () => Promise<T>): Promise<T> {
  execFileSync("mkfifo", ["-m", "600", path]);
  const rescuer = spawn(
    "sh",
    ["-c", `sleep ${String(PIPE_RESCUE_SECONDS)}; [ -p "$1" ] && : <> "$1"`, "sh", path],
    { stdio: "ignore", detached: true },
  );
  rescuer.unref();
  try {
    const started = performance.now();
    const result = await call();
    if (performance.now() - started > PIPE_LIMIT_MS)
      throw new Error("the call waited for a writer of the named pipe");
    return result;
  } finally {
    try {
      // The whole process group: the shell and its sleep.
      if (rescuer.pid !== undefined) process.kill(-rescuer.pid, "SIGKILL");
    } catch {
      // the rescuer has already ended
    }
  }
}

/** Paths below `dir` (or `dir` itself) that this process has open now. */
export function openFilesUnder(dir: string): string[] {
  return readdirSync("/proc/self/fd")
    .map((fd) => {
      try {
        return readlinkSync(join("/proc/self/fd", fd));
      } catch {
        return ""; // closed since the listing, such as the listing's own
      }
    })
    .filter((path) => path === dir || path.startsWith(`${dir}/`));
}
