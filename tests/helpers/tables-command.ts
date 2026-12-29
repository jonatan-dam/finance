// Helpers for the tests of src/tables-command (T159; src/tables-command/SPEC.md § Tables command). Test code only;
// nothing here is the implementation. A "world" is one user's machine: temporary directories for the config, the facts
// file, the tables and the repository, and a synthetic zip whose size and checksums are in the facts. Every value is
// invented, and the network is a list of scripted answers.
//
// `command` runs one command. Whatever the test is about, it checks after every run what SPEC § Invariants says: the code
// is 0, 1 or 2; the number of lines fits the code; with 0 the file is there and valid, and nothing else has changed; with 1
// or 2 nothing has changed; every request goes to the pinned host; and no line holds a marker, a checksum or a path.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import { loadFacts, pinnedTables } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import { loadWithholdingTables } from "../../src/store/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/tables-command
import { runTablesCommand, type TablesCommandIo } from "../../src/tables-command/index.js";
import { type Edit, withMarkedIds } from "./backup-command.js";
import { validConfig } from "./config.js";
import { docOf } from "./facts.js";
import { removeTempDirs, tempDir, writeWithMode } from "./files.js";
import { type JsonObject, repoPath } from "./json.js";
import { pinFacts, type Pins } from "./pinned-tables.js";
import { ID_MARKERS, tree } from "./store-backup.js";
import {
  ENTRY_NAME,
  type FetchCall,
  installGuards,
  MARKERS as ANSWER_MARKERS,
  ok200,
  scriptedFetch,
  sha256,
  tableText,
  zipOf,
} from "./tables.js";

export type { Edit } from "./backup-command.js";
export { configLines, invalidConfig } from "./backup-command.js";

export const PREFIX = "finance tables: ";
export const YEAR = 2030;

/** The fixed messages of SPEC § Messages, without the prefix. */
export const NO_ARGUMENTS = "the command takes no arguments";
export const NO_DIRECTORY = "the config has no store.tables_dir";
export const IN_REPOSITORY = "store.tables_dir is inside this repository";
export const NO_FACTS = "facts: cannot be read";
export const UNEXPECTED = "unexpected error";
export const noPins = (id: string, year = YEAR): string =>
  `no pinned values for ${String(year)}: the fact ${id} is missing, unknown or malformed`;
/** The line for an error of `fetchWithholdingTables`; `rest` is the kind and the text. */
export const noTables = (rest: string, year = YEAR): string =>
  `no withholding tables for ${String(year)}: ${rest}`;

/** The lines of SPEC § Output. */
export const downloaded = (bytes: number, year = YEAR): string =>
  `withholding tables for ${String(year)}: downloaded, ${String(bytes)} bytes`;
export const alreadyPresent = (bytes: number, year = YEAR): string =>
  `withholding tables for ${String(year)}: already present and valid, ${String(bytes)} bytes`;

/** A marker for arguments and for the text of exceptions, one for the paths, and one for the pinned address. */
export const TEXT_MARKER = "textmarker-w5d";
const PATH_MARKER = "pathmarker-n6r";
export const ADDRESS_MARKER = "addressmarker-c2y";

const MARKER_TEXTS: readonly string[] = [
  TEXT_MARKER,
  PATH_MARKER,
  ADDRESS_MARKER,
  ...Object.values(ANSWER_MARKERS),
  ...Object.values(ID_MARKERS),
];

/** Registers hooks for the whole test file: no `console`, no global `fetch`, and no temporary directory is left. */
export function installCommandGuards(): void {
  installGuards();
  afterEach(removeTempDirs);
}

/** Loads the internal file output.ts. There is no stub of it, so it is found when the tests run. */
export async function outputModule<T>(): Promise<T> {
  const path = repoPath("src/tables-command/output.ts");
  if (!existsSync(path)) throw new Error("not implemented: src/tables-command/output.ts");
  return (await import(/* @vite-ignore */ pathToFileURL(path).href)) as T;
}

// ---- A world ----

export type World = {
  /** Holds `repo`, `tables` and `facts.json`; its name has the path marker. */
  readonly base: string;
  /** In a directory of its own without a marker, because the lines about the config may name it. */
  readonly configPath: string;
  readonly factsPath: string;
  readonly repoDir: string;
  /** Exists and is empty. */
  readonly tablesDir: string;
  /** The bytes that the facts describe, and the text of its one entry. */
  readonly zip: Buffer;
  readonly text: string;
  /** The six facts of the year `YEAR`. */
  readonly pins: Required<Pins>;
};

