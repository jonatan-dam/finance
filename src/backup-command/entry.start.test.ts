// T120 entry file of the backup command: starting it (src/backup-command/SPEC.md § Entry file, steps 1 to 5; acceptance
// criteria BE2, BE3, BE4, BE5, BE9, BE10 and BE12; examples E1, E3 to E15). Each test starts main.ts as a child process
// from a new, unrelated working directory and compares the whole output.
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  configure,
  envOf,
  IN_REPOSITORY,
  UNEXPECTED,
  withBackupDir,
  world,
  type World,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backupSize,
  contentsOf,
  copyBackup,
  ENTRY_EXAMPLES,
  type Example,
  EXAMPLES,
  expectBackup,
  installBackupEntryCleanup,
  MAIN,
  NEEDS_FLAG,
  outcomeOf,
  refusedWith,
  restoredFrom,
  runBackupEntry,
  startBackup,
  UNSET,
} from "../../tests/helpers/backup-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { copyOnlyMain, mainFile, type StartOptions } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { FLAG, GENEROUS_MS } from "../../tests/helpers/push-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ID } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { namesIn, tree } from "../../tests/helpers/store-backup.js";

installBackupEntryCleanup();

/** The setup of E1. */
const setup = (): Promise<World> => world("scenario");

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
  { also: "an argument", args: ["--now"] },
  { also: "no FINANCE_CONFIG", noConfig: true },
  { also: "no file of the app but main.ts", onlyMain: true },
];

/** The start in this situation, with these variables and arguments besides. */
function startIn(
  w: World,
  s: Situation,
  env: Readonly<Record<string, string>>,
  args: readonly string[] = [],
): StartOptions {
  const usual = s.noConfig === true ? { FINANCE_SECRETS_DIR: w.secretsDir } : envOf(w);
  return {
    args: [...args, ...(s.args ?? [])],
    env: { ...usual, ...env, ...s.env },
    ...(s.onlyMain === true ? { main: copyOnlyMain(MAIN) } : {}),
  };
}

describe("BE2 started without --disable-sigusr1: 1, an empty stdout, only the line about the flag, and no file", {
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
        expect((await runBackupEntry(w, start)).outcome).toEqual(refusedWith(NEEDS_FLAG));
        expect(namesIn(w.backupDir)).toEqual([]);
      });
});

describe("BE3 started with the flag and with NODE_DEBUG set: 1, an empty stdout, only the line about it, and no file", {
  timeout: GENEROUS_MS,
}, () => {
  for (const value of ["http", "tls", "undici", ""])
    for (const situation of SITUATIONS)
      it(`NODE_DEBUG=${value === "" ? "(empty)" : value}, with ${situation.also}`, async () => {
        const w = await setup();
        const start = startIn(w, situation, { NODE_DEBUG: value });
        expect((await runBackupEntry(w, start)).outcome).toEqual(refusedWith(UNSET));
        expect(namesIn(w.backupDir)).toEqual([]);
      });

  it("NODE_TLS_REJECT_UNAUTHORIZED=0 is not refused: E1 gives 0 and its line", async () => {
    const w = await setup();
    const env = { ...envOf(w), NODE_TLS_REJECT_UNAUTHORIZED: "0" };
    expectBackup(w, await runBackupEntry(w, { env }));
  });
});

describe("BE4 the setup of E1 with the repository's own main.ts", { timeout: GENEROUS_MS }, () => {
  it.each([
    { zone: "no TZ", env: {} },
    { zone: "TZ=Pacific/Kiritimati", env: { TZ: "Pacific/Kiritimati" } },
  ])(
    "with $zone: 0, the line with the time in UTC, one file of mode 0600, and the restored store reads the same",
    async ({ env }) => {
      const w = await setup();
      const before = tree(join(w.base, "store"));
      const ran = await runBackupEntry(w, { env: { ...envOf(w), ...env } });
      const name = expectBackup(w, ran);
      expect(tree(join(w.base, "store"))).toEqual(before);

      const contents = await contentsOf(await restoredFrom(w, name));
      expect(contents.scenarios.map(({ id }) => id)).toEqual([ID]);
      expect(contents).toEqual(await contentsOf(w.storePath));
    },
  );
});

