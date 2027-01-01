// T186 entry file of the import command with an SB1 bank (src/import-command/SPEC.md § Entry file for the SB1 route;
// criterion IB12; examples IX13 to IX15). A copy of the program sends its requests with the real HTTP client to a TCP
// server of the test on localhost, which never answers: the synthetic facts name that server for both addresses.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { putSecret, type Setup, withoutBankB } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docA } from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { saveConsent, skipped } from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  clientText,
  fetchedWith,
  sb1AdapterOf,
  sb1Facts,
  sb1Setup,
} from "../../tests/helpers/import-command-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  closingServer,
  copyProgram,
  errText,
  installTcpCleanup,
  type Outcome,
  outText,
  runImportEntry,
  setUpEntry,
  silentServer,
  startImport,
  type TcpServer,
} from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GENEROUS_MS, installEntryCleanup, waitUntil } from "../../tests/helpers/push-entry.js";

installEntryCleanup();
installTcpCleanup();

const DAY_MS = 86_400_000;
const NO_ANSWER = "call refresh-tokens, status -, attempt 1";
const failed = (id: string): string => fetchedWith(id, "access-refresh-failed");

/** A copy of the program whose facts name `server`, and a machine with only `bank-a`, whose access ends in 30 days. */
async function program(
  server: TcpServer,
): Promise<{ readonly main: string; readonly setup: Setup }> {
  const { root, main } = copyProgram(server);
  const address = `https://127.0.0.1:${String(server.port)}`;
  sb1Facts(
    { factsPath: join(root, "data/facts.json") },
    {
      login: { "api.token_url": `${address}/token` },
      reader: { "api.base_url": address },
    },
  );
  const setup = setUpEntry(sb1Setup, sb1AdapterOf({ request_timeout_ms: 2_000 }), withoutBankB);
  putSecret(setup, "bank-a", clientText());
  const validUntil = new Date(Date.now() + 30 * DAY_MS).toISOString();
  await saveConsent(setup, "bank-a", docA({ validUntil }));
  return { main, setup };
}

describe("IB12 a copy of the program with an SB1 bank", { timeout: GENEROUS_MS }, () => {
  it("IX13 no connection gives 2 with one connection; IX14 the same command at once gives 0 and no new connection", async () => {
    const server = await closingServer();
    const { main, setup } = await program(server);
    expect(await runImportEntry(setup, { main })).toEqual({
      code: 2,
      signal: null,
      out: outText(failed("acc-001"), failed("acc-002")),
      err: errText(NO_ANSWER),
    } satisfies Outcome);
    expect(server.connections()).toBe(1);

    expect(await runImportEntry(setup, { main })).toEqual({
      code: 0,
      signal: null,
      out: outText(skipped("acc-001", "not-due"), skipped("acc-002", "not-due")),
      err: "",
    } satisfies Outcome);
    expect(server.connections()).toBe(1);
  });

  it("IX15 stopped: SIGTERM while the refresh waits for the silent server lets the first account finish", async () => {
    const server = await silentServer();
    const { main, setup } = await program(server);
    const command = startImport(setup, { main });
    await waitUntil("the first request reached the silent server", () => {
      if (command.hasEnded()) throw new Error(`the command ended too early:\n${command.err()}`);
      return server.asked() > 0;
    });
    expect(command.child.kill("SIGTERM")).toBe(true);
    expect(await command.outcome).toEqual({
      code: 2,
      signal: null,
      out: outText(failed("acc-001"), skipped("acc-002", "stopped")),
      err: errText(NO_ANSWER, "stopped by a signal"),
    } satisfies Outcome);
    expect(server.connections()).toBe(1);
  });
});
