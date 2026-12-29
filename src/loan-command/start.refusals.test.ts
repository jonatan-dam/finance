// T146 loan command: arguments, terminal and the other steps of the start (src/loan-command/SPEC.md § Arguments, § Start of a
// command, § Messages; criteria LC2, LC3 and LC4). `run` also checks that the store file is closed and its entries are unchanged.
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { putSecret, writeConfig } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs, writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  AMOUNTS,
  damage,
  documentOf,
  expectRefused,
  machine,
  run,
  S,
  type Setup,
  storedEntries,
  storeRaw,
  USAGE,
} from "../../tests/helpers/loan-command.js";
import { formatConfigIssues, loadConfig } from "../config/index.js";
import { formatSecretError } from "../secret-refs/index.js";

afterEach(removeTempDirs);

const NOTHING_SET = { FINANCE_CONFIG: undefined, FINANCE_SECRETS_DIR: undefined };
const SHOW_NEEDS = `${AMOUNTS} needs a terminal as standard output`;

describe("LC2 arguments", () => {
  const MARKER = "argmark-lc2x";
  const REFUSED: readonly (readonly string[])[] = [
    [],
    ["show", "x"],
    [AMOUNTS],
    [AMOUNTS, "show"],
    ["show", AMOUNTS, AMOUNTS],
    ["enter"],
    ["enter", ""],
    ["enter", "-x"],
    ["enter", "loan-c", "100"],
    ["withdraw"],
    ["withdraw", ""],
    ["withdraw", "-x"],
    ["withdraw", "loan-c", "2030-02-28"],
    ["Enter", "loan-c"],
    [MARKER],
    ["show", MARKER],
    ["enter", "loan-c", MARKER],
  ];

  it.each(REFUSED.map((args) => ({ args })))(
    "$args gives 1 and the usage line",
    async ({ args }) => {
      const setup = await machine();
      for (const terminal of [true, false])
        for (const env of [setup.env, NOTHING_SET]) {
          const io = { stdoutIsTerminal: terminal, interactive: terminal, env, secret: [MARKER] };
          expectRefused(await run(setup, args, io), USAGE);
        }
      expect(existsSync(setup.storePath)).toBe(false);
    },
  );
});

describe("LC3 terminal", () => {
  it.each([
    { args: ["show", AMOUNTS], io: { stdoutIsTerminal: false }, line: SHOW_NEEDS },
    { args: ["enter", "loan-c"], io: { interactive: false }, line: "enter needs a terminal" },
    { args: ["withdraw", "loan-c"], io: { interactive: false }, line: "withdraw needs a terminal" },
  ])("$args without its terminal gives 1 and its message, and makes no store file", async (c) => {
    const setup = await machine();
    for (const env of [setup.env, NOTHING_SET])
      expectRefused(await run(setup, c.args, { ...c.io, env }), c.line);
    expect(existsSync(setup.storePath)).toBe(false);
  });

  it("show --show-amounts needs only stdout, and enter and withdraw only `interactive`", async () => {
    const setup = await machine({ stored: S });
    const shown = await run(setup, ["show", AMOUNTS], { interactive: false });
    expect(shown).toMatchObject({ code: 0, err: [] });
    for (const command of ["enter", "withdraw"]) {
      const ran = await run(setup, [command, "loan-c"], {
        stdoutIsTerminal: false,
        answers: [null],
      });
      expect(ran.prompts).toHaveLength(1);
    }
  });

  it("plain show gives the same lines and code with both values of both fields", async () => {
    const setup = await machine({ stored: S });
    const first = await run(setup, ["show"]);
    expect(first).toMatchObject({ code: 0, err: [] });
    expect(first.out).toHaveLength(2);
    for (const stdoutIsTerminal of [true, false])
      for (const interactive of [true, false])
        expect(await run(setup, ["show"], { stdoutIsTerminal, interactive })).toEqual(first);
  });
});

// ---- LC4 ----

const NO_LOAN = "the loan is not in the config";
const FACTS_LINE = "facts: cannot be read";
const SHOW = ["show"];
const ENTER = ["enter", "loan-c"];
const WITHDRAW = ["withdraw", "loan-c"];

/** Something that makes a step of the start fail. */
type Failure = {
  readonly name: string;
  readonly commands: readonly (readonly string[])[];
  /** Another loan in the arguments. */
  readonly loanId?: string;
  readonly io?: { readonly stdoutIsTerminal?: boolean; readonly interactive?: boolean };
  readonly make?: (setup: Setup) => Promise<unknown> | undefined;
  readonly lines: (setup: Setup) => readonly string[];
};

function configLines(setup: Setup): readonly string[] {
  const loaded = loadConfig(setup.configPath);
  if (loaded.ok) throw new Error("test: the config is valid");
  return formatConfigIssues(loaded.error).split("\n");
}
const done = (f: (setup: Setup) => unknown) => (setup: Setup) => {
  f(setup);
  return undefined;
};