describe("BE5 commands that end without a backup, with the repository's own main.ts", {
  timeout: GENEROUS_MS,
}, () => {
  /** Runs the command, and checks its outcome and that it has changed nothing in the world. */
  async function expectNothingNew(
    w: World,
    expected: Example["expected"],
    o: StartOptions = {},
  ): Promise<void> {
    const before = tree(w.base);
    expect((await runBackupEntry(w, o)).outcome).toEqual(expected);
    expect(tree(w.base)).toEqual(before);
  }

  it.each<Example>(Object.values(EXAMPLES))(
    "$name: its stdout, stderr and exit code, and nothing has changed",
    async ({ args = [], change, expected }) => {
      const w = await setup();
      change?.(w);
      await expectNothingNew(w, expected, { args });
    },
  );

  it("E5 in the repository: a path directly below it at which nothing exists is refused, and nothing is made there", async () => {
    const w = await setup();
    const dir = repoPath("t120-synthetic-backups");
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

describe("BE9 the reading ends of stdout and stderr are closed before the first line", {
  timeout: GENEROUS_MS,
}, () => {
  /** The exit code of the command; the test reads none of its output. */
  async function codeUnread(w: World, args: readonly string[] = []): Promise<number | null> {
    const command = startBackup(w, { args });
    // At once, so long before Node.js has started and the command can write a line.
    command.child.stdout?.destroy();
    command.child.stderr?.destroy();
    const { code, ...rest } = await command.outcome;
    expect(rest).toEqual({ signal: null, out: "", err: "" });
    return code;
  }

  it("the setup of E1 still gives 0 and one new backup", async () => {
    const w = await setup();
    expect(await codeUnread(w)).toBe(0);
    const names = namesIn(w.backupDir);
    expect(names).toHaveLength(1);
    const restored = await restoredFrom(w, names[0] ?? "");
    expect(await contentsOf(restored)).toEqual(await contentsOf(w.storePath));
  });

  it("that of E8 still gives 2", async () => {
    const w = await setup();
    EXAMPLES.E8.change(w);
    expect(await codeUnread(w)).toBe(2);
  });

  it("that of E3 still gives 1", async () => {
    expect(await codeUnread(await setup(), EXAMPLES.E3.args)).toBe(1);
  });
});

describe("BE10 a file or package that the command needs is missing: 1, an empty stdout and only `unexpected error`, with no path", {
  timeout: GENEROUS_MS,
}, () => {
  it("in a copy without the link to the packages; a copy with the link gives E1", async () => {
    const w = await setup();
    const { main } = copyBackup({ packages: false });
    expect((await runBackupEntry(w, { main })).outcome).toEqual(refusedWith(UNEXPECTED));
    expect(namesIn(w.backupDir)).toEqual([]);
    expectBackup(w, await runBackupEntry(w, { main: copyBackup().main }));
  });

  it("in a copy without src/store", async () => {
    const w = await setup();
    const { root, main } = copyBackup();
    rmSync(join(root, "src/store"), { recursive: true });
    expect((await runBackupEntry(w, { main })).outcome).toEqual(refusedWith(UNEXPECTED));
    expect(namesIn(w.backupDir)).toEqual([]);
  });
});

describe("BE12 the examples E11 to E15, started with the setup of E1", {
  timeout: GENEROUS_MS,
}, () => {
  it("the fixture holds all five", () => {
    mainFile(MAIN);
    const ids = ENTRY_EXAMPLES.map(({ name }) => name.split(" ")[0]);
    expect(ids).toEqual(["E11", "E12", "E13", "E14", "E15"]);
  });

  it.each(ENTRY_EXAMPLES)("$name: its stdout, stderr and exit code", async (e) => {
    const w = await setup();
    const ran = await runBackupEntry(w, {
      nodeOptions: e.flag ? [FLAG] : [],
      env: { ...envOf(w), ...e.env },
      args: e.args ?? [],
    });
    let time = "";
    if (e.exit === 0) time = expectBackup(w, ran).replace(/^store-backup-|\.enc$/g, "");
    else expect(namesIn(w.backupDir)).toEqual([]);
    const out = e.out.map((line) =>
      line.replace("<the present time in UTC>", time).replace("<N + 44>", String(backupSize(w))),
    );
    expect(ran.outcome).toEqual(outcomeOf({ ...e, out }));
  });
});
