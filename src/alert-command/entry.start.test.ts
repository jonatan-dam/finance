// T193 entry file of the alert command: starting it (src/alert-command/SPEC.md § Entry file, steps 1, 3 and 4, § Messages;
// acceptance criteria AE2, AE3, AE4 and AE11). Each test starts main.ts as a child process from a new, unrelated working
// directory and compares the whole output. X17 to X19 themselves are in entry.examples.test.ts.
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  LINE,
  listOf,
  NO_LIST,
  OUT,
  withoutMailServer,
} from "../../tests/helpers/alert-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  acceptingServer,
  type AlertStart,
  copyAlert,
  entryMachine,
  example,
  installAlertEntryCleanup,
  MAIN,
  NEEDS_FLAG,
  outcomeOf,
  refusedWith,
  runAlertEntry,
  UNSET,
  usePort,
} from "../../tests/helpers/alert-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { writeData } from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Setup } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ALL_UNSAFE, copyOnlyMain, EACH_UNSAFE } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { FLAG, GENEROUS_MS } from "../../tests/helpers/push-entry.js";

installAlertEntryCleanup();

/** Starts the command on a machine without a store file, and checks that it has not made one. */
async function runWithoutStore(change: (setup: Setup) => AlertStart = () => ({})) {
  const setup = await entryMachine({ store: false });
  const ran = await runAlertEntry(setup, change(setup));
  expect(existsSync(setup.storePath), "a store file was made").toBe(false);
  return ran;
}

