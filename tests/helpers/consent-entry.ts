// Helpers for the tests of the consent command's entry file (T078; src/consent-command/SPEC.md § Entry file,
// § Acceptance criteria › Entry file, § Synthetic examples, E1 to E7). Test code only; nothing here is the
// implementation. All values are synthetic.
//
// No test may reach the aggregator, and the repository's own facts name it. So a test starts the repository's own
// main.ts only for a command that sends no request. Every other test starts a copy of the program with a facts file of
// its own; the copies and the two servers on localhost are those of import-entry.ts.
import { expect } from "vitest";
import { emptyDoc, type StoredDoc, type StoredLink } from "./consent-command.js";
import {
  ACCOUNT_C,
  adapterIn,
  BANK,
  BANK_C,
  CREDENTIALS_C,
  credentialsText,
  currentOf,
  PREFIX,
  putSecret,
  type Setup,
  setUp,
  withBankC,
  withoutSb1Banks,
  withStore,
  writeConfig,
} from "./consent-give.js";
import {
  type Copy,
  type CopyOptions,
  copyProgram,
  type EntryCommand,
  mainFile,
  type Outcome,
  outText,
  silentServer,
  type StartOptions,
  startImport,
  type TcpServer,
} from "./import-entry.js";
import type { JsonObject } from "./json.js";
import { waitUntil } from "./push-entry.js";

/** The entry file, relative to the repository or to a copy of it. */
export const MAIN = "src/consent-command/main.ts";
/** `request_timeout_ms` of the examples E1 to E7. */
const REQUEST_TIMEOUT_MS = 2_000;
const DAY_MS = 24 * 3_600_000;

// ---- Lines ----

/** The whole of stderr with these lines of the command, given without the prefix. */
export const errText = (...lines: readonly string[]): string =>
  outText(...lines.map((line) => PREFIX + line));
/** The lines on stderr about a request, so far. */
export const callLines = (err: string): string[] =>
  err.split("\n").filter((line) => line.startsWith(`${PREFIX}call `));
/** Refused with exit code 1 and only this line, given without the prefix. */
export const refusedWith = (line: string): Outcome => ({
  code: 1,
  signal: null,
  out: "",
  err: errText(line),
});

/** How the SPEC shows a time in Europe/Oslo: cut to the minute. */
function shown(instant: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Europe/Oslo",
  }).formatToParts(new Date(instant));
  const part = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
}

export const E3: Outcome = {
  code: 0,
  signal: null,
  out: outText(`${BANK}: no consent`, `${BANK}: acc-003 not linked`, `${BANK}: acc-004 not linked`),
  err: "",
};
export const E5: Outcome = {
  code: 2,
  signal: null,
  out: outText(
    `${BANK}: no consent`,
    `${BANK}: acc-003 not linked`,
    `${BANK}: acc-004 not linked`,
    `${BANK}: sessions still to be ended: 1`,
  ),
  err: errText(
    "call revoke-session, status -, attempt 1",
    `${BANK}: ending a session failed: network`,
  ),
};
/** Also E7. `end` is the end of both stored consents. */
export const e6 = (end: string): Outcome => ({
  code: 2,
  signal: null,
  out: outText(
    `${BANK}: usable until ${shown(end)}`,
    `${BANK}: acc-003 linked`,
    `${BANK}: acc-004 linked`,
    `${BANK_C}: usable until ${shown(end)}`,
    `${BANK_C}: ${ACCOUNT_C} linked`,
  ),
  err: errText(
    "call session-status, status -, attempt 1",
    `${BANK}: check failed: network`,
    "stopped by a signal",
  ),
});

// ---- Setup ----

/** Writes the config of the examples E1 to E7, without an SB1 bank (T156), after `edit` has changed it. */
function configure(setup: Setup, edit: (doc: JsonObject) => void, timeoutMs: number): void {
  writeConfig(setup, (doc) => {
    withoutSb1Banks(doc);
    Object.assign(adapterIn(doc), { max_retries: 0, request_timeout_ms: timeoutMs });
    edit(doc);
  });
}

