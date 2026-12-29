// T122 entry file of the restore: starting it (src/backup-command/SPEC.md § Entry file of the restore, steps 1 to 5;
// acceptance criteria RP2, RP3, RP4, RP5, RP9, RP10 and RP12; examples E16 to E30). Each test starts restore-main.ts as a
// child process from a new, unrelated working directory and compares the whole output. Unless stated, the setup is that
// of E16: a backup with the name F, and the store moved away.
import { existsSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  configure,
  envOf,
  IN_REPOSITORY,
  NAME,
  UNEXPECTED,
  withBackupDir,
  world,
  type World,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectBackup,
  installBackupEntryCleanup,
  NEEDS_FLAG,
  runBackupEntry,
  UNSET,
} from "../../tests/helpers/backup-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { copyOnlyMain, mainFile, type StartOptions } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { FLAG, GENEROUS_MS } from "../../tests/helpers/push-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type BackedUp,
  backedUp,
  contentsOf,
  moveAway,
} from "../../tests/helpers/restore-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  copyRestore,
  ENTRY_EXAMPLES,
  type Example,
  EXAMPLES,
  expectNothingNew,
  expectOnlyStoreIsNew,
  expectRestored,
  notRestored,
  outcomeOf,
  refusedWith,
  RESTORE_MAIN,
  runRestoreEntry,
  startRestore,
} from "../../tests/helpers/restore-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ID } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ID_MARKERS, tree } from "../../tests/helpers/store-backup.js";

installBackupEntryCleanup();

/** The setup of E16. */
const setup = (): Promise<BackedUp> => backedUp("scenario");

/** What else is wrong with a start, or missing: the checks of the start must come before all of it. */
type Situation = {
  readonly also: string;
  readonly noArgument?: boolean;
  readonly env?: Readonly<Record<string, string>>;
  readonly noConfig?: boolean;
  readonly onlyMain?: boolean;
};
const SITUATIONS: readonly Situation[] = [
  { also: "nothing else wrong" },
  { also: "no argument", noArgument: true },
  { also: "no FINANCE_CONFIG", noConfig: true },
  { also: "no file of the app but restore-main.ts", onlyMain: true },
];

/** The start in this situation, with these variables, and with `args` after the usual argument. */
function startIn(
  w: World,
  s: Situation,
  env: Readonly<Record<string, string>>,
  args: readonly string[] = [],
): StartOptions {
  const usual = s.noConfig === true ? { FINANCE_SECRETS_DIR: w.secretsDir } : envOf(w);
  return {
    args: [...(s.noArgument === true ? [] : [NAME]), ...args],
    env: { ...usual, ...env, ...s.env },
    ...(s.onlyMain === true ? { main: copyOnlyMain(RESTORE_MAIN) } : {}),
  };
}

describe("RP2 started without --disable-sigusr1: 1, an empty stdout, only the line about the flag, and nothing has changed", {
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
        const w = await setup();
        const start = { ...startIn(w, situation, env, args), nodeOptions: [] };
        await expectNothingNew(w, refusedWith(NEEDS_FLAG), start);
      });
});

describe("RP3 started with the flag and with NODE_DEBUG set: 1, an empty stdout, only the line about it, and nothing has changed", {
  timeout: GENEROUS_MS,
}, () => {
  for (const value of ["http", "tls", "undici", ""])
    for (const situation of SITUATIONS)
      it(`NODE_DEBUG=${value === "" ? "(empty)" : value}, with ${situation.also}`, async () => {
        const w = await setup();
        const start = startIn(w, situation, { NODE_DEBUG: value });
        await expectNothingNew(w, refusedWith(UNSET), start);
      });
});

describe("RP4 a backup by the repository's own main.ts, restored by its own restore-main.ts", {
  timeout: GENEROUS_MS,
}, () => {
  it("with the name in the line of the first: 0, the 14 lines, one new file of mode 0600, and every repository reads the same", async () => {
    const before = await world("filled");
    const name = expectBackup(before, await runBackupEntry(before));
    const w: BackedUp = { ...before, original: moveAway(before) };
    await expectRestored(w, { args: [name] });

    // Not empty: the scenario, the import data and the consent of the synthetic store are there.
    const contents = await contentsOf(w.storePath);
    expect(contents.scenarios.map(({ id }) => id)).toContain(ID);
    expect(contents.bankIds).toEqual([ID_MARKERS.bank]);
    expect(contents.imports).not.toEqual({});
  });
});

