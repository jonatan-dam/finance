// T150 entry file of the loan command: what it gives `runLoanCommand`, and how it ends (src/loan-command/SPEC.md § Entry
// file, steps 5 and 6; ADR 0017; acceptance criteria LE5 with `isTTY`, LE10 and LE12). Each test runs a copy of the program
// in which the module's index file is a stand-in that writes what it got as lines of JSON.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GONE_WITHIN_MS, type Outcome } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { startStandIn, writeInput } from "../../tests/helpers/loan-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  FLAG,
  GENEROUS_MS,
  installEntryCleanup,
  listeningPorts,
  pause,
  startNode,
  waitUntil,
} from "../../tests/helpers/push-entry.js";

installEntryCleanup();

/** The values that the stand-in wrote, after checking that it ended by itself with 0 and wrote nothing on stderr. */
function said({ out, ...rest }: Outcome): unknown[] {
  expect(rest).toEqual({ code: 0, signal: null, err: "" });
  return out
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as unknown);
}

describe("LE5 what counts as a terminal: only isTTY that is exactly true", {
  timeout: GENEROUS_MS,
}, () => {
  /** Sets `isTTY` of a stream to this JavaScript value; null leaves it unset, as it is on a pipe. */
  const set = (stream: "stdin" | "stdout", value: string | null): string =>
    value === null
      ? ""
      : `Object.defineProperty(process.${stream}, "isTTY", { value: ${value}, configurable: true });\n`;
  const NOT_TRUE = ["false", "1", '"true"', null];
  const CASES = [
    { stdin: "true", stdout: "true", stdoutIsTerminal: true, interactive: true },
    ...NOT_TRUE.map((stdin) => ({
      stdin,
      stdout: "true",
      stdoutIsTerminal: true,
      interactive: false,
    })),
    ...NOT_TRUE.map((stdout) => ({
      stdin: "true",
      stdout,
      stdoutIsTerminal: false,
      interactive: false,
    })),
  ];

  for (const { stdin, stdout, stdoutIsTerminal, interactive } of CASES)
    it(`stdin ${stdin ?? "unset"} and stdout ${stdout ?? "unset"}: stdoutIsTerminal is ${String(stdoutIsTerminal)} and interactive is ${String(interactive)}`, async () => {
      const { command } = startStandIn("say([io.stdoutIsTerminal, io.interactive]); return 0;", {
        atLoad: set("stdin", stdin) + set("stdout", stdout),
      });
      expect(said(await command.outcome)).toEqual([[stdoutIsTerminal, interactive]]);
    });
});

describe("LE10 SIGUSR1 while the stand-in waits", { timeout: GENEROUS_MS }, () => {
  /** Port 0 lets the system choose a free one, so that tests at the same time do not disturb each other. */
  const FREE_INSPECTOR_PORT = "--inspect-port=0";
  const LISTENING = "Debugger listening";

  it("opens no inspector and no port, and the command goes on and ends by itself with the result of the stand-in; a program without the flag does open an inspector", async () => {
    // First a program without the flag: this test can see an inspector, and how long one takes.
    const program = join(tempDir(), "waits.mjs");
    writeFileSync(program, 'setInterval(() => {}, 1_000);\nconsole.log("ready");\n');
    const other = startNode([FREE_INSPECTOR_PORT, program]);
    await waitUntil("the program runs", () => other.out() === "ready\n");
    expect(listeningPorts(other.pid)).toEqual([]);
    const asked = performance.now();
    other.child.kill("SIGUSR1");
    await waitUntil("the program has an inspector", () => other.err().includes(LISTENING));
    expect(listeningPorts(other.pid)).toHaveLength(1);
    const watchMs = Math.ceil(Math.max(1_000, 5 * (performance.now() - asked)));

    // The stand-in waits until the test makes this file.
    const goOn = join(tempDir(), "go-on");
    const { command } = startStandIn(
      'say("ready"); while (!existsSync(io.env.GO_ON)) await pause(5); say("done"); return 2;',
      { nodeOptions: [FREE_INSPECTOR_PORT, FLAG], env: { GO_ON: goOn } },
    );
    await waitUntil("the stand-in waits", () => command.out() === '"ready"\n');
    expect(command.child.kill("SIGUSR1")).toBe(true);
    await pause(watchMs);
    expect(command.hasEnded()).toBe(false);
    expect(listeningPorts(command.pid)).toEqual([]);
    expect(command.err()).toBe("");

    writeFileSync(goOn, "");
    // The whole of stderr, so there is no inspector later either.
    expect(await command.outcome).toEqual({
      code: 2,
      signal: null,
      out: '"ready"\n"done"\n',
      err: "",
    });
  });
});

