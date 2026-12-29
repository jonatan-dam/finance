// T145 restore command: the lines about loan balances and investment entries (src/backup-command/SPEC.md § Output of a
// restore; criteria RN1 to RN3). The lines are read straight from `out`, without the checks of `restore`, so that each
// test here fails for its own reason. RN4 is covered by E29 and RP4 in the tests of the entry file, RN5 by E17 and E18.
import { rmSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { command, world, type World } from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backedUp,
  contentsOf,
  moveAway,
  prepareRestore,
  restoredLines,
} from "../../tests/helpers/restore-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, keyK, MARKERS, userVersion } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makeVersion4Store } from "../../tests/helpers/sent-alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ID_MARKERS } from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { OLD_SCENARIO } from "../../tests/helpers/store-restore.js";
import { runRestoreCommand } from "./index.js";

installGuards();

/** Restores the backup of `w`, expects code 0 and nothing on `err`, and gives the lines on `out`, one for each call. */
async function linesOfRestore(w: World): Promise<readonly string[]> {
  const { io, out, err } = prepareRestore(w);
  expect(await runRestoreCommand(io)).toBe(0);
  expect(err).toEqual([]);
  return out;
}

/** A world with the backup of a store of version 4, which was then moved away. */
async function backedUpVersion4(): Promise<World> {
  const w = await world("scenario");
  rmSync(w.storePath);
  const list = { accountId: "acc-001", actualAccountId: "act-001", ids: ["r1", "r2"] };
  makeVersion4Store(w.storePath, keyK(), OLD_SCENARIO, list);
  expect((await command(w)).code).toBe(0);
  moveAway(w);
  return w;
}

describe("RN1 the lines of a restore", () => {
  it("are exactly 14: line 7 is about scenarios, 8 about loan balances, 9 about investments, and 10 begins the next steps", async () => {
    const w = await backedUp();
    const lines = await linesOfRestore(w);
    expect(lines).toHaveLength(14);
    expect(lines.slice(6, 10)).toEqual([
      "- Scenarios: changes since then are gone.",
      "- Loan balances: entries since then are gone, corrections and withdrawals included, so an older balance can count again. Enter them again.",
      "- Investments: entries since then are gone, corrections and withdrawals included, so an older entry can count again. Enter them again.",
      "Next steps, in this order, before a scheduler runs any command again:",
    ]);
    expect(lines).toEqual(restoredLines(statSync(w.storePath).size));
  });
});

describe("RN2 lines 2 to 14 do not depend on what the store holds", () => {
  it("they are the same for a store with one scenario and no entered data, one with data in every repository, and one of version 4", async () => {
    const few = await backedUp("scenario");
    const filled = await backedUp("filled");
    const old = await backedUpVersion4();
    const ofFew = (await linesOfRestore(few)).slice(1);
    const ofFilled = (await linesOfRestore(filled)).slice(1);
    const ofOld = (await linesOfRestore(old)).slice(1);

    // The three stores are what the title says.
    expect(userVersion(old.storePath)).toBe(4);
    const without = await contentsOf(few.storePath);
    expect(without.scenarios).toHaveLength(1);
    expect(without.loanBalances).toEqual([]);
    expect(without.investmentEntries).toEqual([]);
    const withData = await contentsOf(filled.storePath);
    expect(withData.loanBalances).toHaveLength(2);
    expect(withData.investmentEntries).toHaveLength(2);

    expect(ofFilled).toHaveLength(13);
    expect(ofFew).toEqual(ofFilled);
    expect(ofOld).toEqual(ofFilled);
  });
});

describe("RN3 no line holds entered data", () => {
  it("not the marker in the documents of the loan balances and investment entries, and not the marker that is the id of the loan", async () => {
    const w = await backedUp("filled");
    const lines = await linesOfRestore(w);

    // The restored store does hold both markers: `contentsOf` reads the balances by the id of the loan.
    const { loanBalances, investmentEntries } = await contentsOf(w.storePath);
    expect(JSON.stringify(loanBalances)).toContain(MARKERS.document);
    expect(JSON.stringify(investmentEntries)).toContain(MARKERS.document);

    expect(lines).toHaveLength(14);
    for (const line of lines)
      for (const marker of [MARKERS.document, ID_MARKERS.loan])
        expect(line.includes(marker), "a marker of the store is in a line").toBe(false);
  });
});
