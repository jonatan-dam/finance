// T193 entry file of the alert command: the examples X17 to X24 (src/alert-command/SPEC.md § Synthetic examples, Entry
// file; criterion AE12). Each test starts the repository's own main.ts as a child process from a new, unrelated working
// directory and compares the whole output, the saved list and the mails that the server of the test has taken.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { listOf } from "../../tests/helpers/alert-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  acceptingServer,
  closedPort,
  ENTRY_EXAMPLES,
  entryMachine,
  installAlertEntryCleanup,
  runAlertEntry,
  startWaiting,
  usePort,
} from "../../tests/helpers/alert-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { FLAG, GENEROUS_MS } from "../../tests/helpers/push-entry.js";

installAlertEntryCleanup();

if (
  ENTRY_EXAMPLES.map(({ name }) => name.split(" ")[0]).join() !== "X17,X18,X19,X20,X21,X22,X23,X24"
)
  throw new Error("the fixture must hold X17 to X24, each once");

describe("AE12 the examples of the entry file", { timeout: GENEROUS_MS }, () => {
  it.each(ENTRY_EXAMPLES.map((e) => [e.name, e] as const))("%s", async (_name, e) => {
    const setup = await entryMachine({ due: e.due });
    if (e.server === "silent") {
      const command = await startWaiting(setup);
      if (e.signal === null) throw new Error("the fixture must name a signal here");
      command.child.kill(e.signal);
      expect(await command.outcome).toEqual(e.outcome);
      expect(await listOf(setup)).toEqual(e.list);
      return;
    }

    const server = await acceptingServer();
    usePort(setup, e.server === "none" ? await closedPort() : server.port);
    const start = {
      nodeOptions: e.flag ? [FLAG] : [],
      env: { ...setup.env, ...e.env },
      knowsAuthority: e.server !== "unknown-authority",
    };
    expect(e.commands).toBeGreaterThan(0);
    for (let n = 1; n < e.commands; n += 1) await runAlertEntry(setup, start);
    expect(await runAlertEntry(setup, start)).toEqual(e.outcome);
    expect(await listOf(setup)).toEqual(e.list);
    expect(server.mails()).toBe(e.mails);
    expect(server.received() === "").toBe(e.mails === 0);
  });
});
