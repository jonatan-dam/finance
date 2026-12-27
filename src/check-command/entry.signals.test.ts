// T094 entry file of the check command: signals (src/check-command/SPEC.md § Entry file, § Stop signal, § Effect on the
// store; ADR 0017; acceptance criteria CE7, CE8 and CE9; examples K1 and K11). CE7 and CE9 use a stand-in for
// `runCheckCommand` that waits; CE8 ends the repository's own main.ts.
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { contents } from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ready,
  type ReadyExample,
  runCheckEntry,
  startCheck,
  startStandIn,
} from "../../tests/helpers/check-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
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

describe("CE7 a stop signal, sent once, ends the process by that signal within 5 s", {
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

describe("CE8 the repository's own main.ts, ended with SIGTERM at 12 moments spread over a whole command", {
  timeout: GENEROUS_MS,
}, () => {
  const MOMENTS = 12;

  /**
   * Ends a command at MOMENTS moments, evenly from its start to just before its usual end, and calls `after` each
   * time. A command that is done before its moment comes was faster than those before it: it is not counted, and the
   * moment is tried again with the shorter time.
   */
  async function endAtEachMoment(
    make: () => Promise<ReadyExample>,
    after: (example: ReadyExample) => Promise<void>,
  ): Promise<void> {
    const usual = await make();
    const whole = startCheck(usual.setup);
    expect(await whole.outcome).toEqual(usual.expected);
    let wholeMs = whole.took();
    let ended = 0;
    for (let tries = 0; ended < MOMENTS; tries += 1) {
      if (tries === 5 * MOMENTS) throw new Error(`only ${String(ended)} commands could be ended`);
      const example = await make();
      const command = startCheck(example.setup);
      await pause((wholeMs * ended) / MOMENTS);
      command.child.kill("SIGTERM");
      const { code, signal, err } = await command.outcome;
      if (signal === null) {
        expect({ code, err }).toEqual({ code: 0, err: "" });
        wholeMs = Math.min(wholeMs, command.took());
      } else {
        expect({ code, signal, err }).toEqual({ code: null, signal: "SIGTERM", err: "" });
        ended += 1;
      }
      await after(example);
    }
  }

  it("without a store file at the start, the next command gives K11 each time", async () => {
    await endAtEachMoment(
      async () => {
        const example = await ready("K11");
        expect(existsSync(example.setup.storePath)).toBe(false);
        return example;
      },
      async ({ setup, expected }) => {
        expect(await runCheckEntry(setup)).toEqual(expected);
      },
    );
  });

  it("with the store of K1, the next command gives K1 each time, and the rows of the store have not changed", async () => {
    const k1 = await ready("K1");
    const before = contents(k1.setup);
    expect(before?.length).toBeGreaterThan(0);
    await endAtEachMoment(
      () => Promise.resolve(k1),
      async ({ setup, expected }) => {
        expect(await runCheckEntry(setup)).toEqual(expected);
        expect(contents(setup)).toEqual(before);
      },
    );
  });
});

describe("CE9 SIGUSR1 while the stand-in waits", { timeout: GENEROUS_MS }, () => {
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