/** The values that describe `zip` with the one entry `text`. */
export const pinsOf = (zip: Uint8Array, text: string, url: string): Required<Pins> => ({
  url: `${url} — an invented file`,
  zip_sha256: sha256(zip),
  zip_bytes: String(zip.length),
  entry_name: ENTRY_NAME,
  entry_sha256: sha256(text),
  entry_bytes: String(Buffer.byteLength(text)),
});

export const withTablesDir =
  (dir: string): Edit =>
  (doc) => {
    (doc.store as JsonObject).tables_dir = dir;
  };
export const withoutTablesDir: Edit = (doc) => {
  delete (doc.store as JsonObject).tables_dir;
};
export const withYear =
  (year: number): Edit =>
  (doc) => {
    (doc.tax as JsonObject).income_year = year;
  };
/** The tax card is a percentage card; without this it is a table card. */
export const withPercentCard: Edit = (doc) => {
  const tax = doc.tax as JsonObject;
  tax.withholding = "percent";
  tax.withholding_percent = "30";
  delete tax.table_number;
};

/** Writes the config: `fixtures/config/valid.json` with the year, marked ids and `store.tables_dir`, changed by the edits. */
export function configure(w: World, ...edits: readonly Edit[]): void {
  const doc = validConfig();
  for (const edit of [withYear(YEAR), withMarkedIds, withTablesDir(w.tablesDir), ...edits])
    edit(doc);
  writeWithMode(w.configPath, JSON.stringify(doc));
}

/** Writes the facts file with these pinned values, and no other fact. */
export function writePins(w: World, pins: Pins, year = YEAR): void {
  writeWithMode(w.factsPath, JSON.stringify(docOf(pinFacts(year, pins))));
}

/** A world in which the command downloads the tables. */
export function world({
  text = tableText(),
  zip = zipOf(text),
  url = `https://tables.example/2030/${ADDRESS_MARKER}.zip`,
}: {
  readonly text?: string;
  readonly zip?: Buffer;
  readonly url?: string;
} = {}): World {
  const base = tempDir(`${PATH_MARKER}-`);
  const w: World = {
    base,
    configPath: join(tempDir(), "instance.json"),
    factsPath: join(base, "facts.json"),
    repoDir: join(base, "repo"),
    tablesDir: join(base, "tables"),
    zip,
    text,
    pins: pinsOf(zip, text, url),
  };
  for (const dir of [w.repoDir, w.tablesDir]) mkdirSync(dir, { mode: 0o700 });
  configure(w);
  writePins(w, w.pins);
  return w;
}

export const zipPath = (dir: string, year = YEAR): string =>
  join(dir, `withholding-tables-${String(year)}.zip`);

/** Puts a file of the year in the tables directory. */
export const putFile = (w: World, bytes: Uint8Array, year = YEAR): string =>
  writeWithMode(zipPath(w.tablesDir, year), bytes);

// ---- Running a command ----

export type Reply = Parameters<typeof scriptedFetch>[number];

export type Over = Partial<Pick<TablesCommandIo, "args" | "env" | "repoDir" | "factsPath">> & {
  /** The answers to the requests, in order; one more request rejects. By default the zip, once. */
  readonly replies?: readonly Reply[];
  /** `out` and `err` throw on every call. */
  readonly deaf?: boolean;
};

export type Prepared = {
  readonly io: TablesCommandIo;
  /** The lines so far, as they came; a line counts also when the call throws. */
  readonly out: string[];
  readonly err: string[];
  readonly calls: readonly FetchCall[];
};

export function prepare(w: World, over: Over = {}): Prepared {
  const out: string[] = [];
  const err: string[] = [];
  const writer =
    (lines: string[]) =>
    (line: string): void => {
      lines.push(line);
      if (over.deaf === true) throw new Error(TEXT_MARKER);
    };
  const { fetch, calls } = scriptedFetch(...(over.replies ?? [ok200(w.zip)]));
  const io: TablesCommandIo = {
    args: over.args ?? [],
    env: over.env ?? { FINANCE_CONFIG: w.configPath },
    repoDir: over.repoDir ?? w.repoDir,
    factsPath: over.factsPath ?? w.factsPath,
    fetch,
    out: writer(out),
    err: writer(err),
  };
  return { io, out, err, calls };
}

/** The lines of `err` without the prefix that each of them must have. */
export function withoutPrefix(lines: readonly string[]): string[] {
  for (const line of lines) {
    expect(line.startsWith(PREFIX), "every line on err has the prefix").toBe(true);
    expect(line, "one call of err for each line").not.toMatch(/[\r\n]/);
  }
  return lines.map((line) => line.slice(PREFIX.length));
}

