// Helpers for the tests of src/backup-command (T119; src/backup-command/SPEC.md § Backup command). Test code only;
// nothing here is the implementation. A "world" is one user's machine: temporary directories for the config, the
// secrets, the store, the backups and the repository. Every value is synthetic, and every key is made here.
//
// `command` runs one command. Whatever the test is about, it checks after every run what SPEC § Invariants says: the
// code is 0, 1 or 2; the number of lines fits the code; the directory of the store, and everything else of the world,
// is as it was, but for the one new file that the line names; and no line holds a marker, a key or a path.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/backup-command
import { type BackupCommandIo, runBackupCommand } from "../../src/backup-command/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import { configPathFromEnv, formatConfigIssues, loadConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { Store, StoreBackupError } from "../../src/store/index.js";
import { validConfig } from "./config.js";
import { tempDir as plainTempDir, writeWithMode } from "./files.js";
import { clone, type JsonObject } from "./json.js";
import {
  docA,
  ID,
  keyK,
  keySpellings,
  tempDir as markedTempDir,
  MARKERS,
  okOf,
  openOk,
  optionsFor,
  storePath as pathOfStore,
} from "./scenarios.js";
import { fillStore, ID_MARKERS, keyKB, namesIn, tree } from "./store-backup.js";

export const PREFIX = "finance backup: ";

/** The fixed messages of SPEC § Messages, without the prefix. */
export const NO_ARGUMENTS = "the command takes no arguments";
export const NO_SECTION = 'the config has no section "backup"';
export const IN_REPOSITORY = "backup.dir is inside this repository";
export const UNEXPECTED = "unexpected error";

export type Kind = StoreBackupError["kind"];

/** The table of SPEC § Messages for the errors of `writeStoreBackup`; with version 8 found and 7 supported. */
export const ERROR_TEXTS: Readonly<Record<Kind, string>> = {
  "same-key": "the store key and the backup key are the same",
  "directory-missing": "backup.dir is not an existing directory, and it is never created",
  "store-missing": "there is no store file",
  "store-unreadable": "the store file is locked, cannot be read or is not a database",
  "not-a-store": "the file is not a store of this app",
  "store-too-large": "the store is larger than the size limit",
  "wrong-key": "the store key does not open the store",
  damaged: "the store is damaged",
  "already-exists": "there is already a backup or a temporary file of this second",
  "write-failed": "the file could not be written to backup.dir",
  "schema-too-new": "the store has version 8, and this app knows up to version 7",
};
export const KINDS = Object.keys(ERROR_TEXTS) as readonly Kind[];

/** The error with this `kind`, with the versions of `ERROR_TEXTS`. */
export const errorOf = (kind: Kind): StoreBackupError =>
  kind === "schema-too-new" ? { kind, found: 8, supported: 7 } : { kind };

/** The whole line for an error, without the prefix. */
export const errorLine = (kind: Kind): string => `no backup written: ${kind}, ${ERROR_TEXTS[kind]}`;

/** `now` of the examples, and the name that it gives the backup. */
export const NOW = "2026-03-10T04:05:06.789Z";
export const NAME = "store-backup-20260310T040506Z.enc";

export const hexOf = (key: Uint8Array): string => Buffer.from(key).toString("hex");

/** A marker for arguments and for the text of exceptions. */
export const TEXT_MARKER = "textmarker-w5d";

// ---- A world ----

export type World = {
  /** Holds `secrets`, `store`, `backups` and `repo`; its name has the path marker. */
  readonly base: string;
  /** In a directory of its own without a marker, because the lines about the config may name it. */
  readonly configPath: string;
  readonly secretsDir: string;
  readonly repoDir: string;
  readonly storePath: string;
  readonly backupDir: string;
};

/** Makes the bytes of a store once for a test file; every world gets a copy. */
function storeTemplate(fill: (store: Store) => Promise<unknown>): () => Promise<Buffer> {
  let bytes: Buffer | undefined;
  return async () => {
    if (bytes === undefined) {
      const options = optionsFor(markedTempDir());
      const store = await openOk(options);
      await fill(store);
      store.close();
      bytes = readFileSync(options.path);
    }
    return bytes;
  };
}
const TEMPLATES = {
  /** Data in every repository, with a marker in every document and in the ids (`fillStore`). */
  filled: storeTemplate(fillStore),
  /** The store of SPEC § Synthetic examples: one scenario. */
  scenario: storeTemplate(async (store) => okOf(await store.scenarios.create(ID, docA()))),
};

