// T119 backup command: the property tests of src/backup-command/SPEC.md § Invariants (criterion BC12). Generated
// arguments, environments, configs, paths, keys and times, on real files. Deterministic: fast-check with a fixed seed.
// `command` checks after every run that the code is 0, 1 or 2, that the number of lines fits the code, that the only
// change on disk is the one file that the line names, and that no line holds a marker, a key or a path. The tests here
// compare the result with the first cause in the order of the SPEC, and count what they saw, so that none is empty.
import { readFileSync, rmdirSync, rmSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  configLines,
  configure,
  dropSecret,
  type Edit,
  envOf,
  errorLine,
  expectRefused,
  hexOf,
  IN_REPOSITORY,
  invalidConfig,
  type Kind,
  NO_ARGUMENTS,
  NO_SECTION,
  type Over,
  prepare,
  putSecret,
  TEXT_MARKER,
  UNEXPECTED,
  withBackupDir,
  withMarkedIds,
  withoutAccounts,
  withoutBackup,
  withoutPrefix,
  world,
  type World,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir, writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, keyK, openOk, optionsFor, withRaw } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fillStore, openBackup } from "../../tests/helpers/store-backup.js";
import { formatSecretError } from "../secret-refs/index.js";
import { runBackupCommand } from "./index.js";

installGuards();

const SEED = 119_119;
/** Each run writes real files and SQLite databases. */
const SLOW_MS = 120_000;

const often = <T>(usual: T, ...others: readonly T[]): fc.Arbitrary<T> =>
  fc.oneof(
    { weight: 9, arbitrary: fc.constant(usual) },
    { weight: 1, arbitrary: fc.constantFrom(...others) },
  );

// ---- Whole commands ----

const keyArb = fc.uint8Array({ minLength: 32, maxLength: 32 });
const planArb = fc.record({
  args: often<readonly string[]>([], [""], [TEXT_MARKER], ["--dir", TEXT_MARKER]),
  config: often("ok", "unset", "no-file", "invalid"),
  accounts: fc.boolean(),
  backup: often("ok", "absent", "in-repository", "backslashes"),
  secretsDir: often("ok", "unset"),
  storePath: often("ok", "missing"),
  storeKey: often("ok", "missing", "short"),
  backupKey: often("ok", "missing", "short", "same"),
  directory: often("ok", "missing"),
  store: often("ok", "missing", "text", "empty", "newer", "other-key"),
  clock: often("ok", "throws", "invalid"),
  /** The ends of what the SPEC allows are the first and the last millisecond of 1970 to 9999. */
  time: fc.date({
    min: new Date(0),
    max: new Date("9999-12-31T23:59:59.999Z"),
    noInvalidDate: true,
  }),
  keys: fc
    .tuple(keyArb, keyArb, keyArb)
    .filter((keys) => new Set([...keys, keyK()].map(hexOf)).size === 4),
  deaf: fc.boolean(),
});
type Plan = typeof planArb extends fc.Arbitrary<infer T> ? T : never;

const without = (w: World, name: "FINANCE_CONFIG" | "FINANCE_SECRETS_DIR") => ({
  ...envOf(w),
  [name]: undefined,
});

