// T078 entry file of the consent command: what it gives `runConsentCommand`, and how it ends
// (src/consent-command/SPEC.md § Entry file, "Fields", steps 5 and 6; acceptance criteria CC35 and CC36). Each test runs
// a copy of the program in which the module's index file is a stand-in for `runConsentCommand`: it writes what it got as
// lines of JSON. For CC36 it also makes the pipes look like a terminal while it is loaded, before `io` is made.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { copyConsent, standIn, startConsent } from "../../tests/helpers/consent-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installServerCleanup, startServer } from "../../tests/helpers/fetch-server.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  closingServer,
  type Copy,
  type EntryCommand,
  GONE_WITHIN_MS,
  installTcpCleanup,
  type Outcome,
  type StartOptions,
} from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  GENEROUS_MS,
  installEntryCleanup,
  pause,
  waitUntil,
} from "../../tests/helpers/push-entry.js";

installEntryCleanup();
installServerCleanup();
installTcpCleanup();

/** Starts a copy with this stand-in. The stand-in sends nothing to the aggregator. */
async function startStandIn(
  body: string,
  o: Omit<StartOptions, "main"> & { readonly atLoad?: string } = {},
): Promise<{ readonly copy: Copy; readonly command: EntryCommand }> {
  const { atLoad, ...start } = o;
  const copy = copyConsent(await closingServer(), { index: standIn(body, atLoad) });
  return { copy, command: startConsent({ env: {} }, { ...start, main: copy.main }) };
}

/** The values that the stand-in wrote, after checking that it ended by itself with 0 and wrote nothing on stderr. */
function said({ out, ...rest }: Outcome): unknown[] {
  expect(rest).toEqual({ code: 0, signal: null, err: "" });
  return out
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as unknown);
}

describe("CC35 what the entry file gives runConsentCommand", { timeout: GENEROUS_MS }, () => {
  it("exactly the fields of ConsentCommandIo", async () => {
    const { command } = await startStandIn("say(Object.keys(io).sort()); return 0;");
    const FIELDS = ["args", "ask", "env", "err", "factsPath", "http", "interactive", "now", "out"];
    expect(said(await command.outcome)).toEqual([
      [...FIELDS, "randomBytes", "repoDir", "sleep", "stopped"],
    ]);
  });

  it("args are the arguments given, and env has a variable set by the test", async () => {
    const { command } = await startStandIn("say(io.args); say(io.env.SYNTHETIC_MARK); return 0;", {
      args: ["--one", "two words"],
      env: { SYNTHETIC_MARK: "synthetic value" },
    });
    expect(said(await command.outcome)).toEqual([["--one", "two words"], "synthetic value"]);
  });

  it("repoDir is the directory of the copy and factsPath its data/facts.json, not those of the working directory", async () => {
    const { copy, command } = await startStandIn("say([io.repoDir, io.factsPath]); return 0;");
    expect(said(await command.outcome)).toEqual([[copy.root, `${copy.root}/data/facts.json`]]);
  });

  it("now() is the current time: between the start and the end of the process, and later at a later call", async () => {
    const before = Date.now();
    const { command } = await startStandIn(`
      const first = io.now().getTime();
      await pause(50);
      say([first, io.now().getTime()]);
      return 0;
    `);
    const [times] = said(await command.outcome) as [[number, number]];
    const after = Date.now();
    expect(times[0]).toBeGreaterThanOrEqual(before);
    expect(times[1]).toBeGreaterThan(times[0]);
    expect(times[1]).toBeLessThanOrEqual(after);
  });

  it("sleep(300) takes at least 300 ms, less a few for the timer's rounding", async () => {
    const { command } = await startStandIn(`
      const since = performance.now();
      await io.sleep(300);
      say(performance.now() - since);
      return 0;
    `);
    const [slept] = said(await command.outcome) as [number];
    expect(slept).toBeGreaterThanOrEqual(295);
    expect(slept).toBeLessThan(GONE_WITHIN_MS);
  });

  it("http gives the status and the body of a plain HTTP server on localhost", async () => {
    const BODY = '{"_synthetic":true,"text":"blåbær"}';
    const server = await startServer(() => ({ status: 203, body: BODY }));
    const { command } = await startStandIn(
      `
      const answer = await io.http({
        method: "GET",
        url: io.env.SYNTHETIC_URL,
        headers: { "x-synthetic": "header value" },
        body: null,
        timeoutMs: 20_000,
      });
      say([answer.ok, answer.response?.status, answer.response?.body]);
      return 0;
    `,
      { env: { SYNTHETIC_URL: `${server.origin}/one?two=3` } },
    );
    expect(said(await command.outcome)).toEqual([[true, 203, BODY]]);
    expect(server.got).toHaveLength(1);
    expect(server.got[0]).toMatchObject({
      method: "GET",
      path: "/one?two=3",
      headers: { "x-synthetic": "header value" },
    });
  });

  it("two calls of randomBytes(32) give 32 bytes each, and they differ", async () => {
    const { command } = await startStandIn(`
      const both = [io.randomBytes(32), io.randomBytes(32)];
      say(both.map((bytes) => [bytes instanceof Uint8Array, bytes.length]));
      say(Buffer.from(both[0]).equals(Buffer.from(both[1])));
      return 0;
    `);
    expect(said(await command.outcome)).toEqual([
      [
        [true, 32],
        [true, 32],
      ],
      false,
    ]);
  });

  it("stopped() is false before a SIGTERM, and true after it for good", async () => {
    const { command } = await startStandIn(`
      say(io.stopped());
      const end = performance.now() + 20_000;
      while (!io.stopped() && performance.now() < end) await pause(5);
      say(io.stopped());
      await pause(50);
      say(io.stopped());
      return 0;
    `);
    await waitUntil("the stand-in runs", () => command.out() === "false\n");
    command.child.kill("SIGTERM");
    expect(said(await command.outcome)).toEqual([false, true, true]);
  });

  it("with pipes, interactive is false, and a hidden and a visible ask give null", async () => {
    const { command } = await startStandIn(`
      say(io.interactive);
      say(await io.ask("P: ", { hidden: true }));
      say(await io.ask("P: ", { hidden: false }));
      return 0;
    `);
    command.child.stdin?.write("a line\na second one\n");
    const { out, ...rest } = await command.outcome;
    expect(rest).toEqual({ code: 0, signal: null, err: "" });
    // No prompt either; a line break without one is not settled (SPEC-QUESTION in the task file).
    expect(out.split("\n").filter((line) => line !== "")).toEqual(["false", "null", "null"]);
  });
});