/** No line holds a marker, a checksum, an address or a path but that of the config file. */
export function expectNoSecretIn(lines: readonly string[], w: World): void {
  for (const line of lines) {
    const rest = line.replaceAll(w.configPath, "<config>").toLowerCase();
    for (const text of MARKER_TEXTS)
      expect(rest.includes(text.toLowerCase()), `the marker ${text} is in a line`).toBe(false);
    expect(rest, "a checksum is in a line").not.toMatch(/[0-9a-f]{16}/);
    expect(rest, "an address is in a line").not.toContain("://");
    expect(rest.includes(w.base.toLowerCase()), "a path is in a line").toBe(false);
  }
}

export type Ran = {
  readonly code: 0 | 1 | 2;
  readonly out: readonly string[];
  /** Without the prefix. */
  readonly err: readonly string[];
  /** The addresses that were asked, in order. */
  readonly requests: readonly string[];
};

/** With code 0: the file of the year is valid, and besides it only directories on the way to it are new. */
async function expectStored(
  w: World,
  factsPath: string,
  before: readonly string[],
  after: readonly string[],
): Promise<void> {
  const doc = JSON.parse(readFileSync(w.configPath, "utf8")) as {
    readonly tax: { readonly income_year: number };
    readonly store: { readonly tables_dir: string };
  };
  const [year, dir] = [doc.tax.income_year, doc.store.tables_dir];
  const facts = loadFacts(factsPath);
  if (!facts.ok) throw new Error("code 0 without facts");
  const pinned = pinnedTables(facts.value, year);
  if (!pinned.ok) throw new Error("code 0 without pinned values");
  expect((await loadWithholdingTables(dir, pinned.value)).ok, "the file is valid").toBe(true);

  const file = relative(w.base, zipPath(dir, year));
  const changed = [
    ...after.filter((line) => !before.includes(line)),
    ...before.filter((line) => !after.includes(line)),
  ];
  for (const line of changed) {
    const [path = "", kind] = line.split(" ");
    expect(
      path === file || (kind === "dir" && file.startsWith(`${path}/`) && after.includes(line)),
      `only the file of the year may change, not "${path}"`,
    ).toBe(true);
  }
}

/** Every request goes to the scheme, host and port of the pinned address, at most four times. */
function expectPinnedHost(requests: readonly string[], factsPath: string): void {
  expect(requests.length).toBeLessThanOrEqual(4);
  if (requests.length === 0) return;
  const { facts } = JSON.parse(readFileSync(factsPath, "utf8")) as {
    readonly facts: readonly { readonly id: string; readonly value: string }[];
  };
  const pinned = facts.find(({ id }) => id.endsWith(".url"))?.value.split(" ")[0] ?? "";
  for (const url of requests)
    expect([new URL(url).protocol, new URL(url).host]).toEqual(["https:", new URL(pinned).host]);
}

/** Runs one command and checks the rules at the top of this file. */
export async function command(w: World, over: Over = {}): Promise<Ran> {
  const before = tree(w.base);
  const prepared = prepare(w, over);
  const code = await runTablesCommand(prepared.io);
  const { out, calls } = prepared;
  const err = withoutPrefix(prepared.err);
  const after = tree(w.base);
  const requests = calls.map(({ url }) => url);

  expect([0, 1, 2]).toContain(code);
  expectNoSecretIn([...out, ...err], w);
  expectPinnedHost(requests, prepared.io.factsPath);
  if (code === 0) {
    expect(err).toEqual([]);
    expect(out).toHaveLength(1);
    await expectStored(w, prepared.io.factsPath, before, after);
  } else {
    expect(out).toEqual([]);
    expect(err.length).toBeGreaterThan(0);
    if (code === 2) expect(err).toHaveLength(1);
    if (code === 1 && err[0] !== UNEXPECTED) expect(requests, "nothing is requested").toEqual([]);
    expect(after, "nothing has changed").toEqual(before);
  }
  return { code, out, err, requests };
}

/** "Refused" of SPEC § Acceptance criteria: code 1, exactly these lines, no request and no change. */
export async function expectRefused(
  w: World,
  lines: readonly string[],
  over: Over = {},
): Promise<void> {
  const { code, err, requests } = await command(w, over);
  expect(err).toEqual(lines);
  expect(code).toBe(1);
  expect(requests).toEqual([]);
}

/** The command gives 2 with exactly this line, after this many requests. */
export async function expectError(
  w: World,
  line: string,
  requests: number,
  over: Over = {},
): Promise<void> {
  const ran = await command(w, over);
  expect(ran.err).toEqual([line]);
  expect(ran.code).toBe(2);
  expect(ran.requests).toHaveLength(requests);
}
