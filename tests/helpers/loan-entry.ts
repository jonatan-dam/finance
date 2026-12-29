// Helpers for the tests of the loan command's entry file (T150; src/loan-command/SPEC.md § Entry file, § Acceptance criteria ›
// Entry file, § Synthetic examples, N1 to N10). Test code only; nothing here is the implementation. All values are
// synthetic. The command contacts nothing, so the tests start the repository's own main.ts, also with a store.
//
// The questions are tested in "the terminal copy": a copy of the program whose index file makes the pipes look like a
// terminal while it is loaded, and then gives the real `runLoanCommand` with a fixed clock. No test uses a real terminal.
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import type { Setup } from "./consent-give.js";
import { docOf } from "./facts.js";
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
import { clone, type Json, repoPath } from "./json.js";
import {
  AMOUNT,
  CONFIRM,
  documentOf,
  ENTER_DAY,
  entryDocument,
  FACTS,
  nothingStored,
  NOW,
  PREFIX,
  storedEntries,
} from "./loan-command.js";
import { FLAG, pause, waitUntil } from "./push-entry.js";

const MODULE = "src/loan-command";
/** The entry file, relative to the repository or to a copy of it. */
export const MAIN = `${MODULE}/main.ts`;
export const NEEDS_FLAG = `start Node.js with ${FLAG}`;
export const UNSET = "unset NODE_DEBUG";

// ---- The outcome ----

/** The whole outcome of a command that ended by itself; the lines on stderr are given without the prefix. */
export const outcomeOf = (
  code: number,
  out: readonly string[],
  err: readonly string[] = [],
): Outcome => ({
  code,
  signal: null,
  out: outText(...out),
  err: outText(...err.map((line) => PREFIX + line)),
});
/** Refused with exit code 1, nothing on stdout and only this line on stderr. */
export const refusedWith = (line: string): Outcome => outcomeOf(1, [], [line]);

// ---- The examples of the SPEC ----

const LARGE_C = "loan-c: compared, large difference";
const UNKNOWN_Q = "loan-q: no forecast, rate-unavailable, unknown-value";
/** The two lines of `loan-c` in K2: also the summary of K5. */
export const K2_C: readonly string[] = [
  `${LARGE_C}, balance 10150.00 kr on 2030-02-28, forecast 10000.00 kr from 2030-01-31, payments 1, difference 150.00 kr`,
  "loan-c: rate from payment 1: 12 %, config",
];
export const K1 = outcomeOf(0, [LARGE_C, UNKNOWN_Q]);
export const K2 = outcomeOf(0, [
  ...K2_C,
  `${UNKNOWN_Q}, balance 10000.00 kr on 2030-02-28, forecast from 2030-02-10, example.loan_rate.p2`,
]);
/** `show`, without the option. */
export const K4 = outcomeOf(0, ["loan-c: first balance", "loan-q: no balance"]);
/** `show` after K5 has been stored in the setup of K4. */
export const K4_AFTER_K5 = outcomeOf(0, [LARGE_C, "loan-q: no balance"]);
/** `show`, without the option. */
export const K14 = outcomeOf(2, ["loan-c: error, out-of-range", UNKNOWN_Q]);

export const STORED_LINE = "loan-c: stored\n";
/** Stdout of `enter loan-c` with the answers of K5, up to and with each prompt. */
export const K5_UNTIL = {
  day: ENTER_DAY,
  amount: ENTER_DAY + AMOUNT,
  confirm: ENTER_DAY + AMOUNT + outText(...K2_C) + CONFIRM,
} as const;
export type Prompt = keyof typeof K5_UNTIL;
export const PROMPTS = ["day", "amount", "confirm"] as const satisfies readonly Prompt[];
export const K5_ANSWERS: Readonly<Record<Prompt, string>> = {
  day: "2030-02-28",
  amount: "10 150,00",
  confirm: "yes",
};
/** N6: K5 in the terminal copy. */
export const N6: Outcome = {
  code: 0,
  signal: null,
  out: K5_UNTIL.confirm + STORED_LINE,
  err: "",
};
/** The document that K5 stores. */
export const K5_DOCUMENT = documentOf("loan-c", "2030-02-28", 1_015_000);
/** `loan-c: nothing was stored` and code 2, with this stdout. */
export const nothingStoredAfter = (out: string): Outcome => ({
  code: 2,
  signal: null,
  out,
  err: outText(PREFIX + nothingStored("loan-c")),
});

