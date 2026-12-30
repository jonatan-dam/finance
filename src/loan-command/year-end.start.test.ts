// T167 loan command, `year-end`: arguments, terminal and the other steps of the start (src/loan-command/SPEC.md § Start of
// `year-end`, § Exit codes and failures of `year-end`; criteria LR2 and LR3; the refusals of X9). `yearEnd` also checks that
// the store file is closed and its rows are unchanged.
import { existsSync, rmSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { putSecret, writeConfig } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  damage,
  expectRefused,
  machine,
  type Setup,
  USAGE,
} from "../../tests/helpers/loan-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { build, storeInvalidBalance } from "../../tests/helpers/loan-payments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectExample,
  FEBRUARY,
  NEEDS_TERMINAL,
  NOT_OVER,
  WORLD,
  X1,
  X1_ARGS,
  X2_ARGS,
  yearArgs,
  yearEnd,
} from "../../tests/helpers/loan-year-end.js";
import { formatConfigIssues, loadConfig } from "../config/index.js";
import { formatSecretError } from "../secret-refs/index.js";

afterEach(removeTempDirs);

const NOTHING_SET = { FINANCE_CONFIG: undefined, FINANCE_SECRETS_DIR: undefined };
const UNKNOWN_LOAN = "the loan is not in the config";
/** The last second of 2030 and the first moment of 2031 in the time zone of the config. */
const LAST_SECOND = "2030-12-31T22:59:59Z";
const NEW_YEAR = "2030-12-31T23:00:00Z";

describe("LR2 arguments and terminal", () => {
  const MARKER = "argmark-lr2x";
  const REFUSED: readonly (readonly string[])[] = [
    ["year-end"],
    ["year-end", "2030"],
    ["year-end", "loan-y"],
    ["year-end", "loan-y", "2030"],
    ["year-end", "30", "loan-y"],
    ["year-end", "02030", "loan-y"],
    ["year-end", "0000", "loan-y"],
    ["year-end", "२०३०", "loan-y"],
    ["year-end", "2030", ""],
    ["year-end", "2030", "-x"],
    ["year-end", "2030", "loan-y", "loan-y"],
    ["year-end", "2030", "loan-y", "--show-amounts"],
    ["Year-end", "2030", "loan-y"],
    ["year-end", MARKER, "loan-y"],
    // Not only the first loan is checked, nor only two that stand together.
    ["year-end", "2030", "loan-y", ""],
    ["year-end", "2030", "loan-y", "loan-c", "loan-y"],
  ];

  it.each(REFUSED.map((args) => ({ args })))(
    "$args gives 1 and the new usage line, with and without a terminal and a config",
    async ({ args }) => {
      const setup = await machine();
      for (const terminal of [true, false])
        for (const env of [setup.env, { ...setup.env, FINANCE_CONFIG: undefined }]) {
          const io = { stdoutIsTerminal: terminal, interactive: terminal, env, secret: [MARKER] };
          expectRefused(await yearEnd(setup, args, io), USAGE);
        }
      expect(existsSync(setup.storePath)).toBe(false);
    },
  );

  it("without a terminal `year-end 2030 loan-y` gives 1 and its message, also with nothing set, and makes no store file", async () => {
    const setup = await machine();
    for (const stdoutIsTerminal of [true, false])
      for (const env of [setup.env, NOTHING_SET])
        expectRefused(
          await yearEnd(setup, X1_ARGS, { interactive: false, stdoutIsTerminal, env }),
          NEEDS_TERMINAL,
        );
    expect(existsSync(setup.storePath)).toBe(false);
  });

  it.each([
    { year: "0001", id: "loan-x", line: UNKNOWN_LOAN },
    { year: "9999", id: "loan-y", line: NOT_OVER },
  ])(
    "$year is a year that the arguments accept: a later step refuses it",
    async ({ year, id, line }) => {
      expectRefused(await yearEnd(await build(WORLD), yearArgs(year, id)), line);
    },
  );
});

describe("LR3 the loans and the year (X9)", () => {
  it.each([
    { args: yearArgs("2030", "loan-x"), now: FEBRUARY, line: UNKNOWN_LOAN },
    { args: yearArgs("2030", "loan-y", "loan-x"), now: FEBRUARY, line: UNKNOWN_LOAN },
    { args: X1_ARGS, now: LAST_SECOND, line: NOT_OVER },
    { args: yearArgs("2031", "loan-y"), now: FEBRUARY, line: NOT_OVER },
  ])("$args with now $now gives 1 and `$line`", async ({ args, now, line }) => {
    expectRefused(await yearEnd(await build(WORLD), args, { now }), line);
  });

  it("a second later the year is over: X1 has the same result as with its own `now`", async () => {
    await expectExample(await build(WORLD), X1, { now: NEW_YEAR });
  });

  it("the new year is that of `sync.timezone`: in UTC it comes an hour later", async () => {
    const setup = await build(WORLD);
    writeConfig(setup, (doc) => {
      doc.loans = [...(WORLD.loans ?? [])];
      (doc.sync as JsonObject).timezone = "UTC";
    });
    expectRefused(await yearEnd(setup, X1_ARGS, { now: NEW_YEAR }), NOT_OVER);
    await expectExample(setup, X1, { now: "2031-01-01T00:00:00Z" });
  });

  it("a config without loans has no loan to compare: 1 and the message for the loan, and no store file", async () => {
    const setup = await machine({ loans: [] });
    expectRefused(await yearEnd(setup, X1_ARGS), UNKNOWN_LOAN);
    expect(existsSync(setup.storePath)).toBe(false);
  });
});

