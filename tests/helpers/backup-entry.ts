// Helpers for the tests of the backup command's entry file (T120; src/backup-command/SPEC.md § Entry file, § Acceptance
// criteria › Entry file, § Synthetic examples). Test code only; nothing here is the implementation. All values are
// synthetic. The command contacts nothing, so the tests start the repository's own main.ts, also with a store.
import {
  cpSync,
  existsSync,
  realpathSync,
  rmdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/secret-refs
import { formatSecretError } from "../../src/secret-refs/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import { restoreStoreBackup } from "../../src/store/index.js";
import {
  configure,
  dropSecret,
  envOf,
  errorLine,
  hexOf,
  NO_ARGUMENTS,
  NO_SECTION,
  PREFIX,
  putSecret,
  withoutBackup,
  type World,
} from "./backup-command.js";
import { modeOf, tempDir } from "./files.js";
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
import { FLAG, installEntryCleanup } from "./push-entry.js";
import {
  installGuards,
  keyK,
  okOf,
  openOk,
  optionsFor,
  tempDir as markedTempDir,
  withRaw,
} from "./scenarios.js";
import { keyKB, namesIn, OVERHEAD, readEverything } from "./store-backup.js";

/** The entry file, relative to the repository or to a copy of it. */
export const MAIN = "src/backup-command/main.ts";
export const NEEDS_FLAG = `start Node.js with ${FLAG}`;
export const UNSET = "unset NODE_DEBUG";

/** After each test: first ends every process that is left, then closes the stores and deletes the directories. */
export function installBackupEntryCleanup(): void {
  installGuards();
  installEntryCleanup(); // Vitest runs the hooks after a test in reverse order.
}

// ---- The outcome ----

type Expected = {
  readonly out: readonly string[];
  /** Without the prefix. */
  readonly err: readonly string[];
  readonly exit: number;
};
/** The whole outcome of a command that ended by itself. */
export const outcomeOf = ({ out, err, exit }: Expected): Outcome => ({
  code: exit,
  signal: null,
  out: outText(...out),
  err: outText(...err.map((line) => PREFIX + line)),
});
/** Refused with exit code 1, nothing on stdout and only this line on stderr, given without the prefix. */
export const refusedWith = (line: string): Outcome => outcomeOf({ out: [], err: [line], exit: 1 });

// ---- The command ----

/** Starts the entry file; the repository's own unless `main` is given. */
export const startBackup = (w: World, o: StartOptions = {}): EntryCommand =>
  startImport({ env: envOf(w) }, { ...o, main: o.main ?? mainFile(MAIN) });

/** An outcome, with the time of the clock just before the start of the process and just after its end. */
export type Timed = { readonly outcome: Outcome; readonly from: number; readonly to: number };

/** Starts the entry file and waits for its end. */
export async function runBackupEntry(w: World, o: StartOptions = {}): Promise<Timed> {
  const from = Date.now();
  const outcome = await startBackup(w, o).outcome;
  return { outcome, from, to: Date.now() };
}

// ---- The line of E1 and its file ----

const BACKUP_NAME = /^store-backup-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z\.enc$/;

/** The size in bytes that a backup of the store has: N + 44. */
export const backupSize = (w: World): number => statSync(w.storePath).size + OVERHEAD;

/** The name is that of a backup whose time in UTC is in the seconds from `from` to `to`. */
export function expectNameBetween(name: string, from: number, to: number): void {
  const [, year, month, day, hour, minute, second] = BACKUP_NAME.exec(name) ?? [];
  expect(year, `${name} is the name of a backup`).toBeDefined();
  const time = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );
  expect(time).toBeGreaterThanOrEqual(Math.floor(from / 1_000) * 1_000);
  expect(time).toBeLessThanOrEqual(to);
}

/**
 * The command gave 0, exactly the line of E1 and nothing on stderr, and beside the files `before` the backup directory
 * holds only the file that the line names, with the size of the line and mode 0600. Returns its name.
 */
export function expectBackup(
  w: World,
  { outcome, from, to }: Timed,
  before: readonly string[] = [],
): string {
  const added = namesIn(w.backupDir).filter((name) => !before.includes(name));
  const [name = "(no new file)"] = added;
  const line = `backup written: ${name}, ${String(backupSize(w))} bytes`;
  expect(outcome).toEqual(outcomeOf({ out: [line], err: [], exit: 0 }));
  expect(added).toEqual([name]);
  expectNameBetween(name, from, to);
  const path = join(w.backupDir, name);
  expect(statSync(path).size).toBe(backupSize(w));
  expect(modeOf(path)).toBe(0o600);
  return name;
}

/** `restoreStoreBackup` accepts this backup; returns the path of the store that it makes. */
export async function restoredFrom(w: World, name: string): Promise<string> {
  const storePath = join(markedTempDir(), "restored.db");
  okOf(
    await restoreStoreBackup({
      backupPath: join(w.backupDir, name),
      storePath,
      backupKey: keyKB(),
      storeKey: keyK(),
      maxStoreBytes: 134_217_728,
    }),
  );
  return storePath;
}

