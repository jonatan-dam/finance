// T192 alert command: refusals at the start (src/alert-command/SPEC.md § Order of a command, § Messages; criteria AC2 and
// AC3). Every refusal is tried on a machine where an alert is due and a condition is over, so that a command that goes on
// would send and save. `command` checks after every code 1 that nothing is on stdout, that no row changed and that no
// marker is in a line; the directories of the setup carry a marker in their names.
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  alertMachine,
  alertsOf,
  command,
  E_DUE,
  LINE,
  type Over,
  OUT,
  PASSWORD,
  type Run,
  S,
  withoutMailServer,
} from "../../tests/helpers/alert-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Edit } from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { missingDataDir } from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { putSecret, type Setup } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { userVersion, withRaw } from "../../tests/helpers/scenarios.js";
import { configPathFromEnv, formatConfigIssues, loadConfig } from "../config/index.js";

afterEach(removeTempDirs);

const ARGUMENT = "argmark-ac2x";
const NO_CALLS = { now: 0, connect: 0, randomBytes: 0 };
const DUE = { ...E_DUE, list: [S] };
const refusedWith = (...err: readonly string[]) => ({ code: 1, out: [], err });

// ---- AC2 ----

describe("AC2 arguments", () => {
  it.each([["--show-amounts"], [""], ["--help"], [ARGUMENT], ["", ARGUMENT]].map((a) => [a]))(
    "%j: 1 and only the fixed message, also with FINANCE_CONFIG unset",
    async (args) => {
      const setup = await alertMachine(DUE);
      for (const env of [setup.env, { ...setup.env, FINANCE_CONFIG: undefined }]) {
        const { ran, calls } = await command(setup, { args, env, markers: [ARGUMENT] });
        expect(ran).toEqual(refusedWith(LINE.arguments));
        expect(calls).toEqual(NO_CALLS);
      }
    },
  );
});

// ---- AC3 ----

type Cause = {
  readonly name: string;
  /** The step of § Order of a command; two causes of one part of it cannot both be there. */
  readonly part: string;
  readonly edit?: Edit;
  /** Brings the cause about on the machine, and gives what it changes in `io`. */
  readonly apply?: (setup: Setup) => Over;
  readonly message: string | ((setup: Setup, over: Over) => readonly string[]);
  /** The store file has to be there for this one. */
  readonly needsStore?: true;
};

