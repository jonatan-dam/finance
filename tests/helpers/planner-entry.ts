// Helpers for the tests that run the planner page's two entry files as child processes (T032, T063;
// src/planner-web/SPEC.md § Startup; criteria W36, W45 and W104 to W106). Test code only; every value is synthetic.
import { type ChildProcess, spawn } from "node:child_process";
import { afterEach } from "vitest";
import { tempDir } from "./files.js";
import { READY, setConfig, type Setup, setUpStartup, useLinkFile } from "./startup.js";

/** The entry files, relative to the repository or to a copy of it. */
export const MAIN = "src/planner-web/main.ts";
export const DEMO_MAIN = "src/planner-web/demo-main.ts";
/** The option that both entry files need on Node's command line. */
export const FLAG = "--disable-sigusr1";

/** The time limit of a test that starts an entry file. */
export const PATIENCE_MS = 20_000;

export type Command = {
  readonly child: ChildProcess;
  readonly pid: number;
  readonly output: { out: string; err: string };
  /** The exit code; null when a signal ended the process. */
  readonly exit: Promise<number | null>;
  /** Resolves when stderr has the ready line; rejects when the process ends without it. */
  readonly ready: Promise<void>;
};

const commands: Command[] = [];

export type NodeStart = {
  /** Node's own options, before the program; only the needed flag unless given. */
  readonly nodeOptions?: readonly string[];
  /** The arguments after the program; none unless given. */
  readonly args?: readonly string[];
};

/** Runs a program with `node`, with no environment but `env`, from an unrelated working directory. */
export function runCommand(
  program: string,
  env: Readonly<Record<string, string | undefined>>,
  { nodeOptions = [FLAG], args = [] }: NodeStart = {},
): Command {
  const child = spawn(process.execPath, [...nodeOptions, program, ...args], {
    cwd: tempDir(),
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const { pid } = child;
  if (pid === undefined) throw new Error("the command could not be started");
  const output = { out: "", err: "" };
  child.stdout.setEncoding("utf8").on("data", (text: string) => (output.out += text));
  const exit = new Promise<number | null>((resolve) => {
    child.on("close", resolve);
  });
  const ready = new Promise<void>((resolve, reject) => {
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      output.err += text;
      if (output.err.includes(`${READY}\n`)) resolve();
    });
    child.on("close", () => {
      reject(new Error(`the command ended before it was ready:\n${output.err}`));
    });
  });
  ready.catch(() => undefined);
  const command = { child, pid, output, exit, ready };
  commands.push(command);
  return command;
}

/**
 * After each test: ends every process that is left. Call it after `installStartupGuards`, so that the processes
 * are gone before the temporary directories are removed (Vitest runs the last hook first).
 */
export function installCommandCleanup(): void {
  afterEach(async () => {
    for (const { child, exit } of commands.splice(0)) {
      child.kill("SIGKILL");
      await exit;
    }
  });
}

/** The valid setup with a link file, for an income year in the repository's `data`. */
export async function setUpCommand(): Promise<Setup> {
  const setup = await setUpStartup();
  useLinkFile(setup);
  setConfig(setup, "tax", "income_year", 2026);
  return setup;
}
