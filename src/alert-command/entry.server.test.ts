// T193 entry file of the alert command with a mail server of the test (src/alert-command/SPEC.md § Entry file, steps 2, 4
// and 5; acceptance criteria AE5, AE6 and AE10). The repository's own main.ts opens a real TLS connection to the accepting
// server on 127.0.0.1. Nothing here reaches another machine (tests/helpers/alert-entry.ts).
import { writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { listOf, MAIL, NO_LIST, PASSWORD, S, TO } from "../../tests/helpers/alert-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  acceptingServer,
  type AlertStart,
  AUTHORITY,
  entryMachine,
  example,
  installAlertEntryCleanup,
  outcomeOf,
  runAlertEntry,
  startAlert,
  usePort,
} from "../../tests/helpers/alert-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { SUBJECT, TEXT } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Setup } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { b64, linesOf } from "../../tests/helpers/mail.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GENEROUS_MS } from "../../tests/helpers/push-entry.js";

installAlertEntryCleanup();

const X20 = example("X20");
const X21 = example("X21");
const X22 = example("X22");

/** Every `Message-ID` in what a server received, without the brackets. */
const messageIds = (received: string): string[] =>
  [...received.matchAll(/^Message-ID: <([^>\r\n]*)>\r$/gm)].map(([, id]) => id ?? "");

describe("AE5 the accepting server", { timeout: GENEROUS_MS }, () => {
  it("X20 and then X21: one connection and one mail in all, with the user, password, sender, receiver and time of the command, and without the host name of the machine", async () => {
    const server = await acceptingServer();
    const setup = await entryMachine({ due: true });
    usePort(setup, server.port);

    const before = Date.now();
    expect(await runAlertEntry(setup)).toEqual(X20.outcome);
    const after = Date.now();
    expect(await listOf(setup)).toEqual(X20.list);
    expect(await runAlertEntry(setup)).toEqual(X21.outcome);
    expect(await listOf(setup)).toEqual(X21.list);
    expect(server.connections()).toBe(1);
    expect(server.mails()).toBe(1);

    const received = server.received();
    const date = /^Date: (.*)\r$/m.exec(received)?.[1] ?? "";
    expect(date).toMatch(/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} \+0000$/);
    // The header holds whole seconds, so it can be up to a second before the start.
    expect(Date.parse(date)).toBeGreaterThan(before - 1_000);
    expect(Date.parse(date)).toBeLessThanOrEqual(after);

    // The whole conversation: everything in it comes from the setup, but for the time and the random id.
    const [id = ""] = messageIds(received);
    const expected = linesOf(
      "EHLO [127.0.0.1]",
      `AUTH PLAIN ${b64(`\0${MAIL.user}\0${PASSWORD}`)}`,
      `MAIL FROM:<${MAIL.from}>`,
      `RCPT TO:<${TO}>`,
      "DATA",
      `From: <${MAIL.from}>`,
      `To: <${TO}>`,
      `Subject: ${SUBJECT}`,
      `Date: ${date}`,
      `Message-ID: <${id}>`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=us-ascii",
      "Content-Transfer-Encoding: 7bit",
      "Auto-Submitted: auto-generated",
      "",
      TEXT.ending(14),
      ".",
      "QUIT",
    );
    expect(received).toBe(expected);
    expect(id).toMatch(/^[0-9a-f]{32}@example\.com$/);
    // The fixed text above can hold the name of a machine by chance, such as "finance"; the two other parts cannot.
    expect(`${date} ${id.slice(0, 32)}`).not.toContain(hostname());
  });

  it("the mails of two commands with different alerts have different Message-IDs, each with 32 hex digits before the @", async () => {
    const server = await acceptingServer();
    const first = await entryMachine({ due: true });
    const second = await entryMachine({ importedDaysAgo: 30 });
    for (const setup of [first, second]) {
      usePort(setup, server.port);
      expect(await runAlertEntry(setup)).toEqual(X20.outcome);
    }
    expect(await listOf(first)).toEqual(X20.list);
    expect(await listOf(second)).toEqual({ revision: 1, keys: [S] });

    const ids = messageIds(server.received());
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{32}@/);
    expect(ids[0]).not.toBe(ids[1]);
  });
});

describe("AE6 the certificate of the server", { timeout: GENEROUS_MS }, () => {
  /** With `E` due: gives X22, and the accepting server has received nothing of the mail conversation. */
  async function expectTls(
    start: (setup: Setup) => AlertStart,
    certificateFor?: string,
  ): Promise<void> {
    const server = await acceptingServer(certificateFor);
    const setup = await entryMachine({ due: true });
    usePort(setup, server.port);
    expect(await runAlertEntry(setup, start(setup))).toEqual(X22.outcome);
    expect(server.connections()).toBe(1);
    expect(server.received()).toBe("");
    expect(await listOf(setup)).toEqual(NO_LIST);
  }

  it("X22 an authority that the program does not know gives `tls`, and the server gets no byte of the mail conversation", () =>
    expectTls(() => ({ knowsAuthority: false })));

  it("the same when NODE_EXTRA_CA_CERTS names a file with the certificate of that authority", async () => {
    const file = join(tempDir(), "authority.txt");
    writeFileSync(file, AUTHORITY.cert);
    await expectTls((setup) => ({
      knowsAuthority: false,
      env: { ...setup.env, NODE_EXTRA_CA_CERTS: file },
    }));
  });

  it("the test authority and a certificate for another name give `tls` too", () =>
    expectTls(() => ({}), "other.example.invalid"));
});

describe("AE10 nobody reads the output", { timeout: GENEROUS_MS }, () => {
  /** Starts the command and closes the reading ends at once, so long before it can write a line. */
  async function runUnread(setup: Setup, start: AlertStart = {}) {
    const command = startAlert(setup, start);
    command.child.stdout?.destroy();
    command.child.stderr?.destroy();
    return command.outcome;
  }
  const endedWith = (exit: number) => outcomeOf({ out: [], err: [], exit });

  it("X20 still gives 0, with the mail sent and the list saved", async () => {
    const server = await acceptingServer();
    const setup = await entryMachine({ due: true });
    usePort(setup, server.port);
    expect(await runUnread(setup)).toEqual(endedWith(0));
    expect(server.mails()).toBe(1);
    expect(await listOf(setup)).toEqual(X20.list);
  });

  it("X22 gives 2, and nothing is saved", async () => {
    const server = await acceptingServer();
    const setup = await entryMachine({ due: true });
    usePort(setup, server.port);
    expect(await runUnread(setup, { knowsAuthority: false })).toEqual(endedWith(2));
    expect(server.received()).toBe("");
    expect(await listOf(setup)).toEqual(NO_LIST);
  });

  it("an argument gives 1", async () => {
    expect(await runUnread(await entryMachine(), { args: ["--now"] })).toEqual(endedWith(1));
  });
});
