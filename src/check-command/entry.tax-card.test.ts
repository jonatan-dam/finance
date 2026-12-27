// T102 check command: `data` with the entry file (src/check-command/SPEC.md § Entry file, step 4; criterion CG11;
// examples K1, K26, K27 and K32). Each test starts main.ts as a child process from another working directory and compares
// the whole output. All values are synthetic; of the repository's own data/ no value is in an expected line.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { NO_CARD_INTEREST } from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { copyCheck, ready, runCheckEntry, startStandIn } from "../../tests/helpers/check-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GENEROUS_MS, installEntryCleanup } from "../../tests/helpers/push-entry.js";

installEntryCleanup();

/** A working directory with a directory `data` of its own, which cannot be loaded. */
function otherDirectory(): string {
  const cwd = tempDir();
  mkdirSync(join(cwd, "data"));
  writeFileSync(join(cwd, "data", "facts.json"), "SYNTHETIC, not JSON");
  return cwd;
}

describe("CG11 the directory data of the entry file", { timeout: GENEROUS_MS }, () => {
  it("dataDir is the directory data of the copy, not that of the working directory", async () => {
    const cwd = otherDirectory();
    const { copy, command } = startStandIn("say(io.dataDir); return 0;", { cwd });
    const { out } = await command.outcome;
    expect(JSON.parse(out)).toBe(join(copy.root, "data"));
  });

  it("K26: a copy with the synthetic data gives its lines and 0 through a pipe", async () => {
    const { setup, args, expected, data } = await ready("K26");
    const { main } = copyCheck({ data });
    expect(await runCheckEntry(setup, { main, args, cwd: otherDirectory() })).toEqual(expected);
  });

  it("K27: a copy that sets isTTY to true while the index file is loaded gives the amounts", async () => {
    const { setup, args, expected, data } = await ready("K27");
    const index = `
export { runCheckCommand } from "./command.js";
process.stdout.isTTY = true;
`;
    const { main } = copyCheck({ index, data });
    expect(await runCheckEntry(setup, { main, args, cwd: otherDirectory() })).toEqual(expected);
  });

  it("K32: a copy without the directory data gives the error and 2", async () => {
    const { setup, args, expected, data } = await ready("K32");
    expect(data).toBe("missing");
    const { main } = copyCheck({ data });
    expect(await runCheckEntry(setup, { main, args, cwd: otherDirectory() })).toEqual(expected);
  });

  it("K1: the repository's own main.ts gives its lines, the last one for a config without interest amounts", async () => {
    const { setup, args, expected } = await ready("K1");
    expect(expected.out.endsWith(`\n${NO_CARD_INTEREST}\n`)).toBe(true);
    expect(await runCheckEntry(setup, { args, cwd: otherDirectory() })).toEqual(expected);
  });
});