describe("AE2 started without --disable-sigusr1", { timeout: GENEROUS_MS }, () => {
  const STARTS: readonly { readonly how: string; readonly start: AlertStart }[] = [
    { how: "no flag", start: {} },
    { how: "the flag only in NODE_OPTIONS", start: { env: { NODE_OPTIONS: FLAG } } },
    { how: "the flag only after the program file", start: { args: [FLAG] } },
  ];
  const ONLY_NEEDS_FLAG = refusedWith(NEEDS_FLAG);

  for (const { how, start } of STARTS) {
    /** This start, with more variables and arguments. */
    const run = (o: {
      readonly env?: Readonly<Record<string, string>>;
      readonly args?: readonly string[];
      readonly config?: boolean;
      readonly main?: string;
    }) =>
      runWithoutStore((setup) => ({
        main: o.main,
        nodeOptions: [],
        args: [...(start.args ?? []), ...(o.args ?? [])],
        env: { ...(o.config === false ? {} : setup.env), ...start.env, ...o.env },
      }));

    it(`${how}: gives 1, an empty stdout and on stderr only the line about the flag`, async () => {
      expect(await run({})).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: the same with an argument`, async () => {
      expect(await run({ args: ["--now"] })).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: the same without FINANCE_CONFIG`, async () => {
      expect(await run({ config: false })).toEqual(ONLY_NEEDS_FLAG);
    });

    it.each(EACH_UNSAFE)(`${how}: the same with $how`, async ({ env }) => {
      expect(await run({ env })).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: the same in a directory that holds no file of the app but main.ts`, async () => {
      expect(await run({ main: copyOnlyMain(MAIN) })).toEqual(ONLY_NEEDS_FLAG);
    });
  }
});

describe("AE3 started with the flag and with an unsafe environment", {
  timeout: GENEROUS_MS,
}, () => {
  const ONLY_UNSET = refusedWith(UNSET);

  for (const { how, env } of ALL_UNSAFE) {
    it(`${how}: gives 1, an empty stdout and on stderr only the line that names both variables`, async () => {
      const ran = await runWithoutStore((setup) => ({ env: { ...setup.env, ...env } }));
      expect(ran).toEqual(ONLY_UNSET);
    });
  }

  describe.each(EACH_UNSAFE)("$how", ({ env }) => {
    it("the same with an argument", async () => {
      const ran = await runWithoutStore((setup) => ({
        env: { ...setup.env, ...env },
        args: ["--now"],
      }));
      expect(ran).toEqual(ONLY_UNSET);
    });

    it("the same without FINANCE_CONFIG", async () => {
      expect(await runWithoutStore(() => ({ env }))).toEqual(ONLY_UNSET);
    });

    it("the same in a directory that holds no file of the app but main.ts", async () => {
      const ran = await runWithoutStore((setup) => ({
        main: copyOnlyMain(MAIN),
        env: { ...setup.env, ...env },
      }));
      expect(ran).toEqual(ONLY_UNSET);
    });
  });
});

describe("AE4 the repository's own main.ts, started from another working directory", {
  timeout: GENEROUS_MS,
}, () => {
  it("X19 with the repository's own `data` and without a connection to the server of the test", async () => {
    const server = await acceptingServer();
    const setup = await entryMachine();
    usePort(setup, server.port);
    expect(await runAlertEntry(setup)).toEqual(example("X19").outcome);
    expect(server.connections()).toBe(0);
  });

  it("an argument gives 1 with its message, which does not repeat it, and makes no store file", async () => {
    expect(await runWithoutStore(() => ({ args: ["--now"] }))).toEqual(refusedWith(LINE.arguments));
  });

  it("an unset FINANCE_CONFIG gives 1 with its message and makes no store file", async () => {
    const ran = await runWithoutStore(({ secretsDir }) => ({
      env: { FINANCE_SECRETS_DIR: secretsDir },
    }));
    expect(ran).toEqual(refusedWith("FINANCE_CONFIG is not set"));
  });

  it("a config without alerts.mail_server gives 1 with its message and makes no store file", async () => {
    const setup = await entryMachine({ store: false, edits: [withoutMailServer] });
    expect(await runAlertEntry(setup)).toEqual(refusedWith(LINE.noMailServer));
    expect(existsSync(setup.storePath)).toBe(false);
  });

  it("a secrets directory inside the repository gives 1 with its message and makes no store file", async () => {
    const ran = await runWithoutStore((setup) => ({
      env: { ...setup.env, FINANCE_SECRETS_DIR: repoPath("fixtures") },
    }));
    expect(ran).toEqual(refusedWith("secrets directory: must be outside this repository"));
  });
});

describe("AE4 a copy of the program", { timeout: GENEROUS_MS }, () => {
  const NO_DATA = outcomeOf({ out: [OUT.none], err: [LINE.data], exit: 2 });

  it("without `data` gives the line of step 10 and 2, also when the working directory has a valid `data`", async () => {
    const setup = await entryMachine();
    const { main } = copyAlert({ data: "missing" });
    expect(await runAlertEntry(setup, { main })).toEqual(NO_DATA);

    const cwd = tempDir();
    writeData(join(cwd, "data"));
    expect(await runAlertEntry(setup, { main, cwd })).toEqual(NO_DATA);
  });

  it("with `data` gives X19, also when the working directory has none", async () => {
    const { main } = copyAlert();
    expect(await runAlertEntry(await entryMachine(), { main })).toEqual(example("X19").outcome);
  });
});

describe("AE11 a file or package that the command needs is missing", {
  timeout: GENEROUS_MS,
}, () => {
  /** With `E` due and the accepting server: nothing is sent or saved either. */
  async function expectUnexpected(main: string): Promise<void> {
    const server = await acceptingServer();
    const setup = await entryMachine({ due: true });
    usePort(setup, server.port);
    expect(await runAlertEntry(setup, { main })).toEqual(refusedWith(LINE.unexpected));
    expect(server.connections()).toBe(0);
    expect(await listOf(setup)).toEqual(NO_LIST);
  }

  it("without the link to the packages: 1, an empty stdout and only `unexpected error`, with no path", async () => {
    await expectUnexpected(copyAlert({ packages: false }).main);
  });

  it("without src/tax: the same", async () => {
    const { root, main } = copyAlert();
    rmSync(join(root, "src/tax"), { recursive: true });
    await expectUnexpected(main);
  });
});
