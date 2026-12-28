// T121 restore command: the refusals (src/backup-command/SPEC.md § Name of the backup; § Order of a restore, steps 1 to
// 5; § Messages of a restore; criteria BR2 to BR4). `expectRestoreRefused` checks exit code 1, exactly these lines on
// `err`, nothing on `out`, that no line holds a marker, a key, a path or the name of a backup, and that nothing in the
// world has changed.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  configLines,
  configure,
  dropSecret,
  type Edit,
  envOf,
  IN_REPOSITORY,
  invalidConfig,
  NAME,
  NO_SECTION,
  putSecret,
  TEXT_MARKER,
  withBackupDir,
  withoutBackup,
  type World,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backedUp,
  expectRestoreRefused,
  GIVE_A_NAME,
  type RestoreOver,
} from "../../tests/helpers/restore-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards } from "../../tests/helpers/scenarios.js";
import { formatSecretError } from "../secret-refs/index.js";

installGuards();

const NO_SECRETS_DIR = formatSecretError({ kind: "not-configured" });
const without = (w: World, name: "FINANCE_CONFIG" | "FINANCE_SECRETS_DIR") => ({
  ...envOf(w),
  [name]: undefined,
});

describe("BR2 every list of arguments but one good name is refused and not repeated", () => {
  const CASES: readonly (readonly [string, (w: World) => readonly string[]])[] = [
    ["no argument", () => []],
    ["one empty argument", () => [""]],
    ["--help", () => ["--help"]],
    ["a good name twice", () => [NAME, NAME]],
    ["-- and a good name", () => ["--", NAME]],
    ["a good name after ./", () => [`./${NAME}`]],
    ["a good name after ../", () => [`../${NAME}`]],
    ["a good name after /", () => [`/${NAME}`]],
    ["a good name after the path of backup.dir", (w) => [`${w.backupDir}/${NAME}`]],
    ["a good name and a space", () => [`${NAME} `]],
    ["a good name and a line feed", () => [`${NAME}\n`]],
    ["a line feed and a good name", () => [`\n${NAME}`]],
    ["z for Z", () => [NAME.replace("Z.", "z.")]],
    ["one digit less in the time", () => [NAME.replace("040506", "04050")]],
    ["one digit less in the date", () => [NAME.replace("20260310", "2026031")]],
    ["one digit more in the time", () => [NAME.replace("040506", "0405060")]],
    ["a digit that is not ASCII", () => [NAME.replace("040506", "04050\u0666")]],
    ["another character for the point", () => [NAME.replace(".enc", "xenc")]],
    ["no .enc", () => [NAME.replace(".enc", "")]],
    ["the name of a temporary file of a backup", () => [`.${NAME.replace(".enc", ".tmp")}`]],
    ["an argument with a marker", () => [`--key=${TEXT_MARKER}`]],
  ];
  it.each(CASES)(
    "%s: the message for the argument, also with FINANCE_CONFIG unset",
    async (_, args) => {
      const w = await backedUp();
      await expectRestoreRefused(w, [GIVE_A_NAME], { args: args(w) });
      await expectRestoreRefused(w, [GIVE_A_NAME], {
        args: args(w),
        env: without(w, "FINANCE_CONFIG"),
      });
    },
  );
});

describe("BR3 the config", () => {
  it.each([
    ["unset", undefined],
    ["empty", ""],
  ])("FINANCE_CONFIG %s: the lines of formatConfigIssues", async (_, value) => {
    const w = await backedUp();
    const env = { ...envOf(w), FINANCE_CONFIG: value };
    await expectRestoreRefused(w, configLines(env), { env });
  });

  it("a config that is not valid: the lines of formatConfigIssues, one call of err for each", async () => {
    const w = await backedUp();
    configure(w, invalidConfig);
    const lines = configLines(envOf(w));
    expect(lines.length).toBeGreaterThan(1);
    await expectRestoreRefused(w, lines);
    // Nor one that is not JSON.
    writeWithMode(w.configPath, `{ "_synthetic": true, "${TEXT_MARKER}`);
    await expectRestoreRefused(w, configLines(envOf(w)));
  });

  it("a valid config without backup: the message for the section, also with FINANCE_SECRETS_DIR unset", async () => {
    const w = await backedUp();
    configure(w, withoutBackup);
    await expectRestoreRefused(w, [NO_SECTION]);
    await expectRestoreRefused(w, [NO_SECTION], { env: without(w, "FINANCE_SECRETS_DIR") });
  });

  const REPO = "/srv/example-app/repo";
  it.each([REPO, `${REPO}/`, `${REPO}/backups`, `${REPO}/a/b`, "/srv//example-app/./repo/backups"])(
    "backup.dir %s is refused as inside the repository, also with FINANCE_SECRETS_DIR unset",
    async (dir) => {
      const w = await backedUp();
      configure(w, withBackupDir(dir));
      await expectRestoreRefused(w, [IN_REPOSITORY], { repoDir: REPO });
      await expectRestoreRefused(w, [IN_REPOSITORY], {
        repoDir: REPO,
        env: without(w, "FINANCE_SECRETS_DIR"),
      });
    },
  );

  it("backup.dir beside the repository, with a name that starts with the same letters, passes this step", async () => {
    const w = await backedUp();
    configure(w, withBackupDir(`${REPO}-backups`));
    await expectRestoreRefused(w, [NO_SECRETS_DIR], {
      repoDir: REPO,
      env: without(w, "FINANCE_SECRETS_DIR"),
    });
  });
});

