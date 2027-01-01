// T193 entry file of the alert command: signals (src/alert-command/SPEC.md § Entry file, Stop signal, § Stop signal and
// longest time; ADR 0017; acceptance criteria AE7, AE8 and AE9). The repository's own main.ts, with the silent server,
// which accepts the connection and never writes, or with the accepting one. X24 itself is in entry.examples.test.ts.
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { listOf, rowsOf } from "../../tests/helpers/alert-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  acceptingServer,
  entryMachine,
  example,
  installAlertEntryCleanup,
  type MailServerOfTest,
  outcomeOf,
  runAlertEntry,
  startAlert,
  startWaiting,
  usePort,
} from "../../tests/helpers/alert-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Setup } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Outcome } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  FLAG,
  GENEROUS_MS,
  listeningPorts,
  pause,
  startNode,
  waitUntil,
} from "../../tests/helpers/push-entry.js";

installAlertEntryCleanup();

const X19 = example("X19");
const X20 = example("X20");
const X21 = example("X21");

/** Ended by this signal, with nothing on stdout and stderr. */
const endedBy = (signal: NodeJS.Signals): Outcome =>
  outcomeOf({ out: [], err: [], exit: null, signal });

describe("AE7 a stop signal, sent once while the command waits for the silent server", {
  timeout: GENEROUS_MS,
}, () => {
  const WITHIN_MS = 5_000;

  it.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)(
    "%s ends the process by that signal within 5 s, with no output and the store as it was; the next command gives X20",
    async (signal) => {
      const setup = await entryMachine({ due: true });
      const before = rowsOf(setup);
      const command = await startWaiting(setup);
      expect(command.child.kill(signal)).toBe(true);
      const ended = await Promise.race([
        command.outcome,
        pause(WITHIN_MS).then(() => "still running"),
      ]);
      expect(ended).toEqual(endedBy(signal));
      expect(rowsOf(setup)).toEqual(before);

      const server = await acceptingServer();
      usePort(setup, server.port);
      expect(await runAlertEntry(setup)).toEqual(X20.outcome);
      expect(server.mails()).toBe(1);
      expect(await listOf(setup)).toEqual(X20.list);
    },
  );
});

describe("AE8 ended with SIGTERM at 12 moments, spread over the time that a whole command takes", {
  timeout: 2 * GENEROUS_MS,
}, () => {
  const MOMENTS = 12;
  type Try = { readonly setup: Setup; readonly server: MailServerOfTest };

  /**
   * Ends a command at MOMENTS moments, evenly from its start to just before its usual end, each time on a new machine
   * with a server of its own, and calls `after`. A command that is done before its moment comes was faster than those
   * before it: it is not counted, and the moment is tried again with the shorter time.
   */
  async function endAtEachMoment(
    make: () => Promise<Setup>,
    expected: Outcome,
    after: (now: Try) => Promise<void>,
  ): Promise<void> {
    const ready = async (): Promise<Try> => {
      const now = { setup: await make(), server: await acceptingServer() };
      usePort(now.setup, now.server.port);
      return now;
    };
    const whole = startAlert((await ready()).setup);
    expect(await whole.outcome).toEqual(expected);
    let wholeMs = whole.took();
    let ended = 0;
    for (let tries = 0; ended < MOMENTS; tries += 1) {
      if (tries === 5 * MOMENTS) throw new Error(`only ${String(ended)} commands could be ended`);
      const now = await ready();
      const command = startAlert(now.setup);
      await pause((wholeMs * ended) / MOMENTS);
      command.child.kill("SIGTERM");
      const outcome = await command.outcome;
      if (outcome.signal === null) {
        expect(outcome).toEqual(expected);
        wholeMs = Math.min(wholeMs, command.took());
      } else {
        // At most the line on stdout is there already.
        expect(["", expected.out]).toContain(outcome.out);
        expect({ ...outcome, out: "" }).toEqual(endedBy("SIGTERM"));
        ended += 1;
      }
      await after(now);
    }
  }

  it("with `E` due, the next command gives 0 each time, `E` is then in the list, no other row has changed, and the server has got one or two mails", async () => {
    const isList = (row: string): boolean => row.startsWith("sent_alerts: ");
    const others = (setup: Setup): string[] => rowsOf(setup).filter((row) => !isList(row));
    let rows: string[] = [];
    await endAtEachMoment(
      async () => {
        const setup = await entryMachine({ due: true });
        rows = others(setup);
        expect(rows.length).toBeGreaterThan(0);
        return setup;
      },
      X20.outcome,
      async ({ setup, server }) => {
        const next = await runAlertEntry(setup);
        expect([X20.outcome, X21.outcome]).toContainEqual(next);
        expect(await listOf(setup)).toEqual(X20.list);
        expect(others(setup)).toEqual(rows);
        expect([1, 2]).toContain(server.mails());
      },
    );
  });

  it("without a store file at the start, the next command gives 0 and `alerts: none new` each time", async () => {
    await endAtEachMoment(
      async () => {
        const setup = await entryMachine({ store: false });
        expect(existsSync(setup.storePath)).toBe(false);
        return setup;
      },
      X19.outcome,
      async ({ setup, server }) => {
        expect(await runAlertEntry(setup)).toEqual(X19.outcome);
        expect(server.connections()).toBe(0);
      },
    );
  });
});

describe("AE9 SIGUSR1 while the command waits for the silent server", {
  timeout: GENEROUS_MS,
}, () => {
  /** Port 0 lets the system choose a free one, so that tests at the same time do not disturb each other. */
  const FREE_INSPECTOR_PORT = "--inspect-port=0";
  const LISTENING = "Debugger listening";

  it("opens no inspector and no port, and the command goes on; a program without the flag does open an inspector", async () => {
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

    const command = await startWaiting(await entryMachine({ due: true }), [
      FREE_INSPECTOR_PORT,
      FLAG,
    ]);
    command.child.kill("SIGUSR1");
    await pause(watchMs);
    expect(command.hasEnded()).toBe(false);
    expect(listeningPorts(command.pid)).toEqual([]);

    command.child.kill("SIGTERM");
    // The whole of stderr, so there was no inspector at any moment.
    expect(await command.outcome).toEqual(endedBy("SIGTERM"));
  });
});
