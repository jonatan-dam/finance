// T062 entry file of the push command with the refusing server (src/push-command/SPEC.md § Entry file, steps 2, 5
// and 6; acceptance criteria PE4, PE7 and PS10; examples E5 and E9). The command runs the real library within its limits, against a
// small server on localhost that answers every request with 401. It is not Actual's server, and the key is invented.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installServerCleanup } from "../../tests/helpers/fetch-server.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { argsFor, ERR_FORMS, PREFIX } from "../../tests/helpers/push-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { A, docOf, store } from "../../tests/helpers/push-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectOnlyLockIn,
  GENEROUS_MS,
  installEntryCleanup,
  mainWithLibrary,
  ownLines,
  refusingServer,
  runPush,
  setUpEntry,
  startPush,
} from "../../tests/helpers/push-entry.js";

installEntryCleanup();
installServerCleanup();

const UNAUTHORIZED = `${PREFIX}run stopped at open, account -: unauthorized`;

describe("PE4 the refusing server, so the real client is used", { timeout: GENEROUS_MS }, () => {
  it("E5 --preview --records F gives 2, `not done` for the mapped accounts, `unauthorized` at open, and leaves only actual-lock", async () => {
    const main = mainWithLibrary();
    const server = await refusingServer();
    const setup = setUpEntry(server);
    const ran = await runPush(setup, { main, args: ["--preview", ...argsFor(setup)] });
    expect(ran).toMatchObject({ code: 2, signal: null });
    expect(ran.out).toBe("acc-001: not done\nacc-002: not done\nacc-003: not pushed, unmapped\n");
    expect(ownLines(ran.err)).toContain(UNAUTHORIZED);
    for (const line of ownLines(ran.err))
      expect(
        ERR_FORMS.some((form) => form.test(line)),
        line,
      ).toBe(true);
    expectOnlyLockIn(setup);
    // The real library has asked this server, with the key from the secrets directory.
    expect(server.got.length).toBeGreaterThan(0);
    for (const { headers } of server.got)
      expect(headers["x-actual-token"]).toBe(setup.secrets.apiKey);
  });

  it("the same without --preview", async () => {
    const main = mainWithLibrary();
    const setup = setUpEntry(await refusingServer());
    const ran = await runPush(setup, { main });
    expect(ran).toMatchObject({ code: 2, signal: null });
    expect(ran.out).toBe("acc-001: not done\nacc-002: not done\nacc-003: not pushed, unmapped\n");
    expect(ownLines(ran.err)).toContain(UNAUTHORIZED);
    expectOnlyLockIn(setup);
  });
});

describe("PS10 stored records and the refusing server", { timeout: GENEROUS_MS }, () => {
  it("E9 no arguments and A stored for acc-001 give 2 and the output of E5 with two lines about the balances after it, and leave only actual-lock", async () => {
    const main = mainWithLibrary();
    const server = await refusingServer();
    const setup = setUpEntry(server);
    await store(setup, "acc-001", [docOf(A)]);
    const ran = await runPush(setup, { main, args: [] });
    expect(ran).toMatchObject({ code: 2, signal: null });
    expect(ran.out).toBe(
      "acc-001: not done\nacc-002: not done\nacc-003: not pushed, unmapped\n" +
        "balance of acc-001: unknown, not-pushed\nbalance of acc-002: unknown, not-pushed\n",
    );
    expect(ownLines(ran.err)).toContain(UNAUTHORIZED);
    expect(server.got.length).toBeGreaterThan(0);
    expectOnlyLockIn(setup);
  });
});

describe("PE7 nobody reads the output", { timeout: GENEROUS_MS }, () => {
  it("with the reading ends of stdout and stderr closed before the first line, the command still gives 2 and leaves only actual-lock", async () => {
    const main = mainWithLibrary();
    const server = await refusingServer();
    const setup = setUpEntry(server);
    const command = startPush(setup, { main });
    // At once, so long before Node.js has started and the command can write a line.
    command.child.stdout?.destroy();
    command.child.stderr?.destroy();
    expect(await command.ended).toEqual({ code: 2, signal: null });
    expect(command.out() + command.err()).toBe("");
    expect(server.got.length).toBeGreaterThan(0);
    expectOnlyLockIn(setup);
  });
});
