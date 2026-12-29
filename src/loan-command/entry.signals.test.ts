// T150 entry file of the loan command: signals at any moment (src/loan-command/SPEC.md § Entry file, "Stop signals"; § Stop
// signal; acceptance criteria LE8 and LE9; examples K4, K5 and N10). Whatever comes and whenever, the store holds the
// earlier entries unchanged, and the new one completely or not at all.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { EntryCommand } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { JANUARY, machine, type Setup, storedEntries } from "../../tests/helpers/loan-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addedSince,
  atEachMoment,
  enterUntil,
  K4,
  K4_AFTER_K5,
  K5_DOCUMENT,
  K5_UNTIL,
  killAfter,
  N6,
  nothingStoredAfter,
  runLoan,
  SIGTERM_WHILE_LOADING,
  startInTerminal,
  startLoan,
  STORED_LINE,
  writeInput,
} from "../../tests/helpers/loan-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GENEROUS_MS, installEntryCleanup, waitUntil } from "../../tests/helpers/push-entry.js";

installEntryCleanup();

/** The setup of K4 and of K5. */
const setUpJanuary = (): Promise<Setup> => machine({ stored: JANUARY });

/** For a test that starts dozens of commands, one after the other. */
const MANY_COMMANDS_MS = 3 * GENEROUS_MS;

describe("LE8 in the terminal copy with the setup of K5, a signal at 12 moments from the writing of the `yes` to the usual end", {
  timeout: MANY_COMMANDS_MS,
}, () => {
  type Machine = { readonly setup: Setup; readonly before: readonly string[] };
  type Check = (machine: Machine, command: EntryCommand) => Promise<void>;

  /**
   * Enters K5, writes the `yes`, sends the signal with `send`, and lets `check` look at the outcome and the store once
   * the process is gone. `send` gives whether the signal found the process alive.
   */
  async function confirmAnd(
    send: (command: EntryCommand) => Promise<boolean>,
    check: Check,
  ): Promise<{ readonly inTime: boolean; readonly tookMs: number }> {
    const setup = await setUpJanuary();
    const before = storedEntries(setup);
    const { command } = await enterUntil(setup, "confirm");
    const since = performance.now();
    writeInput(command, "yes\n");
    const inTime = await send(command);
    await command.ended;
    const tookMs = performance.now() - since;
    await check({ setup, before }, command);
    return { inTime, tookMs };
  }

  /** Sends the signal at the 12 moments, and once more as soon as the line `loan-c: stored` is there. */
  async function atAllMoments(signal: NodeJS.Signals, check: Check): Promise<void> {
    const usual = await confirmAnd(
      () => Promise.resolve(false),
      async (_, command) => {
        expect(await command.outcome).toEqual(N6);
      },
    );
    await atEachMoment(usual.tookMs, (afterMs) =>
      confirmAnd((command) => killAfter(command, afterMs, signal), check),
    );
    await confirmAnd(async (command) => {
      await waitUntil("the line `stored` is there", () => command.out().endsWith(STORED_LINE));
      return command.child.kill(signal);
    }, check);
  }

  it("SIGTERM: either `loan-c: stored`, an empty stderr and the document of K5, or `loan-c: nothing was stored` and no new entry", async () => {
    const seen = { stored: 0, nothing: 0 };
    await atAllMoments("SIGTERM", async ({ setup, before }, command) => {
      const outcome = await command.outcome;
      const added = addedSince(setup, before);
      if (outcome.out.endsWith(STORED_LINE)) {
        seen.stored += 1;
        // The signal can come after that line and end the process.
        const ended = outcome.signal === null ? {} : { code: null, signal: "SIGTERM" };
        expect(outcome).toEqual({ ...N6, ...ended });
        expect(added).toEqual([K5_DOCUMENT]);
      } else {
        seen.nothing += 1;
        expect(outcome).toEqual(nothingStoredAfter(outcome.out));
        // With a line break when the signal came before the `yes` was read.
        expect([K5_UNTIL.confirm, `${K5_UNTIL.confirm}\n`]).toContain(outcome.out);
        expect(added).toEqual([]);
      }
    });
    // The first signal comes together with the `yes`, and the last one after the line `loan-c: stored`.
    expect(seen.nothing).toBeGreaterThan(0);
    expect(seen.stored).toBeGreaterThan(0);
  });

  it("SIGKILL: the document of K5 or no new entry, with the document whenever stdout has `loan-c: stored`, and the next `show` gives 0", async () => {
    const seen = { stored: 0, nothing: 0 };
    await atAllMoments("SIGKILL", async ({ setup, before }, command) => {
      // First the next command: it finds the store as the kill left it.
      const next = await runLoan(setup, { args: ["show"] });
      const added = addedSince(setup, before);
      if (added.length > 0 || command.out().endsWith(STORED_LINE)) {
        seen.stored += 1;
        expect(added).toEqual([K5_DOCUMENT]);
        expect(next).toEqual(K4_AFTER_K5);
      } else {
        seen.nothing += 1;
        expect(next).toEqual(K4);
      }
    });
    expect(seen.nothing).toBeGreaterThan(0);
    expect(seen.stored).toBeGreaterThan(0);
  });
});

describe("LE9 SIGTERM during `show` with the setup of K4", { timeout: MANY_COMMANDS_MS }, () => {
  it("the repository's own main.ts, at 12 moments spread over the whole command: the result of K4, or ended by the signal with nothing on stderr; the entries are unchanged and the next `show` gives K4", async () => {
    const setup = await setUpJanuary();
    const before = storedEntries(setup);
    const start = (): EntryCommand => startLoan(setup, { args: ["show"] });
    const usual = start();
    expect(await usual.outcome).toEqual(K4);

    const seen = { result: 0, ended: 0 };
    await atEachMoment(usual.took(), async (afterMs) => {
      const command = start();
      const inTime = await killAfter(command, afterMs, "SIGTERM");
      const outcome = await command.outcome;
      if (outcome.signal === null) {
        expect(outcome).toEqual(K4);
        if (inTime) seen.result += 1;
      } else {
        expect(outcome).toMatchObject({ code: null, signal: "SIGTERM", err: "" });
        expect(["", K4.out]).toContain(outcome.out);
        seen.ended += 1;
      }
      expect(await start().outcome).toEqual(K4);
      expect(addedSince(setup, before)).toEqual([]);
      return { inTime, tookMs: command.took() };
    });
    // The first signal comes before the handlers are there; later ones do not end `show`.
    expect(seen.ended).toBeGreaterThan(0);
    expect(seen.result).toBeGreaterThan(0);
  });

  it("the terminal copy, while the files are loaded: `show` gives the result of K4", async () => {
    const setup = await setUpJanuary();
    const { command } = startInTerminal(setup, ["show"], { atLoad: SIGTERM_WHILE_LOADING });
    expect(await command.outcome).toEqual(K4);
  });

  it("N10 the terminal copy, while the files are loaded: `enter loan-c` asks nothing, and gives 2 and `loan-c: nothing was stored`", async () => {
    const setup = await setUpJanuary();
    const before = storedEntries(setup);
    const { command } = startInTerminal(setup, ["enter", "loan-c"], {
      atLoad: SIGTERM_WHILE_LOADING,
    });
    expect(await command.outcome).toEqual(nothingStoredAfter(""));
    expect(addedSince(setup, before)).toEqual([]);
  });
});
