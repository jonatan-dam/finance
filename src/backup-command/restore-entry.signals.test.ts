// T122 entry file of the restore: signals (src/backup-command/SPEC.md § Entry file of the restore, "Stop signal"; ADR 0017;
// acceptance criteria RP6, RP7 and RP8). RP6 and RP8 use a stand-in for `runRestoreCommand` that waits; RP7 ends the
// repository's own restore-main.ts.
import { readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { command as backup, NAME, world, type World } from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addFreePages, installBackupEntryCleanup } from "../../tests/helpers/backup-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { modeOf, tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { EntryCommand, Outcome } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  FLAG,
  GENEROUS_MS,
  listeningPorts,
  pause,
  startNode,
  waitUntil,
} from "../../tests/helpers/push-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type BackedUp,
  contentsOf,
  moveAway,
  restoredLines,
} from "../../tests/helpers/restore-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  notRestored,
  outcomeOf,
  runRestoreEntry,
  startRestore,
  startRestoreStandIn,
} from "../../tests/helpers/restore-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fileSha } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { namesIn } from "../../tests/helpers/store-backup.js";

installBackupEntryCleanup();

describe("RP6 a stop signal, sent once, ends the process by that signal within 5 s", {
  timeout: GENEROUS_MS,
}, () => {
  const WITHIN_MS = 5_000;
  const WAITS = [
    { waits: "waits for a timer of 60 s", body: "await pause(60_000);" },
    {
      waits: "is in a synchronous loop of 60 s",
      body: "const end = performance.now() + 60_000; while (performance.now() < end);",
    },
  ];

  for (const { waits, body } of WAITS)
    it.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)(
      `%s while the stand-in ${waits}, and stderr is empty`,
      async (signal) => {
        const { command } = startRestoreStandIn(`say("ready"); ${body} return 0;`);
        await waitUntil("the stand-in has written its line", () => command.out() !== "");
        expect(command.hasEnded()).toBe(false);
        expect(command.child.kill(signal)).toBe(true);
        const ended = await Promise.race([
          command.outcome,
          pause(WITHIN_MS).then(() => "still running"),
        ]);
        expect(ended).toEqual({ code: null, signal, out: '"ready"\n', err: "" });
      },
    );
});