describe("LE12 what the entry file gives runLoanCommand", { timeout: GENEROUS_MS }, () => {
  it("exactly the fields of LoanCommandIo", async () => {
    const { command } = startStandIn("say(Object.keys(io).sort()); return 0;");
    const FIELDS = ["args", "ask", "env", "err", "factsPath", "interactive", "now", "out"];
    expect(said(await command.outcome)).toEqual([
      [...FIELDS, "repoDir", "stdoutIsTerminal", "stopped"],
    ]);
  });

  it("args are the arguments given, and env has a variable set by the test", async () => {
    const { command } = startStandIn("say(io.args); say(io.env.SYNTHETIC_MARK); return 0;", {
      args: ["--one", "two words", ""],
      env: { SYNTHETIC_MARK: "synthetic value" },
    });
    expect(said(await command.outcome)).toEqual([["--one", "two words", ""], "synthetic value"]);
  });

  it("repoDir is the directory of the copy and factsPath its data/facts.json, not those of the working directory", async () => {
    const { copy, command } = startStandIn(
      "say([io.repoDir, io.factsPath]); say(process.cwd()); return 0;",
    );
    const [paths, cwd] = said(await command.outcome);
    expect(paths).toEqual([copy.root, `${copy.root}/data/facts.json`]);
    expect(cwd).not.toBe(copy.root);
  });

  it("now() is the present time: between the start and the end of the process, and later at a later call", async () => {
    const before = Date.now();
    const { command } = startStandIn(`
      const first = io.now();
      await pause(50);
      say([first instanceof Date, first.getTime(), io.now().getTime()]);
      return 0;
    `);
    const [times] = said(await command.outcome) as [[boolean, number, number]];
    const after = Date.now();
    const [isDate, first, second] = times;
    expect(isDate).toBe(true);
    expect(first).toBeGreaterThanOrEqual(before);
    expect(second).toBeGreaterThan(first);
    expect(second).toBeLessThanOrEqual(after);
  });

  it("stopped() is false before a SIGTERM, and true after it for good; later signals have no effect", async () => {
    // The stand-in goes on after the first signal until the test makes this file.
    const goOn = join(tempDir(), "go-on");
    const { command } = startStandIn(
      `
      say(io.stopped());
      const end = performance.now() + 20_000;
      while (!io.stopped() && performance.now() < end) await pause(5);
      say(io.stopped());
      while (!existsSync(io.env.GO_ON)) await pause(5);
      say(io.stopped());
      return 0;
    `,
      { env: { GO_ON: goOn } },
    );
    await waitUntil("the stand-in runs", () => command.out() === "false\n");
    command.child.kill("SIGTERM");
    await waitUntil("the stand-in has seen the stop", () => command.out() === "false\ntrue\n");
    for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
      expect(command.child.kill(signal)).toBe(true);
      await pause(50);
    }
    expect(command.hasEnded()).toBe(false);
    writeFileSync(goOn, "");
    expect(said(await command.outcome)).toEqual([false, true, true]);
  });

  it("with pipes, ask gives null and writes no prompt", async () => {
    const { command } = startStandIn('say(await io.ask("P: ")); return 0;');
    writeInput(command, "a line\na second one\n");
    expect(await command.outcome).toEqual({ code: 0, signal: null, out: "null\n", err: "" });
  });
});

describe("LE12 how the entry file ends", { timeout: GENEROUS_MS }, () => {
  it.each([0, 1, 2])("the result %i becomes the exit code", async (code) => {
    const { command } = startStandIn(`return ${String(code)};`);
    expect(await command.outcome).toEqual({ code, signal: null, out: "", err: "" });
  });

  it.each([
    { reader: "a reader that reads at once", waitMs: 0 },
    { reader: "a slow reader", waitMs: 1_500 },
  ])(
    "with 1 MiB of lines on each output just before the result, a timer of 60 s and an open standard input, every line arrives at $reader and the process is gone within 5 s after the last one",
    async ({ waitMs }) => {
      const LINES = 1_024;
      const LINE_LENGTH = 1_023; // and a line feed
      const { command } = startStandIn(`
        setTimeout(() => {}, 60_000);
        process.stdin.resume();
        for (let n = 0; n < ${String(LINES)}; n += 1) {
          io.out(("out " + n + " ").padEnd(${String(LINE_LENGTH)}, "x"));
          io.err(("err " + n + " ").padEnd(${String(LINE_LENGTH)}, "x"));
        }
        return 2;
      `);
      if (waitMs > 0) {
        // Much of the output then still waits in the process when the result is there.
        command.child.stdout?.pause();
        command.child.stderr?.pause();
        await pause(waitMs);
        command.child.stdout?.resume();
        command.child.stderr?.resume();
      }
      const { out, err, ...ended } = await command.outcome;
      expect(ended).toEqual({ code: 2, signal: null });
      const expected = (name: string): string =>
        Array.from(
          { length: LINES },
          (_, n) => `${`${name} ${String(n)} `.padEnd(LINE_LENGTH, "x")}\n`,
        ).join("");
      // Compared as a boolean: a difference would print a megabyte.
      expect([out.length, err.length]).toEqual([1_048_576, 1_048_576]);
      expect([out === expected("out"), err === expected("err")]).toEqual([true, true]);
      expect(command.lingered()).toBeLessThan(GONE_WITHIN_MS);
    },
  );
});
