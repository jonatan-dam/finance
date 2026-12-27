// T095 check command: --show-transfers with the entry file (src/check-command/SPEC.md § Entry file, Terminal; criterion
// CT11; examples K19, K20 and K22). Each test starts main.ts as a child process from a new, unrelated working directory
// and compares the whole output. All values are synthetic.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { machine } from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  copyCheck,
  ready,
  refusedWith,
  runCheckEntry,
  runWithStdoutTo,
} from "../../tests/helpers/check-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { matchDays, TRANSFERS_NEED_TERMINAL } from "../../tests/helpers/check-transfers.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Setup } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GENEROUS_MS, installEntryCleanup } from "../../tests/helpers/push-entry.js";

installEntryCleanup();

describe("CT11 --show-transfers without a terminal as stdout gives K22", {
  timeout: GENEROUS_MS,
}, () => {
  const { out: NOTHING, ...REFUSED } = refusedWith(TRANSFERS_NEED_TERMINAL);

  for (const hasStore of [true, false]) {
    const stored = hasStore ? "with the store of K22" : "with a store path that names no file";
    /** Also checks that the command has not made the store file. */
    const withSetup = async (
      run: (setup: Setup, args: readonly string[]) => Promise<void>,
    ): Promise<void> => {
      const { setup, args, expected } = await ready("K22");
      expect(expected).toEqual({ ...REFUSED, out: NOTHING });
      const used = hasStore ? setup : await machine({ edits: [matchDays(3)] });
      expect(existsSync(used.storePath)).toBe(hasStore);
      await run(used, args);
      expect(existsSync(used.storePath), "the store file exists").toBe(hasStore);
    };

    it(`a pipe, ${stored}`, () =>
      withSetup(async (setup, args) => {
        expect(await runCheckEntry(setup, { args })).toEqual({ ...REFUSED, out: NOTHING });
      }));

    it(`a regular file, ${stored}: the file stays empty`, () =>
      withSetup(async (setup, args) => {
        const file = join(tempDir(), "stdout.txt");
        expect(await runWithStdoutTo(file, setup, args)).toEqual(REFUSED);
        expect(readFileSync(file, "utf8")).toBe(NOTHING);
      }));

    it(`/dev/null, ${stored}`, () =>
      withSetup(async (setup, args) => {
        expect(await runWithStdoutTo("/dev/null", setup, args)).toEqual(REFUSED);
      }));
  }
});

describe("CT11 the transfers in the output of the entry file", { timeout: GENEROUS_MS }, () => {
  it("K19: the repository's own main.ts gives its lines and 0 through a pipe", async () => {
    const { setup, args, expected } = await ready("K19");
    expect(await runCheckEntry(setup, { args })).toEqual(expected);
  });

  it("K20: in a copy that sets isTTY to true while the index file is loaded, its lines and 0", async () => {
    const { setup, args, expected } = await ready("K20");
    const index = `
export { runCheckCommand } from "./command.js";
process.stdout.isTTY = true;
`;
    const { main } = copyCheck({ index });
    expect(await runCheckEntry(setup, { main, args })).toEqual(expected);
  });
});