/** Sets up the machine of the plan, and gives what the command is started with. */
async function build(plan: Plan): Promise<{ w: World; over: Over }> {
  const w = await world();
  const [storeKey, backupKey, otherKey] = plan.keys;

  const edits: Edit[] = [plan.accounts ? withMarkedIds : withoutAccounts];
  if (plan.backup === "absent") edits.push(withoutBackup);
  if (plan.backup === "in-repository") edits.push(withBackupDir(`${w.repoDir}/backups`));
  if (plan.backup === "backslashes") edits.push(withBackupDir(`${w.base}/x\\..\\y`));
  if (plan.config === "invalid") edits.push(invalidConfig);
  configure(w, ...edits);
  if (plan.config === "no-file") rmSync(w.configPath);

  putSecret(w, "store-key", hexOf(storeKey).slice(plan.storeKey === "short" ? 2 : 0));
  putSecret(
    w,
    "backup-key",
    hexOf(plan.backupKey === "same" ? storeKey : backupKey).slice(
      plan.backupKey === "short" ? 2 : 0,
    ),
  );
  if (plan.storePath === "missing") dropSecret(w, "store-path");
  if (plan.storeKey === "missing") dropSecret(w, "store-key");
  if (plan.backupKey === "missing") dropSecret(w, "backup-key");
  if (plan.directory === "missing") rmdirSync(w.backupDir);

  // A store of this plan's own key; `world` has put another one there.
  rmSync(w.storePath);
  if (plan.store === "text") writeWithMode(w.storePath, '{"_synthetic":true}'.repeat(100));
  else if (plan.store === "empty") writeWithMode(w.storePath, "");
  else if (plan.store !== "missing") {
    const options = optionsFor(tempDir(), {
      key: plan.store === "other-key" ? otherKey : storeKey,
    });
    const store = await openOk(options);
    await fillStore(store);
    store.close();
    writeWithMode(w.storePath, readFileSync(options.path));
    if (plan.store === "newer")
      withRaw(w.storePath, (db) => {
        db.exec("PRAGMA user_version = 7");
      });
  }

  const now = (): Date => {
    if (plan.clock === "throws") throw new Error(TEXT_MARKER);
    return plan.clock === "invalid" ? new Date(Number.NaN) : plan.time;
  };
  const env = {
    ...envOf(w),
    ...(plan.config === "unset" ? { FINANCE_CONFIG: undefined } : {}),
    ...(plan.secretsDir === "unset" ? { FINANCE_SECRETS_DIR: undefined } : {}),
  };
  return { w, over: { args: plan.args, env, now, deaf: plan.deaf, keys: plan.keys } };
}

/** The code, and the lines on `err` for the first cause in the order of SPEC § Order of a command. */
function expected(plan: Plan, env: NonNullable<Over["env"]>): readonly [0 | 1 | 2, string[]] {
  const secret = (name: string, state: string): [1, string[]] => [
    1,
    [formatSecretError({ kind: state === "missing" ? "missing" : "invalid-key", name })],
  ];
  if (plan.args.length > 0) return [1, [NO_ARGUMENTS]];
  if (plan.config !== "ok") return [1, configLines(env)];
  if (plan.backup === "absent") return [1, [NO_SECTION]];
  if (plan.backup === "in-repository") return [1, [IN_REPOSITORY]];
  if (plan.secretsDir === "unset") return [1, [formatSecretError({ kind: "not-configured" })]];
  if (plan.storePath === "missing") return secret("store-path", "missing");
  if (plan.storeKey !== "ok") return secret("store-key", plan.storeKey);
  if (plan.backupKey === "missing" || plan.backupKey === "short")
    return secret("backup-key", plan.backupKey);
  if (plan.clock !== "ok" || plan.backup === "backslashes") return [1, [UNEXPECTED]];
  // From here on it is the order of `writeStoreBackup` (src/store/SPEC.md § Backup).
  if (plan.backupKey === "same") return [2, [errorLine("same-key")]];
  if (plan.directory === "missing") return [2, [errorLine("directory-missing")]];
  const kinds: Readonly<Record<string, Kind>> = {
    missing: "store-missing",
    text: "store-unreadable",
    empty: "not-a-store",
    newer: "schema-too-new",
    "other-key": "wrong-key",
  };
  const kind = kinds[plan.store];
  return kind === undefined ? [0, []] : [2, [errorLine(kind)]];
}

