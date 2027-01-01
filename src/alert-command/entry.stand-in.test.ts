// T193 entry file of the alert command: what it gives `runAlertCommand`, and how it ends (src/alert-command/SPEC.md
// § Entry file, steps 4 and 5; acceptance criterion AE12). Each test runs a copy of the program in which the module's
// index file is a stand-in for `runAlertCommand`: it writes what it got as lines of JSON.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  installAlertEntryCleanup,
  outcomeOf,
  startStandIn,
} from "../../tests/helpers/alert-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GONE_WITHIN_MS, type Outcome } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GENEROUS_MS, pause } from "../../tests/helpers/push-entry.js";

installAlertEntryCleanup();

/** The values that the stand-in wrote, after checking that it ended by itself with 0 and wrote nothing on stderr. */
function said({ out, ...rest }: Outcome): unknown[] {
  expect(rest).toEqual({ code: 0, signal: null, err: "" });
  return out
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as unknown);
}

describe("AE12 what the entry file gives runAlertCommand", { timeout: GENEROUS_MS }, () => {
  it("exactly the fields of AlertCommandIo", async () => {
    const { command } = startStandIn("say(Object.keys(io).sort()); return 0;");
    expect(said(await command.outcome)).toEqual([
      ["args", "connect", "dataDir", "env", "err", "now", "out", "randomBytes", "repoDir"],
    ]);
  });

  it("args are the arguments given, and env has a variable set by the test", async () => {
    const { command } = startStandIn("say(io.args); say(io.env.SYNTHETIC_MARK); return 0;", {
      args: ["--one", "two words"],
      env: { SYNTHETIC_MARK: "synthetic value" },
    });
    expect(said(await command.outcome)).toEqual([["--one", "two words"], "synthetic value"]);
  });

  it("repoDir is the directory of the copy and dataDir its `data`, not those of the working directory", async () => {
    const { copy, command } = startStandIn("say([io.repoDir, io.dataDir]); return 0;");
    expect(said(await command.outcome)).toEqual([[copy.root, `${copy.root}/data`]]);
  });

  it("now() is a Date between the start and the end of the process, and later at a later call", async () => {
    const before = Date.now();
    const { command } = startStandIn(`
      const first = io.now();
      await pause(50);
      say([first instanceof Date, first.getTime(), io.now().getTime()]);
      return 0;
    `);
    const [[isDate, first, later]] = said(await command.outcome) as [[boolean, number, number]];
    const after = Date.now();
    expect(isDate).toBe(true);
    expect(first).toBeGreaterThanOrEqual(before);
    expect(later).toBeGreaterThan(first);
    expect(later).toBeLessThanOrEqual(after);
  });

  it("connect and randomBytes are the same functions as those that the stand-in imports from node:tls and node:crypto", async () => {
    const { command } = startStandIn(
      "say([io.connect === connect, io.randomBytes === randomBytes]); return 0;",
    );
    expect(said(await command.outcome)).toEqual([[true, true]]);
  });
});

describe("AE12 how the entry file ends", { timeout: GENEROUS_MS }, () => {
  it.each([0, 1, 2])("the result %i becomes the exit code", async (code) => {
    const { command } = startStandIn(`return ${String(code)};`);
    expect(await command.outcome).toEqual(outcomeOf({ out: [], err: [], exit: code }));
  });

  it.each([
    { reader: "a reader that reads at once", waitsMs: 0 },
    { reader: "a slow reader", waitsMs: 1_500 },
  ])(
    "with 1 MiB of lines on each output just before the result, a timer of 60 s left open and $reader, every line arrives and the process is gone within 5 s after the last one",
    async ({ waitsMs }) => {
      const LINES = 1_024;
      const LINE_LENGTH = 1_023; // and a line feed
      const { command } = startStandIn(`
        setTimeout(() => {}, 60_000);
        for (let n = 0; n < ${String(LINES)}; n += 1) {
          io.out(("out " + n + " ").padEnd(${String(LINE_LENGTH)}, "x"));
          io.err(("err " + n + " ").padEnd(${String(LINE_LENGTH)}, "x"));
        }
        return 2;
      `);
      if (waitsMs > 0) {
        // Much of the output still waits in the process when the result is there.
        command.child.stdout?.pause();
        command.child.stderr?.pause();
        await pause(waitsMs);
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
