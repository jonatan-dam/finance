// T078 entry file of the consent command: signals during a request (src/consent-command/SPEC.md § Entry file, "Signals";
// ADR 0017; acceptance criterion CC34; examples E6 and E7). In every test a copy of the program runs `status --check`
// and waits for the silent server, which accepts connections and never answers, so a request ends at its time limit.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { callLines, startWaiting } from "../../tests/helpers/consent-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GONE_WITHIN_MS, installTcpCleanup } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  FLAG,
  GENEROUS_MS,
  installEntryCleanup,
  listeningPorts,
  pause,
  startNode,
  waitUntil,
} from "../../tests/helpers/push-entry.js";

installEntryCleanup();
installTcpCleanup();

const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

describe("CC34 a stop signal while the first request of `status --check` waits for the silent server", {
  timeout: GENEROUS_MS,
}, () => {
  it.each(STOP_SIGNALS)(
    "%s, sent once, gives 2: the first check fails, the second bank is only shown, and the process is gone soon after its last line (E6 with SIGTERM)",
    async (signal) => {
      const { command, expected } = await startWaiting();
      expect(command.child.kill(signal)).toBe(true);
      expect(await command.outcome).toEqual(expected);
      expect(command.lingered()).toBeLessThan(GONE_WITHIN_MS);
    },
  );

  it("E7 the three signals, sent every few milliseconds until the first `call` line, give the same", async () => {
    const { command, expected } = await startWaiting();
    let rounds = 0;
    while (callLines(command.err()).length === 0) {
      if (command.hasEnded()) throw new Error("the command ended before its first `call` line");
      for (const signal of STOP_SIGNALS) command.child.kill(signal);
      rounds += 1;
      await pause(2);
    }
    expect(rounds).toBeGreaterThan(1);
    expect(await command.outcome).toEqual(expected);
    expect(command.lingered()).toBeLessThan(GONE_WITHIN_MS);
  });
});

describe("CC34 SIGUSR1 while the first request waits for the silent server", {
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
    const watchMs = Math.ceil(Math.max(1_000, 5 * (performance.now() - asked)));

    const { command, expected } = await startWaiting({
      nodeOptions: [FREE_INSPECTOR_PORT, FLAG],
      timeoutMs: watchMs + 5_000,
    });
    command.child.kill("SIGUSR1");
    await pause(watchMs);
    expect(command.hasEnded()).toBe(false);
    expect(listeningPorts(command.pid)).toEqual([]);
    // Nothing at all: no inspector, and the first request still waits.
    expect(command.err()).toBe("");

    command.child.kill("SIGTERM");
    // The whole of stderr, so there is no inspector later either.
    expect(await command.outcome).toEqual(expected);
  });
});
