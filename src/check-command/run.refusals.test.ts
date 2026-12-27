// T093 check command: refusals and "no account" (src/check-command/SPEC.md § Order of a command, § Messages; criteria
// CK2 to CK5). Every refusal is tried on a store with data that would give two lines and code 2. `command` checks after
// every code 1 that nothing is on stdout, that no row changed and that no marker is in a line; the directories of the
// setup carry a marker in their names.
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  configure,
  DEFAULT_ACCOUNTS,
  machine,
  NEEDS_TERMINAL,
  NO_ACCOUNT,
  NO_CARD_INTEREST,
  type Over,
  type Ran,
  SHOW,
  toleranceOf,
  USAGE,
} from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { missingDataDir } from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MARK, putSecret, type Setup } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { userVersion, withRaw } from "../../tests/helpers/scenarios.js";
import { configPathFromEnv, formatConfigIssues, loadConfig } from "../config/index.js";

afterEach(removeTempDirs);

const ARGUMENT = "argmark-ck2x";
const MARKERS = [ARGUMENT, MARK.path];
/** The data of K2: without a refusal, code 2, three lines of accounts, that of the transfers and that of the tax card. */
const K2 = { "acc-003": "B3", "acc-004": "B2" };

const configUnset = (): readonly string[] => {
  const path = configPathFromEnv({});
  return path.ok ? [] : formatConfigIssues(path.error).split("\n");
};
const configIssues = ({ configPath }: Setup): readonly string[] => {
  const loaded = loadConfig(configPath);
  return loaded.ok ? [] : formatConfigIssues(loaded.error).split("\n");
};

// ---- CK2 ----

describe("CK2 arguments", () => {
  const REFUSED: readonly (readonly string[])[] = [
    ["--show-amount"],
    [SHOW, SHOW],
    [`${SHOW}=1`],
    [""],
    [SHOW, "x"],
    ["x", SHOW],
    [ARGUMENT],
    [`${SHOW}=${ARGUMENT}`],
    [SHOW, ARGUMENT],
  ];

  it.each(REFUSED.map((args) => [JSON.stringify(args), args] as const))(
    "%s: 1 and the usage line, also without a terminal and without FINANCE_CONFIG",
    async (_name, args) => {
      const setup = await machine({ data: K2, marked: true });
      for (const stdoutIsTerminal of [true, false])
        for (const env of [setup.env, { ...setup.env, FINANCE_CONFIG: undefined }, {}]) {
          const ran = await command(setup, { args, stdoutIsTerminal, env, markers: MARKERS });
          expect(ran).toEqual({ code: 1, out: [], err: [USAGE] });
        }
    },
  );

  it.each(REFUSED.map((args) => [JSON.stringify(args), args] as const))(
    "CG10 %s: the same when the directory data does not exist",
    async (_name, args) => {
      const setup = await machine({ data: K2 });
      const ran = await command(setup, { args, dataDir: missingDataDir(setup) });
      expect(ran).toEqual({ code: 1, out: [], err: [USAGE] });
    },
  );
});

// ---- CK3 ----

describe("CK3 the terminal", () => {
  it("--show-amounts without one: 1 and the message, also with both variables unset", async () => {
    const setup = await machine({ data: K2 });
    const { FINANCE_CONFIG, FINANCE_SECRETS_DIR } = setup.env;
    for (const env of [{ FINANCE_CONFIG, FINANCE_SECRETS_DIR }, { FINANCE_SECRETS_DIR }, {}]) {
      const ran = await command(setup, { args: [SHOW], stdoutIsTerminal: false, env });
      expect(ran).toEqual({ code: 1, out: [], err: [NEEDS_TERMINAL] });
    }
  });

  it("with a valid config and secrets, no store file is made", async () => {
    const setup = await machine();
    const ran = await command(setup, { args: [SHOW], stdoutIsTerminal: false });
    expect(ran.err).toEqual([NEEDS_TERMINAL]);
    expect(existsSync(setup.storePath)).toBe(false);
  });

  it("without the option, the lines and the code are the same with and without a terminal", async () => {
    const setup = await machine({ data: K2 });
    const withTerminal = await command(setup, { stdoutIsTerminal: true });
    expect(withTerminal).toMatchObject({ code: 2, err: [] });
    expect(withTerminal.out).toHaveLength(5);
    expect(await command(setup, { stdoutIsTerminal: false })).toEqual(withTerminal);
  });
});

