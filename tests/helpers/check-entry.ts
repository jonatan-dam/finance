// Helpers for the tests of the check command's entry file (T094; src/check-command/SPEC.md § Entry file, § Acceptance
// criteria › Entry file, § Synthetic examples). Test code only; nothing here is the implementation. All values are
// synthetic. The command contacts nothing, so the tests start the repository's own main.ts, also with a store.
import { spawn } from "node:child_process";
import { closeSync, cpSync, openSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type AccountPlan, type Data, machine, PREFIX } from "./check-command.js";
import { type ImportSetup, withStates } from "./check-imports.js";
import { type DataChange, type TaxCardSetup, taxEditsOf, writeData } from "./check-tax-card.js";
import { machineOf, type TransferSetup } from "./check-transfers.js";
import { putSecret, type Setup } from "./consent-give.js";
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
import { type Ended, FLAG, GENEROUS_MS } from "./push-entry.js";

/** The entry file, relative to the repository or to a copy of it. */
export const MAIN = "src/check-command/main.ts";
export const NEEDS_FLAG = `start Node.js with ${FLAG}`;
export const UNSET = "unset NODE_DEBUG";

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

// ---- The examples of the SPEC ----

type Example = Expected & {
  readonly name: string;
  readonly args?: readonly string[];
  readonly stored?: Data;
  readonly accounts?: readonly AccountPlan[];
  readonly wrong_key?: boolean;
} & TransferSetup &
  TaxCardSetup &
  ImportSetup;
export type EntryExample = Expected & {
  readonly name: string;
  readonly args?: readonly string[];
  readonly flag: boolean;
  readonly env?: Readonly<Record<string, string>>;
};

const { examples } = readJson("fixtures/check-command/examples.json") as unknown as {
  readonly examples: readonly Example[];
};
/** K13 to K17. */
export const ENTRY_EXAMPLES = (
  readJson("fixtures/check-command/entry-examples.json") as unknown as {
    readonly examples: readonly EntryExample[];
  }
).examples;

export type ReadyExample = {
  readonly setup: Setup;
  readonly args: readonly string[];
  readonly expected: Outcome;
  /** For `copyCheck`: the directory `data` that the example needs. */
  readonly data: DataChange | "missing";
};

/** The setup, the arguments and the outcome of one of the examples K1 to K12 and K18 to K45, such as "K2". */
export async function ready(id: string): Promise<ReadyExample> {
  const found = examples.find(({ name }) => name.startsWith(`${id} `));
  if (found === undefined) throw new Error(`no example ${id}`);
  const { accounts, stored } = found;
  const { edits = [], ...data } = machineOf(found, withStates(found, stored));
  const setup = await machine({
    ...(accounts === undefined ? {} : { accounts }),
    ...data,
    edits: [...edits, ...taxEditsOf(found)],
  });
  if (found.wrong_key === true) putSecret(setup, "store-key", `${"8".repeat(64)}\n`);
  const { args = [], public_data = {} } = found;
  return { setup, args, expected: outcomeOf(found), data: public_data };
}

// ---- The program files ----

export type CopyOptions = {
  /** False leaves out the link to the installed packages. */
  readonly packages?: boolean;
  /** Replaces the text of the module's index file. */
  readonly index?: string;
  /** What differs in its directory `data` from the data of the examples, or that it has no such directory. */
  readonly data?: DataChange | "missing";
};

/** The program files, without tests, in a new directory, with synthetic files in its directory `data`. */
export function copyCheck(o: CopyOptions = {}): Copy {
  mainFile(MAIN);
  const root = tempDir("t094-program-");
  cpSync(repoPath("src"), join(root, "src"), {
    recursive: true,
    filter: (path) => !path.endsWith(".test.ts") && !path.includes("/.claude"),
  });
  cpSync(repoPath("package.json"), join(root, "package.json"));
  if (o.data !== "missing") writeData(join(root, "data"), o.data);
  if (o.packages !== false)
    symlinkSync(realpathSync(repoPath("node_modules")), join(root, "node_modules"));
  if (o.index !== undefined) writeFileSync(join(root, "src/check-command/index.ts"), o.index);
  return { root, main: join(root, MAIN) };
}

/**
 * The text of an index file with a stand-in for `runCheckCommand`. `body` is its JavaScript: it can use `io`,
 * `existsSync`, `pause(ms)`, and `say(value)`, which writes the value as one line of JSON on `io.out`. `first` runs
 * while the file is loaded.
 */
export const standIn = (body: string, first = ""): string => `
import { existsSync } from "node:fs";
${first}
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
export async function runCheckCommand(io) {
  const say = (value) => { io.out(JSON.stringify(value)); };
  ${body}
}
`;

// ---- The command ----

/** Starts the entry file; the repository's own unless `main` is given. */
export const startCheck = (setup: Pick<Setup, "env">, o: StartOptions = {}): EntryCommand =>
  startImport(setup, { ...o, main: o.main ?? mainFile(MAIN) });

/** Starts the entry file and waits for its end. */
export const runCheckEntry = (setup: Pick<Setup, "env">, o: StartOptions = {}): Promise<Outcome> =>
  startCheck(setup, o).outcome;

/** Starts a copy with this stand-in. */
export function startStandIn(
  body: string,
  o: Omit<StartOptions, "main"> & { readonly first?: string } = {},
): { readonly copy: Copy; readonly command: EntryCommand } {
  const { first, ...start } = o;
  const copy = copyCheck({ index: standIn(body, first) });
  return { copy, command: startCheck({ env: {} }, { ...start, main: copy.main }) };
}

/**
 * Runs the repository's own main.ts with stdout to this path: a regular file, or a device such as /dev/null. `main` is
 * the entry file of another command, relative to the repository.
 */
export async function runWithStdoutTo(
  path: string,
  setup: Setup,
  args: readonly string[],
  main: string = MAIN,
): Promise<Ended & { readonly err: string }> {
  const program = mainFile(main);
  const fd = openSync(path, "w");
  try {
    const child = spawn(process.execPath, [FLAG, program, ...args], {
      cwd: tempDir(),
      env: setup.env,
      stdio: ["ignore", fd, "pipe"],
      timeout: GENEROUS_MS / 2,
      killSignal: "SIGKILL",
    });
    let err = "";
    child.stderr?.setEncoding("utf8").on("data", (text: string) => (err += text));
    const ended = await new Promise<Ended>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code, signal) => {
        resolve({ code, signal });
      });
    });
    return { ...ended, err };
  } finally {
    closeSync(fd);
  }
}
