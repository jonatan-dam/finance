// T095 check command: the arguments, the terminal and "no account" with --show-transfers (src/check-command/SPEC.md
// § Order of a command, steps 1, 2 and 4; § Messages; criteria CT2 to CT4). The store has data that would give lines and
// code 2. `command` checks after every code 1 that nothing is on stdout, that no row changed and that no marker is in a
// line (tests/helpers/check-command.ts).
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  machine,
  NEEDS_TERMINAL,
  NO_ACCOUNT,
  NO_CARD_INTEREST,
  SHOW,
  SHOW_TRANSFERS,
  USAGE,
} from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { missingDataDir } from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  matchDays,
  OPTION_LISTS,
  TRANSFERS_NEED_TERMINAL,
} from "../../tests/helpers/check-transfers.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MARK } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";

afterEach(removeTempDirs);

/** The data of K2, with the section `reconcile`: without a refusal, the code is 2. */
const K2 = { data: { "acc-003": "B3", "acc-004": "B2" }, edits: [matchDays(3)] };

describe("CT2 arguments", () => {
  const ARGUMENT = "argmark-ct2x";
  const REFUSED: readonly (readonly string[])[] = [
    ["--show-transfer"],
    [`${SHOW_TRANSFERS}=1`],
    [SHOW_TRANSFERS, SHOW_TRANSFERS],
    [SHOW_TRANSFERS, "x"],
    ["x", SHOW_TRANSFERS],
    [SHOW, SHOW_TRANSFERS, SHOW],
    [SHOW_TRANSFERS, SHOW, SHOW_TRANSFERS],
    [SHOW, SHOW_TRANSFERS, "x"],
    [SHOW_TRANSFERS, ""],
    [SHOW_TRANSFERS, ARGUMENT],
    [`${SHOW_TRANSFERS}=${ARGUMENT}`],
  ];

  it("the usage line names the three options", async () => {
    const { err } = await command(await machine(K2), { args: ["x"] });
    expect(err).toEqual(["usage: [--show-amounts] [--show-transfers] [--show-imports]"]);
  });

  it.each(REFUSED.map((args) => [JSON.stringify(args), args] as const))(
    "%s: 1 and the usage line, also without a terminal and without FINANCE_CONFIG",
    async (_name, args) => {
      const setup = await machine({ ...K2, marked: true });
      for (const stdoutIsTerminal of [true, false])
        for (const env of [setup.env, { ...setup.env, FINANCE_CONFIG: undefined }, {}]) {
          const markers = [ARGUMENT, MARK.path];
          const ran = await command(setup, { args, stdoutIsTerminal, env, markers });
          expect(ran).toEqual({ code: 1, out: [], err: [USAGE] });
        }
    },
  );
});

describe("CT3 the terminal", () => {
  /** With both options, the message names the first one. */
  const CASES = [
    { args: [SHOW_TRANSFERS], message: TRANSFERS_NEED_TERMINAL },
    { args: [SHOW_TRANSFERS, SHOW], message: TRANSFERS_NEED_TERMINAL },
    { args: [SHOW, SHOW_TRANSFERS], message: NEEDS_TERMINAL },
  ];

  it.each(CASES)(
    "$args without one: 1 and only `$message`, also with both variables unset",
    async ({ args, message }) => {
      const setup = await machine(K2);
      const { FINANCE_CONFIG, FINANCE_SECRETS_DIR } = setup.env;
      for (const env of [{ FINANCE_CONFIG, FINANCE_SECRETS_DIR }, { FINANCE_SECRETS_DIR }, {}]) {
        const ran = await command(setup, { args, stdoutIsTerminal: false, env });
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

  it.each(CASES)(
    "CG10 $args without one, when the directory data does not exist: 1 and only `$message`",
    async ({ args, message }) => {
      const setup = await machine(K2);
      const dataDir = missingDataDir(setup);
      const ran = await command(setup, { args, stdoutIsTerminal: false, dataDir });
      expect(ran).toEqual({ code: 1, out: [], err: [message] });
    },
  );
});

describe("CT4 no account in the config", () => {
  it.each([
    { section: "with the section", edits: K2.edits },
    { section: "without the section", edits: [] },
  ])(
    "$section: that line and the one of the tax card, no line of the transfers, and 0 with every option, also without FINANCE_SECRETS_DIR, and no store file is made",
    async ({ edits }) => {
      const setup = await machine({ accounts: [], edits });
      for (const args of OPTION_LISTS)
        for (const env of [setup.env, { ...setup.env, FINANCE_SECRETS_DIR: undefined }])
          expect(await command(setup, { args, env }), args.join(" ")).toEqual({
            code: 0,
            out: [NO_ACCOUNT, NO_CARD_INTEREST],
            err: [],
          });
      expect(existsSync(setup.storePath)).toBe(false);
    },
  );
});
