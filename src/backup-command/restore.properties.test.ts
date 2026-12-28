// T121 restore command: the property tests of the restore in src/backup-command/SPEC.md § Invariants (criterion BR12), on
// real files. Deterministic: fast-check with a fixed seed. `restore` checks after every run that the code is 0, 1 or 2,
// that the lines fit the code, that nothing but the new store has changed, the backup directory included, and that no
// line holds a marker, a key, a path or the name of a backup. The tests here count what they saw, so that none is empty.
import { mkdirSync, readFileSync, rmdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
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
  hexOf,
  IN_REPOSITORY,
  invalidConfig,
  NAME,
  NO_SECTION,
  putSecret,
  TEXT_MARKER,
  UNEXPECTED,
  withBackupDir,
  withMarkedIds,
  withoutAccounts,
  withoutBackup,
  world,
  type World,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backedUp,
  expectNotRestored,
  expectRestoreRefused,
  GIVE_A_NAME,
  moveAway,
  restore,
  type RestoreKind,
  restoreLine,
} from "../../tests/helpers/restore-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docOfBytes,
  installGuards,
  keyK,
  keyK2,
  okOf,
  openOk,
  optionsFor,
} from "../../tests/helpers/scenarios.js";
import { formatSecretError } from "../secret-refs/index.js";

installGuards();

const SEED = 121_121;
/** Each run writes real files and SQLite databases. */
const SLOW_MS = 120_000;

/** Every kind was covered by at least one run. */
function expectAllSeen(seen: ReadonlyMap<string, number>, kinds: readonly string[]): void {
  for (const kind of kinds) expect(seen.get(kind) ?? 0, kind).toBeGreaterThan(0);
}
const count = (seen: Map<string, number>, kind: string): void => {
  seen.set(kind, (seen.get(kind) ?? 0) + 1);
};

// ---- What can be wrong, in the order in which the SPEC finds it ----

type Env = Record<string, string | undefined>;
type Wrong = {
  readonly name: string;
  /** Two of one group are never combined. */
  readonly group: string;
  readonly args?: (w: World) => readonly string[];
  readonly edit?: (w: World) => Edit;
  readonly unset?: "FINANCE_CONFIG" | "FINANCE_SECRETS_DIR";
  readonly change?: (w: World) => void;
  readonly result: (env: Env) => readonly [1 | 2, readonly string[]];
};

const refused =
  (...lines: readonly string[]) =>
  (): readonly [1, readonly string[]] => [1, lines];
const failed = (kind: RestoreKind) => (): readonly [2, readonly string[]] => [
  2,
  [restoreLine(kind)],
];
const configRefused = (env: Env): readonly [1, readonly string[]] => [1, configLines(env)];

const badArgs = (name: string, args: (w: World) => readonly string[]): Wrong => ({
  name,
  group: "arguments",
  args,
  result: refused(GIVE_A_NAME),
});
const missingSecret = (name: string): Wrong => ({
  name: `no ${name}`,
  group: name,
  change: (w) => {
    dropSecret(w, name);
  },
  result: refused(formatSecretError({ kind: "missing", name })),
});
const shortKey = (name: string): Wrong => ({
  name: `a short ${name}`,
  group: name,
  change: (w) => {
    putSecret(w, name, "07".repeat(31));
  },
  result: refused(formatSecretError({ kind: "invalid-key", name })),
});
const badBackup = (name: string, kind: RestoreKind, change: (path: string) => void): Wrong => ({
  name,
  group: "backup",
  change: (w) => {
    change(join(w.backupDir, NAME));
  },
  result: failed(kind),
});

const SAME_KEY = "one key for both";
const OTHER_STORE_KEY = "another store key";

