// T062 entry file of the push command: signals (src/push-command/SPEC.md § Entry file, step 3; ADR 0017; acceptance
// criteria PE5 and PE6; examples E6 and E7). In every test the command runs the real library within its limits and
// waits in `open` for the silent server, which accepts requests and never answers. An unencrypted budget copy could
// be in the work directory at that moment, so the clean-up must always finish.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installServerCleanup } from "../../tests/helpers/fetch-server.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { STOPPED } from "../../tests/helpers/push-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectCleanStop,
  FLAG,
  GENEROUS_MS,
  installEntryCleanup,
  listeningPorts,
  ownLines,
  pause,
  runFoldersIn,
  startNode,
  startWaiting,
  type Waiting,
  waitUntil,
} from "../../tests/helpers/push-entry.js";

installEntryCleanup();
installServerCleanup();

const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** The stdout of E5, E6 and E7. */
const NOT_DONE = "acc-001: not done\nacc-002: not done\nacc-003: not pushed, unmapped\n";

describe("PE5 a stop signal while the command waits for the silent server", {
  timeout: GENEROUS_MS,
}, () => {
  it.each(STOP_SIGNALS)(
    "%s, sent once, gives 2 and `stopped by a signal` well before the step timeout, leaves only actual-lock and ends the library's process (E6 with SIGTERM)",
    async (signal) => {
      const waiting = await startWaiting();
      const { command } = waiting;
      const since = performance.now();
      expect(command.child.kill(signal)).toBe(true);
      await expectCleanStop(waiting, since);
      expect(ownLines(command.err())).toContain(STOPPED);
      expect(command.out()).toBe(NOT_DONE);
    },
  );

  /** Whether every thread of this process is stopped by SIGSTOP or has ended. */
  function standsStill(pid: number): boolean {
    const tasks = `/proc/${String(pid)}/task`;
    try {
      return readdirSync(tasks).every((id) => {
        const stat = readFileSync(join(tasks, id, "stat"), "utf8");
        // The name of the program is in brackets and may hold anything; the state comes after it.
        return "TZX".includes(stat.charAt(stat.lastIndexOf(")") + 2));
      });
    } catch {
      return !existsSync(tasks); // When only a thread has ended since the listing: look again.
    }
  }

  /**
   * Sends all of these signals every few milliseconds for as long as the clean-up can be interrupted: until the run
   * folder with the budget copy is gone. Gives how many rounds were sent. The command stands still while the test
   * looks for the folder and sends, so every signal comes before the folder is gone, also on a busy machine. A later
   * signal is not part of PE5: when Node.js ends a process that has nothing left to do, it takes the handlers away
   * about 2 ms before the end, and a signal in that time still ends it by the signal [L, tried on 26.13.1] (SPEC
   * § Entry file, step 3).
   */
  async function sendUntilCleanedUp(
    { setup, command }: Waiting,
    signals: readonly NodeJS.Signals[],
  ): Promise<number> {
    for (let rounds = 0; ; rounds += 1) {
      command.child.kill("SIGSTOP");
      await waitUntil("the command stands still", () => standsStill(command.pid));
      const cleanedUp = runFoldersIn(setup).length === 0;
      if (!cleanedUp) {
        if (command.hasEnded()) throw new Error("the command ended and left its run folder");
        for (const signal of signals) command.child.kill(signal);
      }
      command.child.kill("SIGCONT");
      if (cleanedUp) return rounds;
      await pause(2);
    }
  }

  /** On a busy machine the clean-up can be done before a second round of signals. The test then tries again. */
  const MOST_ATTEMPTS = 20;

  /** Every attempt must stop cleanly, and at least one must have had the signals more than once. */
  async function expectCleanStopAfterMany(signals: readonly NodeJS.Signals[]): Promise<void> {
    for (let attempt = 0; attempt < MOST_ATTEMPTS; attempt += 1) {
      const waiting = await startWaiting();
      const { command } = waiting;
      const since = performance.now();
      const rounds = await sendUntilCleanedUp(waiting, signals);
      await expectCleanStop(waiting, since);
      expect(ownLines(command.err())).toContain(STOPPED);
      expect(command.out()).toBe(NOT_DONE);
      if (rounds > 1) return;
    }
    throw new Error("the signals were never sent more than once before the clean-up was done");
  }

  it("the three signals, sent again and again until the budget copy is gone, give the same", async () => {
    await expectCleanStopAfterMany(STOP_SIGNALS);
  });

  it("E7 SIGINT every few milliseconds until the budget copy is gone gives the same", async () => {
    await expectCleanStopAfterMany(["SIGINT"]);
  });

  it("SIGINT to the whole process group, as Ctrl+C does, gives 2, leaves only actual-lock and ends the library's process", async () => {
    const waiting = await startWaiting();
    const since = performance.now();
    process.kill(-waiting.command.pid, "SIGINT");
    await expectCleanStop(waiting, since);
  });
});

describe("PE6 SIGUSR1 while the command waits for the silent server", {
  timeout: GENEROUS_MS,
}, () => {
  /** Port 0 lets the system choose a free one, so that tests at the same time do not disturb each other. */
  const FREE_INSPECTOR_PORT = "--inspect-port=0";
  const LISTENING = "Debugger listening";

  it("opens no inspector and does not end the command, which goes on until SIGTERM; a program without the flag does open one", async () => {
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
    const taken = performance.now() - asked;

    const waiting = await startWaiting([FREE_INSPECTOR_PORT, FLAG]);
    const { command } = waiting;
    command.child.kill("SIGUSR1");
    await pause(Math.max(1_000, 5 * taken));
    expect(command.hasEnded()).toBe(false);
    expect(command.err()).not.toContain(LISTENING);
    expect(listeningPorts(command.pid)).toEqual([]);

    const since = performance.now();
    command.child.kill("SIGTERM");
    await expectCleanStop(waiting, since);
    expect(ownLines(command.err())).toContain(STOPPED);
    expect(command.err()).not.toContain(LISTENING);
  });
});
