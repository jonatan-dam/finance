// T164 loan command, `payments`: arguments, terminal and the other steps of the start (src/loan-command/SPEC.md § Start of
// `payments`, § Messages; criteria LY2 and LY3). `pay` also checks that the store file is closed and its rows are unchanged.
import { existsSync, rmSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { putSecret, writeConfig } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  AMOUNTS,
  expectRefused,
  machine,
  type Setup,
  USAGE,
} from "../../tests/helpers/loan-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ALL, build, FORMS, pay, PLAIN, V1_V2 } from "../../tests/helpers/loan-payments.js";
import { formatConfigIssues, loadConfig } from "../config/index.js";
import { formatSecretError } from "../secret-refs/index.js";

afterEach(removeTempDirs);

const NOTHING_SET = { FINANCE_CONFIG: undefined, FINANCE_SECRETS_DIR: undefined };
const TERMINAL = "--show-amounts needs a terminal as standard output";

describe("LY2 arguments and terminal", () => {
  const MARKER = "argmark-ly2x";
  const REFUSED: readonly (readonly string[])[] = [
    ["payments", "x"],
    ["payments", "loan-c"],
    ["payments", "2030"],
    [AMOUNTS, "payments"],
    ["payments", AMOUNTS, AMOUNTS],
    ["payments", AMOUNTS, "loan-c"],
    ["Payments"],
    ["payments", MARKER],
  ];

  it.each(REFUSED.map((args) => ({ args })))(
    "$args gives 1 and the new usage line",
    async ({ args }) => {
      expect(USAGE).toBe(
        "usage: show [--show-amounts] | payments [--show-amounts] | enter <loan> | withdraw <loan> | year-end <year> <loan> ...",
      );
      const setup = await machine();
      for (const terminal of [true, false])
        for (const env of [setup.env, NOTHING_SET]) {
          const io = { stdoutIsTerminal: terminal, interactive: terminal, env, secret: [MARKER] };
          expectRefused(await pay(setup, args, io), USAGE);
        }
      expect(existsSync(setup.storePath)).toBe(false);
    },
  );

  it("payments --show-amounts without a terminal gives 1 and its message, also with nothing set, and makes no store file", async () => {
    const setup = await machine();
    for (const interactive of [true, false])
      for (const env of [setup.env, NOTHING_SET])
        expectRefused(
          await pay(setup, ALL, { stdoutIsTerminal: false, interactive, env }),
          TERMINAL,
        );
    expect(existsSync(setup.storePath)).toBe(false);
  });

  it("payments --show-amounts needs only stdout to be a terminal", async () => {
    const ran = await pay(await build(V1_V2.world), ALL, { interactive: false });
    expect(ran).toMatchObject({ code: 0, out: V1_V2.all, err: [] });
  });

  it("plain payments gives the same lines and code with both values of both fields", async () => {
    const setup = await build(V1_V2.world);
    for (const stdoutIsTerminal of [true, false])
      for (const interactive of [true, false])
        expect(await pay(setup, PLAIN, { stdoutIsTerminal, interactive })).toMatchObject({
          code: 0,
          out: V1_V2.plain,
          err: [],
        });
  });
});

// ---- LY3 ----

/** Something that makes a step of the start fail, and the lines that it gives. */
type Failure = {
  readonly name: string;
  readonly make: (setup: Setup) => void;
  readonly lines: (setup: Setup) => readonly string[];
};

function configLines(setup: Setup): readonly string[] {
  const loaded = loadConfig(setup.configPath);
  if (loaded.ok) throw new Error("test: the config is valid");
  return formatConfigIssues(loaded.error).split("\n");
}

/** In the order of § Start of a command. */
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
];

/** With these failures, the earliest step first, both forms give 1 and the message of the first, and nothing on stdout. */
async function expectFirst(first: Failure, second?: Failure): Promise<void> {
  const setup = await build(V1_V2.world);
  // The later step first: it may need what the earlier one takes away.
  second?.make(setup);
  first.make(setup);
  const lines = first.lines(setup);
  expect(lines.length).toBeGreaterThan(0);
  for (const form of FORMS) expectRefused(await pay(setup, form), ...lines);
}

describe("LY3 a failure of the start", () => {
  it.each(FAILURES)(
    "$name gives 1, its message and nothing on stdout, with both forms",
    (failure) => expectFirst(failure),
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
    expect(pairs).toBe(10);
  });

  it("a config without loans gives `no loan is configured` and 0 without secrets and facts, and makes no store file", async () => {
    const setup = await machine({ loans: [] });
    setup.env.FINANCE_SECRETS_DIR = undefined;
    rmSync(setup.factsPath);
    for (const form of FORMS)
      expect(await pay(setup, form)).toMatchObject({
        code: 0,
        out: ["no loan is configured"],
        err: [],
      });
    expect(existsSync(setup.storePath)).toBe(false);
  });
});