export type Edit = (doc: JsonObject) => void;

export const withBackupDir =
  (dir: string): Edit =>
  (doc) => {
    doc.backup = { dir, key_ref: "secret:backup-key" };
  };

/** Writes the config: `fixtures/config/valid.json` with `backup`, changed by the edits. */
export function configure(w: World, ...edits: readonly Edit[]): void {
  const doc = validConfig();
  for (const edit of [withBackupDir(w.backupDir), ...edits]) edit(doc);
  writeWithMode(w.configPath, JSON.stringify(doc));
}

/** Adds a bank and an account whose ids are the markers of `fillStore`. */
export const withMarkedIds: Edit = (doc) => {
  const [banks, accounts] = [doc.banks as JsonObject[], doc.accounts as JsonObject[]];
  const [bank, account] = [clone(banks[0] ?? {}), clone(accounts[0] ?? {})];
  banks.push({ ...bank, id: ID_MARKERS.bank });
  accounts.push({
    ...account,
    id: ID_MARKERS.account,
    bank: ID_MARKERS.bank,
    nickname: "marked",
    actual: { account_id: `actual-${ID_MARKERS.account}`, start_date: "2026-03-01" },
  });
};

/** No account, and so no loan that names one. */
export const withoutAccounts: Edit = (doc) => {
  doc.accounts = [];
  doc.loans = [];
};

export const withoutBackup: Edit = (doc) => {
  delete doc.backup;
};

/** Two faults, so that the message has more than one line. */
export const invalidConfig: Edit = (doc) => {
  doc.version = 2;
  doc.banks = "not a list";
};

export const putSecret = (w: World, name: string, text: string): void => {
  writeWithMode(join(w.secretsDir, name), text);
};
export const dropSecret = (w: World, name: string): void => {
  rmSync(join(w.secretsDir, name));
};

/**
 * A world in which the command writes a backup. `filled` (the default) has markers in the store and in the config;
 * `scenario` is exactly the setup of SPEC § Synthetic examples.
 */
export async function world(kind: keyof typeof TEMPLATES = "filled"): Promise<World> {
  const base = markedTempDir();
  const w: World = {
    base,
    configPath: join(plainTempDir(), "instance.json"),
    secretsDir: join(base, "secrets"),
    repoDir: join(base, "repo"),
    storePath: pathOfStore(base),
    backupDir: join(base, "backups"),
  };
  for (const name of ["secrets", "repo", "store", "backups"])
    mkdirSync(join(base, name), { mode: 0o700 });
  writeWithMode(w.storePath, await TEMPLATES[kind]());
  putSecret(w, "store-path", w.storePath);
  putSecret(w, "store-key", hexOf(keyK()));
  putSecret(w, "backup-key", hexOf(keyKB()));
  configure(w, ...(kind === "filled" ? [withMarkedIds] : []));
  return w;
}

