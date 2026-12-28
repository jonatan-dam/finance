// T120 entry file of the backup command: signals (src/backup-command/SPEC.md § Entry file, § Stop signal, § Effect on the
// store and the directory; ADR 0017; acceptance criteria BE6, BE7 and BE8). BE6 and BE8 use a stand-in for
// `runBackupCommand` that waits; BE7 ends the repository's own main.ts.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { world, type World } from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addFreePages,
  contentsOf,
  expectBackup,
  expectNameBetween,
  installBackupEntryCleanup,
  restoredFrom,
  runBackupEntry,
  startBackup,
  startStandIn,
} from "../../tests/helpers/backup-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { modeOf, tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { EntryCommand } from "../../tests/helpers/import-entry.js";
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
import { fileSha } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { namesIn } from "../../tests/helpers/store-backup.js";

installBackupEntryCleanup();

describe("BE6 a stop signal, sent once, ends the process by that signal within 5 s", {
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
        const { command } = startStandIn(`say("ready"); ${body} return 0;`);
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

describe("BE7 the repository's own main.ts, ended with SIGTERM, with a store of more than 16 MiB", {
  timeout: 2 * GENEROUS_MS,
}, () => {
  const MOMENTS = 12;
  const FREE_BYTES = 16_777_216;

  /** What the ended command has left in the backup directory. */
  type Left = "nothing" | "temporary file" | "backup";

  async function largeWorld(): Promise<World> {
    const w = await world("scenario");
    addFreePages(w, FREE_BYTES);
    return w;
  }

  /** The directory of the store: its mode and names, and the mode and content of the store file. */
  const storeOf = (w: World): readonly unknown[] => [
    modeOf(join(w.base, "store")),
    namesIn(join(w.base, "store")),
    modeOf(w.storePath),
    fileSha(w.storePath),
  ];

  /**
   * Starts a command, and sends SIGTERM when `moment` is over. Then it checks all that BE7 says: the store, what is left
   * in the backup directory, and a command that is started in a later second. The backup directory is empty before and
   * after. Null when the command had ended by itself before the signal; it has then written its backup.
   */
  async function endAt(
    w: World,
    moment: (command: EntryCommand) => Promise<void> | void,
  ): Promise<Left | null> {
    const pathOf = (name: string): string => join(w.backupDir, name);
    const store = storeOf(w);
    expect(namesIn(w.backupDir)).toEqual([]);

    const from = Date.now();
    const command = startBackup(w);
    await moment(command);
    command.child.kill("SIGTERM");
    const outcome = await command.outcome;
    const to = Date.now();
    expect(storeOf(w)).toEqual(store);
    const names = namesIn(w.backupDir);
    if (outcome.signal === null) {
      expectBackup(w, { outcome, from, to });
      rmSync(pathOf(names[0] ?? ""));
      return null;
    }
    expect(outcome).toMatchObject({ code: null, signal: "SIGTERM", err: "" });

    expect(names.length).toBeLessThanOrEqual(1);
    const [name] = names;
    let left: Left = "nothing";
    if (name?.endsWith(".enc") === true) {
      left = "backup";
      expectNameBetween(name, from, to);
      expect(await contentsOf(await restoredFrom(w, name))).toEqual(await contentsOf(w.storePath));
    } else if (name !== undefined) {
      left = "temporary file";
      expect(name).toMatch(/^\.store-backup-.*\.tmp$/);
      expectNameBetween(name.replace(/^\./, "").replace(/\.tmp$/, ".enc"), from, to);
    }
    const content = name === undefined ? null : readFileSync(pathOf(name));

    const second = Math.floor(to / 1_000);
    await waitUntil("a later second has begun", () => Math.floor(Date.now() / 1_000) > second);
    const next = expectBackup(w, await runBackupEntry(w), names);
    if (name !== undefined && content !== null) {
      // Compared as a boolean: a difference would print megabytes.
      expect(readFileSync(pathOf(name)).equals(content), "the file is unchanged").toBe(true);
      rmSync(pathOf(name));
    }
    expect(storeOf(w)).toEqual(store);
    rmSync(pathOf(next));
    return left;
  }

  /**
   * Waits until a name with this ending is in the backup directory, or the finished backup, after which no other comes.
   * It does not give way to anything else in the test, so that the signal can follow at once.
   */
  function untilThereIs(w: World, ending: string): void {
    const end = performance.now() + 20_000;
    while (!namesIn(w.backupDir).some((name) => name.endsWith(ending) || name.endsWith(".enc")))
      if (performance.now() > end) throw new Error(`no file ${ending} in the backup directory`);
  }

  it("at 12 moments spread over the time of a whole command: the store is unchanged, at most one file is left, and the next command gives 0", async () => {
    const w = await largeWorld();
    const from = Date.now();
    const whole = startBackup(w);
    const outcome = await whole.outcome;
    rmSync(join(w.backupDir, expectBackup(w, { outcome, from, to: Date.now() })));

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

  it.each([
    { left: "temporary file", ending: ".tmp" },
    { left: "backup", ending: ".enc" },
  ] as const)(
    "at the moment at which there is a file $ending: a $left can be left, and the next command gives 0",
    async ({ left, ending }) => {
      const w = await largeWorld();
      // The command can be faster than the signal, so it gets more than one try.
      const seen: (Left | null)[] = [];
      while (!seen.includes(left) && seen.length < 20)
        seen.push(
          await endAt(w, () => {
            untilThereIs(w, ending);
          }),
        );
      expect(seen).toContain(left);
    },
  );
});

describe("BE8 SIGUSR1 while the stand-in waits", { timeout: GENEROUS_MS }, () => {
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
    const { command } = startStandIn(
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
