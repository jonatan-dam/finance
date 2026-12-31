// T081 entry file of the import command: what it gives `runImportCommand`, and how it ends (src/import-command/SPEC.md
// § Entry file, steps 5 and 6; acceptance criterion IE11). Each test runs a copy of the program in which the module's
// index file is a stand-in for `runImportCommand`: it writes what it got as lines of JSON.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installServerCleanup, startServer } from "../../tests/helpers/fetch-server.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  closingServer,
  type Copy,
  copyProgram,
  type EntryCommand,
  GONE_WITHIN_MS,
  installTcpCleanup,
  type Outcome,
  standIn,
  startImport,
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
  o: Omit<StartOptions, "main"> = {},
): Promise<{ readonly copy: Copy; readonly command: EntryCommand }> {
  const copy = copyProgram(await closingServer(), { index: standIn(body) });
  return { copy, command: startImport({ env: {} }, { ...o, main: copy.main }) };
}

/** The values that the stand-in wrote, after checking that it ended by itself with 0 and wrote nothing on stderr. */
function said({ out, ...rest }: Outcome): unknown[] {
  expect(rest).toEqual({ code: 0, signal: null, err: "" });
  return out
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as unknown);
}

describe("IE11 what the entry file gives runImportCommand", { timeout: GENEROUS_MS }, () => {
  it("exactly the fields of ImportCommandIo", async () => {
    const { command } = await startStandIn("say(Object.keys(io).sort()); return 0;");
    const FIELDS = ["args", "env", "err", "factsPath", "http", "now", "out"];
    expect(said(await command.outcome)).toEqual([
      [...FIELDS, "randomBytes", "repoDir", "sleep", "stopped"],
    ]);
  });

  it("IB12 randomBytes gives 16 bytes for 16, and another value at the next call", async () => {
    const { command } = await startStandIn(`
      for (let i = 0; i < 2; i += 1) {
        const bytes = io.randomBytes(16);
        say([bytes instanceof Uint8Array, Buffer.from(bytes).toString("hex")]);
      }
      return 0;
    `);
    const calls = said(await command.outcome) as [boolean, string][];
    expect(calls.map(([isBytes]) => isBytes)).toEqual([true, true]);
    for (const [, hex] of calls) expect(hex).toMatch(/^[0-9a-f]{32}$/);
    expect(calls[0]?.[1]).not.toBe(calls[1]?.[1]);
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
});

describe("IE11 how the entry file ends", { timeout: GENEROUS_MS }, () => {
  it.each([0, 1, 2])("the result %i becomes the exit code", async (code) => {
    const { command } = await startStandIn(`return ${String(code)};`);
    expect(await command.outcome).toEqual({ code, signal: null, out: "", err: "" });
  });

  it("with 1 MiB of lines on each output just before the result and a timer of 60 s left open, every line arrives and the process is gone soon after the last one", async () => {
    const LINES = 1_024;
    const LINE_LENGTH = 1_023; // and a line feed
    const { command } = await startStandIn(`
      setTimeout(() => {}, 60_000);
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