describe("RP5 commands that end without a store, with the repository's own restore-main.ts", {
  timeout: GENEROUS_MS,
}, () => {
  it("E17 a store is there: the second of two restores gives 2 with `already-exists`, and nothing has changed", async () => {
    const w = await setup();
    await expectRestored(w);
    await expectNothingNew(w, notRestored("already-exists"));
  });

  it.each<Example>(Object.values(EXAMPLES))(
    "$name: its stdout, stderr and exit code, and nothing has changed",
    async ({ args = () => [NAME], change, expected }) => {
      const w = await setup();
      change?.(w);
      await expectNothingNew(w, expected, { args: args(w) });
    },
  );

  it("a backup.dir directly below the repository at which nothing exists is refused, and nothing is made there", async () => {
    const w = await setup();
    const dir = repoPath("t122-synthetic-backups");
    expect(existsSync(dir)).toBe(false);
    configure(w, withBackupDir(dir));
    await expectNothingNew(w, refusedWith(IN_REPOSITORY));
    expect(existsSync(dir)).toBe(false);
  });

  it("an unset FINANCE_CONFIG gives 1 with its message", async () => {
    const w = await setup();
    const env = { FINANCE_SECRETS_DIR: w.secretsDir };
    await expectNothingNew(w, refusedWith("FINANCE_CONFIG is not set"), { env });
  });

  it("a secrets directory inside the repository gives 1 with its message", async () => {
    const w = await setup();
    const env = { ...envOf(w), FINANCE_SECRETS_DIR: repoPath("fixtures") };
    const line = "secrets directory: must be outside this repository";
    await expectNothingNew(w, refusedWith(line), { env });
  });
});

describe("RP9 the reading ends of stdout and stderr are closed before the first line", {
  timeout: GENEROUS_MS,
}, () => {
  /** The exit code of the command; the test reads none of its output. */
  async function codeUnread(w: World, args: readonly string[]): Promise<number | null> {
    const command = startRestore(w, { args });
    // At once, so long before Node.js has started and the command can write a line.
    command.child.stdout?.destroy();
    command.child.stderr?.destroy();
    const { code, ...rest } = await command.outcome;
    expect(rest).toEqual({ signal: null, out: "", err: "" });
    return code;
  }

  it("the setup of E16 still gives 0 and the store", async () => {
    const w = await setup();
    const before = tree(w.base);
    expect(await codeUnread(w, [NAME])).toBe(0);
    expectOnlyStoreIsNew(w, before);
    expect(await contentsOf(w.storePath)).toEqual(await contentsOf(w.original));
  });

  it("that of E22 still gives 2", async () => {
    expect(await codeUnread(await setup(), EXAMPLES.E22.args())).toBe(2);
  });

  it("that of E18 still gives 1", async () => {
    expect(await codeUnread(await setup(), EXAMPLES.E18.args())).toBe(1);
  });
});

describe("RP10 a file or package that the command needs is missing: 1, an empty stdout and only `unexpected error`, with no path, and nothing has changed", {
  timeout: GENEROUS_MS,
}, () => {
  it("in a copy without the link to the packages; a copy with the link gives E16", async () => {
    const w = await setup();
    const { main } = copyRestore({ packages: false });
    await expectNothingNew(w, refusedWith(UNEXPECTED), { main });
    await expectRestored(w, { main: copyRestore().main });
  });

  it("in a copy without src/store", async () => {
    const w = await setup();
    const { root, main } = copyRestore();
    rmSync(join(root, "src/store"), { recursive: true });
    await expectNothingNew(w, refusedWith(UNEXPECTED), { main });
  });
});

describe("RP12 the examples E26 to E30, started with the setup of E16", {
  timeout: GENEROUS_MS,
}, () => {
  it("the fixture holds all five", () => {
    mainFile(RESTORE_MAIN);
    const ids = ENTRY_EXAMPLES.map(({ name }) => name.split(" ")[0]);
    expect(ids).toEqual(["E26", "E27", "E28", "E29", "E30"]);
  });

  it.each(ENTRY_EXAMPLES)("$name: its stdout, stderr and exit code", async (e) => {
    const w = await setup();
    const before = tree(w.base);
    const outcome = await runRestoreEntry(w, {
      nodeOptions: e.flag ? [FLAG] : [],
      env: { ...envOf(w), ...e.env },
      args: e.args,
    });
    const size = String(statSync(w.original).size);
    const out = e.out.map((line) => line.replace("<N>", size));
    expect(outcome).toEqual(outcomeOf({ ...e, out }));
    if (e.exit === 0) expectOnlyStoreIsNew(w, before);
    else expect(tree(w.base)).toEqual(before);
  });
});