/** The lines of `formatConfigIssues` for the config that `env` names. */
export function configLines(env: BackupCommandIo["env"]): string[] {
  const path = configPathFromEnv(env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  if (loaded.ok) throw new Error("the config was expected to be refused");
  return formatConfigIssues(loaded.error).split("\n");
}

// ---- Running a command ----

export type Over = Partial<Pick<BackupCommandIo, "args" | "env" | "repoDir" | "now">> & {
  /** `out` and `err` throw on every call. */
  readonly deaf?: boolean;
  /** A connection of the test holds a lock on the store: its files are not opened, only their names compared. */
  readonly locked?: boolean;
  /** Keys in the secret files, besides those of `world`. */
  readonly keys?: readonly Uint8Array[];
};

export const envOf = (w: World): Record<string, string | undefined> => ({
  FINANCE_CONFIG: w.configPath,
  FINANCE_SECRETS_DIR: w.secretsDir,
});

export type Prepared = {
  readonly io: BackupCommandIo;
  /** The lines so far, as they came; a line counts also when the call throws. */
  readonly out: string[];
  readonly err: string[];
  /** How often `now` was called. */
  readonly nowCalls: () => number;
};

export function prepare(w: World, over: Over = {}): Prepared {
  const out: string[] = [];
  const err: string[] = [];
  let calls = 0;
  const writer =
    (lines: string[]) =>
    (line: string): void => {
      lines.push(line);
      if (over.deaf === true) throw new Error(TEXT_MARKER);
    };
  const io: BackupCommandIo = {
    args: over.args ?? [],
    env: over.env ?? envOf(w),
    repoDir: over.repoDir ?? w.repoDir,
    now: () => {
      calls += 1;
      return over.now === undefined ? new Date(NOW) : over.now();
    },
    out: writer(out),
    err: writer(err),
  };
  return { io, out, err, nowCalls: () => calls };
}

/** The lines of `err` without the prefix that each of them must have. */
export function withoutPrefix(lines: readonly string[]): string[] {
  for (const line of lines) {
    expect(line.startsWith(PREFIX), "every line on err has the prefix").toBe(true);
    expect(line, "one call of err for each line").not.toMatch(/[\r\n]/);
  }
  return lines.map((line) => line.slice(PREFIX.length));
}

/** Everything of the world. With a lock on the store, only the names in the directory of the store. */
function stateOf(w: World, locked: boolean): string[] {
  if (!locked) return tree(w.base);
  return readdirSync(w.base)
    .sort()
    .flatMap((name) =>
      name === "store"
        ? namesIn(join(w.base, name))
        : tree(join(w.base, name)).map((line) => `${name}/${line}`),
    );
}

/** No line holds a marker, a key or a part of one, or a path but that of the config file. */
export function expectNoSecretIn(
  lines: readonly string[],
  w: World,
  { env, repoDir, keys = [] }: Over = {},
): void {
  const texts = [
    ...Object.values(MARKERS),
    ...Object.values(ID_MARKERS),
    TEXT_MARKER,
    w.base,
    ...[keyK(), keyKB(), ...keys].flatMap((key) => [
      ...keySpellings(key),
      hexOf(key).slice(0, 16),
      hexOf(key).slice(-16),
    ]),
    ...[env?.FINANCE_SECRETS_DIR, repoDir].filter((p) => p !== undefined && p.length > 1),
  ];
  for (const line of lines) {
    const rest = line.replaceAll(w.configPath, "<config>").toLowerCase();
    for (const text of texts)
      expect(
        text !== undefined && rest.includes(text.toLowerCase()),
        "a marker, a key or a path is in a line",
      ).toBe(false);
  }
}

export type Ran = {
  readonly code: 0 | 1 | 2;
  readonly out: readonly string[];
  /** Without the prefix. */
  readonly err: readonly string[];
  readonly nowCalls: number;
};

const WRITTEN = /^backup written: (store-backup-\d{8}T\d{6}Z\.enc), ([1-9]\d*) bytes$/;

/** Runs one command and checks the rules at the top of this file. */
export async function command(w: World, over: Over = {}): Promise<Ran> {
  const locked = over.locked === true;
  const before = stateOf(w, locked);
  const prepared = prepare(w, over);
  const code = await runBackupCommand(prepared.io);
  const { out } = prepared;
  const err = withoutPrefix(prepared.err);
  const after = stateOf(w, locked);

  expect([0, 1, 2]).toContain(code);
  expectNoSecretIn([...out, ...err], w, over);
  if (code === 0) {
    expect(err).toEqual([]);
    expect(out).toHaveLength(1);
    const [, name = "", bytes = ""] = WRITTEN.exec(out[0] ?? "") ?? [];
    expect(name, "the line has the form of the SPEC").not.toBe("");
    expect(String(statSync(join(w.backupDir, name)).size)).toBe(bytes);
    // The only new line of the tree is that of the file, and every line from before is still there.
    const added = after.filter((line) => !before.includes(line));
    expect(added.map((line) => line.split(" ")[0]?.split("/").at(-1))).toEqual([name]);
    expect(after.filter((line) => before.includes(line))).toEqual(before);
  } else {
    expect(out).toEqual([]);
    expect(err.length).toBeGreaterThan(0);
    if (code === 2) expect(err).toHaveLength(1);
    expect(after, "nothing has changed").toEqual(before);
  }
  return { code, out, err, nowCalls: prepared.nowCalls() };
}

/** The command is refused, or ended by an exception, with exactly these lines. */
export async function expectRefused(
  w: World,
  lines: readonly string[],
  over: Over = {},
): Promise<void> {
  const { code, err } = await command(w, over);
  expect(err).toEqual(lines);
  expect(code).toBe(1);
}

/** The command gives 2 with the line for `kind`. */
export async function expectNoBackup(w: World, kind: Kind, over: Over = {}): Promise<void> {
  const { code, err } = await command(w, over);
  expect(err).toEqual([errorLine(kind)]);
  expect(code).toBe(2);
}
