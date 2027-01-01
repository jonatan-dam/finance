// Helpers for the tests of the systemd files (T125; src/deployment/SPEC.md § Services and timers). Test code only: they
// read the files of src/deployment/systemd as text, start nothing and need no systemd. A missing directory or file is
// an error in every test that reads it, never an empty list. The expected directives are in the tests themselves.
import { readdirSync, readFileSync } from "node:fs";
import { repoPath } from "./json.js";

export const SYSTEMD_DIR = "src/deployment/systemd";

export const IMPORT = "finance-import.service";
export const PUSH = "finance-push.service";
export const CHECK = "finance-check.service";
export const ALERT = "finance-alert.service";
export const BACKUP = "finance-backup.service";
export const TARGET = "finance.target";
export const TIMER = "finance.timer";
export const BACKUP_TIMER = "finance-backup.timer";

export const SERVICES = [IMPORT, PUSH, CHECK, ALERT, BACKUP] as const;
export const TIMERS = [TIMER, BACKUP_TIMER] as const;
/** The eight files of § Files. */
export const FILES = [...TIMERS, TARGET, ...SERVICES] as const;
export type FileName = (typeof FILES)[number];

/** § Placeholders, with the synthetic value of each. */
export const PLACEHOLDERS = {
  __NODE__: "/opt/example-node/bin/node",
  __REPOSITORY__: "/opt/example-app",
  __CONFIG_FILE__: "/etc/example-app/config.json",
  __SECRETS_DIR__: "/etc/example-app/credentials",
  __STORE_DIR__: "/var/lib/example-app/store",
  __BACKUP_DIR__: "/var/lib/example-app/backups",
} as const;
export type Paths = Readonly<Record<keyof typeof PLACEHOLDERS, string>>;

export const textOf = (file: FileName): string =>
  readFileSync(repoPath(`${SYSTEMD_DIR}/${file}`), "utf8");

/** The names of everything in the directory, sorted. */
export const namesInDirectory = (): string[] => readdirSync(repoPath(SYSTEMD_DIR)).sort();

// ---- Form ----

const SECTION = /^\[([A-Za-z]+)\]$/;
const DIRECTIVE = /^([A-Za-z][A-Za-z0-9]*)=(.*)$/;

/** Every way in which `text` breaks § Files › Form, with the number of the line; empty when it has the form. */
export function formProblems(text: string): string[] {
  const problems: string[] = [];
  if (text.includes("\r")) problems.push("a line ends with more than a line feed");
  if (!text.endsWith("\n")) problems.push("the last line has no line feed");
  const sections = new Set<string>();
  const lines = text.replace(/\n$/, "").split("\n");
  for (const [i, line] of lines.entries()) {
    const problem = (what: string) => problems.push(`line ${String(i + 1)}: ${what}`);
    if (/^[ \t]|[ \t]$/.test(line)) problem("starts or ends with a space or a tab");
    if (line.endsWith("\\")) problem("goes on on the next line");
    if (line === "" || line.startsWith("#")) continue;
    const section = SECTION.exec(line)?.[1];
    if (section !== undefined) {
      if (sections.has(section)) problem(`a second section [${section}]`);
      sections.add(section);
      continue;
    }
    const value = DIRECTIVE.exec(line)?.[2];
    if (value === undefined) problem("no comment, empty line, section or Key=value");
    else if (/^[ \t]/.test(value)) problem("a space after the first =");
    else if (sections.size === 0) problem("a directive before the first section");
  }
  return problems;
}

// ---- Directives ----

export type Directive = {
  readonly section: string;
  readonly key: string;
  readonly value: string;
};
export type Unit = {
  /** The names of the sections, in order. */
  readonly sections: readonly string[];
  /** All directives, in order. */
  readonly directives: readonly Directive[];
};

/** Reads a text that has the form of § Files, and throws for one that has not. */
export function parseUnit(text: string): Unit {
  const problems = formProblems(text);
  if (problems.length > 0) throw new Error(`not the form of a unit file: ${problems.join("; ")}`);
  const sections: string[] = [];
  const directives: Directive[] = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("#")) continue;
    const name = SECTION.exec(line)?.[1];
    if (name !== undefined) sections.push(name);
    const [, key, value] = DIRECTIVE.exec(line) ?? [];
    const section = sections.at(-1);
    if (key !== undefined && value !== undefined && section !== undefined)
      directives.push({ section, key, value });
  }
  return { sections, directives };
}

export const unitOf = (file: FileName): Unit => parseUnit(textOf(file));

/** The values of every `key=` in a file, in whatever section, in order. */
export const valuesOf = (file: FileName, key: string): string[] =>
  unitOf(file)
    .directives.filter((d) => d.key === key)
    .map((d) => d.value);

/** The words of every `key=` in a file, together. */
export const wordsOf = (file: FileName, key: string): string[] =>
  valuesOf(file, key)
    .flatMap((value) => value.split(/[ \t]+/))
    .filter((word) => word !== "");

/** Each directive of the eight files that `matches`, as "file: Key=value". */
export const directivesWhere = (matches: (d: Directive) => boolean): string[] =>
  FILES.flatMap((file) =>
    unitOf(file)
      .directives.filter(matches)
      .map(({ key, value }) => `${file}: ${key}=${value}`),
  );

export const isFinanceUnit = (name: string): name is FileName =>
  (FILES as readonly string[]).includes(name);

// ---- Placeholders ----

/** Every text of the form `__NAME__`. */
export const placeholdersIn = (text: string): string[] => text.match(/__[A-Za-z0-9_]+?__/g) ?? [];

/** The text with a path in the place of each of the six placeholders. */
export const fillIn = (text: string, paths: Paths): string =>
  Object.entries(paths).reduce((done, [name, path]) => done.replaceAll(name, () => path), text);
