// Helpers for the tests of src/alert-command (T192; src/alert-command/SPEC.md § Alert command). Test code only; nothing
// here is the implementation. The setup is that of the SPEC's § Synthetic examples: temporary directories for the config,
// the secrets, `data` and a real store, which is filled through its repositories. Every value is synthetic.
//
// `command` runs `runAlertCommand` with a mail server that the test plays without a network; `runWith` runs the internal
// `runAlerts` with a store and a `send` that a test can change. Whatever the test is about, both check after every run
// what holds for all of them (`checkRan`): the code, the forms of the lines, no marker in a line, no row changed but the
// list of sent keys, `now` read at most once, one message at most, and the store closed by `command`.
import { existsSync } from "node:fs";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/alert-command
import { type AlertCommandIo, runAlertCommand } from "../../src/alert-command/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/alerts
import type { AlertMail, MailFailure, MailResult, sendAlertMail } from "../../src/alerts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import {
  configPathFromEnv,
  formatConfigIssues,
  type InstanceConfig,
  loadConfig,
  type MailServerConfig,
} from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { Store } from "../../src/store/index.js";
import { SUBJECT } from "./alerts.js";
import {
  type AccountPlan,
  configOf,
  contents,
  type Data,
  type Edit,
  machine,
  storedFor,
} from "./check-command.js";
import { dataDirOf } from "./check-tax-card.js";
import { emptyDoc } from "./consent-command.js";
import { currentOf, MARK, putSecret, type Setup, withStore } from "./consent-give.js";
import { docA } from "./consent-sb1.js";
import { openFilesUnder } from "./files.js";
import { type JsonObject, repoPath } from "./json.js";
import { b64, C1_ANSWERS, BYE, CRLF, FakeConnection, RANDOM } from "./mail.js";
import { NOTHING_STORED, save, stateOf, type StoredAccount } from "./reconcile.js";
import { putAlertRow, sealAlerts } from "./sent-alerts.js";

export const PREFIX = "finance alert: ";

// ---- The lines (§ Output, § Messages) ----

export const OUT = {
  none: "alerts: none new",
  sent: "alerts: sent",
  notSent: "alerts: not sent",
} as const;
export const LINE = {
  arguments: "the command takes no arguments",
  noMailServer: "alerts.mail_server is not in the config",
  clock: "the clock of this machine is wrong",
  unexpected: "unexpected error",
  list: "the list of sent alerts cannot be read",
  data: "the data for the tax card cannot be loaded",
  consent: (bank: string, code: "storage" | "stored-invalid"): string =>
    `${bank}: the stored consent cannot be read: ${code}`,
  progress: (account: string): string => `${account}: the import progress cannot be read: storage`,
  notSent: (reason: MailFailure | "unexpected"): string => `the message was not sent: ${reason}`,
  notSaved: (code: "storage" | "revision-conflict"): string =>
    `the list of sent alerts was not saved: ${code}`,
} as const;

export const MAIL_FAILURES = Object.keys({
  "invalid-input": 0,
  network: 0,
  tls: 0,
  timeout: 0,
  protocol: 0,
  "server-refused": 0,
  "no-login-method": 0,
  "login-refused": 0,
  "sender-refused": 0,
  "recipient-refused": 0,
  "message-refused": 0,
} satisfies Record<MailFailure, 0>) as readonly MailFailure[];

/** Every form of a line on `err`, except the lines about the config, which are compared with `formatConfigIssues`. */
const ERR_FORMS: readonly RegExp[] = [
  new RegExp(
    `^(?:${[LINE.arguments, LINE.noMailServer, LINE.clock, LINE.unexpected, LINE.list, LINE.data].join("|").replaceAll(".", "\\.")})$`,
  ),
  /^secret "(?:store-path|store-key|mail-password)": [a-z -]+$/,
  /^secrets directory: [A-Za-z_ ]+$/,
  /^store: (?:wrong-key|open-failed|schema-too-new|corrupt)$/,
  /^bank-[a-z]: the stored consent cannot be read: (?:storage|stored-invalid)$/,
  /^acc-\d{3}: the import progress cannot be read: storage$/,
  new RegExp(`^the message was not sent: (?:${MAIL_FAILURES.join("|")}|unexpected)$`),
  /^the list of sent alerts was not saved: (?:storage|revision-conflict)$/,
];

