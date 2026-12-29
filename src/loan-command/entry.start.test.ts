// T150 entry file of the loan command: starting it (src/loan-command/SPEC.md § Entry file, steps 1, 2, 4 and 6; acceptance
// criteria LE2, LE3, LE4, LE5 with pipes, and LE11 without questions; examples K1, K4, K14, K15 and N1 to N5). Each test
// starts main.ts as a child process from a new, unrelated working directory and compares the whole output.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { runWithStdoutTo } from "../../tests/helpers/check-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { copyOnlyMain, type StartOptions } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  AMOUNTS,
  JANUARY,
  loanC,
  loanQ,
  machine,
  S,
  type Setup,
  storedEntries,
  UNEXPECTED,
  USAGE,
} from "../../tests/helpers/loan-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  copyLoan,
  K1,
  K14,
  K4,
  MAIN,
  NEEDS_FLAG,
  outcomeOf,
  refusedWith,
  runLoan,
  startLoan,
  UNSET,
  writeExampleFacts,
} from "../../tests/helpers/loan-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { FLAG, GENEROUS_MS, installEntryCleanup } from "../../tests/helpers/push-entry.js";

installEntryCleanup();

const SHOW = ["show"];
const ALL = ["show", AMOUNTS];
/** The setup of K4. */
const setUpK4 = (): Promise<Setup> => machine({ stored: JANUARY });
/** The setup of K14. */
const setUpK14 = (): Promise<Setup> =>
  machine({
    loans: [loanC({ term_months: 1 }), loanQ()],
    stored: {
      ...S,
      "loan-c": [
        ["2030-01-10", Number.MAX_SAFE_INTEGER],
        ["2030-01-31", 1_100_000],
      ],
    },
  });

/** What else is wrong with a start, or missing: the checks of the start must come before all of it. */
type Situation = {
  readonly also: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly noConfig?: boolean;
  readonly onlyMain?: boolean;
};
const SITUATIONS: readonly Situation[] = [
  { also: "nothing else wrong" },
  { also: "a wrong argument", args: ["--now"] },
  { also: "no FINANCE_CONFIG", noConfig: true },
  { also: "no file of the app but main.ts", onlyMain: true },
];

/** `show` in this situation, with these variables, and these arguments before it. */
function startIn(
  setup: Setup,
  s: Situation,
  env: Readonly<Record<string, string>>,
  first: readonly string[] = [],
): StartOptions {
  const usual = s.noConfig === true ? { FINANCE_SECRETS_DIR: setup.secretsDir } : setup.env;
  return {
    args: [...first, ...(s.args ?? SHOW)],
    env: { ...usual, ...env, ...s.env },
    ...(s.onlyMain === true ? { main: copyOnlyMain(MAIN) } : {}),
  };
}

describe("LE2 started without --disable-sigusr1: N1, so 1, an empty stdout and only the line about the flag", {
  timeout: GENEROUS_MS,
}, () => {
  const STARTS: readonly {
    readonly how: string;
    readonly env: Readonly<Record<string, string>>;
    readonly first: readonly string[];
  }[] = [
    { how: "no flag", env: {}, first: [] },
    { how: "the flag only in NODE_OPTIONS", env: { NODE_OPTIONS: FLAG }, first: [] },
    { how: "the flag only after the program file", env: {}, first: [FLAG] },
  ];

  for (const { how, env, first } of STARTS)
    for (const situation of [
      ...SITUATIONS,
      { also: "NODE_DEBUG=http (N3)", env: { NODE_DEBUG: "http" } },
    ])
      it(`${how}, with ${situation.also}`, async () => {
        const setup = await setUpK4();
        const start = { ...startIn(setup, situation, env, first), nodeOptions: [] };
        expect(await runLoan(setup, start)).toEqual(refusedWith(NEEDS_FLAG));
      });
});

describe("LE3 started with the flag and with NODE_DEBUG set: N2, so 1, an empty stdout and only the line about it", {
  timeout: GENEROUS_MS,
}, () => {
  for (const value of ["http", "tls", "undici", ""])
    for (const situation of SITUATIONS)
      it(`NODE_DEBUG=${value === "" ? "(empty)" : value}, with ${situation.also}`, async () => {
        const setup = await setUpK4();
        const start = startIn(setup, situation, { NODE_DEBUG: value });
        expect(await runLoan(setup, start)).toEqual(refusedWith(UNSET));
      });

  it("NODE_TLS_REJECT_UNAUTHORIZED=0 is not refused: `show` with the setup of K4 gives its result", async () => {
    const setup = await setUpK4();
    const env = { ...setup.env, NODE_TLS_REJECT_UNAUTHORIZED: "0" };
    expect(await runLoan(setup, { env, args: SHOW })).toEqual(K4);
  });
});

describe("LE4 the repository's own main.ts, started from another working directory", {
  timeout: GENEROUS_MS,
}, () => {
  it("K4 `show` gives its stdout, stderr and exit code, with a pipe and with /dev/null as standard input", async () => {
    const setup = await setUpK4();
    for (const stdin of ["pipe", "ignore"] as const)
      expect(await runLoan(setup, { args: SHOW, stdin }), stdin).toEqual(K4);
  });

  it("K15, a config without loans, gives its line and 0", async () => {
    const setup = await machine({ loans: [] });
    expect(await runLoan(setup, { args: SHOW })).toEqual(outcomeOf(0, ["no loan is configured"]));
  });

  it("no arguments gives 1 and only the usage", async () => {
    expect(await runLoan(await setUpK4(), { args: [] })).toEqual(refusedWith(USAGE));
  });

  it("an unset FINANCE_CONFIG gives 1 and only its message", async () => {
    const setup = await setUpK4();
    const env = { FINANCE_SECRETS_DIR: setup.secretsDir };
    expect(await runLoan(setup, { env, args: SHOW })).toEqual(
      refusedWith("FINANCE_CONFIG is not set"),
    );
  });

  it("a secrets directory inside the repository gives 1 and only its message", async () => {
    const setup = await setUpK4();
    const env = { ...setup.env, FINANCE_SECRETS_DIR: repoPath("fixtures") };
    expect(await runLoan(setup, { env, args: SHOW })).toEqual(
      refusedWith("secrets directory: must be outside this repository"),
    );
  });
});