/** What every repository of the store at `path` reads. */
export async function contentsOf(path: string) {
  const store = await openOk(optionsFor("/unused", { path }));
  const contents = await readEverything(store);
  store.close();
  return contents;
}

// ---- The examples of the SPEC ----

export type Example = {
  readonly name: string;
  readonly args?: readonly string[];
  /** Changes the setup of E1 to that of the example. */
  readonly change?: (w: World) => void;
  readonly expected: Outcome;
};
const noBackup = (line: string): Outcome => outcomeOf({ out: [], err: [line], exit: 2 });

/** The examples that end without a backup, as the table of the SPEC has them; E5 needs a path in the repository. */
export const EXAMPLES = {
  E3: { name: "E3 an argument", args: ["--now"], expected: refusedWith(NO_ARGUMENTS) },
  E4: {
    name: "E4 no section",
    change: (w) => {
      configure(w, withoutBackup);
    },
    expected: refusedWith(NO_SECTION),
  },
  E6: {
    name: "E6 no backup key",
    change: (w) => {
      dropSecret(w, "backup-key");
    },
    expected: refusedWith(formatSecretError({ kind: "missing", name: "backup-key" })),
  },
  E7: {
    name: "E7 one key for both",
    change: (w) => {
      putSecret(w, "backup-key", hexOf(keyK()));
    },
    expected: noBackup(errorLine("same-key")),
  },
  E8: {
    name: "E8 disk not mounted",
    change: (w) => {
      rmdirSync(w.backupDir);
    },
    expected: noBackup(errorLine("directory-missing")),
  },
  E9: {
    name: "E9 no store",
    change: (w) => {
      rmSync(w.storePath);
    },
    expected: noBackup(errorLine("store-missing")),
  },
  E10: {
    name: "E10 newer store",
    change: (w) => {
      withRaw(w.storePath, (db) => {
        db.exec("PRAGMA user_version = 6");
      });
    },
    expected: noBackup(errorLine("schema-too-new")),
  },
} as const satisfies Readonly<Record<string, Example>>;

export type EntryExample = Expected & {
  readonly name: string;
  readonly flag: boolean;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
};
/** E11 to E15. */
export const ENTRY_EXAMPLES = (
  readJson("fixtures/backup-command/entry-examples.json") as unknown as {
    readonly examples: readonly EntryExample[];
  }
).examples;

// ---- The program files ----

export type CopyOptions = {
  /** False leaves out the link to the installed packages. */
  readonly packages?: boolean;
  /** Replaces the text of the module's index file. */
  readonly index?: string;
};

/** The program files, without tests, in a new directory. */
export function copyBackup(o: CopyOptions = {}): Copy {
  mainFile(MAIN);
  const root = tempDir("t120-program-");
  cpSync(repoPath("src"), join(root, "src"), {
    recursive: true,
    filter: (path) => !path.endsWith(".test.ts") && !path.includes("/.claude"),
  });
  cpSync(repoPath("package.json"), join(root, "package.json"));
  if (o.packages !== false)
    symlinkSync(realpathSync(repoPath("node_modules")), join(root, "node_modules"));
  if (o.index !== undefined) writeFileSync(join(root, "src/backup-command/index.ts"), o.index);
  return { root, main: join(root, MAIN) };
}

/**
 * The text of an index file with a stand-in for `runBackupCommand`. `body` is its JavaScript: it can use `io`,
 * `existsSync`, `pause(ms)`, and `say(value)`, which writes the value as one line of JSON on `io.out`.
 */
const standIn = (body: string): string => `
import { existsSync } from "node:fs";
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
export async function runBackupCommand(io) {
  const say = (value) => { io.out(JSON.stringify(value)); };
  ${body}
}
`;

/** Starts a copy with this stand-in. */
export function startStandIn(
  body: string,
  o: Omit<StartOptions, "main"> = {},
): { readonly copy: Copy; readonly command: EntryCommand } {
  const copy = copyBackup({ index: standIn(body) });
  return { copy, command: startImport({ env: {} }, { ...o, main: copy.main }) };
}

// ---- A large store (BE7) ----

/** Makes the store file at least this many bytes larger, with pages that hold nothing. */
export function addFreePages(w: World, bytes: number): void {
  withRaw(w.storePath, (db) => {
    db.exec("CREATE TABLE padding (x BLOB)");
    db.prepare("INSERT INTO padding (x) VALUES (zeroblob(?))").run(bytes);
    db.exec("DROP TABLE padding");
  });
  expect(statSync(w.storePath).size).toBeGreaterThanOrEqual(bytes);
  expect(existsSync(`${w.storePath}-journal`)).toBe(false);
}
