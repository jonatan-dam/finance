// T102 check command: the directory `data` (src/check-command/SPEC.md § Order of a command, step 8, § Failures; criteria
// CG6 and CG10). The refusals of CG10 with a directory that does not exist are in run.refusals.test.ts and
// run.transfers.refusals.test.ts. All files are synthetic.
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  DATA_NOT_LOADED,
  ioOf,
  machine,
  PREFIX,
  UNEXPECTED,
} from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BROKEN_DATA,
  DATA_MARK,
  dataDirOf,
  filesIn,
  interestOf,
  writeData,
} from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { matchDays, OPTION_LISTS } from "../../tests/helpers/check-transfers.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MARK } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { openFilesUnder, removeTempDirs } from "../../tests/helpers/files.js";
import { runCheckCommand } from "./index.js";

afterEach(removeTempDirs);

/** The data of K1: without an error of the tax card, the code is 0. */
const K1 = { "acc-003": "B1", "acc-004": "B4" };
const INTERESTS = [
  { interest: "with interest amounts", edits: [interestOf(10_000_000, 15_000_000)] },
  { interest: "without interest amounts", edits: [] },
];

describe("CG6 data/ that cannot be loaded", () => {
  it.each(BROKEN_DATA.flatMap((b) => INTERESTS.map((i) => ({ ...b, ...i }))))(
    "$name, $interest: the error and 2, the other lines stay, and no line holds a marker",
    async ({ apply, edits }) => {
      const setup = await machine({ data: K1, edits: [matchDays(3), ...edits], marked: true });
      const dataDir = dataDirOf(setup);
      expect(dataDir).toContain(MARK.path);
      const markers = [MARK.path, DATA_MARK];
      for (const args of OPTION_LISTS) {
        const good = await command(setup, { args, dataDir, markers });
        expect(good.code).toBe(0);
        apply(dataDir);
        const broken = await command(setup, { args, dataDir, markers });
        expect(broken, args.join(" ")).toEqual({
          code: 2,
          out: [...good.out.slice(0, -1), DATA_NOT_LOADED],
          err: [],
        });
        // Good files again for the next options.
        writeData(dataDir);
      }
    },
  );
});

describe("CG10 reading io.dataDir throws", () => {
  it.each([
    { name: "with accounts", accounts: undefined },
    { name: "with no account in the config", accounts: [] },
  ])("$name: 1, only `unexpected error`, and nothing on stdout", async ({ accounts }) => {
    const setup = await machine({
      data: K1,
      ...(accounts === undefined ? {} : { accounts }),
    });
    const { io, out, err } = ioOf(setup);
    const broken = Object.defineProperty({ ...io }, "dataDir", {
      get: () => {
        throw new Error("synthetic failure THROWMARK");
      },
    });
    expect(await runCheckCommand(broken)).toBe(1);
    expect({ out, err }).toEqual({ out: [], err: [`${PREFIX}${UNEXPECTED}`] });
    expect(openFilesUnder(setup.dataDir)).toEqual([]);
  });
});

describe("CG10 the files of data/", () => {
  it("a command changes, adds and removes none of them, with every combination of the options", async () => {
    const setup = await machine({ data: K1, edits: [interestOf(10_000_000, 15_000_000)] });
    const dataDir = dataDirOf(setup);
    const before = filesIn(dataDir);
    // facts.json, the directory tax and the file of one year.
    expect(before).toHaveLength(3);
    for (const args of OPTION_LISTS) {
      const { out } = await command(setup, { args, dataDir });
      expect(out.at(-1)).toMatch(/^tax card: gap computed/);
      expect(filesIn(dataDir), args.join(" ")).toEqual(before);
    }
  });

  it("a directory that does not exist is not made", async () => {
    const setup = await machine({ data: K1 });
    const dataDir = `${dataDirOf(setup)}-none`;
    expect((await command(setup, { dataDir })).out.at(-1)).toBe(DATA_NOT_LOADED);
    expect(existsSync(dataDir)).toBe(false);
  });
});