// ---- Values of § Synthetic examples ----

export const NOW = "2026-03-03T11:00:00.000Z";
/** The end of both consents, and the end of a consent that ends soon. */
export const END = "2026-06-01T12:00:00.000Z";
export const SOON = "2026-03-10T12:00:00.000Z";
export const CONSENT_A = "a192a192a192a192a192a192a192a192";
export const CONSENT_B = "b192b192b192b192b192b192b192b192";
/** `E` and `S` of the examples. */
export const E = `consent-ending:14:${CONSENT_A}`;
export const S = "import-stopped:acc-001";
export const PASSWORD = "passmark-t192";
export const MAIL = {
  host: "hostmark-t192.example.com",
  port: 465,
  user: "usermark-t192",
  from: "frommark-t192@example.com",
} as const;
export const TO = "tomark-t192@example.com";
/** In the text of every exception and of every answer of the mail server that a test makes up. */
export const NOISE = "noisemark-t192";

/** What no line may hold: secrets, settings, names, ids of consents, keys, amounts, days and texts from outside. */
const MARKERS: readonly string[] = [
  ...[PASSWORD, "hostmark", "usermark", "frommark", "tomark", "465", "example.com", NOISE],
  ...["NICKMARK", "INSTMARK", CONSENT_A, CONSENT_B, "7777", "8888"],
  ...["consent-ending", "consent-ended", "balance-gap", "check-failed", "import-stopped"],
  ...[
    "tax-card-gap",
    "other:x",
    "2026",
    "2030",
    "10000000",
    "15000000",
    "100000",
    "150000",
    "88000",
    "12000",
  ],
  ...["SYNTHETIC", "pnpm finance"],
];

// ---- The machine ----

export const alertsOf =
  (changes: JsonObject): Edit =>
  (doc) => {
    Object.assign(doc.alerts as JsonObject, changes);
  };
export const withoutMailServer: Edit = (doc) => {
  delete (doc.alerts as JsonObject).mail_server;
};
/** `bank-a` and `bank-b` of the examples, or none of them; the accounts have to fit. */
export const noBanks: Edit = (doc) => {
  Object.assign(doc, { banks: [], accounts: [], loans: [] });
};

type Bank = "bank-a" | "bank-b";
/** The end of a consent, a bank without one, or a stored document that is not valid. */
export type ConsentPlan = { readonly end: string; readonly id?: string } | "none" | "invalid";

/** An account with nothing stored but the day up to which it is imported. */
export const importedTo = (day: string): StoredAccount => ({
  ...NOTHING_STORED,
  state: stateOf(day),
});
export const DEFAULT_DATA: Data = {
  "acc-001": importedTo("2026-03-03"),
  "acc-003": "B1",
  "acc-004": "B4",
};
/** The same without anything for `acc-001`: its import was never tried. */
export const WITHOUT_ACC_001: Data = { "acc-003": "B1", "acc-004": "B4" };

export type AlertMachine = {
  readonly accounts?: readonly AccountPlan[];
  readonly edits?: readonly Edit[];
  readonly data?: Data;
  readonly consents?: Partial<Readonly<Record<Bank, ConsentPlan>>>;
  /** The saved list of sent keys; without it none is saved. */
  readonly list?: readonly string[];
  /** False: no store file is made. */
  readonly store?: boolean;
};

const CONSENT_IDS: Readonly<Record<Bank, string>> = { "bank-a": CONSENT_A, "bank-b": CONSENT_B };

/** A document in the form of the bank's route. */
function consentDocument(bank: Bank, plan: Exclude<ConsentPlan, "none">): unknown {
  if (plan === "invalid") return { _synthetic: true, note: "SYNTHETIC, not a consent" };
  const current = { id: plan.id ?? CONSENT_IDS[bank], validUntil: plan.end };
  return bank === "bank-a"
    ? docA(current)
    : { ...emptyDoc(), current: { ...currentOf(), ...current } };
}

