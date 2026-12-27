// T094 entry file of the check command: starting it (src/check-command/SPEC.md § Entry file, steps 1 to 4;
// acceptance criteria CE2, CE3, CE4, CE5, CE10, CE11 and CE12; examples K1, K2, K4, K9, K10 and K12 to K17). Each test
// starts main.ts as a child process from a new, unrelated working directory and compares the whole output.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { machine, NEEDS_TERMINAL, SHOW, UNEXPECTED } from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  copyCheck,
  ENTRY_EXAMPLES,
  MAIN,
  NEEDS_FLAG,
  outcomeOf,
  ready,
  refusedWith,
  runCheckEntry,
  runWithStdoutTo,
  startCheck,
  UNSET,
} from "../../tests/helpers/check-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Setup } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { copyOnlyMain, mainFile, type StartOptions } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { FLAG, GENEROUS_MS, installEntryCleanup } from "../../tests/helpers/push-entry.js";

installEntryCleanup();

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
  { also: "a wrong argument", args: ["--show-amount"] },
  { also: "no FINANCE_CONFIG", noConfig: true },
  { also: "no file of the app but main.ts", onlyMain: true },
];

/** The start in this situation, with these variables and arguments besides. */
function startIn(
  setup: Setup,
  s: Situation,
  env: Readonly<Record<string, string>>,
  args: readonly string[] = [],
): StartOptions {
  const usual = s.noConfig === true ? { FINANCE_SECRETS_DIR: setup.secretsDir } : setup.env;
  return {
    args: [...args, ...(s.args ?? [])],
    env: { ...usual, ...env, ...s.env },
    ...(s.onlyMain === true ? { main: copyOnlyMain(MAIN) } : {}),
  };
}

describe("CE2 started without --disable-sigusr1: 1, an empty stdout and only the line about the flag", {
  timeout: GENEROUS_MS,
}, () => {
  const STARTS: readonly {
    readonly how: string;
    readonly env: Readonly<Record<string, string>>;
    readonly args: readonly string[];
  }[] = [
    { how: "no flag", env: {}, args: [] },
    { how: "the flag only in NODE_OPTIONS", env: { NODE_OPTIONS: FLAG }, args: [] },
    { how: "the flag only after the program file", env: {}, args: [FLAG] },
  ];

  for (const { how, env, args } of STARTS)
    for (const situation of [
      ...SITUATIONS,
      { also: "NODE_DEBUG=http", env: { NODE_DEBUG: "http" } },
    ])
      it(`${how}, with ${situation.also}`, async () => {
        const setup = await machine();
        const start = { ...startIn(setup, situation, env, args), nodeOptions: [] };
        expect(await runCheckEntry(setup, start)).toEqual(refusedWith(NEEDS_FLAG));
      });
});

describe("CE3 started with the flag and with NODE_DEBUG set: 1, an empty stdout and only the line about it", {
  timeout: GENEROUS_MS,
}, () => {
  for (const value of ["http", "tls", "undici", ""])
    for (const situation of SITUATIONS)
      it(`NODE_DEBUG=${value === "" ? "(empty)" : value}, with ${situation.also}`, async () => {
        const setup = await machine();
        const start = startIn(setup, situation, { NODE_DEBUG: value });
        expect(await runCheckEntry(setup, start)).toEqual(refusedWith(UNSET));
      });

  it("NODE_TLS_REJECT_UNAUTHORIZED=0 is not refused: K1 gives its result", async () => {
    const { setup, expected } = await ready("K1");
    const env = { ...setup.env, NODE_TLS_REJECT_UNAUTHORIZED: "0" };
    expect(await runCheckEntry(setup, { env })).toEqual(expected);
  });
});

describe("CE4 the repository's own main.ts, started from another working directory", {
  timeout: GENEROUS_MS,
}, () => {
  it.each(["K1", "K2", "K9", "K10", "K12"])(
    "%s gives its stdout, stderr and exit code",
    async (id) => {
      const { setup, args, expected } = await ready(id);
      expect(await runCheckEntry(setup, { args })).toEqual(expected);
    },
  );

  it("an unset FINANCE_CONFIG gives 1 with its message", async () => {
    const { setup } = await ready("K1");
    const env = { FINANCE_SECRETS_DIR: setup.secretsDir };
    expect(await runCheckEntry(setup, { env })).toEqual(refusedWith("FINANCE_CONFIG is not set"));
  });

  it("a secrets directory inside the repository gives 1 with its message", async () => {
    const { setup } = await ready("K1");
    const env = { ...setup.env, FINANCE_SECRETS_DIR: repoPath("fixtures") };
    expect(await runCheckEntry(setup, { env })).toEqual(
      refusedWith("secrets directory: must be outside this repository"),
    );
  });
});