describe("RP7 the repository's own restore-main.ts, ended with SIGTERM, with a store of more than 16 MiB", {
  timeout: 2 * GENEROUS_MS,
}, () => {
  const MOMENTS = 12;
  const FREE_BYTES = 16_777_216;

  /** The rows of the table in SPEC § Entry file of the restore: what is new in the directory of the store. */
  type Left = "nothing" | "temporary file" | "store" | "store and temporary file";

  const TEMPORARY = /^\.store-restore-[0-9a-f]{16}\.tmp$/;
  const storeDirOf = (w: World): string => dirname(w.storePath);

  /** The backup of a large store, which was then moved away. The directory of the store is empty. */
  async function largeBackup(): Promise<BackedUp> {
    const w = await world("scenario");
    addFreePages(w, FREE_BYTES);
    expect((await backup(w)).code).toBe(0);
    const backedUp = { ...w, original: moveAway(w) };
    expect(namesIn(storeDirOf(w))).toEqual([]);
    return backedUp;
  }

  /** The backup directory: its mode and names, and the mode and content of the backup. */
  const backupsOf = (w: World): readonly unknown[] => [
    modeOf(w.backupDir),
    namesIn(w.backupDir),
    modeOf(join(w.backupDir, NAME)),
    fileSha(join(w.backupDir, NAME)),
  ];

  /** The mode and content of the store file. */
  const storeOf = (w: World): readonly unknown[] => [modeOf(w.storePath), fileSha(w.storePath)];

  /** The outcome of a restore of this store that was not ended. */
  const restoredOf = (w: BackedUp): Outcome =>
    outcomeOf({ out: restoredLines(statSync(w.original).size), err: [], exit: 0 });

  const expectSameAsOriginal = async (w: BackedUp): Promise<void> => {
    expect(await contentsOf(w.storePath)).toEqual(await contentsOf(w.original));
  };

  /**
   * Starts a restore, and sends SIGTERM when `moment` is over. Then it checks all that RP7 says: the backups, what is left
   * in the directory of the store, and the same command, started again. The directory of the store is empty before and
   * after. Null when the command had ended by itself before the signal; it has then restored the store.
   */
  async function endAt(
    w: BackedUp,
    moment: (command: EntryCommand) => Promise<void> | void,
  ): Promise<Left | null> {
    const storeName = basename(w.storePath);
    const backups = backupsOf(w);
    expect(namesIn(storeDirOf(w))).toEqual([]);

    const command = startRestore(w);
    await moment(command);
    command.child.kill("SIGTERM");
    const outcome = await command.outcome;
    expect(backupsOf(w)).toEqual(backups);
    const names = namesIn(storeDirOf(w));
    if (outcome.signal === null) {
      expect(outcome).toEqual(restoredOf(w));
      expect(names).toEqual([storeName]);
      await expectSameAsOriginal(w);
      rmSync(w.storePath);
      return null;
    }
    expect(outcome).toMatchObject({ code: null, signal: "SIGTERM", err: "" });

    const hasStore = names.includes(storeName);
    const others = names.filter((name) => name !== storeName);
    expect(others.length).toBeLessThanOrEqual(1);
    const [temporary] = others;
    if (temporary !== undefined) expect(temporary).toMatch(TEMPORARY);
    // Lines come only when there is a store, and the signal can cut them off.
    const possible = hasStore ? restoredOf(w).out : "";
    expect(possible.startsWith(outcome.out), "stdout is the start of the 12 lines").toBe(true);

    const pathOfTemporary = join(storeDirOf(w), temporary ?? "(none)");
    const content = temporary === undefined ? null : readFileSync(pathOfTemporary);
    const store = hasStore ? storeOf(w) : null;
    const again = await runRestoreEntry(w);
    if (store === null) expect(again).toEqual(restoredOf(w));
    else {
      expect(again).toEqual(notRestored("already-exists"));
      expect(storeOf(w)).toEqual(store);
    }
    expect(namesIn(storeDirOf(w))).toEqual([...others, storeName].sort());
    expect(backupsOf(w)).toEqual(backups);
    await expectSameAsOriginal(w);

    if (content !== null) {
      // Compared as a boolean: a difference would print megabytes.
      expect(readFileSync(pathOfTemporary).equals(content), "the file is unchanged").toBe(true);
      rmSync(pathOfTemporary);
    }
    rmSync(w.storePath);
    if (hasStore) return temporary === undefined ? "store" : "store and temporary file";
    return temporary === undefined ? "nothing" : "temporary file";
  }

  /**
   * Waits until there is a store or, for a temporary file, either of the two: no temporary file comes after the store. It
   * does not give way to anything else in the test, so that the signal can follow at once.
   */
  function untilThereIs(w: World, what: "store" | "temporary file"): void {
    const end = performance.now() + 20_000;
    const isThere = (name: string): boolean =>
      name === basename(w.storePath) || (what === "temporary file" && TEMPORARY.test(name));
    while (!namesIn(storeDirOf(w)).some(isThere))
      if (performance.now() > end) throw new Error(`no ${what} in the directory of the store`);
  }

  it("at 12 moments spread over the time of a whole command: the backups are unchanged, what is left is a row of the table, and the next command gives 0 or `already-exists`", async () => {
    const w = await largeBackup();
    const whole = startRestore(w);
    expect(await whole.outcome).toEqual(restoredOf(w));
    await expectSameAsOriginal(w);
    rmSync(w.storePath);

    let wholeMs = whole.took();
    let ended = 0;
    // A command that is done before its moment comes was faster than those before it. It is not counted, and the moment
    // is tried again with the shorter time.
    for (let tries = 0; ended < MOMENTS; tries += 1) {
      if (tries === 5 * MOMENTS) throw new Error(`only ${String(ended)} commands could be ended`);
      const moment = (wholeMs * ended) / MOMENTS;
      let took = (): number => wholeMs;
      const left = await endAt(w, async (command) => {
        took = command.took;
        await pause(moment);
      });
      if (left === null) wholeMs = Math.min(wholeMs, took());
      else ended += 1;
    }
    expect(ended).toBe(MOMENTS);
  });

  /** `rows`: the rows of the table that this moment must reach; both rows with a store give the same next command. */
  const AS_SOON_AS: readonly {
    readonly what: "store" | "temporary file";
    readonly rows: readonly Left[];
    readonly next: string;
  }[] = [
    { what: "temporary file", rows: ["temporary file"], next: "gives 0" },
    {
      what: "store",
      rows: ["store", "store and temporary file"],
      next: "gives 2 with `already-exists`",
    },
  ];

  it.each(AS_SOON_AS)(
    "as soon as there is a $what: a $what can be left, and the next command $next",
    async ({ what, rows }) => {
      const w = await largeBackup();
      // The command can be faster than the signal, so it gets more than one try.
      const seen: (Left | null)[] = [];
      const reached = (): boolean => seen.some((left) => left !== null && rows.includes(left));
      while (!reached() && seen.length < 20)
        seen.push(
          await endAt(w, () => {
            untilThereIs(w, what);
          }),
        );
      expect(reached(), `left after each try: ${seen.join(", ")}`).toBe(true);
    },
  );
});

describe("RP8 SIGUSR1 while the stand-in waits", { timeout: GENEROUS_MS }, () => {
  /** Port 0 lets the system choose a free one, so that tests at the same time do not disturb each other. */
  const FREE_INSPECTOR_PORT = "--inspect-port=0";
  const LISTENING = "Debugger listening";

  it("opens no inspector and no port, and the command goes on and ends by itself with the result of the stand-in; a program without the flag does open an inspector", async () => {
    // First a program without the flag: this test can see an inspector, and how long one takes.
    const program = join(tempDir(), "waits.mjs");
    writeFileSync(program, 'setInterval(() => {}, 1_000);\nconsole.log("ready");\n');
    const other = startNode([FREE_INSPECTOR_PORT, program]);
    await waitUntil("the program runs", () => other.out() === "ready\n");
    expect(listeningPorts(other.pid)).toEqual([]);
    const asked = performance.now();
    other.child.kill("SIGUSR1");
    await waitUntil("the program has an inspector", () => other.err().includes(LISTENING));
    expect(listeningPorts(other.pid)).toHaveLength(1);
    const watchMs = Math.ceil(Math.max(1_000, 5 * (performance.now() - asked)));

    // The stand-in waits until the test makes this file.
    const goOn = join(tempDir(), "go-on");
    const { command } = startRestoreStandIn(
      'say("ready"); while (!existsSync(io.env.GO_ON)) await pause(5); say("done"); return 2;',
      { nodeOptions: [FREE_INSPECTOR_PORT, FLAG], env: { GO_ON: goOn } },
    );
    await waitUntil("the stand-in waits", () => command.out() === '"ready"\n');
    command.child.kill("SIGUSR1");
    await pause(watchMs);
    expect(command.hasEnded()).toBe(false);
    expect(listeningPorts(command.pid)).toEqual([]);
    expect(command.err()).toBe("");

    writeFileSync(goOn, "");
    // The whole of stderr, so there is no inspector later either.
    expect(await command.outcome).toEqual({
      code: 2,
      signal: null,
      out: '"ready"\n"done"\n',
      err: "",
    });
  });
});