/** § Order of a restore, and then the order of `restoreStoreBackup` (src/store/SPEC.md § Restore). */
const WRONGS: readonly Wrong[] = [
  badArgs("no argument", () => []),
  badArgs("an argument with a marker", () => [TEXT_MARKER]),
  badArgs("two names", () => [NAME, NAME]),
  badArgs("a path", (w) => [`${w.backupDir}/${NAME}`]),
  { name: "no config", group: "config", unset: "FINANCE_CONFIG", result: configRefused },
  {
    name: "no config file",
    group: "config",
    change: (w) => {
      rmSync(w.configPath);
    },
    result: configRefused,
  },
  {
    name: "a config that is not valid",
    group: "config",
    edit: () => invalidConfig,
    result: configRefused,
  },
  { name: "no section", group: "section", edit: () => withoutBackup, result: refused(NO_SECTION) },
  {
    name: "a directory in the repository",
    group: "section",
    edit: (w) => withBackupDir(`${w.repoDir}/backups`),
    result: refused(IN_REPOSITORY),
  },
  {
    name: "no secrets directory",
    group: "secrets",
    unset: "FINANCE_SECRETS_DIR",
    result: refused(formatSecretError({ kind: "not-configured" })),
  },
  missingSecret("store-path"),
  missingSecret("store-key"),
  shortKey("store-key"),
  missingSecret("backup-key"),
  shortKey("backup-key"),
  {
    name: "a directory that only src/store refuses",
    group: "section",
    edit: (w) => withBackupDir(`${w.base}/x\\..\\y`),
    result: refused(UNEXPECTED),
  },
  {
    name: SAME_KEY,
    group: "backup-key",
    change: (w) => {
      putSecret(w, "backup-key", hexOf(keyK()));
    },
    result: failed("same-key"),
  },
  {
    name: "no directory for the store",
    group: "place",
    change: (w) => {
      rmdirSync(dirname(w.storePath));
    },
    result: failed("directory-missing"),
  },
  {
    name: "something with the name of the store",
    group: "place",
    change: (w) => {
      writeWithMode(w.storePath, '{"_synthetic":true}');
    },
    result: failed("already-exists"),
  },
  {
    name: "an old journal",
    group: "place",
    change: (w) => {
      writeWithMode(`${w.storePath}-journal`, "");
    },
    result: failed("journal-exists"),
  },
  badBackup("no backup", "backup-missing", (path) => {
    rmSync(path);
  }),
  badBackup("no backup directory", "backup-missing", (path) => {
    rmSync(dirname(path), { recursive: true });
  }),
  badBackup("a directory with the name of the backup", "backup-unreadable", (path) => {
    rmSync(path);
    mkdirSync(path, { mode: 0o700 });
  }),
  badBackup("a text as the backup", "not-a-backup", (path) => {
    writeWithMode(path, '{"_synthetic":true}'.repeat(9));
  }),
  badBackup("a newer format", "format-too-new", (path) => {
    const bytes = readFileSync(path);
    bytes.writeUInt8(2, 15);
    writeWithMode(path, bytes);
  }),
  badBackup("a backup that was cut off", "backup-not-opened", (path) => {
    writeWithMode(path, readFileSync(path).subarray(0, -1));
  }),
  {
    name: "another backup key",
    group: "backup-key",
    change: (w) => {
      putSecret(w, "backup-key", hexOf(keyK2()));
    },
    result: failed("backup-not-opened"),
  },
  {
    name: OTHER_STORE_KEY,
    group: "store-key",
    change: (w) => {
      putSecret(w, "store-key", "0b".repeat(32));
    },
    result: failed("wrong-store-key"),
  },
];

const NOTHING_WRONG = "nothing";
/** Nothing, one thing or up to three things that are wrong, in the order of `WRONGS`. */
const wrongsArb = fc.oneof(
  { weight: 1, arbitrary: fc.constant<readonly Wrong[]>([]) },
  { weight: 4, arbitrary: fc.constantFrom(...WRONGS).map((wrong) => [wrong]) },
  {
    weight: 4,
    arbitrary: fc
      .uniqueArray(fc.constantFrom(...WRONGS), {
        minLength: 2,
        maxLength: 3,
        selector: ({ group }) => group,
      })
      .map((wrongs) => WRONGS.filter((wrong) => wrongs.includes(wrong)))
      // With another store key, the two keys would not be the same.
      .filter((wrongs) => {
        const names = wrongs.map(({ name }) => name);
        return !(names.includes(SAME_KEY) && names.includes(OTHER_STORE_KEY));
      }),
  },
);

