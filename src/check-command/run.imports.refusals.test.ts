// T107 check command: the arguments, the terminal and "no account" with --show-imports (src/check-command/SPEC.md § Order
// of a command, steps 1, 2 and 4; § Messages; criteria CP2 to CP4). The store has data that would give lines and code 2.
// `command` checks after every code 1 that nothing is on stdout, that no row changed and that no marker is in a line
// (tests/helpers/check-command.ts).
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  machine,
  NEEDS_TERMINAL,
  NO_ACCOUNT,
  SHOW,
  SHOW_IMPORTS,
  SHOW_TRANSFERS,
} from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_OPTION_LISTS,
  IMPORT_LISTS,
  IMPORTS_NEED_TERMINAL,
} from "../../tests/helpers/check-imports.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { interestOf, missingDataDir } from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { matchDays, TRANSFERS_NEED_TERMINAL } from "../../tests/helpers/check-transfers.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MARK } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";

afterEach(removeTempDirs);

/** The data of K2, with the section `reconcile`: without a refusal, the code is 2. */
const K2 = { data: { "acc-003": "B3", "acc-004": "B2" }, edits: [matchDays(3)] };

describe("CP2 arguments", () => {
  const ARGUMENT = "argmark-cp2x";
  const USAGE_LINE = "usage: [--show-amounts] [--show-transfers] [--show-imports]";
  const REFUSED: readonly (readonly string[])[] = [
    ["--show-import"],
    ["--show-imports=1"],
    [SHOW_IMPORTS, SHOW_IMPORTS],
    [SHOW_IMPORTS, "x"],
    ["x", SHOW_IMPORTS],
    [SHOW, SHOW_TRANSFERS, SHOW_IMPORTS, SHOW],
    [SHOW_IMPORTS, SHOW, SHOW_TRANSFERS, SHOW_IMPORTS],
    [SHOW_IMPORTS, ARGUMENT],
    [`${SHOW_IMPORTS}=${ARGUMENT}`],
  ];

  it.each(REFUSED.map((args) => [JSON.stringify(args), args] as const))(
    "%s: 1 and the usage line, also without a terminal and without FINANCE_CONFIG",
    async (_name, args) => {
      const setup = await machine({ ...K2, marked: true });
      for (const stdoutIsTerminal of [true, false])
        for (const env of [setup.env, { ...setup.env, FINANCE_CONFIG: undefined }]) {
          const markers = [ARGUMENT, MARK.path];
          const ran = await command(setup, { args, stdoutIsTerminal, env, markers });
          expect(ran).toEqual({ code: 1, out: [], err: [USAGE_LINE] });
        }
    },
  );
});

describe("CP3 the terminal", () => {
  const MESSAGES: Readonly<Record<string, string>> = {
    [SHOW]: NEEDS_TERMINAL,
    [SHOW_TRANSFERS]: TRANSFERS_NEED_TERMINAL,
    [SHOW_IMPORTS]: IMPORTS_NEED_TERMINAL,
  };
  const CASES = IMPORT_LISTS.map((args) => ({ args, message: MESSAGES[args[0] ?? ""] ?? "" }));

  if (new Set(CASES.map(({ args }) => args.join(" "))).size !== 11)
    throw new Error("the cases must be the 11 lists with --show-imports");

  it.each(CASES)(
    "$args without one: 1 and only `$message`, also with both variables unset and without a directory data",
    async ({ args, message }) => {
      const setup = await machine(K2);
      for (const env of [setup.env, {}])
        for (const over of [{}, { dataDir: missingDataDir(setup) }]) {
          const ran = await command(setup, { ...over, args, stdoutIsTerminal: false, env });
          expect(ran).toEqual({ code: 1, out: [], err: [message] });
        }
      // With a terminal the same arguments are accepted.
      expect(await command(setup, { args })).toMatchObject({ code: 2, err: [] });
    },
  );

  it.each(CASES)(
    "$args without one, with a valid config and secrets: no store file is made",
    async ({ args, message }) => {
      const setup = await machine({ edits: K2.edits });
      const ran = await command(setup, { args, stdoutIsTerminal: false });
      expect(ran).toEqual({ code: 1, out: [], err: [message] });
      expect(existsSync(setup.storePath)).toBe(false);
    },
  );
});

describe("CP4 no account in the config", () => {
  it.each([
    { name: "a gap of the tax card", missing: false, code: 0, start: "tax card: gap computed" },
    { name: "no directory data", missing: true, code: 2, start: "tax card: error, " },
  ])(
    "$name: the same lines and code $code as without --show-imports, also without FINANCE_SECRETS_DIR, and no store file is made",
    async ({ missing, code, start }) => {
      const edits = [matchDays(3), interestOf(10_000_000, 15_000_000)];
      const setup = await machine({ accounts: [], edits });
      const over = missing ? { dataDir: missingDataDir(setup) } : {};
      for (const args of ALL_OPTION_LISTS)
        for (const env of [setup.env, { ...setup.env, FINANCE_SECRETS_DIR: undefined }]) {
          const without = args.filter((option) => option !== SHOW_IMPORTS);
          const usual = await command(setup, { ...over, args: without, env });
          expect(usual.code).toBe(code);
          expect(usual.out).toEqual([NO_ACCOUNT, expect.stringContaining(start)]);
          expect(await command(setup, { ...over, args, env }), args.join(" ")).toEqual(usual);
        }
      expect(existsSync(setup.storePath)).toBe(false);
    },
  );
});
