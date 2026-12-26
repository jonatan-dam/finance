// T062 entry file of the push command: starting it (src/push-command/SPEC.md § Entry file, steps 1, 4, 5 and 6,
// § Messages; acceptance criteria PE2, PE3, PE8 and PS10; examples E1 to E4 and E8). Each test starts main.ts as a child process
// from a new, unrelated working directory. No test here needs a server: the command ends before it makes a client.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accountsIn,
  argsFor,
  MARK,
  NOTHING_MAPPED,
  PREFIX,
  type Setup,
  UNEXPECTED,
  USAGE,
  writeConfig,
} from "../../tests/helpers/push-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  copyProgram,
  FLAG,
  GENEROUS_MS,
  installEntryCleanup,
  MAIN,
  mainFile,
  NEEDS_FLAG,
  ownLines,
  runPush,
  setUpEntry,
  startNode,
} from "../../tests/helpers/push-entry.js";

installEntryCleanup();

/** Refused with only the line about the flag. */
const ONLY_NEEDS_FLAG = { code: 1, signal: null, out: "", err: `${NEEDS_FLAG}\n` };

describe("PE2 started without --disable-sigusr1", { timeout: GENEROUS_MS }, () => {
  const STARTS: readonly { readonly how: string; readonly env: Record<string, string> }[] = [
    { how: "E1 no flag", env: {} },
    { how: "E2 the flag only in NODE_OPTIONS", env: { NODE_OPTIONS: FLAG } },
  ];

  for (const { how, env } of STARTS) {
    it(`${how}: gives 1, an empty stdout and on stderr only the line about the flag`, async () => {
      const setup = setUpEntry();
      const ran = await runPush(setup, { nodeOptions: [], env: { ...setup.env, ...env } });
      expect(ran).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: the same with a wrong argument, so the check comes first`, async () => {
      const setup = setUpEntry();
      const ran = await runPush(setup, {
        nodeOptions: [],
        env: { ...setup.env, ...env },
        args: ["--unknown"],
      });
      expect(ran).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: the same without FINANCE_CONFIG, so the check comes first`, async () => {
      const ran = await runPush(setUpEntry(), { nodeOptions: [], env });
      expect(ran).toEqual(ONLY_NEEDS_FLAG);
    });
  }

  it("the flag after the program file is an argument of the command and does not count", async () => {
    const setup = setUpEntry();
    const ran = await runPush(setup, { nodeOptions: [], args: [...argsFor(setup), FLAG] });
    expect(ran).toEqual(ONLY_NEEDS_FLAG);
  });

  it("it has loaded no other file of the app: a copy with only main.ts gives the same", async () => {
    const setup = setUpEntry();
    const copy = tempDir();
    mkdirSync(join(copy, "src/push-command"), { recursive: true });
    cpSync(mainFile(), join(copy, MAIN));
    cpSync(repoPath("package.json"), join(copy, "package.json"));
    const ran = await runPush(setup, { main: join(copy, MAIN), nodeOptions: [] });
    expect(ran).toEqual(ONLY_NEEDS_FLAG);
  });
});

/** A config in which no account has `actual`. */
function unmapAll(setup: Setup): void {
  writeConfig(setup, (doc) => {
    for (const account of accountsIn(doc)) delete account.actual;
  });
}

describe("PE3 started from another working directory", { timeout: GENEROUS_MS }, () => {
  it("E4 a config without a mapped account gives 0 and `no account is mapped to Actual`", async () => {
    const setup = setUpEntry();
    unmapAll(setup);
    const ran = await runPush(setup);
    expect(ran).toMatchObject({ code: 0, signal: null, out: `${NOTHING_MAPPED}\n` });
    expect(ownLines(ran.err)).toEqual([]);
  });

  it("PS10 E8 no arguments and a config without a mapped account give 0 and `no account is mapped to Actual`", async () => {
    const setup = setUpEntry();
    unmapAll(setup);
    const ran = await runPush(setup, { args: [] });
    expect(ran).toMatchObject({ code: 0, signal: null, out: `${NOTHING_MAPPED}\n` });
    expect(ownLines(ran.err)).toEqual([]);
  });

  it("an unset FINANCE_CONFIG gives 1 with its message", async () => {
    const setup = setUpEntry();
    const ran = await runPush(setup, { env: { FINANCE_SECRETS_DIR: setup.secretsDir } });
    expect(ran).toMatchObject({ code: 1, signal: null, out: "" });
    expect(ownLines(ran.err)).toEqual([`${PREFIX}FINANCE_CONFIG is not set`]);
  });

  it("E3 --records without a path gives 1 with the usage message", async () => {
    const ran = await runPush(setUpEntry(), { args: ["--records"] });
    expect(ran).toMatchObject({ code: 1, signal: null, out: "" });
    expect(ownLines(ran.err)).toEqual([USAGE]);
  });

  it("an unknown argument gives 1 with the usage message, which does not repeat it", async () => {
    const setup = setUpEntry();
    const ran = await runPush(setup, { args: [...argsFor(setup), `--${MARK.arg}`] });
    expect(ran).toMatchObject({ code: 1, signal: null, out: "" });
    expect(ownLines(ran.err)).toEqual([USAGE]);
    expect(ran.err).not.toContain(MARK.arg);
  });

  it("a secrets directory inside the repository is refused with 1", async () => {
    const setup = setUpEntry();
    const env = { ...setup.env, FINANCE_SECRETS_DIR: repoPath("fixtures") };
    const ran = await runPush(setup, { env });
    expect(ran).toMatchObject({ code: 1, signal: null, out: "" });
    expect(ownLines(ran.err)).toEqual([
      `${PREFIX}secrets directory: must be outside this repository`,
    ]);
  });
});

describe("PE8 a needed package cannot be found", { timeout: GENEROUS_MS }, () => {
  it("gives 1 and on stderr only `finance push: unexpected error`, with no path", async () => {
    const setup = setUpEntry();
    const copy = tempDir();
    const main = copyProgram(copy);
    const ran = await runPush(setup, { main });
    expect(ran).toEqual({ code: 1, signal: null, out: "", err: `${UNEXPECTED}\n` });
  });

  it("the same when a file of the app is missing", async () => {
    const setup = setUpEntry();
    const copy = tempDir();
    const main = copyProgram(copy);
    rmSync(join(copy, "src/actual-sync"), { recursive: true });
    expect(existsSync(main)).toBe(true);
    const command = startNode([FLAG, main, ...argsFor(setup)], setup.env);
    expect(await command.ended).toEqual({ code: 1, signal: null });
    expect(command.out()).toBe("");
    expect(command.err()).toBe(`${UNEXPECTED}\n`);
  });
});