/** The config, the secrets and the variables of the examples, without a store. */
export function setUpEntry(): Setup {
  const setup = setUp();
  configure(setup, () => undefined, REQUEST_TIMEOUT_MS);
  return setup;
}

/** Saves a consent for the bank until `end`. */
async function saveUntil(
  setup: Setup,
  bankId: string,
  end: string,
  links?: readonly StoredLink[],
): Promise<void> {
  const doc: StoredDoc = { ...emptyDoc(), current: { ...currentOf(links), validUntil: end } };
  await withStore(setup, async ({ consents }) => {
    const saved = await consents.save(bankId, 0, doc);
    if (!saved.ok) throw new Error("test helper: the consent was not saved");
  });
}
const inThirtyDays = (): string => new Date(Date.now() + 30 * DAY_MS).toISOString();

/** As `setUpEntry`, with a consent of `bank-b` for the next 30 days. */
export async function setUpConsent(): Promise<Setup> {
  const setup = setUpEntry();
  await saveUntil(setup, BANK, inThirtyDays());
  return setup;
}

/** The setup of E6: `bank-c` after `bank-b`, both with a consent until `end`. */
export async function setUpTwoBanks(
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<{ readonly setup: Setup; readonly end: string }> {
  const setup = setUpEntry();
  configure(setup, withBankC("after"), timeoutMs);
  putSecret(setup, CREDENTIALS_C, credentialsText("synthetic-app-2"));
  const end = inThirtyDays();
  await saveUntil(setup, BANK, end);
  await saveUntil(setup, BANK_C, end, [{ accountId: ACCOUNT_C, uid: "u9", matchKey: null }]);
  return { setup, end };
}

// ---- The program files ----

/** Absolute path of the entry file in the repository; "not implemented" while there is no such file. */
export const consentMain = (): string => mainFile(MAIN);

/** The program files in a new directory, with the server of the test as the aggregator. */
export const copyConsent = (server: TcpServer, o: Omit<CopyOptions, "module"> = {}): Copy =>
  copyProgram(server, { ...o, module: "consent-command" });

/**
 * The text of an index file with a stand-in for `runConsentCommand`. `body` is its JavaScript: it can use `io`,
 * `pause(ms)`, and `say(value)`, which writes the value as one line of JSON on `io.out`. `atLoad` runs while the
 * file is loaded.
 */
export const standIn = (body: string, atLoad = ""): string => `
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
${atLoad}
export async function runConsentCommand(io) {
  const say = (value) => { io.out(JSON.stringify(value)); };
  ${body}
}
`;

// ---- The command ----

/** Starts the entry file with the setup; standard input is a pipe that stays open unless `stdin` says otherwise. */
export const startConsent = (setup: Pick<Setup, "env">, o: StartOptions = {}): EntryCommand =>
  startImport(setup, { stdin: "pipe", ...o, main: o.main ?? consentMain() });

/** Starts the entry file and waits for its end. */
export const runConsent = (setup: Pick<Setup, "env">, o: StartOptions = {}): Promise<Outcome> =>
  startConsent(setup, o).outcome;

/** Starts `status --check` in a copy with the silent server, and waits until the first request has reached it. */
export async function startWaiting(
  o: { readonly nodeOptions?: readonly string[]; readonly timeoutMs?: number } = {},
): Promise<{ readonly command: EntryCommand; readonly expected: Outcome }> {
  const server = await silentServer();
  const { main } = copyConsent(server);
  const { setup, end } = await setUpTwoBanks(o.timeoutMs);
  const args = ["status", "--check"];
  const command = startConsent(setup, { main, args, nodeOptions: o.nodeOptions });
  await waitUntil("the first request reached the silent server", () => {
    if (command.hasEnded()) throw new Error(`the command ended too early:\n${command.err()}`);
    return server.asked() > 0;
  });
  expect(command.err(), "the first request has not ended yet").toBe("");
  return { command, expected: e6(end) };
}
