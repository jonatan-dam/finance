// T164 loan command, `payments` as a process: the repository's own main.ts, started with pipes (src/loan-command/SPEC.md
// § Payments, § Entry file; criterion LY12; example V9).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { outcomeOf, refusedWith, runLoan } from "../../tests/helpers/loan-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ALL, build, PLAIN, V9 } from "../../tests/helpers/loan-payments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GENEROUS_MS, installEntryCleanup } from "../../tests/helpers/push-entry.js";

installEntryCleanup();

describe("LY12 the repository's own main.ts, started with pipes", { timeout: GENEROUS_MS }, () => {
  it("`payments` gives V9, with nothing on stderr and 0, and changes nothing in the store", async () => {
    const setup = await build(V9.world);
    const before = dumpStore(setup.storePath);
    expect(await runLoan(setup, { args: PLAIN })).toEqual(outcomeOf(0, V9.plain));
    expect(dumpStore(setup.storePath)).toEqual(before);
  });

  it("`payments --show-amounts` gives 1, an empty stdout and the message for the terminal", async () => {
    const setup = await build(V9.world);
    expect(await runLoan(setup, { args: ALL })).toEqual(
      refusedWith("--show-amounts needs a terminal as standard output"),
    );
  });
});