export async function putConsent(store: Store, bank: Bank, plan: ConsentPlan): Promise<void> {
  if (plan === "none") return;
  const loaded = await store.consents.get(bank);
  if (!loaded.ok) throw new Error("test helper: the consent cannot be loaded");
  const document = consentDocument(bank, plan);
  const saved = await store.consents.save(bank, loaded.value.revision, document);
  if (!saved.ok) throw new Error("test helper: the consent was not saved");
}

/** The setup of the examples with these changes. Its directories and its config hold markers. */
export async function alertMachine(o: AlertMachine = {}): Promise<Setup> {
  const setup = await machine({
    marked: true,
    ...(o.accounts === undefined ? {} : { accounts: o.accounts }),
    edits: [
      alertsOf({
        to: TO,
        consent_warn_days: [14, 3],
        balance_mismatch_tolerance_ore: 0,
        tax_card_gap_ore: 200_000,
        import_max_age_days: 3,
        mail_server: { ...MAIL, password_ref: "secret:mail-password" },
      }),
      ...(o.edits ?? []),
    ],
  });
  putSecret(setup, "mail-password", `${PASSWORD}\n`);
  if (o.store === false) return setup;
  await withStore(setup, async (store) => {
    for (const [id, value] of Object.entries(o.data ?? DEFAULT_DATA))
      await save(store.imports, id, storedFor(id, value));
    const consents = { "bank-a": { end: END }, "bank-b": { end: END }, ...o.consents };
    await putConsent(store, "bank-a", consents["bank-a"]);
    await putConsent(store, "bank-b", consents["bank-b"]);
    if (o.list !== undefined) expect((await store.sentAlerts.save(0, o.list)).ok).toBe(true);
  });
  return setup;
}
/** The setup in which `E` is due. */
export const E_DUE = { consents: { "bank-a": { end: SOON } } } as const;

// ---- The list of sent keys ----

export type List = { readonly revision: number; readonly keys: readonly string[] };
export const NO_LIST: List = { revision: 0, keys: [] };
export const listOf = (setup: Setup): Promise<List> =>
  withStore(setup, async ({ sentAlerts }) => {
    const list = await sentAlerts.get();
    if (!list.ok) throw new Error("test helper: the list cannot be read");
    return list.value;
  });

const storeKey = (): Uint8Array => new Uint8Array(32).fill(0x77);
/** Another command saves this list: one synchronous write, so that it can happen in `now` or `connect`. */
export function saveListAsOther(
  setup: Setup,
  revision: number,
  keys: readonly string[] = ["other:x"],
): void {
  putAlertRow(setup.storePath, {
    revision,
    blob: sealAlerts(storeKey(), revision, JSON.stringify(keys)),
  });
}
/** A row whose document does not open. */
export const damageList = (setup: Setup): void => {
  putAlertRow(setup.storePath, { revision: 1, blob: new Uint8Array(64) });
};

const LIST_ROW = /^sent_alerts: /;
export const rowsOf = (setup: Setup): readonly string[] => {
  const rows = contents(setup);
  return rows === null ? [] : typeof rows === "string" ? [rows] : rows;
};
const otherRows = (rows: readonly string[]): string[] => rows.filter((row) => !LIST_ROW.test(row));
const listRows = (rows: readonly string[]): string[] => rows.filter((row) => LIST_ROW.test(row));

// ---- The mail server ----

/** Plays a server that gives these answers, one to the connection and one to each command. */
class PlayedConnection extends FakeConnection {
  private readonly answers: string[];
  private text = "";
  private inMessage = false;

  constructor(answers: readonly string[]) {
    super();
    this.answers = [...answers];
    setImmediate(() => {
      this.emit("connect");
      this.authorized = true;
      this.emit("secureConnect");
      this.reply();
    });
  }

  override _write(chunk: Buffer, encoding: BufferEncoding, done: () => void): void {
    this.text += chunk.toString("latin1");
    super._write(chunk, encoding, done);
    if (!this.text.endsWith(this.inMessage ? `${CRLF}.${CRLF}` : CRLF)) return;
    this.text = "";
    this.reply();
  }

