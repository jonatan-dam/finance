// T119 backup command: the refusals (src/backup-command/SPEC.md § Order of a command, steps 1 to 5; § Directory in the
// repository; § Messages; criteria BC2 to BC5). `expectRefused` checks exit code 1, exactly these lines on `err`, nothing
// on `out`, that no line holds a marker, a key or a path, and that nothing in the world has changed.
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
  expectRefused,
  IN_REPOSITORY,
  invalidConfig,
  NO_ARGUMENTS,
  NO_SECTION,
  type Over,
  putSecret,
  TEXT_MARKER,
  withBackupDir,
  withoutBackup,
  world,
  type World,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards } from "../../tests/helpers/scenarios.js";
import { formatSecretError } from "../secret-refs/index.js";

installGuards();

const NO_SECRETS_DIR = formatSecretError({ kind: "not-configured" });
const without = (w: World, name: "FINANCE_CONFIG" | "FINANCE_SECRETS_DIR") => ({
  ...envOf(w),
  [name]: undefined,
});

describe("BC2 any argument is refused and not repeated", () => {
  it.each([
    ["one empty argument", [""]],
    ["--help", ["--help"]],
    ["--", ["--"]],
    ["two arguments", ["x", "y"]],
    ["an argument with a marker", [`--key=${TEXT_MARKER}`]],
  ])("%s: the message for arguments, also with FINANCE_CONFIG unset", async (_, args) => {
    const w = await world();
    await expectRefused(w, [NO_ARGUMENTS], { args });
    await expectRefused(w, [NO_ARGUMENTS], { args, env: without(w, "FINANCE_CONFIG") });
  });
});

describe("BC3 the config", () => {
  it.each([
    ["unset", undefined],
    ["empty", ""],
  ])("FINANCE_CONFIG %s: the lines of formatConfigIssues", async (_, value) => {
    const w = await world();
    const env = { ...envOf(w), FINANCE_CONFIG: value };
    await expectRefused(w, configLines(env), { env });
  });

  it("a config file that does not exist, or that is not JSON: the lines of formatConfigIssues", async () => {
    const w = await world();
    const env = { ...envOf(w), FINANCE_CONFIG: `${w.configPath}.gone` };
    await expectRefused(w, configLines(env), { env });
    writeWithMode(w.configPath, `{ "_synthetic": true, "${TEXT_MARKER}`);
    await expectRefused(w, configLines(envOf(w)));
  });

  it("a config that is not valid: the lines of formatConfigIssues, one call of err for each", async () => {
    const w = await world();
    configure(w, invalidConfig);
    const lines = configLines(envOf(w));
    expect(lines.length).toBeGreaterThan(1);
    await expectRefused(w, lines);
  });

  it("a valid config without backup: the message for the section, also with FINANCE_SECRETS_DIR unset", async () => {
    const w = await world();
    configure(w, withoutBackup);
    await expectRefused(w, [NO_SECTION]);
    await expectRefused(w, [NO_SECTION], { env: without(w, "FINANCE_SECRETS_DIR") });
  });
});

describe("BC4 backup.dir and the repository", () => {
  const REPO_DIRS = ["/srv/example-app/repo", "/srv/example-app/repo/"];

  it.each([
    "/srv/example-app/repo",
    "/srv/example-app/repo/",
    "/srv/example-app/repo/backups",
    "/srv/example-app/repo/a/b",
    "/srv//example-app/./repo/backups",
  ])("%s is refused as inside the repository, also with FINANCE_SECRETS_DIR unset", async (dir) => {
    const w = await world();
    configure(w, withBackupDir(dir));
    for (const repoDir of REPO_DIRS) {
      await expectRefused(w, [IN_REPOSITORY], { repoDir });
      await expectRefused(w, [IN_REPOSITORY], { repoDir, env: without(w, "FINANCE_SECRETS_DIR") });
    }
  });

  it.each([
    "/srv/example-app/repo-backups",
    "/srv/example-app/repo\\backups",
    "/srv/example-app/Repo/backups",
    "/srv/example-app",
    "/",
  ])(
    "%s passes this step: with FINANCE_SECRETS_DIR unset the message is that for it",
    async (dir) => {
      const w = await world();
      configure(w, withBackupDir(dir));
      for (const repoDir of REPO_DIRS)
        await expectRefused(w, [NO_SECRETS_DIR], {
          repoDir,
          env: without(w, "FINANCE_SECRETS_DIR"),
        });
    },
  );
});

