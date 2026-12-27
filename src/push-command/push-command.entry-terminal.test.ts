// T114 entry file of the push command: whether stdout is a terminal (src/push-command/SPEC.md § Entry file, step 5;
// acceptance criterion BA10). main.ts with its stdout to a pipe, and a copy of the program with a stand-in for the
// module's index file that writes what it got. That a real terminal is accepted is checked by hand (H15).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { TERMINAL_MESSAGE } from "../../tests/helpers/push-balance.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  copyProgram,
  GENEROUS_MS,
  installEntryCleanup,
  ownLines,
  runPush,
  setUpEntry,
} from "../../tests/helpers/push-entry.js";

installEntryCleanup();

describe("BA10 main.ts with its stdout to a pipe", { timeout: GENEROUS_MS }, () => {
  it("refuses --show-amounts with 1 and the terminal message, and writes nothing on stdout", async () => {
    const ran = await runPush(setUpEntry(), { args: ["--show-amounts"] });
    expect(ran).toMatchObject({ code: 1, signal: null, out: "" });
    expect(ownLines(ran.err)).toEqual([TERMINAL_MESSAGE]);
  });
});

/** Runs a copy of the program whose `runPushCommand` writes one value about its `io`, after the line `before`. */
async function said(value: string, before = ""): Promise<unknown> {
  const copy = tempDir();
  const main = copyProgram(copy);
  writeFileSync(
    join(copy, "src/push-command/index.ts"),
    `${before}
export async function runPushCommand(io) {
  io.out(JSON.stringify([${value}]));
  return 0;
}
`,
  );
  // The copy has no packages, and this stand-in needs no client.
  writeFileSync(
    join(copy, "src/actual-sync/index.ts"),
    "export const createActualClient = () => { throw new Error('synthetic'); };\n",
  );
  const { out, ...rest } = await runPush(setUpEntry(), { main, args: [] });
  expect(rest).toEqual({ code: 0, signal: null, err: "" });
  return JSON.parse(out) as unknown;
}

describe("BA10 stdoutIsTerminal is `process.stdout.isTTY === true`", {
  timeout: GENEROUS_MS,
}, () => {
  it.each([
    { set: "true", before: "process.stdout.isTTY = true;", is: true },
    { set: "false", before: "process.stdout.isTTY = false;", is: false },
    { set: "1", before: "process.stdout.isTTY = 1;", is: false },
    { set: "nothing, on a pipe", before: "", is: false },
  ])("set to $set, it is $is", async ({ before, is }) => {
    expect(await said("io.stdoutIsTerminal", before)).toEqual([is]);
  });

  it("the entry file gives exactly the fields of PushCommandIo", async () => {
    const fields = ["args", "createClient", "env", "err", "out", "repoDir"];
    expect(await said("Object.keys(io).sort()")).toEqual([
      [...fields, "stdoutIsTerminal", "stopped"],
    ]);
  });
});
