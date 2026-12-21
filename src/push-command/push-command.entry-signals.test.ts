// T062 entry file of the push command: signals (src/push-command/SPEC.md § Entry file, step 3; ADR 0017; acceptance
// criteria PE5 and PE6; examples E6 and E7). In every test the command runs the real library within its limits and
// waits in `open` for the silent server, which accepts requests and never answers. An unencrypted budget copy could
// be in the work directory at that moment, so the clean-up must always finish.
import { writeFileSync } from "node:fs";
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

  /**
   * Sends all of these signals every few milliseconds for as long as the clean-up can be interrupted: until the run
   * folder with the budget copy is gone. Gives how many were sent. It does not go on until the process itself is
   * gone: when Node.js ends a process that has nothing left to do, it takes the handlers away about 2 ms before the
   * end, and a signal in that time still ends it by the signal [L, tried on 26.13.1]. The clean-up is done by then.
   * See the SPEC-QUESTION in the task file.
   */
  async function sendUntilCleanedUp(
    { setup, command }: Waiting,
    signals: readonly NodeJS.Signals[],
  ): Promise<number> {
    let sent = 0;
    while (runFoldersIn(setup).length > 0) {
      if (command.hasEnded()) throw new Error("the command ended and left its run folder");
      for (const signal of signals) command.child.kill(signal);
      sent += signals.length;
      await pause(2);
    }
    return sent;
  }

  it("the three signals, sent again and again until the budget copy is gone, give the same", async () => {
    const waiting = await startWaiting();
    const { command } = waiting;
    const since = performance.now();
    expect(await sendUntilCleanedUp(waiting, STOP_SIGNALS)).toBeGreaterThan(STOP_SIGNALS.length);
    await expectCleanStop(waiting, since);
    expect(ownLines(command.err())).toContain(STOPPED);
    expect(command.out()).toBe(NOT_DONE);
  });

  it("E7 SIGINT every few milliseconds until the budget copy is gone gives the same", async () => {
    const waiting = await startWaiting();
    const { command } = waiting;
    const since = performance.now();
    expect(await sendUntilCleanedUp(waiting, ["SIGINT"])).toBeGreaterThan(1);
    await expectCleanStop(waiting, since);
    expect(ownLines(command.err())).toContain(STOPPED);
    expect(command.out()).toBe(NOT_DONE);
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