const configIssues = (_setup: Setup, { env = {} }: Over): readonly string[] => {
  const path = configPathFromEnv(env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  return loaded.ok ? [] : formatConfigIssues(loaded.error).split("\n");
};
const missing = (name: string): Cause => ({
  name: `a missing ${name}`,
  part: name,
  apply: (setup) => {
    rmSync(join(setup.secretsDir, name));
    return {};
  },
  message: `secret "${name}": file not found`,
});
const storeCause = (name: string, kind: string, apply: (setup: Setup) => void): Cause => ({
  name,
  part: "store",
  apply: (setup) => {
    apply(setup);
    return {};
  },
  message: `store: ${kind}`,
  needsStore: true,
});

/** Every cause in the order in which the command must find it (§ Order of a command, steps 1 to 5). */
const CAUSES: readonly Cause[] = [
  {
    name: "an argument",
    part: "arguments",
    apply: () => ({ args: [ARGUMENT] }),
    message: LINE.arguments,
  },
  {
    name: "FINANCE_CONFIG not set",
    part: "config",
    apply: () => ({ env: { FINANCE_CONFIG: undefined } }),
    message: configIssues,
  },
  {
    name: "a config that is not valid",
    part: "config",
    edit: alertsOf({ consent_warn_days: [], tax_card_gap_ore: -1 }),
    message: configIssues,
  },
  {
    name: "a config without alerts.mail_server",
    part: "mail server",
    edit: withoutMailServer,
    message: LINE.noMailServer,
  },
  {
    name: "FINANCE_SECRETS_DIR not set",
    part: "secrets directory",
    apply: () => ({ env: { FINANCE_SECRETS_DIR: undefined } }),
    message: "secrets directory: FINANCE_SECRETS_DIR is not set",
  },
  {
    name: "a secrets directory inside repoDir",
    part: "secrets directory",
    apply: ({ secretsDir }) => ({ repoDir: dirname(secretsDir) }),
    message: "secrets directory: must be outside this repository",
  },
  missing("store-path"),
  missing("store-key"),
  {
    name: "a store key of 31 bytes",
    part: "store-key",
    apply: (setup) => {
      putSecret(setup, "store-key", "7".repeat(62));
      return {};
    },
    message: 'secret "store-key": must be a key of the right length in hex digits',
  },
  missing("mail-password"),
  {
    name: "an empty mail password",
    part: "mail-password",
    apply: (setup) => {
      putSecret(setup, "mail-password", "");
      return {};
    },
    message: 'secret "mail-password": file is empty',
  },
  {
    ...storeCause("a wrong store key", "wrong-key", (setup) => {
      putSecret(setup, "store-key", "8".repeat(64));
    }),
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

/** A command on a machine with these causes; what the first one changes wins. */
async function refusedBy(
  causes: readonly Cause[],
  o: { readonly store?: boolean; readonly quiet?: boolean; readonly noData?: boolean } = {},
): Promise<Run & { readonly setup: Setup; readonly message: readonly string[] }> {
  const setup = await alertMachine({
    ...(o.quiet === true ? {} : DUE),
    store: o.store ?? true,
    edits: causes.flatMap(({ edit }) => (edit === undefined ? [] : [edit])),
  });
  let over: Over = { env: setup.env };
  // The environment variables that the causes take away come together.
  for (const { apply } of [...causes].reverse()) {
    const { env, ...rest } = apply?.(setup) ?? {};
    over = { ...over, ...rest, ...(env === undefined ? {} : { env: { ...over.env, ...env } }) };
  }
  const run = await command(setup, {
    ...over,
    ...(o.noData === true ? { dataDir: missingDataDir(setup) } : {}),
    markers: [ARGUMENT, PASSWORD],
  });
  const [first] = causes;
  const message = first?.message ?? [];
  return {
    ...run,
    setup,
    message:
      typeof message === "string"
        ? [message]
        : typeof message === "function"
          ? message(setup, over)
          : message,
  };
}

describe("AC3 every refusal", () => {
  it.each(CAUSES.map((cause) => [cause.name, cause] as const))(
    "%s: 1, its message only, and no clock, no connection and no random bytes; also without a directory data",
    async (_name, cause) => {
      for (const noData of [false, true]) {
        const { ran, calls, message } = await refusedBy([cause], { noData });
        expect(message).not.toEqual([]);
        expect(ran).toEqual(refusedWith(...message));
        expect(calls).toEqual(NO_CALLS);
      }
    },
  );

  it("without any cause the same machine sends and saves, so the refusals above are due to their cause", async () => {
    const { ran, mails, calls } = await refusedBy([]);
    expect(ran).toEqual({ code: 0, out: [OUT.sent], err: [] });
    expect(mails).toHaveLength(1);
    expect(calls).toMatchObject({ now: 1, connect: 1 });
  });

  it("a config with several errors gives one line for each, every one with the prefix", async () => {
    const { ran, message } = await refusedBy(
      CAUSES.filter(({ name }) => name === "a config that is not valid"),
    );
    expect(ran.err).toEqual(message);
    expect(ran.err.length).toBeGreaterThanOrEqual(2);
  });

  it("a config without alerts.mail_server is also refused when no alert is due", async () => {
    const noServer = CAUSES.filter(({ part }) => part === "mail server");
    const { ran } = await refusedBy(noServer, { quiet: true });
    expect(ran).toEqual(refusedWith(LINE.noMailServer));
  });

  it.each(
    CAUSES.filter(({ needsStore }) => needsStore !== true).map(
      (cause) => [cause.name, cause] as const,
    ),
  )("%s: no store file is made", async (_name, cause) => {
    const { ran, setup, message } = await refusedBy([cause], { store: false });
    expect(ran).toEqual(refusedWith(...message));
    expect(existsSync(setup.storePath)).toBe(false);
  });
});

describe("AC3 with two causes, the first one in § Order of a command is reported", () => {
  const parts = [...new Set(CAUSES.map(({ part }) => part))];
  /** Every cause of a part with every cause of the next part. */
  const PAIRS = CAUSES.flatMap((first) =>
    CAUSES.filter(({ part }) => parts.indexOf(part) === parts.indexOf(first.part) + 1).map(
      (second) => [first.name, second.name, first, second] as const,
    ),
  );

  if (
    parts.join() !==
      "arguments,config,mail server,secrets directory,store-path,store-key,mail-password,store" ||
    new Set(PAIRS.map(([, , first]) => first.part)).size !== parts.length - 1
  )
    throw new Error("each part of the start must have a pair with the next one");

  it.each(PAIRS)("%s, before %s", async (_first, _second, first, second) => {
    const { ran, message } = await refusedBy([first, second]);
    expect(message).not.toEqual([]);
    expect(ran).toEqual(refusedWith(...message));
  });
});