// ---- The program files ----

export type CopyOptions = {
  /** False leaves out the link to the installed packages. */
  readonly packages?: boolean;
  /** False leaves out `data/facts.json`. */
  readonly facts?: boolean;
  /** Replaces the module's index file. The real one is then `real-index.ts`, next to it. */
  readonly index?: string;
};

/** Writes the facts of the examples as `data/facts.json` in this directory. */
export function writeExampleFacts(root: string): void {
  mkdirSync(join(root, "data"), { recursive: true });
  writeFileSync(join(root, "data/facts.json"), JSON.stringify(docOf(clone([...FACTS]))));
}

/** "A copy": the program files, without tests, in a new directory, with the facts of the examples. */
export function copyLoan(o: CopyOptions = {}): Copy {
  mainFile(MAIN);
  const root = tempDir("t150-program-");
  cpSync(repoPath("src"), join(root, "src"), {
    recursive: true,
    filter: (path) => !path.endsWith(".test.ts") && !path.includes("/.claude"),
  });
  cpSync(repoPath("package.json"), join(root, "package.json"));
  if (o.facts !== false) writeExampleFacts(root);
  if (o.packages !== false)
    symlinkSync(realpathSync(repoPath("node_modules")), join(root, "node_modules"));
  if (o.index !== undefined) {
    renameSync(join(root, MODULE, "index.ts"), join(root, MODULE, "real-index.ts"));
    writeFileSync(join(root, MODULE, "index.ts"), o.index);
  }
  return { root, main: join(root, MAIN) };
}

// ---- The command ----

/** Starts the entry file, the repository's own unless `main` is given; standard input is a pipe that stays open. */
export const startLoan = (setup: Pick<Setup, "env">, o: StartOptions = {}): EntryCommand =>
  startImport(setup, { stdin: "pipe", ...o, main: o.main ?? mainFile(MAIN) });

/** Starts the entry file and waits for its end. */
export const runLoan = (setup: Pick<Setup, "env">, o: StartOptions = {}): Promise<Outcome> =>
  startLoan(setup, o).outcome;

/**
 * Starts "a stand-in": a copy with another `runLoanCommand`. `body` is its JavaScript: it can use `io`, `existsSync`,
 * `pause(ms)`, and `say(value)`, which writes the value as one line of JSON on `io.out`. `atLoad` runs while the file is
 * loaded.
 */
export function startStandIn(
  body: string,
  o: Omit<StartOptions, "main"> & { readonly atLoad?: string } = {},
): { readonly copy: Copy; readonly command: EntryCommand } {
  const { atLoad = "", ...start } = o;
  const index = `
import { existsSync } from "node:fs";
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
${atLoad}
export async function runLoanCommand(io) {
  const say = (value) => { io.out(JSON.stringify(value)); };
  ${body}
}
`;
  const copy = copyLoan({ index });
  return { copy, command: startLoan({ env: {} }, { ...start, main: copy.main }) };
}

/** For `atLoad`: the program gets a SIGTERM while it loads its files, and goes on once the signal has arrived. */
export const SIGTERM_WHILE_LOADING = `
// Its own listener shows that the signal has arrived. It must not be the only one: then the command would run.
// The timer keeps the process alive until then, because a listener for a signal does not.
const alive = setInterval(() => {}, 1_000);
await new Promise((resolve) => {
  process.once("SIGTERM", resolve);
  process.kill(process.pid, "SIGTERM");
});
clearInterval(alive);
`;

// ---- The terminal copy ----

export type InTerminal = {
  readonly command: EntryCommand;
  /** The argument of every call of `setRawMode` so far. */
  readonly rawModes: () => readonly string[];
};