  private reply(): void {
    const answer = this.answers.shift();
    this.inMessage = answer?.startsWith("354") === true;
    setImmediate(() => {
      if (!this.destroyed) this.push(answer === undefined ? null : Buffer.from(answer, "latin1"));
    });
  }
}

/** The answers of a server that accepts everything, and of one that refuses the login. */
export const ACCEPTS: readonly string[] = [...C1_ANSWERS, BYE];
export const LOGIN_REFUSED: readonly string[] = [
  ...C1_ANSWERS.slice(0, 2),
  `535 ${NOISE}${CRLF}`,
  BYE,
];

/** A message that the server took or was given in full. */
export type Delivered = {
  readonly subject: string;
  readonly lines: readonly string[];
  readonly from: string;
  readonly to: string;
  readonly date: string;
  readonly login: boolean;
};
function deliveredBy({ writes }: FakeConnection): Delivered[] {
  const written = Buffer.concat(writes).toString("latin1");
  const match = /DATA\r\n(?<head>[^]*?)\r\n\r\n(?<body>[^]*?)\r\n\.\r\n/.exec(written)?.groups;
  if (match === undefined) return [];
  const header = (name: string): string =>
    new RegExp(`^${name}: (.*)$`, "m").exec(match.head?.replaceAll("\r", "") ?? "")?.[1] ?? "";
  return [
    {
      subject: header("Subject"),
      lines: (match.body ?? "").split(CRLF),
      from: header("From"),
      to: header("To"),
      date: header("Date"),
      login: written.includes(b64(`\0${MAIL.user}\0${PASSWORD}`)),
    },
  ];
}

// ---- One run ----

export type Ran = {
  readonly code: 0 | 1 | 2;
  readonly out: readonly string[];
  /** Without the prefix, which every line must have. */
  readonly err: readonly string[];
};
type Counts = { now: number; connect: number; randomBytes: number };
export type Run = {
  readonly ran: Ran;
  /** The lines of each message that was sent in full, accepted or not. */
  readonly mails: readonly Delivered[];
  readonly calls: Readonly<Counts>;
  /** The arguments of every call of `connect`. */
  readonly connectOptions: readonly unknown[];
};

export type Over = Partial<Omit<AlertCommandIo, "out" | "err" | "connect">> & {
  /** The answers of the mail server. */
  readonly answers?: readonly string[];
  /** Happens at the call of `connect`, before the connection is there; it may throw. */
  readonly onConnect?: () => void;
  /** Happens at every line, after it was noted; it may throw. */
  readonly onLine?: () => void;
  /** Reading this field of `io` throws. */
  readonly unreadable?: "args" | "env" | "dataDir";
  /** More texts that no line may hold. */
  readonly markers?: readonly string[];
};

type Noted = { out: string[]; err: string[] };

