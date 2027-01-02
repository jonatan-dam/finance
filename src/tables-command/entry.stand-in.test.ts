// T208 entry file of the tables command: what it gives `runTablesCommand`, and how it ends (src/tables-command/SPEC.md
// § Entry file, steps 4 and 5; acceptance criterion TE12). Each test runs a copy of the program in which the module's
// index file is a stand-in for `runTablesCommand`: it writes what it got as lines of JSON.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GONE_WITHIN_MS, type Outcome } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GENEROUS_MS, pause } from "../../tests/helpers/push-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  installTablesEntryCleanup,
  outcomeOf,
  startStandIn,
} from "../../tests/helpers/tables-entry.js";

installTablesEntryCleanup();

/** The values that the stand-in wrote, after checking that it ended by itself with 0 and wrote nothing on stderr. */
function said({ out, ...rest }: Outcome): unknown[] {
  expect(rest).toEqual({ code: 0, signal: null, err: "" });
  return out
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as unknown);
}

describe("TE12 what the entry file gives runTablesCommand", { timeout: GENEROUS_MS }, () => {
  it("exactly the fields of TablesCommandIo", async () => {
    const { command } = startStandIn("say(Object.keys(io).sort()); return 0;");
    expect(said(await command.outcome)).toEqual([
      ["args", "env", "err", "factsPath", "fetch", "out", "repoDir"],
    ]);
  });

  it("args are the arguments given, and env has a variable set by the test", async () => {
    const { command } = startStandIn("say(io.args); say(io.env.SYNTHETIC_MARK); return 0;", {
      args: ["--one", "two words", ""],
      env: { SYNTHETIC_MARK: "synthetic value" },
    });
    expect(said(await command.outcome)).toEqual([["--one", "two words", ""], "synthetic value"]);
  });

  it("repoDir is the directory of the copy and factsPath its `data/facts.json`, not those of the working directory", async () => {
    const { copy, command } = startStandIn("say([io.repoDir, io.factsPath]); return 0;");
    expect(said(await command.outcome)).toEqual([[copy.root, `${copy.root}/data/facts.json`]]);
  });

  it("fetch is the same function as the global `fetch` of the process", async () => {
    const { command } = startStandIn(
      'say([typeof io.fetch, io.fetch === globalThis["fetch"]]); return 0;',
    );
    expect(said(await command.outcome)).toEqual([["function", true]]);
  });
});

describe("TE12 how the entry file ends", { timeout: GENEROUS_MS }, () => {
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