/** Starts the terminal copy. `atLoad` runs at the end of the loading of its index file. */
export function startInTerminal(
  setup: Setup,
  args: readonly string[],
  o: { readonly atLoad?: string } = {},
): InTerminal {
  const notes = join(tempDir(), "raw-modes.txt");
  writeFileSync(notes, "");
  const index = `
import { appendFileSync } from "node:fs";
for (const name of ["stdin", "stdout"])
  Object.defineProperty(process[name], "isTTY", { value: true, configurable: true });
process.stdin.setRawMode = (on) => {
  appendFileSync(${JSON.stringify(notes)}, String(on) + "\\n");
  return process.stdin;
};
const { runLoanCommand: real } = await import("./real-index.js");
export const runLoanCommand = (io) => real({ ...io, now: () => new Date(${JSON.stringify(NOW)}) });
${o.atLoad ?? ""}
`;
  const { main } = copyLoan({ index });
  return {
    command: startLoan(setup, { main, args }),
    rawModes: () => readFileSync(notes, "utf8").split("\n").slice(0, -1),
  };
}

/** Waits until the whole of stdout is `out`, which ends with a prompt; fails at once when it can no longer become that. */
export async function untilPrompt(command: EntryCommand, out: string): Promise<void> {
  await waitUntil(`stdout is ${JSON.stringify(out)}`, () => {
    const now = command.out();
    if (now === out) return true;
    if (command.hasEnded() || !out.startsWith(now))
      throw new Error(
        `stdout cannot become ${JSON.stringify(out)}: ${JSON.stringify([now, command.err()])}`,
      );
    return false;
  });
}

/** Writes text to the command's standard input, which stays open. */
export function writeInput({ child }: EntryCommand, text: string): void {
  if (child.stdin === null) throw new Error("test helper: standard input is not a pipe");
  child.stdin.write(text);
}

/** Starts `enter loan-c` in the terminal copy and gives the answers of K5, up to this prompt, which then waits. */
export async function enterUntil(setup: Setup, prompt: Prompt): Promise<InTerminal> {
  const started = startInTerminal(setup, ["enter", "loan-c"]);
  for (const name of PROMPTS) {
    await untilPrompt(started.command, K5_UNTIL[name]);
    if (name === prompt) break;
    writeInput(started.command, `${K5_ANSWERS[name]}\n`);
  }
  return started;
}

// ---- The store ----

/** The documents added since `before`, after checking that every entry of `before` is there, unchanged and in order. */
export function addedSince(setup: Setup, before: readonly string[]): Json[] {
  expect(existsSync(setup.storePath), "the store file exists").toBe(true);
  const after = storedEntries(setup);
  const kept = after.filter((entry) => before.includes(entry));
  expect(kept, "the earlier entries").toEqual(before);
  return after.filter((entry) => !before.includes(entry)).map(entryDocument);
}

// ---- Moments ----

/** At how many moments a signal is sent (LE8 and LE9 ask for 10 or more). */
export const MOMENTS = 12;

/**
 * Calls `run` for MOMENTS moments, evenly from 0 to just before `usualMs`. It gives whether its signal found the process
 * alive, and how long the process took. One that was gone before its moment was faster than those before it: that
 * moment is not counted, and is tried again with a shorter time.
 */
export async function atEachMoment(
  usualMs: number,
  run: (afterMs: number) => Promise<{ readonly inTime: boolean; readonly tookMs: number }>,
): Promise<void> {
  let wholeMs = usualMs;
  let done = 0;
  for (let tries = 0; done < MOMENTS; tries += 1) {
    if (tries === 5 * MOMENTS)
      throw new Error(`only ${String(done)} signals found the process alive`);
    const { inTime, tookMs } = await run((wholeMs * done) / MOMENTS);
    if (inTime) done += 1;
    else wholeMs = 0.97 * Math.min(wholeMs, tookMs);
  }
}

/** Waits, sends the signal, and gives whether the process was still there. */
export async function killAfter(
  command: EntryCommand,
  afterMs: number,
  signal: NodeJS.Signals,
): Promise<boolean> {
  if (afterMs > 0) await pause(afterMs);
  return command.child.kill(signal);
}