/** In the order of § Start of a command. */
const FAILURES: readonly Failure[] = [
  {
    name: "an unset FINANCE_CONFIG",
    commands: [SHOW, ENTER, WITHDRAW],
    make: done(({ env }) => {
      env.FINANCE_CONFIG = undefined;
    }),
    lines: () => ["FINANCE_CONFIG is not set"],
  },
  {
    name: "a config that is not valid, with two issues",
    commands: [SHOW, ENTER, WITHDRAW],
    make: done((setup) => {
      writeConfig(setup, (doc) => {
        doc.version = 0;
        doc.loans = "x";
      });
    }),
    lines: configLines,
  },
  {
    name: "K11 a loan that is not in the config",
    commands: [ENTER, WITHDRAW],
    loanId: "loan-x",
    lines: () => [NO_LOAN],
  },
  {
    name: "a missing facts file",
    commands: [SHOW, ENTER],
    make: done(({ factsPath }) => {
      rmSync(factsPath, { force: true });
    }),
    lines: () => [FACTS_LINE],
  },
  {
    name: "a facts file that is not valid",
    commands: [SHOW, ENTER],
    make: done(({ factsPath }) => writeWithMode(factsPath, '{ "_synthetic": true }')),
    lines: () => [FACTS_LINE],
  },
  {
    name: "an unset FINANCE_SECRETS_DIR",
    commands: [SHOW, ENTER, WITHDRAW],
    make: done(({ env }) => {
      env.FINANCE_SECRETS_DIR = undefined;
    }),
    lines: () => [formatSecretError({ kind: "not-configured" })],
  },
  {
    name: "a missing store path",
    commands: [SHOW, ENTER, WITHDRAW],
    make: done(({ secretsDir }) => {
      rmSync(join(secretsDir, "store-path"));
    }),
    lines: () => [formatSecretError({ kind: "missing", name: "store-path" })],
  },
  {
    name: "a missing store key",
    commands: [SHOW, ENTER, WITHDRAW],
    make: done(({ secretsDir }) => {
      rmSync(join(secretsDir, "store-key"), { force: true });
    }),
    lines: () => [formatSecretError({ kind: "missing", name: "store-key" })],
  },
  {
    name: "another key than that of the store",
    commands: [SHOW, ENTER, WITHDRAW],
    make: done((setup) => putSecret(setup, "store-key", `${"8".repeat(64)}\n`)),
    lines: () => ["store: wrong-key"],
  },
  {
    name: "a stored entry that is not valid",
    commands: [ENTER, WITHDRAW],
    make: (setup) =>
      storeRaw(setup, "loan-c", { ...documentOf("loan-c", "2030-03-01", 1), version: 2 }),
    lines: () => ["loan-c: the stored balances cannot be read: stored-invalid"],
  },
  {
    name: "a stored entry that cannot be opened",
    commands: [ENTER, WITHDRAW],
    make: done((setup) => {
      damage(setup, "loan-c");
    }),
    lines: () => ["loan-c: the stored balances cannot be read: storage"],
  },
  {
    name: "K12 every balance withdrawn",
    commands: [WITHDRAW],
    make: (setup) =>
      storeRaw(
        setup,
        "loan-c",
        documentOf("loan-c", "2030-01-31", null),
        documentOf("loan-c", "2030-02-28", null),
      ),
    lines: () => ["loan-c: no balance to withdraw"],
  },
];

async function refusedAfter(
  command: readonly string[],
  failures: readonly Failure[],
): Promise<void> {
  const setup = await machine({ stored: S });
  // The later step first: it may need what the earlier one takes away.
  for (const { make } of [...failures].reverse()) await make?.(setup);
  const loanId = failures.find((f) => f.loanId !== undefined)?.loanId;
  const args = command.map((arg) => (arg === "loan-c" && loanId !== undefined ? loanId : arg));
  const lines = failures[0]?.lines(setup) ?? [];
  expect(lines.length).toBeGreaterThan(0);
  const before = storedEntries(setup);
  expectRefused(await run(setup, args), ...lines);
  expect(storedEntries(setup)).toEqual(before);
}

describe("LC4 a failure of steps 3 to 8 gives 1 and its message, and asks and stores nothing", () => {
  it.each(FAILURES.flatMap((f) => f.commands.map((args) => ({ name: f.name, args, f }))))(
    "$name: $args",
    async ({ args, f }) => {
      await refusedAfter(args, [f]);
    },
  );

  it("the config that is not valid has two issues, so its message has more than one line", async () => {
    const setup = await machine({ stored: S });
    await FAILURES[1]?.make?.(setup);
    const { err } = await run(setup, SHOW);
    expect(err.length).toBeGreaterThan(1);
  });

  it.each([SHOW, ENTER, WITHDRAW].map((args) => ({ args })))(
    "when two steps would fail, $args gives the message of the first",
    { timeout: 60_000 },
    async ({ args }) => {
      const own = FAILURES.filter((f) => f.commands.includes(args));
      let pairs = 0;
      for (const [i, first] of own.entries())
        for (const second of own.slice(i + 1)) {
          // Both are about reading the entries of the loan: `list` comes first, which is the second one here.
          if (/not valid$/.test(first.name) && /cannot be opened$/.test(second.name)) continue;
          await refusedAfter(args, [first, second]);
          pairs += 1;
        }
      expect(pairs).toBeGreaterThan(10);
    },
  );

  it("withdraw works with a missing facts file and with one that is not valid", async () => {
    for (const name of ["a missing facts file", "a facts file that is not valid"]) {
      const setup = await machine({ stored: S });
      await FAILURES.find((f) => f.name === name)?.make?.(setup);
      const ran = await run(setup, WITHDRAW, { answers: ["2030-02-28", "yes"] });
      expect(ran).toMatchObject({ code: 0, err: [] });
      expect(ran.added).toHaveLength(1);
    }
  });

  it("show does not refuse at a stored entry that is not valid: it is the error of that loan", async () => {
    const setup = await machine({ stored: S });
    damage(setup, "loan-c");
    const ran = await run(setup, SHOW);
    expect(ran).toMatchObject({ code: 2, err: [] });
    expect(ran.out[0]).toBe("loan-c: error, storage");
  });
});