describe("BC12 invariants", () => {
  it(
    "every command resolves with 0, 1 or 2, has the lines of its code, and changes nothing but the one new file",
    async () => {
      const seen = { 0: 0, 1: 0, 2: 0 };
      await fc.assert(
        fc.asyncProperty(planArb, async (plan) => {
          const { w, over } = await build(plan);
          const [code, err] = expected(plan, over.env ?? {});
          const ran = await command(w, over);
          expect([ran.code, ran.err]).toEqual([code, err]);
          seen[ran.code] += 1;
          if (ran.code !== 0) return;
          // The name of the file is the time of `now`, and it opens with the backup key only.
          const name = /store-backup-\S+\.enc/.exec(ran.out[0] ?? "")?.[0] ?? "";
          const time = `${plan.time.toISOString().slice(0, 19).replaceAll(/[-:]/g, "")}Z`;
          expect(name).toBe(`store-backup-${time}.enc`);
          const database = openBackup(`${w.backupDir}/${name}`, plan.keys[1]);
          expect(database.equals(readFileSync(w.storePath))).toBe(true);
        }),
        { seed: SEED, numRuns: 80 },
      );
      for (const code of [0, 1, 2] as const) expect(seen[code]).toBeGreaterThan(4);
    },
    SLOW_MS,
  );

  it(
    "with at least one argument the result is the refusal for arguments, whatever the rest is",
    async () => {
      const argArb = fc.oneof(
        fc.string({ unit: "binary", maxLength: 20 }),
        fc.constantFrom("", "-", "--", "--help", "0", " "),
      );
      await fc.assert(
        fc.asyncProperty(
          planArb,
          fc.array(argArb, { minLength: 1, maxLength: 4 }),
          async (plan, args) => {
            const { w, over } = await build(plan);
            await expectRefused(w, [NO_ARGUMENTS], { ...over, args });
          },
        ),
        { seed: SEED, numRuns: 30 },
      );
    },
    SLOW_MS,
  );

  it(
    "backup.dir is in the repository exactly when its segments begin with those of repoDir",
    async () => {
      /** Any segment but `..`, an empty one and `.`; often a part of another one, or with a backslash. */
      const segmentArb = fc.oneof(
        fc.constantFrom("srv", "app", "App", "app-2", "app\\x", "...", "..x", "x..", " ", "a b"),
        fc
          .string({ unit: "binary", minLength: 1, maxLength: 6 })
          .filter((s) => !s.includes("/") && s !== "." && s !== ".."),
      );
      const segmentsArb = fc.array(segmentArb, { maxLength: 4 });
      /** The path of the segments, with empty segments and `.` between them and at the end. */
      const pathArb = (segments: readonly string[]): fc.Arbitrary<string> =>
        fc
          .array(fc.array(fc.constantFrom("", "."), { maxLength: 2 }), {
            minLength: segments.length + 1,
            maxLength: segments.length + 1,
          })
          .map((extra) => {
            const all = extra.flatMap((dots, i) => [...dots, ...segments.slice(i, i + 1)]);
            return `/${all.join("/")}`;
          });
      const begins = (dir: readonly string[], repo: readonly string[]): boolean =>
        repo.every((segment, i) => dir[i] === segment);
      const casesArb = segmentsArb
        .chain((repo) =>
          fc.record({
            repo: fc.constant(repo),
            dir: fc.oneof(
              segmentsArb,
              segmentsArb.map((rest) => [...repo, ...rest]),
              fc.nat({ max: repo.length }).map((n) => repo.slice(0, n)),
              // The last segment of the repository goes on: a directory beside it.
              segmentArb.map((more) => [...repo.slice(0, -1), `${repo.at(-1) ?? "x"}${more}`]),
            ),
          }),
        )
        .chain(({ repo, dir }) =>
          fc.record({
            inside: fc.constant(begins(dir, repo)),
            repoDir: pathArb(repo),
            backupDir: pathArb(dir),
          }),
        );

      const w = await world();
      const seen = { inside: 0, outside: 0 };
      await fc.assert(
        fc.asyncProperty(casesArb, async ({ inside, repoDir, backupDir }) => {
          configure(w, withBackupDir(backupDir));
          // Without a secrets directory, a path that passes this step is refused by the next one.
          const { io, out, err } = prepare(w, {
            repoDir,
            env: without(w, "FINANCE_SECRETS_DIR"),
          });
          expect(await runBackupCommand(io)).toBe(1);
          expect(out).toEqual([]);
          expect(withoutPrefix(err)).toEqual([
            inside ? IN_REPOSITORY : formatSecretError({ kind: "not-configured" }),
          ]);
          seen[inside ? "inside" : "outside"] += 1;
        }),
        { seed: SEED, numRuns: 300 },
      );
      expect(seen.inside).toBeGreaterThan(50);
      expect(seen.outside).toBeGreaterThan(50);
    },
    SLOW_MS,
  );
});