function configLines(env: Readonly<Record<string, string | undefined>>): string[] {
  const path = configPathFromEnv(env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  return loaded.ok ? [] : formatConfigIssues(loaded.error).split("\n");
}

/** What holds after every run, whatever the test is about (AC11, AC12 and § Invariants). */
function checkRan(
  code: number,
  noted: Noted,
  before: readonly string[],
  after: readonly string[],
  calls: Counts,
  settings: { readonly fromConfig: readonly string[]; readonly markers: readonly string[] },
): Ran {
  expect([0, 1, 2]).toContain(code);
  for (const line of noted.err) expect(line.startsWith(PREFIX), line).toBe(true);
  const err = noted.err.map((line) => line.slice(PREFIX.length));
  for (const line of err) {
    if (settings.fromConfig.includes(line)) continue;
    expect(
      ERR_FORMS.some((form) => form.test(line)),
      `a form of the SPEC: ${line}`,
    ).toBe(true);
    for (const marker of [...MARKERS, MARK.path, ...settings.markers])
      expect(line, "no marker").not.toContain(marker);
  }
  for (const line of noted.out) expect(Object.values(OUT)).toContain(line);
  if (code === 1) {
    expect(noted.out).toEqual([]);
    expect(calls.connect, "nothing is sent with code 1").toBe(0);
    expect(listRows(after), "nothing is saved with code 1").toEqual(listRows(before));
  }
  if (code === 0) {
    expect(err).toEqual([]);
    expect([[OUT.none], [OUT.sent]]).toContainEqual(noted.out);
  }
  if (code === 2) expect(err.length).toBeGreaterThan(0);
  expect(otherRows(after), "only the list of sent keys can change").toEqual(otherRows(before));
  expect(calls.now).toBeLessThanOrEqual(1);
  expect(calls.connect).toBeLessThanOrEqual(1);
  return { code: code as 0 | 1 | 2, out: noted.out, err };
}

type IoParts = {
  readonly io: Omit<AlertCommandIo, "args" | "env" | "repoDir">;
  readonly noted: Noted;
  readonly calls: Counts;
  readonly connections: FakeConnection[];
  readonly connectOptions: unknown[];
};
function ioOf(setup: Setup, over: Over): IoParts {
  const noted: Noted = { out: [], err: [] };
  const calls: Counts = { now: 0, connect: 0, randomBytes: 0 };
  const connections: FakeConnection[] = [];
  const connectOptions: unknown[] = [];
  const write = (to: string[]) => (line: string) => {
    to.push(line);
    over.onLine?.();
  };
  const io: IoParts["io"] = {
    dataDir: over.dataDir ?? dataDirOf(setup),
    out: write(noted.out),
    err: write(noted.err),
    now: () => {
      calls.now += 1;
      return over.now === undefined ? new Date(NOW) : over.now();
    },
    connect: (options) => {
      calls.connect += 1;
      connectOptions.push(options);
      over.onConnect?.();
      const connection = new PlayedConnection(over.answers ?? ACCEPTS);
      connections.push(connection);
      return connection;
    },
    randomBytes: (size) => {
      calls.randomBytes += 1;
      return over.randomBytes === undefined ? Uint8Array.from(RANDOM) : over.randomBytes(size);
    },
  };
  return { io, noted, calls, connections, connectOptions };
}

/** Runs `runAlertCommand`, with all checks of `checkRan`, and checks that it has closed the store. */
export async function command(setup: Setup, over: Over = {}): Promise<Run> {
  const { io, noted, calls, connections, connectOptions } = ioOf(setup, over);
  const env = over.env ?? setup.env;
  const fromConfig = configLines(env);
  const existed = existsSync(setup.storePath);
  const before = rowsOf(setup);
  const whole: AlertCommandIo = {
    ...io,
    args: over.args ?? [],
    env,
    repoDir: over.repoDir ?? setup.repoDir,
  };
  if (over.unreadable !== undefined)
    Object.defineProperty(whole, over.unreadable, {
      get: () => {
        throw new Error(NOISE);
      },
    });
  const code = await runAlertCommand(whole);
  expect(openFilesUnder(setup.dataDir), "the store is closed").toEqual([]);
  // Opening makes the file and the row by which the store knows its key; nothing else may be in a new store.
  const after = rowsOf(setup).filter((row) => existed || !row.startsWith("store_meta: "));
  const settings = { fromConfig, markers: over.markers ?? [] };
  const ran = checkRan(code, noted, before, after, calls, settings);
  return { ran, mails: connections.flatMap(deliveredBy), calls, connectOptions };
}

// ---- The internal function ----

type Send = typeof sendAlertMail;
type RunStore = Pick<Store, "consents" | "imports" | "sentAlerts">;
/** `AlertRun` of run.ts (§ Alert command, "Internal"). There is no stub of it: it is not part of the public API. */
type AlertRun = {
  readonly config: InstanceConfig;
  readonly server: MailServerConfig;
  readonly password: string;
  readonly store: RunStore;
  readonly send: Send;
  readonly io: Pick<AlertCommandIo, "dataDir" | "out" | "err" | "now" | "connect" | "randomBytes">;
};
type RunAlerts = (run: AlertRun) => Promise<0 | 1 | 2>;
async function runAlerts(run: AlertRun): Promise<0 | 1 | 2> {
  const file = new URL(`file://${repoPath("src/alert-command/run.ts")}`).href;
  const found = (await import(/* @vite-ignore */ file)) as { readonly runAlerts: RunAlerts };
  return found.runAlerts(run);
}

export type WithOver = Omit<Over, "args" | "env" | "repoDir" | "unreadable"> & {
  /** What `send` does after its call was noted; without it the message is `sent`. */
  readonly send?: (mail: AlertMail) => Promise<MailResult>;
  /** The store that the function gets, made from the real one. */
  readonly store?: (real: RunStore) => RunStore;
};
export type RunWith = Run & {
  readonly sent: readonly (readonly [AlertMail, Parameters<Send>[1]])[];
  /** The arguments of every call of `sentAlerts.save`. */
  readonly saved: readonly (readonly [number, readonly string[]])[];
  /** Every call of the store, of `now` and of `send`, in the order in which they came. */
  readonly order: readonly string[];
};

/** Runs `runAlerts` on the real store of the setup, with all checks of `checkRan`. `connect` is not used by this `send`. */
export async function runWith(setup: Setup, over: WithOver = {}): Promise<RunWith> {
  const parts = ioOf(setup, over);
  const { io, noted, calls, connections, connectOptions } = parts;
  const sent: [AlertMail, Parameters<Send>[1]][] = [];
  const saved: [number, readonly string[]][] = [];
  const order: string[] = [];
  const config = configOf(setup);
  const server = config.alerts.mail_server;
  if (server === undefined) throw new Error("test helper: the config has no mail server");
  const before = rowsOf(setup);
  const code = await withStore(setup, (real) => {
    const given = over.store?.(real) ?? real;
    /** Notes every call of this repository, with its first argument when that is an id. */
    const noting = <T extends object>(name: string, repository: T): T =>
      new Proxy(repository, {
        get(target, key) {
          const member: unknown = Reflect.get(target, key);
          if (typeof member !== "function") return member;
          return (...args: readonly unknown[]): unknown => {
            const id = typeof args[0] === "string" ? ` ${args[0]}` : "";
            order.push(`${name}.${String(key)}${id}`);
            if (name === "sentAlerts" && key === "save")
              saved.push(args as [number, readonly string[]]);
            return Reflect.apply(member, target, args);
          };
        },
      });
    return runAlerts({
      config,
      server,
      password: PASSWORD,
      store: {
        consents: noting("consents", given.consents),
        imports: noting("imports", given.imports),
        sentAlerts: noting("sentAlerts", given.sentAlerts),
      },
      // Not async, so that the `send` of a test can throw as well as reject.
      send: (mail, mailIo) => {
        sent.push([mail, mailIo]);
        order.push("send");
        const result = over.send?.(mail) ?? Promise.resolve<MailResult>({ kind: "sent" });
        return result.finally(() => order.push("send settled"));
      },
      io: {
        ...io,
        now: () => {
          order.push("now");
          return io.now();
        },
      },
    });
  });
  const ran = checkRan(code, noted, before, rowsOf(setup), calls, {
    fromConfig: [],
    markers: over.markers ?? [],
  });
  if (code === 1) {
    expect(sent).toEqual([]);
    expect(saved).toEqual([]);
  }
  expect(sent.length).toBeLessThanOrEqual(1);
  expect(saved.length).toBeLessThanOrEqual(1);
  for (const [{ message }] of sent) expect(message.subject).toBe(SUBJECT);
  return {
    ran,
    mails: connections.flatMap(deliveredBy),
    calls,
    connectOptions,
    sent,
    saved,
    order,
  };
}

/** A repository with these members in place of its own. */
export const replaced = <T extends object>(repository: T, members: Partial<T>): T =>
  new Proxy(repository, {
    get(target, key) {
      if (Object.hasOwn(members, key)) return Reflect.get(members, key);
      const member: unknown = Reflect.get(target, key);
      return typeof member === "function" ? (member.bind(target) as unknown) : member;
    },
  });
export const rejecting = (): Promise<never> => Promise.reject(new Error(NOISE));