// ---- CK4 ----

type Cause = {
  readonly name: string;
  /** Two causes that share one of these are not tried together. */
  readonly groups: readonly string[];
  /** Brings the cause about on the machine, and gives what it changes in `io`. */
  readonly apply: (setup: Setup) => Over;
  /** The lines of the message; those about the config are worked out from the config itself. */
  readonly message: string | ((setup: Setup) => readonly string[]);
};

const secretCause = (name: string, content: string | null, message: string): Cause => ({
  name: content === null ? `a missing ${name}` : `a ${name} of ${String(content.length / 2)} bytes`,
  groups: [name],
  apply: (setup) => {
    if (content === null) rmSync(join(setup.secretsDir, name));
    else putSecret(setup, name, content);
    return {};
  },
  message: `secret "${name}": ${message}`,
});
const storeCause = (name: string, kind: string, apply: (setup: Setup) => void): Cause => ({
  name,
  groups: ["store"],
  apply: (setup) => {
    apply(setup);
    return {};
  },
  message: `store: ${kind}`,
});

/** Every cause in the order in which the command must find it (§ Order of a command). */
const CAUSES: readonly Cause[] = [
  {
    name: "an unknown argument",
    groups: ["arguments"],
    apply: () => ({ args: [SHOW, ARGUMENT] }),
    message: USAGE,
  },
  {
    name: "--show-amounts without a terminal",
    groups: ["terminal"],
    apply: () => ({ args: [SHOW], stdoutIsTerminal: false }),
    message: NEEDS_TERMINAL,
  },
  {
    name: "FINANCE_CONFIG not set",
    groups: ["config"],
    apply: () => ({ env: { FINANCE_CONFIG: undefined } }),
    message: configUnset,
  },
  {
    name: "a config that is not valid",
    groups: ["config"],
    apply: (setup) => {
      const noBanks = { banks: [], version: 0 };
      configure(setup, DEFAULT_ACCOUNTS, toleranceOf(-1), (doc) => Object.assign(doc, noBanks));
      return {};
    },
    message: configIssues,
  },
  {
    name: "FINANCE_SECRETS_DIR not set",
    groups: ["secrets directory"],
    apply: () => ({ env: { FINANCE_SECRETS_DIR: undefined } }),
    message: "secrets directory: FINANCE_SECRETS_DIR is not set",
  },
  {
    name: "a secrets directory inside repoDir",
    groups: ["secrets directory"],
    apply: ({ secretsDir }) => ({ repoDir: dirname(secretsDir) }),
    message: "secrets directory: must be outside this repository",
  },
  secretCause("store-path", null, "file not found"),
  secretCause("store-key", null, "file not found"),
  secretCause("store-key", "7".repeat(62), "must be a key of the right length in hex digits"),
  {
    name: "a wrong store key",
    groups: ["store-key", "store"],
    apply: (setup) => {
      putSecret(setup, "store-key", "8".repeat(64));
      return {};
    },
    message: "store: wrong-key",
  },
  storeCause("a store file that is not a database", "open-failed", ({ storePath }) => {
    writeFileSync(storePath, "SYNTHETIC text, not a database. ".repeat(100));
  }),
  storeCause("a store file of a newer version", "schema-too-new", ({ storePath }) => {
    const newer = userVersion(storePath) + 1;
    withRaw(storePath, (db) => {
      db.exec(`PRAGMA user_version = ${String(newer)}`);
    });
  }),
  storeCause("a store file of version 0 with a table", "corrupt", ({ storePath }) => {
    rmSync(storePath);
    withRaw(storePath, (db) => {
      db.exec("CREATE TABLE synthetic (id TEXT)");
    });
  }),
];
const named = (name: string): Cause => {
  const found = CAUSES.find((cause) => cause.name === name);
  if (found === undefined) throw new Error(`no cause ${name}`);
  return found;
};

