// T116 restore: another call or another process that wants the same path (src/store/SPEC.md § Restore › steps 8 to 10;
// § Acceptance criteria › Restore RS11). The other process creates its file with flag `wx`, so it never replaces one.
// Console is spied in every test.
import { mkdirSync, readFileSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docA,
  docB,
  ID,
  installGuards,
  IS_WINDOWS,
  withRaw,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { namesIn, openBackup } from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backedUpStore,
  expectRestoreError,
  restoreOk,
  restoreOptions,
  RIVAL_CONTENT,
  type RivalStart,
  sealedByTest,
  withRival,
} from "../../tests/helpers/store-restore.js";
import { restoreStoreBackup } from "./index.js";

installGuards();

/** Tests with a child process get a time limit of their own. */
const SLOW = 120_000;

describe("RS11 two calls with one storePath", () => {
  it("of the backups of two stores, one call gives ok and the other already-exists; the file is the store of the one that gave ok", async () => {
    const a = await backedUpStore((store) => store.scenarios.create(ID, docA()));
    const b = await backedUpStore((store) => store.scenarios.create(ID, docB()));
    expect(openBackup(a.backupPath).equals(openBackup(b.backupPath))).toBe(false);
    for (const [name, pair] of [
      ["one.db", [a, b]],
      ["two.db", [b, a]],
    ] as const) {
      const storePath = join(a.target, name);
      const calls = pair.map(async ({ backupPath }) => ({
        backupPath,
        result: await restoreStoreBackup(restoreOptions(a, { backupPath, storePath })),
      }));
      const ended = await Promise.all(calls);
      const winners = ended.filter(({ result }) => result.ok);
      expect(winners).toHaveLength(1);
      for (const { result } of ended.filter((call) => !call.result.ok))
        expectRestoreError(result, "already-exists");
      for (const { backupPath, result } of winners) {
        const database = openBackup(backupPath);
        expect(result).toStrictEqual({ ok: true, value: { bytes: database.length } });
        expect(readFileSync(storePath).equals(database)).toBe(true);
      }
    }
    expect(namesIn(a.target)).toEqual(["one.db", "two.db"]);
    expect(namesIn(b.target)).toEqual([]);
  });
});

describe("Step 9: the new store gets its name by a hard link", () => {
  // A look at the path followed by a rename could replace a file that appears in between, which is too short a time for
  // a race to hit. The order of the names in the directory shows the difference: a rename removes the old name first.
  it.skipIf(process.platform !== "linux")(
    "the directory gets the temporary name and then storePath, and only then loses the temporary name",
    async () => {
      const setup = await backedUpStore();
      const names: (string | null)[] = [];
      // "rename" is the event for a name that appears or disappears.
      const watcher = watch(setup.target, (event, name) => {
        if (event === "rename") names.push(name);
      });
      try {
        await restoreOk(restoreOptions(setup));
        writeFileSync(join(setup.target, "end"), "synthetic");
        await vi.waitFor(() => {
          expect(names).toContain("end");
        });
      } finally {
        watcher.close();
      }
      const [temporary] = names;
      expect(temporary).toMatch(/^\.store-restore-[0-9a-f]{16}\.tmp$/);
      expect(names).toEqual([temporary, "one.db", temporary, "end"]);
    },
  );
});

describe("RS11 another process that creates a file at storePath while the call runs", () => {
  /** 20 rounds. The first kind aims at the time between the look at the path (step 3) and the link (step 9). */
  const STARTS: readonly RivalStart[] = [
    ...Array<RivalStart>(10).fill("any-entry"),
    ...Array<RivalStart>(4).fill("store"),
    ...[0, 1, 2, 5, 10, 20],
  ];

  it(
    "in each of 20 rounds exactly one of the two succeeds, the file is that one's, and no temporary file is left",
    async () => {
      const setup = await backedUpStore();
      // Some megabytes, so that writing the temporary file takes long enough for the other process to see it.
      withRaw(setup.storePath, (db) => {
        const insert = db.prepare(
          "INSERT INTO scenarios (id, revision, document) VALUES (?, 1, zeroblob(1000000))",
        );
        for (let i = 0; i < 8; i += 1) insert.run(`large-${String(i)}`);
      });
      const database = readFileSync(setup.storePath);
      const backupPath = join(setup.dir, "large.enc");
      writeFileSync(backupPath, sealedByTest(database));

      const wins = { call: 0, other: 0 };
      const temporary: { name: string; mode: number | null }[] = [];
      await withRival(async (rival) => {
        expect(STARTS).toHaveLength(20);
        for (const [round, start] of STARTS.entries()) {
          const dir = join(setup.target, `round-${String(round)}`);
          mkdirSync(dir);
          const storePath = join(dir, "app.db");
          const [result, { created, seen }] = await rival.race(storePath, start, () =>
            restoreStoreBackup(restoreOptions(setup, { backupPath, storePath })),
          );
          if (seen !== null) temporary.push(seen);
          expect(result.ok, `round ${String(round)}`).toBe(!created);
          if (result.ok) {
            expect(result.value).toStrictEqual({ bytes: database.length });
            expect(readFileSync(storePath).equals(database)).toBe(true);
            wins.call += 1;
          } else {
            expectRestoreError(result, "already-exists");
            expect(readFileSync(storePath, "utf8")).toBe(RIVAL_CONTENT);
            wins.other += 1;
          }
          expect(namesIn(dir)).toEqual(["app.db"]);
        }
      });
      expect(wins.call).toBeGreaterThan(0);
      expect(wins.other).toBeGreaterThan(0);

      // Step 8: what the other process saw is a file with a random name and mode 0o600.
      expect(temporary.length).toBeGreaterThan(0);
      for (const { name } of temporary) expect(name).toMatch(/^\.store-restore-[0-9a-f]{16}\.tmp$/);
      expect(new Set(temporary.map(({ name }) => name)).size).toBe(temporary.length);
      const modes = new Set(temporary.map(({ mode }) => mode).filter((mode) => mode !== null));
      if (!IS_WINDOWS) expect([...modes]).toEqual([0o600]);
    },
    SLOW,
  );
});