describe("CC35 how the entry file ends", { timeout: GENEROUS_MS }, () => {
  it.each([0, 1, 2])("the result %i becomes the exit code", async (code) => {
    const { command } = await startStandIn(`return ${String(code)};`);
    expect(await command.outcome).toEqual({ code, signal: null, out: "", err: "" });
  });

  it("with 1 MiB of lines on each output just before the result, a timer of 60 s and an open standard input, every line arrives and the process is gone soon after the last one", async () => {
    const LINES = 1_024;
    const LINE_LENGTH = 1_023; // and a line feed
    const { command } = await startStandIn(`
      setTimeout(() => {}, 60_000);
      process.stdin.resume();
      for (let n = 0; n < ${String(LINES)}; n += 1) {
        io.out(("out " + n + " ").padEnd(${String(LINE_LENGTH)}, "x"));
        io.err(("err " + n + " ").padEnd(${String(LINE_LENGTH)}, "x"));
      }
      return 2;
    `);
    // The reader is slow, so much of the output still waits in the process when the result is there.
    command.child.stdout?.pause();
    command.child.stderr?.pause();
    await pause(1_500);
    command.child.stdout?.resume();
    command.child.stderr?.resume();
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
  });
});

/** Runs while the stand-in is loaded: these streams look like a terminal, and `setRawMode` takes notes. */
const looksLikeTerminal = (...streams: readonly ("stdin" | "stdout")[]): string => `
const modes = [];
for (const name of ${JSON.stringify(streams)})
  Object.defineProperty(process[name], "isTTY", { value: true, configurable: true });
process.stdin.setRawMode = (on) => {
  modes.push(on);
  return process.stdin;
};
`;
const BOTH = looksLikeTerminal("stdin", "stdout");
const PROMPT = "P: ";

/** Asks one question and says: whether the answer is the line that the test expects, or null; stopped(); the last mode. */
const askOnce = (hidden: boolean): string => `
  const answer = await io.ask(${JSON.stringify(PROMPT)}, { hidden: ${String(hidden)} });
  say([answer === null ? null : answer === io.env.SYNTHETIC_LINE, io.stopped(), modes.at(-1)]);
  return 0;
`;

describe("CC36 with pipes that look like a terminal", { timeout: GENEROUS_MS }, () => {
  it("interactive is true with isTTY on both stdin and stdout, and false with only one of them", async () => {
    for (const [atLoad, expected] of [
      [BOTH, true],
      [looksLikeTerminal("stdin"), false],
      [looksLikeTerminal("stdout"), false],
    ] as const) {
      const { command } = await startStandIn("say(io.interactive); return 0;", { atLoad });
      expect(said(await command.outcome)).toEqual([expected]);
    }
  });

  it("a hidden ask gives the line that the test writes, and its text is not in stdout or stderr", async () => {
    const LINE = "https://app.example/synthetic?code=blåbær";
    const { command } = await startStandIn(askOnce(true), {
      atLoad: BOTH,
      env: { SYNTHETIC_LINE: LINE },
    });
    await waitUntil("the prompt is there", () => command.out() === PROMPT);
    command.child.stdin?.write(`${LINE}\r`);
    expect(await command.outcome).toEqual({
      code: 0,
      signal: null,
      out: `${PROMPT}\n[true,false,false]\n`,
      err: "",
    });
  });

  it("U+0003 in a hidden line gives null and makes stopped() true, without a signal to the process", async () => {
    const { command } = await startStandIn(askOnce(true), { atLoad: BOTH });
    await waitUntil("the prompt is there", () => command.out() === PROMPT);
    command.child.stdin?.write("ab\u0003");
    expect(await command.outcome).toEqual({
      code: 0,
      signal: null,
      out: `${PROMPT}\n[null,true,false]\n`,
      err: "",
    });
  });

  it.each([
    { kind: "hidden", hidden: true },
    { kind: "visible", hidden: false },
  ])(
    "a SIGTERM during a $kind ask gives null, and the last call of setRawMode was with false",
    async ({ hidden }) => {
      const { command } = await startStandIn(askOnce(hidden), { atLoad: BOTH });
      await waitUntil("the prompt is there", () => command.out() === PROMPT);
      command.child.kill("SIGTERM");
      expect(await command.outcome).toEqual({
        code: 0,
        signal: null,
        out: `${PROMPT}\n[null,true,false]\n`,
        err: "",
      });
    },
  );
});