/** A command on a machine with these causes. What the first one changes in `io` wins. */
async function refusedBy(causes: readonly Cause[]): Promise<{ setup: Setup; ran: Ran }> {
  const setup = await machine({ data: K2, marked: true });
  let over: Over = {};
  let env = setup.env;
  for (const cause of [...causes].reverse()) {
    const { env: changed, ...rest } = cause.apply(setup);
    over = { ...over, ...rest };
    env = { ...env, ...changed };
  }
  return { setup, ran: await command(setup, { ...over, env, markers: MARKERS }) };
}
const messageOf = ({ message }: Cause, setup: Setup): readonly string[] =>
  typeof message === "string" ? [message] : message(setup);

describe("CK4 every refusal", () => {
  it.each(CAUSES.map((cause) => [cause.name, cause] as const))(
    "%s: 1, its message only, and nothing on stdout",
    async (_name, cause) => {
      const { setup, ran } = await refusedBy([cause]);
      const message = messageOf(cause, setup);
      expect(message).not.toEqual([]);
      expect(ran).toEqual({ code: 1, out: [], err: message });
    },
  );

  it("without any cause the same command gives its lines, so the refusals above are due to their cause", async () => {
    const { ran } = await refusedBy([]);
    expect(ran).toMatchObject({ code: 2, err: [] });
    expect(ran.out).toHaveLength(5);
  });

  it("a config with several errors gives one line for each, every one with the prefix", async () => {
    const { setup, ran } = await refusedBy([named("a config that is not valid")]);
    expect(ran.err).toEqual(configIssues(setup));
    expect(ran.err.length).toBeGreaterThanOrEqual(2);
  });
});

describe("CG10 every refusal when the directory data does not exist", () => {
  const NO_DATA: Cause = {
    name: "no directory data",
    groups: [],
    apply: (setup) => ({ dataDir: missingDataDir(setup) }),
    message: "no message: it is no refusal",
  };

  it.each(CAUSES.map((cause) => [cause.name, cause] as const))(
    "%s: 1, its message only, and nothing on stdout",
    async (_name, cause) => {
      const { setup, ran } = await refusedBy([cause, NO_DATA]);
      expect(ran).toEqual({ code: 1, out: [], err: messageOf(cause, setup) });
    },
  );
});

describe("CK4 with two causes,the first one in § Order of a command is reported", () => {
  const PAIRS = CAUSES.flatMap((first, i) =>
    CAUSES.slice(i + 1)
      .filter(({ groups }) => !groups.some((group) => first.groups.includes(group)))
      .map((second) => [first.name, second.name, first, second] as const),
  );

  it.each(PAIRS)("%s, before %s", async (_first, _second, first, second) => {
    const { setup, ran } = await refusedBy([first, second]);
    expect(ran).toEqual({ code: 1, out: [], err: messageOf(first, setup) });
  });
});

// ---- CK5 ----

describe("CK5 no account in the config", () => {
  const NOTHING = { code: 0, out: [NO_ACCOUNT, NO_CARD_INTEREST], err: [] };

  it("that line and the one of the tax card, nothing on stderr and 0, with and without the option, and no store file is made", async () => {
    const setup = await machine({ accounts: [] });
    for (const args of [[], [SHOW]])
      for (const env of [setup.env, { ...setup.env, FINANCE_SECRETS_DIR: undefined }])
        expect(await command(setup, { args, env })).toEqual(NOTHING);
    expect(existsSync(setup.storePath)).toBe(false);
  });

  it("comes before every refusal about the secrets and the store", async () => {
    const later = CAUSES.slice(CAUSES.indexOf(named("FINANCE_SECRETS_DIR not set")));
    expect(later).toHaveLength(9);
    for (const cause of later) {
      const setup = await machine({ accounts: [], data: K2 });
      const { env, ...over } = cause.apply(setup);
      const ran = await command(setup, { ...over, env: { ...setup.env, ...env } });
      expect(ran, cause.name).toEqual(NOTHING);
    }
  });

  it("comes after the refusals of the arguments and the terminal", async () => {
    const setup = await machine({ accounts: [] });
    const refusals: readonly (readonly [Over, string])[] = [
      [{ args: [ARGUMENT] }, USAGE],
      [{ args: [SHOW], stdoutIsTerminal: false }, NEEDS_TERMINAL],
    ];
    for (const [over, message] of refusals)
      expect(await command(setup, over)).toEqual({ code: 1, out: [], err: [message] });
  });
});