describe("BC5 the secrets", () => {
  it("FINANCE_SECRETS_DIR unset", async () => {
    const w = await world();
    await expectRefused(w, [NO_SECRETS_DIR], { env: without(w, "FINANCE_SECRETS_DIR") });
  });

  it("a secrets directory inside repoDir", async () => {
    const w = await world();
    const inside = join(w.repoDir, "secrets");
    mkdirSync(inside, { mode: 0o700 });
    await expectRefused(w, [formatSecretError({ kind: "dir-in-repository" })], {
      env: { ...envOf(w), FINANCE_SECRETS_DIR: inside },
    });
  });

  it.each(["store-path", "store-key", "backup-key"])("no file %s", async (name) => {
    const w = await world();
    dropSecret(w, name);
    await expectRefused(w, [formatSecretError({ kind: "missing", name })]);
  });

  it.each([
    ["store-key", 31],
    ["store-key", 33],
    ["backup-key", 31],
    ["backup-key", 33],
  ])("a %s of %i bytes; 32 is the only length that is accepted", async (name, bytes) => {
    const w = await world();
    putSecret(w, name, "07".repeat(bytes));
    await expectRefused(w, [formatSecretError({ kind: "invalid-key", name })]);
  });
});

// ---- Two causes at once ----

type Cause = {
  readonly name: string;
  /** Changes the config. Causes of the same step cannot be combined. */
  readonly edit?: Edit;
  readonly prepare?: (w: World) => void;
  readonly over?: (w: World) => Over;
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

/** One cause for each step of § Order of a command, in that order. */
const CAUSES: readonly Cause[] = [
  { name: "an argument", over: () => ({ args: ["x"] }), lines: () => [NO_ARGUMENTS] },
  { name: "a config that is not valid", edit: invalidConfig, lines: (w) => configLines(envOf(w)) },
  { name: "no section", edit: withoutBackup, lines: () => [NO_SECTION] },
  {
    name: "a directory in the repository",
    edit: (doc) => {
      // Without the section there is no directory; the pair of both is left out below.
      doc.backup = { dir: "/srv/example-app/repo/backups", key_ref: "secret:backup-key" };
    },
    over: () => ({ repoDir: "/srv/example-app/repo" }),
    lines: () => [IN_REPOSITORY],
  },
  { name: "no secrets directory", unset: "FINANCE_SECRETS_DIR", lines: () => [NO_SECRETS_DIR] },
  missing("store-path"),
  missing("store-key"),
  missing("backup-key"),
];
const PAIRS = CAUSES.flatMap((first, i) =>
  CAUSES.slice(i + 1)
    .filter((second) => !(first.edit === withoutBackup && second.edit !== undefined))
    .map((second) => ({ first, second, title: `${first.name}, and ${second.name}` })),
);

describe("BC5 with two causes, the first one in the order of a command is reported", () => {
  it.each(PAIRS)("$title", async ({ first, second }) => {
    const w = await world();
    const both = [first, second];
    configure(w, ...both.flatMap(({ edit }) => (edit === undefined ? [] : [edit])));
    for (const { prepare } of both) prepare?.(w);
    const unset = both.some((cause) => cause.unset !== undefined);
    await expectRefused(w, first.lines(w), {
      env: unset ? without(w, "FINANCE_SECRETS_DIR") : envOf(w),
      ...first.over?.(w),
      ...second.over?.(w),
    });
  });
});
