// T150 entry file of the loan command: the questions of `enter` and `withdraw`, and how a stop ends them
// (src/loan-command/SPEC.md § Entry file, "Terminal" and "Stop signals"; acceptance criteria LE6, LE7 and the last sentence
// of LE11; examples K2, K5, K7, K8 and N6 to N9). Every test runs the terminal copy: its pipes look like a terminal, and
// the clock stands still. The test keeps standard input open, unless its end is what is tested.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GONE_WITHIN_MS, outText } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  AMOUNT,
  AMOUNTS,
  CONFIRM,
  documentOf,
  ENTER_DAY,
  JANUARY,
  machine,
  S,
  storedEntries,
  WITHDRAW_DAY,
} from "../../tests/helpers/loan-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addedSince,
  enterUntil,
  type InTerminal,
  K2,
  K2_C,
  K5_ANSWERS,
  K5_DOCUMENT,
  K5_UNTIL,
  N6,
  nothingStoredAfter,
  type Prompt,
  PROMPTS,
  startInTerminal,
  STORED_LINE,
  untilPrompt,
  writeInput,
} from "../../tests/helpers/loan-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GENEROUS_MS, installEntryCleanup, pause } from "../../tests/helpers/push-entry.js";

installEntryCleanup();

const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

describe("LE6 the terminal copy", { timeout: GENEROUS_MS }, () => {
  it("K2 `show --show-amounts` gives the amounts and 0", async () => {
    const { command } = startInTerminal(await machine({ stored: S }), ["show", AMOUNTS]);
    expect(await command.outcome).toEqual(K2);
  });

  it("N6 a balance is entered: exactly the prompts, the summary and `stored`, and the store holds the document of K5 as its one new entry", async () => {
    const setup = await machine({ stored: JANUARY });
    const before = storedEntries(setup);
    const { command, rawModes } = await enterUntil(setup, "confirm");
    writeInput(command, "yes\n");
    expect(await command.outcome).toEqual(N6);
    expect(addedSince(setup, before)).toEqual([K5_DOCUMENT]);
    expect(rawModes().at(-1)).toBe("false");
  });

  it("N7 a day again: the summary of K7 with the line about the older entry, which stays in the store", async () => {
    const setup = await machine({
      stored: {
        "loan-c": [
          ["2030-01-31", 1_100_000],
          ["2030-02-28", 10_150_000],
        ],
      },
    });
    const before = storedEntries(setup);
    const { command, rawModes } = startInTerminal(setup, ["enter", "loan-c"]);
    await untilPrompt(command, ENTER_DAY);
    writeInput(command, "2030-02-28\n");
    await untilPrompt(command, ENTER_DAY + AMOUNT);
    writeInput(command, "10150\n");
    const summary = outText(
      ...K2_C,
      "loan-c: replaces 101500.00 kr for this day; the older entry stays in the store",
    );
    const untilConfirm = ENTER_DAY + AMOUNT + summary + CONFIRM;
    await untilPrompt(command, untilConfirm);
    writeInput(command, "yes\n");
    expect(await command.outcome).toEqual({ ...N6, out: untilConfirm + STORED_LINE });
    expect(addedSince(setup, before)).toEqual([K5_DOCUMENT]);
    expect(rawModes().at(-1)).toBe("false");
  });

  it("N8 a balance is withdrawn: the summary of K8, and the store holds the withdrawal as its one new entry", async () => {
    const setup = await machine({ stored: S });
    const before = storedEntries(setup);
    const { command, rawModes } = startInTerminal(setup, ["withdraw", "loan-c"]);
    await untilPrompt(command, WITHDRAW_DAY);
    writeInput(command, "2030-02-28\n");
    const summary =
      "loan-c: withdraws the balance 10150.00 kr on 2030-02-28; the older entry stays in the store\n";
    const untilConfirm = WITHDRAW_DAY + summary + CONFIRM;
    await untilPrompt(command, untilConfirm);
    writeInput(command, "yes\n");
    expect(await command.outcome).toEqual({ ...N6, out: untilConfirm + STORED_LINE });
    expect(addedSince(setup, before)).toEqual([documentOf("loan-c", "2030-02-28", null)]);
    expect(rawModes().at(-1)).toBe("false");
  });

  it("an amount pasted with a second line after it, in one piece, gives the result of the first line alone", async () => {
    const setup = await machine({ stored: JANUARY });
    const before = storedEntries(setup);
    const { command, rawModes } = await enterUntil(setup, "amount");
    // The second line would confirm the entry if it reached the next question.
    writeInput(command, `${K5_ANSWERS.amount}\nyes\n`);
    await untilPrompt(command, K5_UNTIL.confirm);
    await pause(500);
    expect(command.out()).toBe(K5_UNTIL.confirm);
    expect(command.hasEnded()).toBe(false);
    expect(addedSince(setup, before)).toEqual([]);
    writeInput(command, "yes\n");
    expect(await command.outcome).toEqual(N6);
    expect(addedSince(setup, before)).toEqual([K5_DOCUMENT]);
    expect(rawModes().at(-1)).toBe("false");
  });
});

