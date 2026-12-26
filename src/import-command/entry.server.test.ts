// T081 entry file of the import command with the closing server (src/import-command/SPEC.md § Entry file, steps 2, 5
// and 6; acceptance criteria IE4, IE5 and IE9; examples E4 and E5). A copy of the program sends its requests with the
// real HTTP client to a TCP server of the test, which ends each connection after the first bytes.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { adapterOf } from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  callLines,
  closingServer,
  copyProgram,
  E4,
  E5,
  errText,
  installTcpCleanup,
  noAnswer,
  outText,
  refusedWith,
  runImportEntry,
  setUpDue,
  startImport,
  writeFactsFor,
} from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GENEROUS_MS, installEntryCleanup } from "../../tests/helpers/push-entry.js";

installEntryCleanup();
installTcpCleanup();

describe("IE4 a copy of the program with the closing server", { timeout: GENEROUS_MS }, () => {
  it("E4 gives 2 and one connection for each `call` line; E5 a second start at once gives 0 and no connection", async () => {
    const server = await closingServer();
    const { main } = copyProgram(server);
    const setup = await setUpDue();

    const first = await runImportEntry(setup, { main });
    expect(first).toEqual(E4);
    expect(callLines(first.err)).toHaveLength(4);
    expect(server.connections()).toBe(4);

    expect(await runImportEntry(setup, { main })).toEqual(E5);
    expect(server.connections()).toBe(4);
  });

  it("without data/facts.json it gives 1 and `facts: cannot be read`, also when the working directory has a valid one", async () => {
    const server = await closingServer();
    const { main } = copyProgram(server, { facts: false });
    const setup = await setUpDue();
    const refused = refusedWith("facts: cannot be read");
    expect(await runImportEntry(setup, { main })).toEqual(refused);

    const cwd = tempDir();
    writeFactsFor(server, cwd);
    expect(await runImportEntry(setup, { main, cwd })).toEqual(refused);
    expect(server.connections()).toBe(0);
  });
});

describe("IE5 retries wait in real time", { timeout: GENEROUS_MS }, () => {
  it("with max_retries 1 and retry_backoff_ms 500, each of the four parts has attempts 1 and 2, and the command takes at least 4 × 500 ms", async () => {
    const BACKOFF_MS = 500;
    const server = await closingServer();
    const { main } = copyProgram(server);
    const setup = await setUpDue(adapterOf({ max_retries: 1, retry_backoff_ms: BACKOFF_MS }));
    const command = startImport(setup, { main });
    const calls = ["transactions", "balances"].flatMap((part) => [
      `call ${part}, status -, attempt 1`,
      `call ${part}, status -, attempt 2`,
    ]);
    expect(await command.outcome).toEqual({
      code: 2,
      signal: null,
      out: outText(noAnswer("acc-003"), noAnswer("acc-004")),
      err: errText(...calls, ...calls),
    });
    expect(server.connections()).toBe(8);
    expect(command.took()).toBeGreaterThanOrEqual(4 * BACKOFF_MS);
  });
});

describe("IE9 nobody reads the output", { timeout: GENEROUS_MS }, () => {
  it("with the reading ends of stdout and stderr closed before the first line, the command still gives 2 and sends both requests of both accounts; the next start gives E5", async () => {
    const server = await closingServer();
    const { main } = copyProgram(server);
    const setup = await setUpDue();
    const command = startImport(setup, { main });
    // At once, so long before Node.js has started and the command can write a line.
    command.child.stdout?.destroy();
    command.child.stderr?.destroy();
    expect(await command.outcome).toEqual({ code: 2, signal: null, out: "", err: "" });
    expect(server.connections()).toBe(4);

    expect(await runImportEntry(setup, { main })).toEqual(E5);
    expect(server.connections()).toBe(4);
  });
});