describe("BR12 invariants of the restore", () => {
  it(
    "every command resolves with 0, 1 or 2, has the lines of its code, and changes nothing but the one new store",
    async () => {
      const seen = new Map<string, number>();
      await fc.assert(
        fc.asyncProperty(wrongsArb, fc.boolean(), fc.boolean(), async (wrongs, accounts, deaf) => {
          const w = await backedUp();
          configure(
            w,
            accounts ? withMarkedIds : withoutAccounts,
            ...wrongs.flatMap(({ edit }) => (edit === undefined ? [] : [edit(w)])),
          );
          for (const { change } of wrongs) change?.(w);
          const env: Env = envOf(w);
          for (const { unset } of wrongs) if (unset !== undefined) env[unset] = undefined;
          const args = wrongs.find((wrong) => wrong.args !== undefined)?.args?.(w) ?? [NAME];

          const [first] = wrongs;
          const [code, err] = first === undefined ? [0, []] : first.result(env);
          const keys = [keyK2(), new Uint8Array(32).fill(11)];
          const ran = await restore(w, { args, env, deaf, keys });
          expect([ran.code, ran.err]).toEqual([code, err]);
          count(seen, first?.name ?? NOTHING_WRONG);
        }),
        { seed: SEED, numRuns: 250 },
      );
      expectAllSeen(seen, [NOTHING_WRONG, ...WRONGS.map(({ name }) => name)]);
    },
    SLOW_MS,
  );

  it(
    "a store that is backed up, moved away and restored lists the same scenarios, for any set of them",
    async () => {
      /** The size cap of `optionsFor`. */
      const MAX_BYTES = 65_536;
      const scenariosArb = fc.uniqueArray(
        fc.record({
          id: fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,63}$/),
          document: fc.oneof(
            { weight: 6, arbitrary: fc.jsonValue() },
            { weight: 1, arbitrary: fc.constant(docOfBytes(MAX_BYTES)) },
          ),
        }),
        { maxLength: 8, selector: ({ id }) => id },
      );
      const listOf = async (path: string) => {
        const store = await openOk(optionsFor("/unused", { path }));
        const list = okOf(await store.scenarios.list());
        store.close();
        return list;
      };
      const seen = new Map<string, number>();
      await fc.assert(
        fc.asyncProperty(scenariosArb, async (scenarios) => {
          const w = await world();
          rmSync(w.storePath);
          const store = await openOk(optionsFor(w.base));
          for (const { id, document } of scenarios)
            okOf(await store.scenarios.create(id, document));
          store.close();
          expect((await command(w)).code).toBe(0);
          const original = moveAway(w);
          expect((await restore(w)).code).toBe(0);
          const list = await listOf(w.storePath);
          expect(list).toHaveLength(scenarios.length);
          expect(list).toStrictEqual(await listOf(original));
          count(seen, scenarios.length === 0 ? "empty" : "some");
          if (scenarios.some((s) => Buffer.byteLength(JSON.stringify(s.document)) === MAX_BYTES))
            count(seen, "largest");
        }),
        { seed: SEED, numRuns: 40, examples: [[[]]] },
      );
      expectAllSeen(seen, ["empty", "some", "largest"]);
    },
    SLOW_MS,
  );

  const GOOD_NAME = /^store-backup-[0-9]{8}T[0-9]{6}Z\.enc$/;
  const goodNameArb = fc.stringMatching(GOOD_NAME);

  it(
    "any list of arguments but one good name is refused, whatever the environment and the config are",
    async () => {
      const textArb = fc.oneof(
        fc.string({ unit: "binary", maxLength: 20 }),
        fc.constantFrom(
          "",
          "-",
          "--",
          "--help",
          ".",
          "..",
          "/",
          TEXT_MARKER,
          `--key=${TEXT_MARKER}`,
        ),
      );
      /** A good name in which one character is left out, replaced or added. */
      const nearlyArb = fc
        .record({
          name: goodNameArb,
          at: fc.nat({ max: NAME.length }),
          without: fc.nat({ max: 1 }),
          added: fc.oneof(
            fc.constantFrom("", " ", "\n", "\0", "/", "0", "z", "t", "\u0660"),
            fc.string({ unit: "binary", minLength: 1, maxLength: 1 }),
          ),
        })
        .map(
          ({ name, at, without, added }) => name.slice(0, at) + added + name.slice(at + without),
        );
      const argsArb = fc
        .oneof(
          fc.record({ kind: fc.constant("none"), args: fc.constant<string[]>([]) }),
          fc.record({ kind: fc.constant("one text"), args: fc.tuple(textArb) }),
          fc.record({ kind: fc.constant("nearly a name"), args: fc.tuple(nearlyArb) }),
          fc.record({
            kind: fc.constant("several"),
            args: fc.array(fc.oneof(textArb, goodNameArb), { minLength: 2, maxLength: 4 }),
          }),
        )
        .filter(({ args }) => !(args.length === 1 && args.every((arg) => GOOD_NAME.test(arg))));
      const w = await backedUp();
      const seen = new Map<string, number>();
      await fc.assert(
        fc.asyncProperty(
          argsArb,
          fc.constantFrom<Edit>(withMarkedIds, withoutBackup, invalidConfig),
          fc.subarray(["FINANCE_CONFIG", "FINANCE_SECRETS_DIR"]),
          async ({ kind, args }, edit, unset) => {
            configure(w, edit);
            const env: Env = envOf(w);
            for (const name of unset) env[name] = undefined;
            await expectRestoreRefused(w, [GIVE_A_NAME], { args, env });
            count(seen, kind);
          },
        ),
        { seed: SEED, numRuns: 200 },
      );
      expectAllSeen(seen, ["none", "one text", "nearly a name", "several"]);
    },
    SLOW_MS,
  );

  it(
    "one name of the right form is accepted, also when its digits are no real time",
    async () => {
      const w = await backedUp();
      await fc.assert(
        fc.asyncProperty(
          goodNameArb.filter((name) => name !== NAME),
          async (name) => {
            await expectNotRestored(w, "backup-missing", { args: [name] });
          },
        ),
        {
          seed: SEED,
          numRuns: 50,
          examples: [["store-backup-00000000T000000Z.enc"], ["store-backup-99999999T999999Z.enc"]],
        },
      );
    },
    SLOW_MS,
  );
});