describe("LE7 a stop while a prompt of `enter` waits, with the setup of K5: code 2, only `loan-c: nothing was stored` on stderr, nothing stored, and gone within 5 s", {
  timeout: GENEROUS_MS,
}, () => {
  /** Stops the command with `stop` while this prompt waits, and checks everything that LE7 asks. `out` is its stdout. */
  async function expectStopped(
    prompt: Prompt,
    out: string,
    stop: (command: InTerminal["command"]) => void | Promise<void>,
  ): Promise<void> {
    const setup = await machine({ stored: JANUARY });
    const before = storedEntries(setup);
    const { command, rawModes } = await enterUntil(setup, prompt);
    await stop(command);
    const ended = await Promise.race([
      command.outcome,
      pause(GONE_WITHIN_MS).then(() => `still running, after ${JSON.stringify(command.out())}`),
    ]);
    expect(ended).toEqual(nothingStoredAfter(out));
    expect(addedSince(setup, before)).toEqual([]);
    expect(rawModes().at(-1)).toBe("false");
  }
  /** Stdout when the open line ended without its Enter: up to the prompt, and one line break. */
  const broken = (prompt: Prompt): string => `${K5_UNTIL[prompt]}\n`;

  for (const prompt of PROMPTS) {
    it.each(STOP_SIGNALS)(
      `%s at the prompt for the ${prompt}${prompt === "amount" ? " (N9 with SIGTERM)" : ""}`,
      (signal) =>
        expectStopped(prompt, broken(prompt), ({ child }) => {
          expect(child.kill(signal)).toBe(true);
        }),
    );

    it(`the end of the input at the prompt for the ${prompt}`, () =>
      expectStopped(prompt, broken(prompt), ({ child }) => {
        child.stdin?.end();
      }));

    it(`SIGTERM at the prompt for the ${prompt}, after an answer that was typed without its Enter`, () =>
      expectStopped(prompt, broken(prompt), async (command) => {
        writeInput(command, K5_ANSWERS[prompt]);
        await pause(50); // so that the command has read it
        expect(command.child.kill("SIGTERM")).toBe(true);
      }));

    it(`all three signals directly after each other at the prompt for the ${prompt}`, () =>
      expectStopped(prompt, broken(prompt), ({ child }) => {
        for (const signal of STOP_SIGNALS) child.kill(signal);
      }));

    // The terminal has shown the Enter of this line itself, so no line break is written (src/terminal/SPEC.md § A question).
    it(`U+0003 in the same piece as the answer for the ${prompt}, after its line feed: no further prompt`, () =>
      expectStopped(prompt, K5_UNTIL[prompt], (command) => {
        writeInput(command, `${K5_ANSWERS[prompt]}\n\u0003`);
      }));
  }
});

describe("LE11 the reading ends of stdout and stderr are closed after the prompt of the confirmation", {
  timeout: GENEROUS_MS,
}, () => {
  it("`yes` still gives 0, and the store holds the document of K5 as its one new entry", async () => {
    const setup = await machine({ stored: JANUARY });
    const before = storedEntries(setup);
    const { command } = await enterUntil(setup, "confirm");
    command.child.stdout?.destroy();
    command.child.stderr?.destroy();
    writeInput(command, "yes\n");
    expect(await command.outcome).toEqual({ ...N6, out: K5_UNTIL.confirm });
    expect(addedSince(setup, before)).toEqual([K5_DOCUMENT]);
  });
});
