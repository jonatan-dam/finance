// Helpers for the tests of the restore command (T121; src/backup-command/SPEC.md § Restore command). Test code only;
// nothing here is the implementation. The "world" is that of backup-command.ts. Every value is synthetic.
//
// `restore` runs one command. Whatever the test is about, it checks after every run what SPEC § Invariants says of the
// restore: the code is 0, 1 or 2; the lines fit the code; nothing in the world has changed, the backups included, but
// for the one new store of a command with code 0; and no line holds a marker, a key, a path or the name of a backup.
import { mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/backup-command
import { type RestoreCommandIo, runRestoreCommand } from "../../src/backup-command/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { StoreRestoreError } from "../../src/store/index.js";
import {
  command,
  envOf,
  expectNoSecretIn,
  NAME,
  TEXT_MARKER,
  world,
  type World,
} from "./backup-command.js";
import { openOk, optionsFor } from "./scenarios.js";
import { readEverything, tree } from "./store-backup.js";

const PREFIX = "finance restore: ";

/** The message for the argument (SPEC § Messages of a restore), without the prefix. */
export const GIVE_A_NAME =
  "give the name of one backup in backup.dir, without a path: store-backup-<YYYYMMDD>T<HHMMSS>Z.enc";

export type RestoreKind = StoreRestoreError["kind"];

/** The table of SPEC § Messages of a restore; versions 2 and 1 for the format, 6 and 5 for the schema. */
export const RESTORE_TEXTS: Readonly<Record<RestoreKind, string>> = {
  "same-key": "the store key and the backup key are the same",
  "directory-missing": "the directory of the store does not exist, and it is never created",
  "already-exists":
    "something has the name of the store already; move it away first, together with its files that end in -journal, -wal or -shm",
  "journal-exists":
    "a file of an older store that ends in -journal, -wal or -shm is still there; move it away first",
  "backup-missing": "there is no backup with this name in backup.dir",
  "backup-unreadable": "the backup cannot be read or is not a regular file",
  "backup-too-large": "the backup is larger than the size limit",
  "not-a-backup": "the file is not a backup of this app",
  "backup-not-opened":
    "the backup was written with another backup key, or it was changed or cut off",
  "not-a-store": "the backup does not hold a store of this app",
  "wrong-store-key": "the store key does not open the store in the backup",
  damaged: "the store in the backup is damaged",
  "write-failed":
    "the store could not be written; its directory must be writable, on a file system with hard links",
  "format-too-new": "the backup has format version 2, and this app knows up to version 1",
  "schema-too-new": "the store in the backup has version 8, and this app knows up to version 7",
};
export const RESTORE_KINDS = Object.keys(RESTORE_TEXTS) as readonly RestoreKind[];

/** The error with this `kind`, with the versions of `RESTORE_TEXTS`. */
export function restoreErrorOf(kind: RestoreKind): StoreRestoreError {
  if (kind === "format-too-new") return { kind, found: 2, supported: 1 };
  if (kind === "schema-too-new") return { kind, found: 8, supported: 7 };
  return { kind };
}

/** The whole line for an error, without the prefix. */
export const restoreLine = (kind: RestoreKind): string =>
  `no store restored: ${kind}, ${RESTORE_TEXTS[kind]}`;

/** The 14 lines of SPEC § Output of a restore, for a store of `bytes` bytes. */
export const restoredLines = (bytes: number): string[] => [
  `store restored: ${String(bytes)} bytes`,
  "This store does not know what happened after the backup was written:",
  "- Consents: a consent that was given or renewed since then is unknown, and the app cannot end its session. The older one here may have ended.",
  "- Imports: the next import asks for the days since then, and a bank may not give days that far back. Fetches since then do not count for the daily limit.",
  "- Pushes: an entry that was pushed since then and deleted in Actual can come back. An entry of a pending item that is unknown here stays in Actual.",
  "- Alerts: an alert that was sent since then can be sent again.",
  "- Scenarios: changes since then are gone.",
  "- Loan balances: entries since then are gone, corrections and withdrawals included, so an older balance can count again. Enter them again.",
  "- Investments: entries since then are gone, corrections and withdrawals included, so an older entry can count again. Enter them again.",
  "Next steps, in this order, before a scheduler runs any command again:",
  "1. pnpm finance:consent status --check, and give a consent again where it is not active",
  "2. pnpm finance:import",
  "3. pnpm finance:check",
  "4. pnpm finance:push, only when the steps before it show no problem",
];

// ---- A world with a backup ----

/** Gives the store another name in another directory, and returns its new path. */
export function moveAway(w: World): string {
  const dir = join(w.base, "away");
  mkdirSync(dir, { mode: 0o700 });
  const path = join(dir, "moved.db");
  renameSync(w.storePath, path);
  return path;
}

export type BackedUp = World & {
  /** The original store, moved away. */
  readonly original: string;
};

/** A world in which `runBackupCommand` has written the backup `NAME` and the store was then moved away. */
export async function backedUp(kind?: Parameters<typeof world>[0]): Promise<BackedUp> {
  const w = await world(kind);
  expect((await command(w)).code).toBe(0);
  return { ...w, original: moveAway(w) };
}

/** What every repository of the store at `path` reads, for the ids of `fillStore`. */
export async function contentsOf(path: string) {
  const store = await openOk(optionsFor("/unused", { path }));
  const contents = await readEverything(store);
  store.close();
  return contents;
}

// ---- Running a restore ----

export type RestoreOver = Partial<Pick<RestoreCommandIo, "args" | "env" | "repoDir">> & {
  /** `out` and `err` throw on every call. */
  readonly deaf?: boolean;
  /** Keys in the secret files, besides those of `world`. */
  readonly keys?: readonly Uint8Array[];
};

export type PreparedRestore = {
  readonly io: RestoreCommandIo;
  /** The lines so far, as they came; a line counts also when the call throws. */
  readonly out: string[];
  readonly err: string[];
};

/** The argument is `NAME`, unless the test gives other ones. */
export function prepareRestore(w: World, over: RestoreOver = {}): PreparedRestore {
  const out: string[] = [];
  const err: string[] = [];
  const writer =
    (lines: string[]) =>
    (line: string): void => {
      lines.push(line);
      if (over.deaf === true) throw new Error(TEXT_MARKER);
    };
  const io: RestoreCommandIo = {
    args: over.args ?? [NAME],
    env: over.env ?? envOf(w),
    repoDir: over.repoDir ?? w.repoDir,
    out: writer(out),
    err: writer(err),
  };
  return { io, out, err };
}

/** The lines of `err` without the prefix that each of them must have. */
export function withoutRestorePrefix(lines: readonly string[]): string[] {
  for (const line of lines) {
    expect(line.startsWith(PREFIX), "every line on err has the prefix").toBe(true);
    expect(line, "one call of err for each line").not.toMatch(/[\r\n]/);
  }
  return lines.map((line) => line.slice(PREFIX.length));
}

/** No line holds a marker, a key or a part of one, a path but that of the config file, or the name of a backup. */
export function expectNothingPrivate(
  lines: readonly string[],
  w: World,
  over: RestoreOver = {},
): void {
  expectNoSecretIn(lines, w, over);
  for (const line of lines)
    expect(/store-backup-\d/i.test(line), "the name of a backup is in a line").toBe(false);
}

export type Restored = {
  readonly code: 0 | 1 | 2;
  readonly out: readonly string[];
  /** Without the prefix. */
  readonly err: readonly string[];
};

/** Runs one command and checks the rules at the top of this file. */
export async function restore(w: World, over: RestoreOver = {}): Promise<Restored> {
  const before = tree(w.base);
  const prepared = prepareRestore(w, over);
  const code = await runRestoreCommand(prepared.io);
  const { out } = prepared;
  const err = withoutRestorePrefix(prepared.err);
  const after = tree(w.base);

  expect([0, 1, 2]).toContain(code);
  expectNothingPrivate([...out, ...err], w, over);
  if (code === 0) {
    expect(err).toEqual([]);
    expect(out).toEqual(restoredLines(statSync(w.storePath).size));
    // The only new line of the tree is that of the store, and every line from before is still there.
    const added = after.filter((line) => !before.includes(line));
    expect(added.map((line) => line.split(" ").slice(0, 2))).toEqual([["store/app.db", "file"]]);
    expect(after.filter((line) => before.includes(line))).toEqual(before);
  } else {
    expect(out).toEqual([]);
    expect(err.length).toBeGreaterThan(0);
    if (code === 2) expect(err).toHaveLength(1);
    expect(after, "nothing has changed").toEqual(before);
  }
  return { code, out, err };
}

/** The command is refused, or ended by an exception, with exactly these lines. */
export async function expectRestoreRefused(
  w: World,
  lines: readonly string[],
  over: RestoreOver = {},
): Promise<void> {
  const { code, err } = await restore(w, over);
  expect(err).toEqual(lines);
  expect(code).toBe(1);
}

/** The command gives 2 with the line for `kind`. */
export async function expectNotRestored(
  w: World,
  kind: RestoreKind,
  over: RestoreOver = {},
): Promise<void> {
  const { code, err } = await restore(w, over);
  expect(err).toEqual([restoreLine(kind)]);
  expect(code).toBe(2);
}
