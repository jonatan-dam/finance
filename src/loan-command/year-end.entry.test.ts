// T167 loan command, `year-end` as a process (src/loan-command/SPEC.md § Year-end check, § Entry file; criterion LR12;
// example X10): in the terminal copy, whose clock is in 2030, and the repository's own main.ts, started with pipes.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { outText } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { JANUARY, machine, PREFIX, type Setup } from "../../tests/helpers/loan-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  refusedWith,
  runLoan,
  startInTerminal,
  untilPrompt,
  writeInput,
} from "../../tests/helpers/loan-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ASK_DEBT,
  ASK_INTEREST,
  NEEDS_TERMINAL,
  NOTHING_COMPARED,
  yearArgs,
} from "../../tests/helpers/loan-year-end.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GENEROUS_MS, installEntryCleanup } from "../../tests/helpers/push-entry.js";

installEntryCleanup();

/** The setup of K4. */
const setUpJanuary = (): Promise<Setup> => machine({ stored: JANUARY });
const ARGS = yearArgs("2029", "loan-c");
const X10 = [
  "year 2029: loan-c, amounts of whole loans",
  "loan-c: debt unknown, no-balance",
  "loan-c: interest unknown, not imported",
  "year 2029: debt unknown, tax return not given, no difference",
  "year 2029: interest unknown, tax return not given, no difference",
] as const;
/** Stdout up to and with each prompt. Nothing stands between the two. */
const UNTIL = [ASK_DEBT, ASK_DEBT + ASK_INTEREST] as const;

describe("LR12 the terminal copy", { timeout: GENEROUS_MS }, () => {
  it("two empty answers give X10: the two prompts and then the lines, nothing on stderr, and 0", async () => {
    const setup = await setUpJanuary();
    const before = dumpStore(setup.storePath);
    const { command } = startInTerminal(setup, ARGS);
    for (const out of UNTIL) {
      await untilPrompt(command, out);
      writeInput(command, "\n");
    }
    expect(await command.outcome).toEqual({
      code: 0,
      signal: null,
      out: UNTIL[1] + outText(...X10),
      err: "",
    });
    expect(dumpStore(setup.storePath)).toEqual(before);
  });

  it.each([
    { name: "the debt", last: 0 },
    { name: "the interest", last: 1 },
  ])(
    "SIGTERM at the prompt for $name gives 2, `nothing was compared`, and one line break after the prompt",
    async ({ last }) => {
      const setup = await setUpJanuary();
      const before = dumpStore(setup.storePath);
      const { command } = startInTerminal(setup, ARGS);
      for (const [i, out] of UNTIL.slice(0, last + 1).entries()) {
        await untilPrompt(command, out);
        if (i < last) writeInput(command, "\n");
      }
      expect(command.child.kill("SIGTERM")).toBe(true);
      expect(await command.outcome).toEqual({
        code: 2,
        signal: null,
        out: `${UNTIL[last] ?? ""}\n`,
        err: outText(PREFIX + NOTHING_COMPARED),
      });
      expect(dumpStore(setup.storePath)).toEqual(before);
    },
  );
});

describe("LR12 the repository's own main.ts, started with pipes", { timeout: GENEROUS_MS }, () => {
  it("gives `year-end needs a terminal`, 1 and an empty stdout", async () => {
    expect(await runLoan(await setUpJanuary(), { args: ARGS })).toEqual(
      refusedWith(NEEDS_TERMINAL),
    );
  });
});
