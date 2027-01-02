// T208 entry file of the tables command: the examples E13 to E20 (src/tables-command/SPEC.md § Synthetic examples;
// criterion TE12). Each test starts the program as a child process from a new, unrelated working directory and compares
// the whole output, the requests and the tables directory. Nothing here reaches another machine
// (tests/helpers/tables-entry.ts).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { FLAG, GENEROUS_MS } from "../../tests/helpers/push-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { namesIn } from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  configure,
  withYear,
  type World,
  world,
  zipPath,
} from "../../tests/helpers/tables-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ENTRY_EXAMPLES,
  type EntryExample,
  installTablesEntryCleanup,
  machine,
  runCopy,
  runRecorded,
  startWaiting,
} from "../../tests/helpers/tables-entry.js";

installTablesEntryCleanup();

if (
  ENTRY_EXAMPLES.map(({ name }) => name.split(" ")[0]).join() !== "E13,E14,E15,E16,E17,E18,E19,E20"
)
  throw new Error("the fixture must hold E13 to E20, each once");

/** The tables directory holds the zip and nothing else, or it is empty. */
function expectDirectory(w: World, { stored }: EntryExample): void {
  expect(namesIn(w.tablesDir)).toEqual(stored ? ["withholding-tables-2030.zip"] : []);
  if (stored) expect(readFileSync(zipPath(w.tablesDir)).equals(w.zip)).toBe(true);
}

describe("TE12 the examples of the entry file", { timeout: GENEROUS_MS }, () => {
  it.each(
    ENTRY_EXAMPLES.filter(({ program }) => program === "own").map((e) => [e.name, e] as const),
  )("%s, with the repository's own main.ts", async (_name, e) => {
    const w = world();
    configure(w, withYear(e.year));
    expect(e.commands).toBe(1);
    const { addresses, ...outcome } = await runRecorded(w, {
      nodeOptions: e.flag ? [FLAG] : [],
      env: { FINANCE_CONFIG: w.configPath, ...e.env },
    });
    expect(outcome).toEqual(e.outcome(w.zip.length));
    expect(addresses).toHaveLength(e.requests);
    expectDirectory(w, e);
  });

  it.each(
    ENTRY_EXAMPLES.filter(({ program }) => program === "copy").map((e) => [e.name, e] as const),
  )("%s, with a copy and the test server", async (_name, e) => {
    const m = await machine();
    const { w, copy, server } = m;
    expect([e.flag, e.env, e.year]).toEqual([true, {}, 2030]);
    if (e.server === "half") {
      const command = await startWaiting(m);
      if (e.signal === null) throw new Error("the fixture must name a signal here");
      command.child.kill(e.signal);
      expect(await command.outcome).toEqual(e.outcome(w.zip.length));
    } else {
      const start = { knowsAuthority: e.server !== "unknown-authority" };
      expect(e.commands).toBeGreaterThan(0);
      for (let n = 1; n < e.commands; n += 1) await runCopy(w, copy, start);
      expect(await runCopy(w, copy, start)).toEqual(e.outcome(w.zip.length));
    }
    expect(server.requests).toHaveLength(e.requests);
    expectDirectory(w, e);
  });
});