describe("CE5 --show-amounts without a terminal as stdout gives K4", {
  timeout: GENEROUS_MS,
}, () => {
  const { out: NOTHING, ...REFUSED } = refusedWith(NEEDS_TERMINAL);

  for (const hasStore of [true, false]) {
    const stored = hasStore ? "with the store of K4" : "with a store path that names no file";
    /** Also checks that the command has not made the store file. */
    const withSetup = async (run: (setup: Setup) => Promise<void>): Promise<void> => {
      const setup = hasStore ? (await ready("K4")).setup : await machine();
      expect(existsSync(setup.storePath)).toBe(hasStore);
      await run(setup);
      expect(existsSync(setup.storePath), "the store file exists").toBe(hasStore);
    };

    it(`a pipe, ${stored}`, () =>
      withSetup(async (setup) => {
        expect(await runCheckEntry(setup, { args: [SHOW] })).toEqual({ ...REFUSED, out: NOTHING });
      }));

    it(`a regular file, ${stored}: the file stays empty`, () =>
      withSetup(async (setup) => {
        const file = join(tempDir(), "stdout.txt");
        expect(await runWithStdoutTo(file, setup, [SHOW])).toEqual(REFUSED);
        expect(readFileSync(file, "utf8")).toBe(NOTHING);
      }));

    it(`/dev/null, ${stored}`, () =>
      withSetup(async (setup) => {
        expect(await runWithStdoutTo("/dev/null", setup, [SHOW])).toEqual(REFUSED);
      }));
  }

  it("without the option, a regular file as stdout gets the lines of K2, so the tests above can see output", async () => {
    const { setup, expected } = await ready("K2");
    const file = join(tempDir(), "stdout.txt");
    expect(await runWithStdoutTo(file, setup, [])).toEqual({ code: 2, signal: null, err: "" });
    expect(readFileSync(file, "utf8")).toBe(expected.out);
  });
});

describe("CE10 the reading ends of stdout and stderr are closed before the first line", {
  timeout: GENEROUS_MS,
}, () => {
  it.each([
    ["K1", 0],
    ["K2", 2],
    ["K10", 1],
  ] as const)("%s still gives %i", async (id, code) => {
    const { setup, args, expected } = await ready(id);
    expect(expected.code).toBe(code);
    const command = startCheck(setup, { args });
    // At once, so long before Node.js has started and the command can write a line.
    command.child.stdout?.destroy();
    command.child.stderr?.destroy();
    expect(await command.outcome).toEqual({ code, signal: null, out: "", err: "" });
  });
});

describe("CE11 a file or package that the command needs is missing: 1, an empty stdout and only `unexpected error`, with no path", {
  timeout: GENEROUS_MS,
}, () => {
  it("in a copy without the link to the packages; the same copy with the link gives K1", async () => {
    const { setup, expected } = await ready("K1");
    expect(await runCheckEntry(setup, { main: copyCheck().main })).toEqual(expected);
    const { main } = copyCheck({ packages: false });
    expect(await runCheckEntry(setup, { main })).toEqual(refusedWith(UNEXPECTED));
  });

  it("in a copy without src/reconcile", async () => {
    const { setup } = await ready("K1");
    const { root, main } = copyCheck();
    rmSync(join(root, "src/reconcile"), { recursive: true });
    expect(await runCheckEntry(setup, { main })).toEqual(refusedWith(UNEXPECTED));
  });
});

describe("CE12 the examples K13 to K17, started with the setup of K2", {
  timeout: GENEROUS_MS,
}, () => {
  it("all five, each with its stdout, stderr and exit code", async () => {
    mainFile(MAIN);
    const ids = ENTRY_EXAMPLES.map(({ name }) => name.split(" ")[0]);
    expect(ids).toEqual(["K13", "K14", "K15", "K16", "K17"]);
    const { setup } = await ready("K2");
    for (const e of ENTRY_EXAMPLES) {
      const ran = await runCheckEntry(setup, {
        nodeOptions: e.flag ? [FLAG] : [],
        env: { ...setup.env, ...e.env },
        args: e.args ?? [],
      });
      expect(ran, e.name).toEqual(outcomeOf(e));
    }
  });
});