describe("BR4 the secrets", () => {
  it("FINANCE_SECRETS_DIR unset", async () => {
    const w = await backedUp();
    await expectRestoreRefused(w, [NO_SECRETS_DIR], { env: without(w, "FINANCE_SECRETS_DIR") });
  });

  it("a secrets directory inside repoDir", async () => {
    const w = await backedUp();
    const inside = join(w.repoDir, "secrets");
    mkdirSync(inside, { mode: 0o700 });
    await expectRestoreRefused(w, [formatSecretError({ kind: "dir-in-repository" })], {
      env: { ...envOf(w), FINANCE_SECRETS_DIR: inside },
    });
  });

  it.each(["store-path", "store-key", "backup-key"])("no file %s", async (name) => {
    const w = await backedUp();
    dropSecret(w, name);
    await expectRestoreRefused(w, [formatSecretError({ kind: "missing", name })]);
  });

  it.each([
    ["store-key", 31],
    ["store-key", 33],
    ["backup-key", 31],
    ["backup-key", 33],
  ])("a %s of %i bytes; 32 is the only length that is accepted", async (name, bytes) => {
    const w = await backedUp();
    putSecret(w, name, "07".repeat(bytes));
    await expectRestoreRefused(w, [formatSecretError({ kind: "invalid-key", name })]);
  });
});

// ---- Two causes at once ----

type Cause = {
  readonly name: string;
  /** Changes the config. */
  readonly edit?: Edit;
  readonly prepare?: (w: World) => void;
  readonly over?: RestoreOver;
  readonly unset?: "FINANCE_SECRETS_DIR";
  readonly lines: (w: World) => readonly string[];
};

const missing = (name: string): Cause => ({
  name: `no file ${name}`,
  prepare: (w) => {
    dropSecret(w, name);
  },
  lines: () => [formatSecretError({ kind: "missing", name })],
});

/** One cause for each step of § Order of a restore, in that order. */
const CAUSES: readonly Cause[] = [
  { name: "no argument", over: { args: [] }, lines: () => [GIVE_A_NAME] },
  { name: "a config that is not valid", edit: invalidConfig, lines: (w) => configLines(envOf(w)) },
  { name: "no section", edit: withoutBackup, lines: () => [NO_SECTION] },
  {
    name: "a directory in the repository",
    edit: withBackupDir("/srv/example-app/repo/backups"),
    over: { repoDir: "/srv/example-app/repo" },
    lines: () => [IN_REPOSITORY],
  },
  { name: "no secrets directory", unset: "FINANCE_SECRETS_DIR", lines: () => [NO_SECRETS_DIR] },
  missing("store-path"),
  missing("store-key"),
  missing("backup-key"),
];
const PAIRS = CAUSES.flatMap((first, i) =>
  CAUSES.slice(i + 1)
    // Without the section there is no directory, so these two do not go together.
    .filter((second) => !(first.edit === withoutBackup && second.edit !== undefined))
    .map((second) => ({ first, second, title: `${first.name}, and ${second.name}` })),
);

describe("BR4 with two causes, the first one in the order of a restore is reported", () => {
  it.each(PAIRS)("$title", async ({ first, second }) => {
    const w = await backedUp();
    const both = [first, second];
    configure(w, ...both.flatMap(({ edit }) => (edit === undefined ? [] : [edit])));
    for (const { prepare } of both) prepare?.(w);
    const unset = both.some((cause) => cause.unset !== undefined);
    await expectRestoreRefused(w, first.lines(w), {
      env: unset ? without(w, "FINANCE_SECRETS_DIR") : envOf(w),
      ...first.over,
      ...second.over,
    });
  });
});
