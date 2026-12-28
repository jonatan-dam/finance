// Helpers for the tests of the restore's entry file (T122; src/backup-command/SPEC.md § Entry file of the restore,
// § Acceptance criteria › Entry file of the restore, § Synthetic examples). Test code only; nothing here is the
// implementation. All values are synthetic. The command contacts nothing, so the tests start the repository's own
// restore-main.ts, also with a store.
import { statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/secret-refs
import { formatSecretError } from "../../src/secret-refs/index.js";
import {
  configure,
  dropSecret,
  envOf,
  NAME,
  NO_SECTION,
  putSecret,
  withoutBackup,
  type World,
} from "./backup-command.js";
import { copyBackup, type CopyOptions } from "./backup-entry.js";
import { writeWithMode } from "./files.js";
import {
  type Copy,
  type EntryCommand,
  mainFile,
  type Outcome,
  outText,
  startImport,
  type StartOptions,
} from "./import-entry.js";
import { readJson } from "./json.js";
import {
  type BackedUp,
  contentsOf,
  GIVE_A_NAME,
  restoredLines,
  type RestoreKind,
  restoreLine,
} from "./restore-command.js";
import { tree } from "./store-backup.js";

/** The entry file, relative to the repository or to a copy of it. */
export const RESTORE_MAIN = "src/backup-command/restore-main.ts";
const PREFIX = "finance restore: ";

// ---- The outcome ----

type Expected = {
  readonly out: readonly string[];
  /** Without the prefix. */
  readonly err: readonly string[];
  readonly exit: number;
};
/** The whole outcome of a restore that ended by itself. */
export const outcomeOf = ({ out, err, exit }: Expected): Outcome => ({
  code: exit,
  signal: null,
  out: outText(...out),
  err: outText(...err.map((line) => PREFIX + line)),
});
/** Refused with exit code 1, nothing on stdout and only this line on stderr, given without the prefix. */
export const refusedWith = (line: string): Outcome => outcomeOf({ out: [], err: [line], exit: 1 });
/** Exit code 2, nothing on stdout and only the line of this error on stderr. */
export const notRestored = (kind: RestoreKind): Outcome =>
  outcomeOf({ out: [], err: [restoreLine(kind)], exit: 2 });

// ---- The command ----

/** Starts the entry file with the argument `NAME`; the repository's own file unless `main` is given. */
export const startRestore = (w: World, o: StartOptions = {}): EntryCommand =>
  startImport({ env: envOf(w) }, { args: [NAME], ...o, main: o.main ?? mainFile(RESTORE_MAIN) });

/** Starts the entry file and waits for its end. */
export const runRestoreEntry = (w: World, o: StartOptions = {}): Promise<Outcome> =>
  startRestore(w, o).outcome;

/** Runs the command, and checks its whole outcome and that it has changed nothing in the world. */
export async function expectNothingNew(
  w: World,
  expected: Outcome,
  o: StartOptions = {},
): Promise<void> {
  const before = tree(w.base);
  expect(await runRestoreEntry(w, o)).toEqual(expected);
  expect(tree(w.base), "nothing has changed").toEqual(before);
}

/** Since `before`, the store has come, with mode 0600, and nothing else is new, changed or gone. */
export function expectOnlyStoreIsNew(w: World, before: readonly string[]): void {
  const after = tree(w.base);
  const added = after.filter((line) => !before.includes(line));
  expect(added.map((line) => line.split(" ").slice(0, 3))).toEqual([
    ["store/app.db", "file", "600"],
  ]);
  expect(after.filter((line) => before.includes(line))).toEqual(before);
}

/**
 * Runs the command, and checks that it gives 0, exactly the 12 lines with the size of the new file, and nothing on stderr;
 * that the store is the only new thing in the world; and that every repository of it reads the same as the original.
 */
export async function expectRestored(w: BackedUp, o: StartOptions = {}): Promise<void> {
  const before = tree(w.base);
  const outcome = await runRestoreEntry(w, o);
  const lines = restoredLines(statSync(w.original).size);
  expect(outcome).toEqual(outcomeOf({ out: lines, err: [], exit: 0 }));
  expectOnlyStoreIsNew(w, before);
  expect(statSync(w.storePath).size).toBe(statSync(w.original).size);
  expect(await contentsOf(w.storePath)).toEqual(await contentsOf(w.original));
}

// ---- The examples of the SPEC ----

export type Example = {
  readonly name: string;
  /** `[NAME]` when it is left out. */
  readonly args?: (w: World) => readonly string[];
  /** Changes the setup of E16 to that of the example. */
  readonly change?: (w: World) => void;
  readonly expected: Outcome;
};

/** The examples that end without a store, as the table of the SPEC has them; E17 needs a restore before it. */
export const EXAMPLES = {
  E18: { name: "E18 no name", args: () => [], expected: refusedWith(GIVE_A_NAME) },
  E19: {
    name: "E19 a path",
    args: (w) => [join(w.backupDir, NAME)],
    expected: refusedWith(GIVE_A_NAME),
  },
  E20: {
    name: "E20 no section",
    change: (w) => {
      configure(w, withoutBackup);
    },
    expected: refusedWith(NO_SECTION),
  },
  E21: {
    name: "E21 no backup key",
    change: (w) => {
      dropSecret(w, "backup-key");
    },
    expected: refusedWith(formatSecretError({ kind: "missing", name: "backup-key" })),
  },
  E22: {
    name: "E22 no such backup",
    args: () => ["store-backup-20260311T040506Z.enc"],
    expected: notRestored("backup-missing"),
  },
  E23: {
    name: "E23 another backup key",
    change: (w) => {
      putSecret(w, "backup-key", "0b".repeat(32));
    },
    expected: notRestored("backup-not-opened"),
  },
  E24: {
    name: "E24 another store key",
    change: (w) => {
      putSecret(w, "store-key", "0b".repeat(32));
    },
    expected: notRestored("wrong-store-key"),
  },
  E25: {
    name: "E25 an old journal",
    change: (w) => {
      writeWithMode(`${w.storePath}-journal`, "");
    },
    expected: notRestored("journal-exists"),
  },
} as const satisfies Readonly<Record<string, Example>>;

export type EntryExample = Expected & {
  readonly name: string;
  readonly flag: boolean;
  readonly args: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
};
/** E26 to E30. */
export const ENTRY_EXAMPLES = (
  readJson("fixtures/backup-command/restore-entry-examples.json") as unknown as {
    readonly examples: readonly EntryExample[];
  }
).examples;

// ---- The program files ----

/** The program files, without tests, in a new directory; `main` is the entry file of the restore. */
export function copyRestore(o: CopyOptions = {}): Copy {
  mainFile(RESTORE_MAIN);
  const { root } = copyBackup(o);
  return { root, main: join(root, RESTORE_MAIN) };
}

/**
 * The text of an index file with a stand-in for `runRestoreCommand`. `body` is its JavaScript: it can use `io`,
 * `existsSync`, `pause(ms)`, and `say(value)`, which writes the value as one line of JSON on `io.out`. There is a
 * `runBackupCommand` too, which writes a line, so every test that compares stdout sees a call of it.
 */
const standIn = (body: string): string => `
import { existsSync } from "node:fs";
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
export async function runBackupCommand() {
  process.stdout.write('"runBackupCommand was called"\\n');
  return 0;
}
export async function runRestoreCommand(io) {
  const say = (value) => { io.out(JSON.stringify(value)); };
  ${body}
}
`;

/** Starts a copy with this stand-in, without an argument unless given. */
export function startRestoreStandIn(
  body: string,
  o: Omit<StartOptions, "main"> = {},
): { readonly copy: Copy; readonly command: EntryCommand } {
  const copy = copyRestore();
  writeFileSync(join(copy.root, "src/backup-command/index.ts"), standIn(body));
  return { copy, command: startImport({ env: {} }, { ...o, main: copy.main }) };
}
