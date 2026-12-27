// T114 push command, the balance in Actual: a preview and a run with a records file do not compare (src/push-command/
// SPEC.md § Balance in Actual, "In the push command"; acceptance criterion BA9). A real store whose calls of the import
// data are noted, and stored balances that give a `mismatch` in a push.
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  balanceLines,
  balanceOf,
  fakeWith,
  first,
  second,
  setUpBalances,
  storedWith,
  typed,
  U2,
} from "../../tests/helpers/push-balance.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  argsFor,
  type Ran,
  runCommand,
  savedList,
  type Setup,
} from "../../tests/helpers/push-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { notes } from "../../tests/helpers/push-watch.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { StoredAccount } from "../../tests/helpers/reconcile.js";

vi.mock("../store/index.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../store/index.js")>();
  const { watched } = await import("../../tests/helpers/push-watch.js");
  return { ...original, openStore: watched(original.openStore) };
});

afterEach(removeTempDirs);

const MISMATCH = storedWith([first(), second()]);
const NO_BALANCES: StoredAccount = storedWith([]);

type Result = {
  readonly ran: Ran;
  /** The calls of `imports.balances` and `imports.state` while the command ran. */
  readonly reads: readonly string[];
  readonly lists: readonly (readonly string[])[];
};

async function runWith(
  stored: StoredAccount,
  args: (setup: Setup) => readonly string[],
): Promise<Result> {
  const setup = await setUpBalances({ "acc-001": stored });
  notes.length = 0;
  const ran = await runCommand(setup, {
    args: args(setup),
    fake: fakeWith(setup, [typed(-5_000)]),
  });
  const reads = notes.filter((note) => /^(balances|state) /.test(note));
  const lists = [
    await savedList(setup, "acc-001", "act-001"),
    await savedList(setup, "acc-002", "act-002"),
  ];
  return { ran, reads, lists };
}

describe("BA9 a preview and a records file: nothing about a balance is read or printed", () => {
  it("the stored balances of these tests give a mismatch in a push", async () => {
    const { ran, reads } = await runWith(MISMATCH, () => []);
    expect(balanceLines(ran)).toEqual([balanceOf("acc-001", "mismatch"), U2]);
    expect(ran.code).toBe(2);
    expect(reads).toContain("balances acc-001");
  });

  const MODES: readonly (readonly [string, (setup: Setup) => string[]])[] = [
    ["--preview", () => ["--preview"]],
    ["--records F", (setup) => argsFor(setup)],
    ["--preview --records F", (setup) => ["--preview", ...argsFor(setup)]],
  ];
  for (const [what, args] of MODES)
    it(`${what}: no line, no read of balances or state, and the output, calls, lists and exit code are the same without balances`, async () => {
      const { ran, reads, lists } = await runWith(MISMATCH, args);
      expect(balanceLines(ran)).toEqual([]);
      expect(reads).toEqual([]);
      expect(ran.code).toBe(0);

      const without = await runWith(NO_BALANCES, args);
      expect(ran.out).toEqual(without.ran.out);
      expect(ran.err).toEqual(without.ran.err);
      expect(ran.fake.calls).toEqual(without.ran.fake.calls);
      expect(lists).toEqual(without.lists);
      expect(without.ran.code).toBe(0);
    });
});
