// T120 entry file of the backup command: what it gives `runBackupCommand`, and how it ends (src/backup-command/SPEC.md
// § Entry file, steps 4 and 5; acceptance criterion BE11). Each test runs a copy of the program with a stand-in as the
// module's index file. The stand-in writes what it got as lines of JSON.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installBackupEntryCleanup, startStandIn } from "../../tests/helpers/backup-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Outcome } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GENEROUS_MS, pause } from "../../tests/helpers/push-entry.js";

installBackupEntryCleanup();

/** The values that the stand-in wrote, after checking that it ended by itself with 0 and wrote nothing on stderr. */
function said({ out, ...rest }: Outcome): unknown[] {
  expect(rest).toEqual({ code: 0, signal: null, err: "" });
  return out
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as unknown);
}

describe("BE11 what the entry file gives runBackupCommand", { timeout: GENEROUS_MS }, () => {
  it("exactly the fields of BackupCommandIo", async () => {
    const { command } = startStandIn("say(Object.keys(io).sort()); return 0;");
    expect(said(await command.outcome)).toEqual([["args", "env", "err", "now", "out", "repoDir"]]);
  });

  it("args are the arguments given, and env has a variable set by the test", async () => {
    const { command } = startStandIn("say(io.args); say(io.env.SYNTHETIC_MARK); return 0;", {
      args: ["--one", "two words", ""],
      env: { SYNTHETIC_MARK: "synthetic value" },
    });
    expect(said(await command.outcome)).toEqual([["--one", "two words", ""], "synthetic value"]);
  });

  it("repoDir is the directory of the copy, not the working directory", async () => {
    const { copy, command } = startStandIn("say(io.repoDir); say(process.cwd()); return 0;");
    const [repoDir, cwd] = said(await command.outcome);
    expect(repoDir).toBe(copy.root);
    expect(cwd).not.toBe(copy.root);
  });

  it("two calls of now, 50 ms apart, give two valid times: the second is later, and both are between the start and the end of the process", async () => {
    const from = Date.now();
    const { command } = startStandIn(`
      const first = io.now();
      await pause(50);
      const second = io.now();
      say([first instanceof Date, second instanceof Date]);
      say([first.getTime(), second.getTime()]);
      return 0;
    `);
    const [dates, times] = said(await command.outcome);
    const to = Date.now();
    expect(dates).toEqual([true, true]);
    const [first, second] = times as [number, number]; // an invalid time is null in JSON
    expect(first).toBeGreaterThanOrEqual(from);
    expect(second).toBeGreaterThan(first);
    expect(second).toBeLessThanOrEqual(to);
  });
});

describe("BE11 how the entry file ends", { timeout: GENEROUS_MS }, () => {
  it.each([0, 1, 2])("the result %i becomes the exit code", async (code) => {
    const { command } = startStandIn(`return ${String(code)};`);
    expect(await command.outcome).toEqual({ code, signal: null, out: "", err: "" });
  });

  it.each([
    { reader: "a reader that reads at once", waitMs: 0 },
    { reader: "a slow reader", waitMs: 1_500 },
  ])(
    "with 1 MiB of lines on each output just before the result, every line arrives at $reader",
    async ({ waitMs }) => {
      const LINES = 1_024;
      const LINE_LENGTH = 1_023; // and a line feed
      const { command } = startStandIn(`
      for (let n = 0; n < ${String(LINES)}; n += 1) {
        io.out(("out " + n + " ").padEnd(${String(LINE_LENGTH)}, "x"));
        io.err(("err " + n + " ").padEnd(${String(LINE_LENGTH)}, "x"));
      }
      return 2;
    `);
      if (waitMs > 0) {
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
    },
  );
});