// ---- LR3, the other steps ----

type Command = { readonly args: readonly string[]; readonly now: string };
/** Something that makes a step of the start fail, and the lines that it gives. */
type Failure = {
  readonly name: string;
  /** Changes the machine. */
  readonly make?: (setup: Setup) => void | Promise<void>;
  /** Changes the command. */
  readonly change?: (command: Command) => Command;
  readonly lines: (setup: Setup) => readonly string[];
};

function configLines(setup: Setup): readonly string[] {
  const loaded = loadConfig(setup.configPath);
  if (loaded.ok) throw new Error("test: the config is valid");
  return formatConfigIssues(loaded.error).split("\n");
}

const balancesLine = (id: string, reason: "storage" | "stored-invalid"): string =>
  `${id}: the stored balances cannot be read: ${reason}`;

/** In the order of § Start of `year-end`. */
const FAILURES: readonly Failure[] = [
  {
    name: "an unset FINANCE_CONFIG",
    make: ({ env }) => {
      env.FINANCE_CONFIG = undefined;
    },
    lines: () => ["FINANCE_CONFIG is not set"],
  },
  {
    name: "a config that is not valid",
    make: (setup) => {
      writeConfig(setup, (doc) => {
        doc.version = 0;
        doc.loans = "x";
      });
    },
    lines: configLines,
  },
  {
    name: "a loan that is not in the config",
    change: (command) => ({ ...command, args: [...command.args, "loan-x"] }),
    lines: () => [UNKNOWN_LOAN],
  },
  {
    name: "a year that is not over",
    change: (command) => ({ ...command, now: LAST_SECOND }),
    lines: () => [NOT_OVER],
  },
  {
    name: "a missing facts file",
    make: ({ factsPath }) => {
      rmSync(factsPath);
    },
    lines: () => ["facts: cannot be read"],
  },
  {
    name: "an unset FINANCE_SECRETS_DIR",
    make: ({ env }) => {
      env.FINANCE_SECRETS_DIR = undefined;
    },
    lines: () => [formatSecretError({ kind: "not-configured" })],
  },
  {
    name: "another key than that of the existing store",
    make: (setup) => {
      putSecret(setup, "store-key", `${"8".repeat(64)}\n`);
    },
    lines: () => ["store: wrong-key"],
  },
  {
    name: "a stored balance that is not valid",
    make: (setup) => storeInvalidBalance(setup, "loan-y"),
    lines: () => [balancesLine("loan-y", "stored-invalid")],
  },
];

/** With these failures, the earliest step first, the command gives 1, the message of the first, and asks nothing. */
async function expectFirst(first: Failure, second?: Failure): Promise<void> {
  const setup = await build(WORLD);
  let command: Command = { args: X1_ARGS, now: FEBRUARY };
  // The later step first: it may need what the earlier one takes away.
  for (const failure of [second, first]) {
    await failure?.make?.(setup);
    command = failure?.change?.(command) ?? command;
  }
  const lines = first.lines(setup);
  expect(lines.length).toBeGreaterThan(0);
  expectRefused(await yearEnd(setup, command.args, { now: command.now }), ...lines);
}

describe("LR3 a failure of the start", () => {
  it.each(FAILURES)("$name gives 1, its message, nothing on stdout and no question", (failure) =>
    expectFirst(failure),
  );

  it("when two steps would fail, the message is that of the first", {
    timeout: 60_000,
  }, async () => {
    let pairs = 0;
    for (const [i, first] of FAILURES.entries())
      for (const second of FAILURES.slice(i + 1)) {
        await expectFirst(first, second);
        pairs += 1;
      }
    expect(pairs).toBe(28);
  });

  it("a stored balance that cannot be opened gives 1 and `storage`", async () => {
    const setup = await build(WORLD);
    damage(setup, "loan-y");
    expectRefused(await yearEnd(setup, X1_ARGS), balancesLine("loan-y", "storage"));
  });

  it("with two loans whose balances cannot be read, the message names the first in the arguments", async () => {
    const setup = await build(WORLD);
    damage(setup, "loan-y");
    await storeInvalidBalance(setup, "loan-c");
    const [y, c] = [balancesLine("loan-y", "storage"), balancesLine("loan-c", "stored-invalid")];
    expectRefused(await yearEnd(setup, X2_ARGS), y);
    expectRefused(await yearEnd(setup, yearArgs("2030", "loan-c", "loan-y")), c);
  });

  it("the balances of the second loan are read before a question is asked too", async () => {
    const setup = await build(WORLD);
    await storeInvalidBalance(setup, "loan-c");
    expectRefused(await yearEnd(setup, X2_ARGS), balancesLine("loan-c", "stored-invalid"));
  });

  it.each(["not valid", "damaged"])(
    "a balance of a loan outside the group that is %s changes nothing: X1",
    async (state) => {
      const setup = await build(WORLD);
      if (state === "damaged") damage(setup, "loan-c");
      else await storeInvalidBalance(setup, "loan-c");
      await expectExample(setup, X1);
    },
  );
});