describe("LE4 a copy of the program, with the facts of the examples", {
  timeout: GENEROUS_MS,
}, () => {
  it("K1 gives its lines and 0", async () => {
    const setup = await machine({ stored: S });
    expect(await runLoan(setup, { main: copyLoan().main, args: SHOW })).toEqual(K1);
  });

  it("K14 without its option gives the line with `error` and 2", async () => {
    const setup = await setUpK14();
    expect(await runLoan(setup, { main: copyLoan().main, args: SHOW })).toEqual(K14);
  });

  it("without data/facts.json it gives 1 and `facts: cannot be read`, also when the working directory has a valid one", async () => {
    const setup = await machine({ stored: S });
    const { main } = copyLoan({ facts: false });
    const refused = refusedWith("facts: cannot be read");
    expect(await runLoan(setup, { main, args: SHOW })).toEqual(refused);

    const cwd = tempDir();
    writeExampleFacts(cwd);
    expect(await runLoan(setup, { main, args: SHOW, cwd })).toEqual(refused);
  });

  it("without the link to the packages: 1, an empty stdout and only `unexpected error`, with no path", async () => {
    const setup = await machine({ stored: S });
    const { main } = copyLoan({ packages: false });
    expect(await runLoan(setup, { main, args: SHOW })).toEqual(refusedWith(UNEXPECTED));
  });

  it.each(["src/loans", "src/terminal"])(
    "without %s: 1, an empty stdout and only `unexpected error`, with no path",
    async (directory) => {
      const setup = await machine({ stored: S });
      const { root, main } = copyLoan();
      rmSync(join(root, directory), { recursive: true });
      expect(await runLoan(setup, { main, args: SHOW })).toEqual(refusedWith(UNEXPECTED));
    },
  );
});

describe("LE5 the repository's own main.ts without a terminal", { timeout: GENEROUS_MS }, () => {
  const NEEDS_TERMINAL = "--show-amounts needs a terminal as standard output";
  const { out: NOTHING, ...REFUSED } = refusedWith(NEEDS_TERMINAL);

  for (const hasStore of [true, false]) {
    const stored = hasStore ? "with the store of K4" : "with a store path that names no file";
    /** Also checks that the command has made no store file and has changed no entry. */
    const withSetup = async (run: (setup: Setup) => Promise<void>): Promise<void> => {
      const setup = hasStore ? await setUpK4() : await machine();
      const before = storedEntries(setup);
      expect(before).toHaveLength(hasStore ? 1 : 0);
      await run(setup);
      expect(existsSync(setup.storePath), "the store file exists").toBe(hasStore);
      expect(storedEntries(setup)).toEqual(before);
    };

    it.each([
      { name: "N4", args: ["enter", "loan-c"], line: "enter needs a terminal" },
      { name: "N4 for withdraw", args: ["withdraw", "loan-c"], line: "withdraw needs a terminal" },
      { name: "N5", args: ALL, line: NEEDS_TERMINAL },
    ])(`$name with pipes, ${stored}: 1, an empty stdout and only "$line"`, ({ args, line }) =>
      withSetup(async (setup) => {
        expect(await runLoan(setup, { args })).toEqual(refusedWith(line));
      }),
    );

    it(`N5 with a regular file as stdout, ${stored}: the file stays empty`, () =>
      withSetup(async (setup) => {
        const file = join(tempDir(), "stdout.txt");
        expect(await runWithStdoutTo(file, setup, ALL, MAIN)).toEqual(REFUSED);
        expect(readFileSync(file, "utf8")).toBe(NOTHING);
      }));

    it(`N5 with /dev/null as stdout, ${stored}`, () =>
      withSetup(async (setup) => {
        expect(await runWithStdoutTo("/dev/null", setup, ALL, MAIN)).toEqual(REFUSED);
      }));
  }

  it("without the option, a regular file as stdout gets the lines of K4, so the tests above can see output", async () => {
    const setup = await setUpK4();
    const file = join(tempDir(), "stdout.txt");
    const { out, ...ended } = K4;
    expect(await runWithStdoutTo(file, setup, SHOW, MAIN)).toEqual(ended);
    expect(readFileSync(file, "utf8")).toBe(out);
  });
});

describe("LE11 the reading ends of stdout and stderr are closed before the first line", {
  timeout: GENEROUS_MS,
}, () => {
  it.each([
    { what: "K4 with `show`", code: 0, setUp: setUpK4, args: SHOW, copy: false },
    {
      what: "K14 without its option, in a copy,",
      code: 2,
      setUp: setUpK14,
      args: SHOW,
      copy: true,
    },
    { what: "no arguments", code: 1, setUp: setUpK4, args: [], copy: false },
  ])("$what still gives $code", async ({ code, setUp, args, copy }) => {
    const main = copy ? copyLoan().main : undefined;
    const command = startLoan(await setUp(), { args, main });
    // At once, so long before Node.js has started and the command can write a line.
    command.child.stdout?.destroy();
    command.child.stderr?.destroy();
    expect(await command.outcome).toEqual({ code, signal: null, out: "", err: "" });
  });
});
