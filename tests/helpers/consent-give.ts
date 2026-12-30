// Helpers for the tests of the commands in src/consent-command (T074, T075, T077; src/consent-command/SPEC.md
// § Give and renew, § Status, § Revoke, § Acceptance criteria, § Synthetic examples › The command). Test code only; nothing here is the
// implementation. A "world" is one user's machine and the aggregator: temporary directories for the config,
// the secrets, the facts and the store, an RSA key made by the test, a clock, a stop signal, and a fake
// aggregator that keeps the set of its open sessions. The real adapter runs on top of it. Every value is
// synthetic.
//
// `give` runs one command, and `run` one of the four that ask nothing. Both check after every run, whatever the test is about: no session was open at the aggregator that the
// store did not cover, every line has a form of the SPEC and holds no secret, every prepared answer was asked
// for, and the store file was closed. `takeTurns` lets two runs in one world overlap.
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import type { HttpClient, HttpRequest } from "../../src/adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/consent-command
import { type ConsentCommandIo, runConsentCommand } from "../../src/consent-command/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import { openStore, type Store } from "../../src/store/index.js";
import {
  emptyDoc,
  FACTS_FILE,
  type StoredCurrent,
  type StoredDoc,
  type StoredLink,
} from "./consent-command.js";
import type { AccessDoc } from "./consent-sb1.js";
import { consentRow, consentRows, openConsent, putConsentRow, sealConsent } from "./consents.js";
import { docOf, fact } from "./facts.js";
import { openFilesUnder, tempDir, writeWithMode } from "./files.js";
import { clone, type Json, type JsonObject, readJson } from "./json.js";
import { withRaw } from "./scenarios.js";

// ---- Values of the setup (§ Synthetic examples › The command) ----

export const PREFIX = "finance consent: ";
export const BANK = "bank-b";
/** The second bank on this route, in a config changed by `withBankC` (T077). */
export const BANK_C = "bank-c";
export const ACCOUNT_C = "acc-005";
/** The secret of `credentials_ref` of each bank. `setUp` writes only the one of `bank-b`. */
export const CREDENTIALS = "enable-banking-app";
export const CREDENTIALS_C = "other-app";
export const REDIRECT = "https://app.example/consent/callback";
export const ADDRESS = "https://bank.example/approve?attempt=1";
export const NOW = "2026-03-01T10:00:00.000Z";
/** `NOW` and 90 days, and how the SPEC shows it in Europe/Oslo. */
export const END = "2026-05-30T10:00:00.000Z";
export const END_SHOWN = "2026-05-30 12:00";
export const CODE = "synthetic-code-1";
export const APP_ID = "synthetic-app-1";
export const MAX_DAYS_ID = "psd2.consent.max_days";
/** The synthetic maximum of the facts file: above the 90 days of the profile. */
export const MAX_DAYS = 100;

export const PASTE_PROMPT = "paste the address of the page you were sent to (it is not shown): ";
export const QUESTION_END = "a number links, s skips: ";
export const OVERVIEW_END = "y saves, n starts again: ";
/** The last line of a question with a suggestion, and of an overview with a link that changes (T075). */
export const suggestedEnd = (accountId: string): string =>
  `a number links, s skips, empty links ${accountId}: `;
export const CHANGED_END = "yes saves, n starts again: ";
export const CAN_END = `${BANK}: approving can end the consent in use at once; finish the renewal to keep imports going`;
export const NOT_ACTIVE = `${BANK}: the new consent is not active; give it again`;
export const OPEN_THIS = "open this address in a browser and approve at the bank:";
export const UNEXPECTED = "unexpected error";
export const NOT_CHANGED = `${BANK}: the consent that imports use was not changed`;
export const STOPPED_BEFORE = `${BANK}: stopped before the exchange`;
export const mayBeOpenLine = (shown: string): string =>
  `${BANK}: a session that the app cannot end may be open until ${shown}`;

/** Distinctive texts of a marked world (CC2, CC14). No output line may hold one. */
export const MARK = {
  path: "pathmark-cc14x",
  credentials: "credmark-cc14x",
  session: "sessmark-cc14x",
  code: "codemark-cc14x",
  uid: "uidmark-cc14x",
  matchKey: "matchmark-cc14x",
  name: "NAMEMARK-CC14X",
  numberEnd: "ZQ9X",
  address: "addrmark-cc14x",
  argument: "argmark-cc14x",
  fact: "factmark-cc14x",
} as const;

// ---- The user's machine ----

const RSA = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const PUBLIC_KEY = RSA.publicKey;
const PEM = RSA.privateKey.export({ type: "pkcs8", format: "pem" });

/** The credentials secret: the application id on the first line, then the private key. */
export const credentialsText = (appId: string = APP_ID): string => `${appId}\n${PEM}`;

const STORE_KEY_HEX = "7".repeat(64);
const storeKey = (): Uint8Array => new Uint8Array(32).fill(0x77);

export type Setup = {
  readonly configPath: string;
  readonly factsPath: string;
  readonly secretsDir: string;
  readonly dataDir: string;
  readonly storePath: string;
  readonly repoDir: string;
  readonly env: Record<string, string | undefined>;
};

/** Config, facts and secrets of the examples in new temporary directories. No store file yet. */
export function setUp(marked = false): Setup {
  const base = tempDir(marked ? `${MARK.path}-` : "t074-");
  const directory = (name: string): string => {
    const path = join(base, marked ? `${name}-${MARK.path}` : name);
    mkdirSync(path, { mode: 0o700 });
    return path;
  };
  const dataDir = directory("data");
  const setup: Setup = {
    configPath: join(directory("config"), "config.json"),
    factsPath: join(directory("facts"), "facts.json"),
    secretsDir: directory("secrets"),
    dataDir,
    storePath: join(dataDir, "app.db"),
    repoDir: directory("repo"),
    env: {},
  };
  setup.env.FINANCE_CONFIG = setup.configPath;
  setup.env.FINANCE_SECRETS_DIR = setup.secretsDir;
  writeConfig(setup);
  writeFacts(setup);
  putSecret(setup, "store-path", `${setup.storePath}\n`);
  putSecret(setup, "store-key", `${STORE_KEY_HEX}\n`);
  putSecret(setup, CREDENTIALS, credentialsText(marked ? `app-${MARK.credentials}` : APP_ID));
  return setup;
}

/** Writes the config of the examples, after `edit` has changed it. */
export function writeConfig(setup: Setup, edit: (doc: JsonObject) => void = () => undefined): void {
  const doc = clone(readJson("fixtures/config/valid.json") as JsonObject);
  const account = (id: string, bank: string): JsonObject => ({
    id,
    bank,
    nickname: `nick-${id}`,
    kind: "checking",
    on_budget: true,
  });
  doc.accounts = [
    account("acc-001", "bank-a"),
    account("acc-002", "bank-a"),
    account("acc-003", BANK),
    account("acc-004", BANK),
  ];
  bankIn(doc).credentials_ref = `secret:${CREDENTIALS}`;
  edit(doc);
  writeWithMode(setup.configPath, `${JSON.stringify(doc, null, 2)}\n`);
}

/** `bank-b` of a config document, for editing. */
export function bankIn(doc: JsonObject): JsonObject {
  const bank = (doc.banks as JsonObject[]).find((b) => b.id === BANK);
  if (bank === undefined) throw new Error("test helper: no bank-b");
  return bank;
}
export const profileIn = (doc: JsonObject): JsonObject =>
  (doc.profiles as JsonObject)["profile-b"] as JsonObject;
export const adapterIn = (doc: JsonObject): JsonObject =>
  (doc.adapters as JsonObject).enable_banking as JsonObject;

/** Adds `bank-c` on this route, with one account, directly before or after `bank-b`. */
export const withBankC =
  (place: "before" | "after") =>
  (doc: JsonObject): void => {
    const banks = doc.banks as JsonObject[];
    const at = banks.indexOf(bankIn(doc)) + (place === "after" ? 1 : 0);
    const ref = `secret:${CREDENTIALS_C}`;
    banks.splice(at, 0, { ...clone(bankIn(doc)), id: BANK_C, credentials_ref: ref });
    const accounts = doc.accounts as JsonObject[];
    accounts.push({
      ...accounts.at(-1),
      id: ACCOUNT_C,
      nickname: `nick-${ACCOUNT_C}`,
      bank: BANK_C,
    });
  };

/** Takes `bank-b` and its accounts out of the config. */
export function withoutBankB(doc: JsonObject): void {
  doc.banks = (doc.banks as JsonObject[]).filter((b) => b.id !== BANK);
  doc.accounts = (doc.accounts as JsonObject[]).filter((a) => a.bank !== BANK);
}

/**
 * Takes the SB1 banks, their accounts and the loans that name these out of the config (T156). `writeConfig` keeps
 * them, because the tests of other commands need them.
 */
export function withoutSb1Banks(doc: JsonObject): void {
  const banks = doc.banks as JsonObject[];
  const accounts = doc.accounts as JsonObject[];
  const gone = banks.filter((b) => b.adapter === "sb1").map((b) => b.id);
  const left = accounts.filter((a) => !gone.includes(a.bank));
  const ids = left.map((a) => a.id);
  doc.banks = banks.filter((b) => b.adapter !== "sb1");
  doc.accounts = left;
  doc.loans = (doc.loans as JsonObject[]).filter((loan) =>
    ids.includes((loan.detection as JsonObject).from_account),
  );
}

/** Puts the SB1 bank `bank-a` in the config, before the others, with these accounts (T156). */
export const withBankA =
  (...accountIds: readonly string[]) =>
  (doc: JsonObject): void => {
    (doc.banks as JsonObject[]).unshift({
      id: "bank-a",
      adapter: "sb1",
      institution: "Example Bank A",
      profile: null,
      credentials_ref: "secret:bank-a",
    });
    const accounts = accountIds.map((id) => ({
      id,
      bank: "bank-a",
      nickname: `nick-${id}`,
      kind: "checking",
      on_budget: true,
    }));
    (doc.accounts as JsonObject[]).unshift(...accounts);
  };

/** Leaves no bank on this route, and no settings of its adapter. */
export function withoutRoute(doc: JsonObject): void {
  withoutBankB(doc);
  delete (doc.adapters as JsonObject).enable_banking;
}

/** The facts of the setup, after `edit` has changed the list. */
export function writeFacts(
  setup: Setup,
  edit: (facts: JsonObject[]) => JsonObject[] = (facts) => facts,
): void {
  const six = clone(readJson(FACTS_FILE) as JsonObject).facts as JsonObject[];
  const all = [...six, fact(MAX_DAYS_ID, { value: String(MAX_DAYS), unit: "days" })];
  writeWithMode(setup.factsPath, JSON.stringify(docOf(edit(all)), null, 2));
}

export const putSecret = (setup: Setup, name: string, content: string): string =>
  writeWithMode(join(setup.secretsDir, name), content);

// ---- The store, as the test reads and changes it ----

/** Opens the store, which creates and migrates its file, and runs `f`; closes it after. */
export async function withStore<T>(setup: Setup, f: (store: Store) => Promise<T>): Promise<T> {
  const opened = await openStore({
    path: setup.storePath,
    key: storeKey(),
    busyTimeoutMs: 1_000,
    maxScenarioBytes: 65_536,
  });
  if (!opened.ok) throw new Error(`the test could not open the store: ${opened.error.kind}`);
  try {
    return await f(opened.value);
  } finally {
    opened.value.close();
  }
}

/** The stored revision and document; revision 0 with the empty document when there is no row. */
export function stored(
  setup: Setup,
  bankId: string = BANK,
): { readonly revision: number; readonly doc: StoredDoc } {
  const row = existsSync(setup.storePath)
    ? consentRows(setup.storePath).find((r) => r.bankId === bankId)
    : undefined;
  if (row === undefined) return { revision: 0, doc: emptyDoc() };
  const text = openConsent(storeKey(), bankId, row.revision, row.blob);
  if (text === null) throw new Error("test helper: the stored blob does not open");
  return { revision: row.revision, doc: JSON.parse(text) as StoredDoc };
}

/** The document, or an empty one when the blob does not open (a test of a damaged store). */
function storedOrNone(setup: Setup, bankId: string = BANK): StoredDoc {
  try {
    return stored(setup, bankId).doc;
  } catch {
    return emptyDoc();
  }
}

/** The documents of every bank that has a row, of either route. */
export const allDocs = (setup: Setup): StoredDoc[] =>
  existsSync(setup.storePath)
    ? consentRows(setup.storePath).map(({ bankId }) => storedOrNone(setup, bankId))
    : [];
const isSb1Doc = (doc: object | null): boolean => doc !== null && Object.hasOwn(doc, "route");
/** Those of the aggregator's route: only they are about sessions. */
const allStored = (setup: Setup): StoredDoc[] => allDocs(setup).filter((doc) => !isSb1Doc(doc));

/**
 * Another process saves a document for the bank: one synchronous write with the next revision, so it can
 * happen inside `now()`, between the load and the save of a change.
 */
export function saveAsOther(
  setup: Setup,
  edit: (doc: StoredDoc) => unknown,
  bankId: string = BANK,
): void {
  const { revision, doc } = stored(setup, bankId);
  const next = revision + 1;
  const blob = sealConsent(storeKey(), bankId, next, JSON.stringify(edit(doc)));
  putConsentRow(setup.storePath, { bankId, revision: next, blob });
}

/** Changes the row so that its blob does not open: every load gives `storage`. */
export function damage(setup: Setup, bankId: string = BANK): void {
  const row = consentRow(setup.storePath, bankId);
  putConsentRow(setup.storePath, { ...row, revision: row.revision + 1 });
}

/** Adds a row whose bank id is not a text, so `bankIds()` gives `storage`; loads and saves still work. */
export function breakBankIds(setup: Setup): void {
  withRaw(setup.storePath, (db) => {
    db.exec("INSERT INTO bank_consents (bank_id, revision, document) VALUES (x'00', 1, x'00')");
  });
}

/** Every save of a consent document fails with `storage` from here on; loads still work. */
export function failSaves(setup: Setup): void {
  withRaw(setup.storePath, (db) => {
    db.exec(
      "CREATE TRIGGER IF NOT EXISTS test_fails BEFORE INSERT ON bank_consents " +
        "BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END",
    );
  });
}
export function allowSaves(setup: Setup): void {
  withRaw(setup.storePath, (db) => {
    db.exec("DROP TRIGGER IF EXISTS test_fails");
  });
}

// ---- The fake aggregator ----

export type Reply = Awaited<ReturnType<HttpClient>>;
export const reply = (status: number, body: Json = {}): Reply => ({
  ok: true,
  response: {
    status,
    headers: {},
    body: typeof body === "string" ? body : JSON.stringify(body),
  },
});
export const TIMEOUT: Reply = { ok: false, failure: "timeout" };
export const NETWORK: Reply = { ok: false, failure: "network" };

/** One account of an answer. Null leaves the field out. */
export function account(
  uid: string | null,
  name: string | null,
  numberEnd: string | null,
  matchKey: string | null,
  currency = "NOK",
): JsonObject {
  return {
    currency,
    ...(uid === null ? {} : { uid }),
    ...(name === null ? {} : { details: name }),
    ...(numberEnd === null ? {} : { account_id: { iban: `SYNTHETIC${numberEnd}` } }),
    ...(matchKey === null ? {} : { identification_hash: matchKey }),
  };
}

/** The accounts of session 1 of the examples. */
export const U1 = account("u1", "CARD", "1111", "m1");
export const U2 = account("u2", "SAVINGS", "2222", "m2");

/** What the next exchange opens; the session ends when it was asked to, unless `end` is given. */
export type SessionPlan = {
  readonly id: string;
  readonly accounts: readonly JsonObject[];
  readonly end?: string;
};
export const SESSION_1: SessionPlan = { id: "S-1", accounts: [U1, U2] };
/** The same two accounts in session 2, in the other order, and in session 3. */
export const U3 = account("u3", "SAVINGS", "2222", "m2");
export const U4 = account("u4", "CARD", "1111", "m1");
export const SESSION_2: SessionPlan = { id: "S-2", accounts: [U3, U4] };
export const U6 = account("u6", "CARD", "1111", "m1");
export const U7 = account("u7", "SAVINGS", "2222", "m2");
export const SESSION_3: SessionPlan = { id: "S-3", accounts: [U6, U7] };

/** "check" is `GET /sessions/{id}`. */
export type Route = "auth" | "exchange" | "end" | "check" | "other";
/** Answers instead of the default when it returns a reply; may also throw, or change the world first. */
export type Handler = (sessionId: string) => Reply | Promise<Reply> | undefined;

/** A request as the tests name it: `POST /auth`, `POST /sessions`, `DELETE S-1` or `GET S-1`. */
function callOf(req: HttpRequest): string {
  const { pathname } = new URL(req.url);
  const id = /^\/sessions\/([^/]+)$/.exec(pathname)?.[1];
  return `${req.method} ${id === undefined ? pathname : decodeURIComponent(id)}`;
}

/** The answer of `GET /sessions/{id}`. */
export const statusReply = (status: string, end: string): Reply =>
  reply(200, { status, access: { valid_until: end } });

export class Aggregator {
  /** Every session that is open here, with its end. */
  readonly open = new Map<string, string>();
  /** Every request, in the form of `callOf`. */
  readonly calls: string[] = [];
  readonly requests: HttpRequest[] = [];
  /** The sessions that the next exchanges open, and every session that was ever planned. */
  private readonly plans: SessionPlan[] = [];
  readonly planned: SessionPlan[] = [];
  /** Every state that came in with `POST /auth`, and the end that was asked for. */
  readonly attempts: { readonly state: string; readonly end: string }[] = [];
  address = ADDRESS;
  on: Partial<Record<Route, Handler>> = {};

  constructor(plans: readonly SessionPlan[]) {
    this.plan(...plans);
  }

  plan(...plans: readonly SessionPlan[]): void {
    this.plans.push(...plans);
    this.planned.push(...plans);
  }

  /** Plans this session, and forgets those that no exchange has opened. */
  planInstead(plan: SessionPlan): void {
    this.plans.length = 0;
    this.plan(plan);
  }

  /** Opens the next planned session and gives the answer that tells about it. */
  openNext(): Reply {
    const plan = this.plans.shift();
    if (plan === undefined) throw new Error("test helper: no session is planned");
    const end = plan.end ?? this.attempts.at(-1)?.end ?? "";
    this.open.set(plan.id, new Date(end).toISOString());
    return reply(200, {
      session_id: plan.id,
      access: { valid_until: end },
      accounts: [...plan.accounts],
    });
  }

  async answer(req: HttpRequest): Promise<Reply> {
    this.requests.push(req);
    const call = callOf(req);
    this.calls.push(call);
    if (call === "POST /auth") {
      const body = JSON.parse(req.body ?? "") as {
        state: string;
        access: { valid_until: string };
      };
      this.attempts.push({ state: body.state, end: body.access.valid_until });
      return (await this.on.auth?.("")) ?? reply(200, { url: this.address });
    }
    if (call === "POST /sessions") return (await this.on.exchange?.("")) ?? this.openNext();
    const id = call.slice(call.indexOf(" ") + 1);
    if (req.method === "GET" && !id.startsWith("/")) {
      const end = this.open.get(id);
      return (
        (await this.on.check?.(id)) ??
        (end === undefined ? reply(400, { error: "GONE_A" }) : statusReply("AUTHORIZED", end))
      );
    }
    if (req.method !== "DELETE") return (await this.on.other?.(id)) ?? reply(418);
    const special = await this.on.end?.(id);
    if (special !== undefined) return special;
    return this.open.delete(id) ? reply(200) : reply(400, { error: "GONE_A" });
  }
}

// ---- A world and one run in it ----

export type World = {
  readonly setup: Setup;
  readonly agg: Aggregator;
  /** The clock; a test moves it by setting `at`. */
  readonly clock: { at: string };
  /** The stop signal. */
  readonly signal: { stopped: boolean };
  /** Every array that `randomBytes` gave. */
  readonly random: Uint8Array[];
  /** Every code that was pasted. */
  readonly codes: string[];
  /** Called at the start of every `now()`. */
  beforeNow: (() => void) | null;
  /** Runs of `give` that have not ended, and the open files of the store before the first of them. */
  readonly running: { count: number; openBefore: number };
  /** Open sessions that a `revoke --forget` removed from the store: the app does not know them (T077). */
  readonly forgotten: Set<string>;
};

export type WorldOptions = {
  readonly sessions?: readonly SessionPlan[];
  readonly marked?: boolean;
  /** Changes the config, which has no SB1 bank before it (T156). */
  readonly config?: (doc: JsonObject) => void;
  /** What is stored before the run; nothing by default. False: there is no store file yet. */
  readonly doc?: unknown;
  /** Documents of other banks, by bank id. */
  readonly others?: Readonly<Record<string, unknown>>;
  /** Sessions that are open at the aggregator from an earlier time, with their ends. */
  readonly open?: Readonly<Record<string, string>>;
};

export async function world(o: WorldOptions = {}): Promise<World> {
  const setup = setUp(o.marked);
  writeConfig(setup, (doc) => {
    withoutSb1Banks(doc);
    o.config?.(doc);
  });
  if (o.doc !== false)
    await withStore(setup, async (store) => {
      const docs = { ...(o.doc === undefined ? {} : { [BANK]: o.doc }), ...o.others };
      for (const [bankId, doc] of Object.entries(docs)) {
        const saved = await store.consents.save(bankId, 0, doc);
        if (!saved.ok) throw new Error("test helper: the document was not saved");
      }
    });
  const agg = new Aggregator(o.sessions ?? [SESSION_1]);
  for (const [id, end] of Object.entries(o.open ?? {})) agg.open.set(id, end);
  return {
    setup,
    agg,
    clock: { at: NOW },
    signal: { stopped: false },
    random: [],
    codes: [CODE],
    beforeNow: null,
    running: { count: 0, openBefore: 0 },
    forgotten: new Set(),
  };
}

// ---- A renewal (T075) ----

/** The day of a renewal in the examples, and the end that is asked for then. */
export const RENEWAL_DAY = "2026-05-20T10:00:00.000Z";
export const END_2 = "2026-08-18T10:00:00.000Z";
export const END_2_SHOWN = "2026-08-18 12:00";

/** The consent that G1 leaves, with another id than any run gives. */
export const currentOf = (links?: readonly StoredLink[]): StoredCurrent => ({
  id: "0123456789abcdef0123456789abcdef",
  sessionId: "S-1",
  validUntil: END,
  links: [
    ...(links ?? [
      { accountId: "acc-003", uid: "u1", matchKey: "m1" },
      { accountId: "acc-004", uid: "u2", matchKey: "m2" },
    ]),
  ],
});

/** A world on the day of the renewal: `S-1` is in use and open, and the next exchange opens `S-2`. */
export async function renewalWorld(
  o: Omit<WorldOptions, "doc"> & {
    readonly links?: readonly StoredLink[];
    readonly doc?: Partial<StoredDoc>;
  } = {},
): Promise<World> {
  const doc: StoredDoc = { ...emptyDoc(), current: currentOf(o.links), ...o.doc };
  const w = await world({
    ...o,
    sessions: o.sessions ?? [SESSION_2],
    doc,
    open: o.open ?? { "S-1": END },
  });
  w.clock.at = RENEWAL_DAY;
  return w;
}

export type Asked = {
  readonly prompt: string;
  readonly hidden: boolean;
  /** The state that this run sent with `POST /auth`, or that is in the address it printed for an SB1 bank (T178). */
  readonly state: string;
};
/** One prepared answer: the text, null, or a function that may change the world first or throw. */
export type Answer = string | null | ((asked: Asked) => string | null | Promise<string | null>);

/** The address of the page the user was sent to, with the right state and a code. */
export const good: Answer = ({ state }) => `${REDIRECT}?state=${state}&code=${CODE}`;
/** The same after a refusal at the bank. */
export const refused: Answer = ({ state }) => `${REDIRECT}?state=${state}&error=x`;

/** Runs `act` when the question comes, then gives `answer`. */
export const doing =
  (act: () => void, answer: Answer): Answer =>
  (asked) => {
    act();
    return typeof answer === "function" ? answer(asked) : answer;
  };

export type Moment = {
  /** Questions and requests of this run, counted together from 0. */
  readonly n: number;
  readonly kind: "ask" | "request";
  readonly when: "before" | "after";
};

export type GiveOptions = Partial<Omit<ConsentCommandIo, "ask" | "http" | "now">> & {
  /** Instead of prepared answers: called for every question. */
  readonly answer?: (asked: Asked) => string | null | Promise<string | null>;
  /** Called around every question and request. "crash": the process ends here. */
  readonly moment?: (m: Moment) => "crash" | undefined;
  /** False for a run whose lines are config issues or secret errors, which have other forms. */
  readonly forms?: boolean;
};

export type Ran = {
  /** Null when the process ended in the middle. */
  readonly code: 0 | 1 | 2 | null;
  readonly out: readonly string[];
  /** Every line on stderr, without the prefix. */
  readonly err: readonly string[];
  /** `err` without the lines of the adapter's log. */
  readonly said: readonly string[];
  readonly asked: readonly Asked[];
  readonly prompts: readonly string[];
  /** The requests of this run. */
  readonly calls: readonly string[];
  /** Lines, questions and requests in the order they came: `out …`, `err …`, `ask …`, `call …`. */
  readonly timeline: readonly string[];
  readonly doc: StoredDoc;
};

/**
 * The sessions open at the aggregator that the store does not cover (§ Invariants, "No unknown session"), without
 * those that a `revoke --forget` removed.
 */
export function unknownSessions(w: World): string[] {
  const now = Date.parse(w.clock.at);
  const open = [...w.agg.open].filter(([, end]) => Date.parse(end) > now);
  if (open.length === 0) return [];
  const docs = allStored(w.setup);
  const known = docs.flatMap((d) => [d.current?.sessionId, ...d.toEnd.map((s) => s.sessionId)]);
  const latest = Math.max(...docs.flatMap((d) => d.mayBeOpen.map((t) => Date.parse(t))));
  return open.flatMap(([id, end]) =>
    known.includes(id) || Date.parse(end) <= latest || w.forgotten.has(id) ? [] : [id],
  );
}

const isEmpty = (doc: StoredDoc): boolean =>
  !isSb1Doc(doc) && doc.current === null && doc.toEnd.length === 0 && doc.mayBeOpen.length === 0;

/** `status`, `status --check`, `revoke` or `revoke --forget`: without a terminal, and without a question. */
export const run = (w: World, args: readonly string[], o: GiveOptions = {}): Promise<Ran> =>
  give(w, [], { args, interactive: false, ...o });

/** `give bank-b` in the world, or the command of `args`, with the prepared answers. */
export async function give(
  w: World,
  answers: readonly Answer[],
  o: GiveOptions = {},
): Promise<Ran> {
  const { setup, agg } = w;
  const out: string[] = [];
  const err: string[] = [];
  const asked: Asked[] = [];
  const timeline: string[] = [];
  const problems: string[] = [];
  const calls: string[] = [];
  let state = "";
  const args = o.args ?? ["give", BANK];
  const forgets = args[0] === "revoke" && args[1] === "--forget" ? (args[2] ?? "") : null;
  const storedBefore = allDocs(setup).flatMap(secretsOfDoc);
  const openBefore = [...agg.open.keys()];
  // The files are counted when no other run is going, so runs that overlap do not see each other's.
  if (w.running.count === 0) w.running.openBefore = openFilesUnder(setup.dataDir).length;
  w.running.count += 1;

  let moments = 0;
  let crash: () => void = () => undefined;
  const crashed = new Promise<null>((resolve) => {
    crash = () => {
      resolve(null);
    };
  });
  const moment = async (n: number, kind: Moment["kind"], when: Moment["when"]): Promise<void> => {
    const unknown = unknownSessions(w);
    if (unknown.length > 0)
      problems.push(`${when} ${kind} ${String(n)}: not in the store: ${unknown.join()}`);
    if (o.moment?.({ n, kind, when }) !== "crash") return;
    crash();
    await new Promise(() => undefined);
  };

  const io: ConsentCommandIo = {
    args,
    env: o.env ?? setup.env,
    repoDir: o.repoDir ?? setup.repoDir,
    factsPath: o.factsPath ?? setup.factsPath,
    interactive: o.interactive ?? true,
    out: (line) => {
      out.push(line);
      if (args[1] === "bank-a" && isAddress(out, out.length - 1))
        state = new URL(line).searchParams.get("state") ?? "";
      timeline.push(`out ${line}`);
      o.out?.(line);
    },
    err: (line) => {
      err.push(line);
      timeline.push(`err ${line.slice(PREFIX.length)}`);
      o.err?.(line);
    },
    ask: async (prompt, { hidden }) => {
      const n = moments++;
      const question: Asked = { prompt, hidden, state };
      const prepared = answers[asked.length];
      asked.push(question);
      timeline.push(`ask ${prompt}`);
      await moment(n, "ask", "before");
      if (o.answer !== undefined) return o.answer(question);
      if (prepared === undefined) {
        problems.push(`no answer was prepared for question ${String(asked.length)}`);
        return null;
      }
      return typeof prepared === "function" ? prepared(question) : prepared;
    },
    stopped: o.stopped ?? (() => w.signal.stopped),
    now: () => {
      w.beforeNow?.();
      return new Date(w.clock.at);
    },
    sleep: o.sleep ?? (() => Promise.resolve()),
    randomBytes:
      o.randomBytes ??
      ((count) => {
        const bytes = randomFor(w.random.length, setup.dataDir, count);
        w.random.push(bytes);
        return Uint8Array.from(bytes);
      }),
    http: async (req) => {
      const n = moments++;
      await moment(n, "request", "before");
      const call = callOf(req);
      calls.push(call);
      timeline.push(`call ${req.method}`);
      if (call === "POST /auth") state = (JSON.parse(req.body ?? "") as { state: string }).state;
      const answer = await agg.answer(req);
      await moment(n, "request", "after");
      return answer;
    },
  };

  const code = await Promise.race([runConsentCommand(io), crashed]);
  w.running.count -= 1;
  // Only a forget that has emptied the document may leave sessions that the app does not know.
  if (forgets !== null && code === 0 && isEmpty(storedOrNone(setup, forgets)))
    for (const id of openBefore) w.forgotten.add(id);

  const unknown = unknownSessions(w);
  if (unknown.length > 0) problems.push(`at the end: not in the store: ${unknown.join()}`);
  if (
    code !== null &&
    w.running.count === 0 &&
    openFilesUnder(setup.dataDir).length > w.running.openBefore
  )
    problems.push("the store is still open");
  if (o.answer === undefined && asked.length < answers.length)
    problems.push(`only ${String(asked.length)} of ${String(answers.length)} answers were used`);
  if (o.forms !== false) problems.push(...wrongLines(args, out, err));
  problems.push(...leaks(w, storedBefore, out, err, asked));
  expect(problems).toEqual([]);

  const lines = err.map((line) => line.slice(PREFIX.length));
  return {
    code,
    out,
    err: lines,
    said: lines.filter((line) => !line.startsWith("call ")),
    asked,
    prompts: asked.map(({ prompt }) => prompt),
    calls,
    timeline,
    doc: storedOrNone(setup),
  };
}

/** One of the runs of `takeTurns`. */
export type Player = { readonly answers: readonly Answer[]; readonly options?: GiveOptions };

/**
 * Runs of `give` that overlap in one world, each with its own open store. Between two questions only one of
 * them is going. First each run goes on to its first question; then each entry of `order` lets that run answer
 * its question and go on to its next one, or to its end. `order` has one entry for every answer.
 */
export async function takeTurns<const Name extends string>(
  w: World,
  players: Readonly<Record<Name, Player>>,
  order: readonly NoInfer<Name>[],
): Promise<Record<Name, Ran>> {
  /** By run: lets it answer the question that it waits at. */
  const waiting = new Map<string, () => void>();
  /** Called when the run that is going waits at a question or has ended. */
  let paused: () => void = () => undefined;
  const untilPaused = (go: () => void): Promise<void> =>
    new Promise((resolve) => {
      paused = resolve;
      go();
    });
  const inTurn =
    (name: string, answer: Answer): Answer =>
    async (asked) => {
      await new Promise<void>((resolve) => {
        waiting.set(name, resolve);
        paused();
      });
      return typeof answer === "function" ? answer(asked) : answer;
    };

  const names = Object.keys(players) as Name[];
  const runs: Promise<readonly [Name, Ran]>[] = [];
  for (const name of names) {
    const { answers, options } = players[name];
    await untilPaused(() => {
      const run = give(
        w,
        answers.map((answer) => inTurn(name, answer)),
        options,
      ).finally(() => {
        paused();
      });
      const named = run.then((ran) => [name, ran] as const);
      runs.push(named);
      // The caller sees a failure below; until then it is not an unhandled one.
      named.catch(() => undefined);
    });
  }
  for (const name of order) {
    const go = waiting.get(name);
    if (go === undefined) break; // the run has ended too early, and `give` reports the unused answer
    waiting.delete(name);
    await untilPaused(go);
  }
  if (waiting.size > 0) throw new Error("test helper: the order leaves a run at a question");
  return Object.fromEntries(await Promise.all(runs)) as Record<Name, Ran>;
}

/** Bytes that differ for every call and every world, and are the same in every run of the tests. */
function randomFor(call: number, place: string, count: number): Uint8Array {
  // The place is only used to tell two worlds of one test apart.
  worlds.set(place, worlds.get(place) ?? worlds.size);
  const seed = (worlds.get(place) ?? 0) * 7 + call * 59 + 3;
  return Uint8Array.from({ length: count }, (_, i) => (seed + i * 41 + ((i * call) % 13)) & 0xff);
}
const worlds = new Map<string, number>();

// ---- Forms of the lines (§ Output, § Messages; CC14) ----

const ID = "[a-z0-9][a-z0-9-]*";
const N = "[1-9][0-9]*";
const TIME = String.raw`\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d`;
const KIND = "(client-error [1-5][0-9]{2}|server-error 5[0-9]{2}|[a-z]+(-[a-z]+)*)";

/** The lines of § Status for one bank. */
const STATUS_FORMS: readonly RegExp[] = [
  new RegExp(`^${ID}: usable until ${TIME}$`),
  new RegExp(`^${ID}: expired on ${TIME}$`),
  new RegExp(`^${ID}: no consent$`),
  new RegExp(`^${ID}: ${ID} (linked|not linked)$`),
  new RegExp(`^${ID}: sessions still to be ended: ${N}$`),
  new RegExp(`^${ID}: a session that the app cannot end may be open until ${TIME}$`),
];
/** The lines of a `give`. */
export const OUT_FORMS: readonly RegExp[] = [
  new RegExp(
    `^${ID}: approving can end the consent in use at once; finish the renewal to keep imports going$`,
  ),
  new RegExp(`^${OPEN_THIS}$`),
  ...STATUS_FORMS,
];
/** The lines of `status`, `status --check`, `revoke` and `revoke --forget` (T077). */
export const OTHER_OUT_FORMS: readonly RegExp[] = [
  ...STATUS_FORMS,
  new RegExp(`^${ID}: checked, active until ${TIME}$`),
  new RegExp(`^${ID}: checked, not active$`),
  new RegExp(`^${ID}: stored, but not in the config$`),
  /^no bank uses the aggregator$/,
  new RegExp(`^${ID}: nothing is stored$`),
  new RegExp(`^${ID}: removed from the store$`),
  new RegExp(`^${ID}: sessions that may be open until ${TIME}: ${N}$`),
];
const LASTS_FORM = new RegExp(
  `^${ID}: access that the app no longer uses may last until ${TIME}; end it at the bank by hand$`,
);
/** The lines of these commands that only an SB1 bank or its document can give (T156). */
export const SB1_OUT_FORMS: readonly RegExp[] = [
  LASTS_FORM,
  new RegExp(`^${ID}: checked, active after the end that the app counts$`),
];
/** A document of the other route, which every command can find (T156). */
const OTHER_ROUTE_FORM = new RegExp(
  `^${ID}: what is stored is for the other route; remove it with revoke --forget$`,
);
/** The lines of § Output: those of a `give` that has passed § Start. */
export const ERR_RUN_FORMS: readonly RegExp[] = [
  /^call (start-authorization|complete-authorization|revoke-session), status ([1-5][0-9]{2}|-), attempt 1$/,
  // Only a GET is sent again: `max_retries` of the config is 2.
  /^call session-status, status ([1-5][0-9]{2}|-), attempt [1-3]$/,
  new RegExp(`^${ID}: (start|exchange|ending a session) failed: ${KIND}$`),
  new RegExp(`^${ID}: check failed: ${KIND}$`),
  new RegExp(`^${ID}: the new consent is not active; give it again$`),
  /^the pasted text is not usable: (wrong-address|other-attempt|not-approved|no-code)$/,
  new RegExp(`^${ID}: stopped before the exchange$`),
  new RegExp(`^${ID}: a session that the app cannot end may be open until ${TIME}$`),
  new RegExp(`^${ID}: not saved: (conflict|storage|stored-invalid)$`),
  new RegExp(`^${ID}: ${N} accounts (in another currency|without an id)$`),
  new RegExp(`^${ID}: not linked: (nothing-to-link|not-linked|stopped)$`),
  new RegExp(`^${ID}: the consent that imports use was not changed$`),
  new RegExp(`^${ID}: the stored consent cannot be read: (storage|stored-invalid)$`),
];
/** The same for `status`, `status --check`, `revoke` and `revoke --forget` (T077). */
export const OTHER_ERR_RUN_FORMS: readonly RegExp[] = [
  /^call revoke-session, status ([1-5][0-9]{2}|-), attempt 1$/,
  /^call session-status, status ([1-5][0-9]{2}|-), attempt [1-3]$/,
  new RegExp(`^${ID}: ending a session failed: ${KIND}$`),
  new RegExp(`^${ID}: check failed: ${KIND}$`),
  new RegExp(`^${ID}: not saved: (conflict|storage|stored-invalid)$`),
  new RegExp(`^${ID}: the stored consent cannot be read: (storage|stored-invalid)$`),
  /^stopped by a signal$/,
];
/** The same for an SB1 bank (T156). The other new texts after `check failed: ` have the form of a kind. */
export const SB1_ERR_RUN_FORMS: readonly RegExp[] = [
  /^call refresh-tokens, status ([1-5][0-9]{2}|-), attempt 1$/,
  new RegExp(`^${ID}: check failed: fact-(unknown|invalid) [a-z0-9_]+([.][a-z0-9_]+)+$`),
  OTHER_ROUTE_FORM,
];
/** The lines of a `give` for an SB1 bank that has passed § Start (T178). None of them is about a session. */
const SB1_GIVE_OUT_FORMS: readonly RegExp[] = [
  new RegExp(
    `^${ID}: approving can end the consent in use at once; finish the renewal to keep imports going$`,
  ),
  new RegExp(`^${OPEN_THIS}$`),
  new RegExp(`^${ID}: (usable until|expired on) ${TIME}$`),
  new RegExp(`^${ID}: no consent$`),
  new RegExp(`^${ID}: ${ID} (linked|not linked)$`),
  LASTS_FORM,
];
const SB1_GIVE_ERR_RUN_FORMS: readonly RegExp[] = [
  /^call exchange-code, status ([1-5][0-9]{2}|-), attempt 1$/,
  // Only the GET is sent again: `max_retries` of the config is 2.
  /^call accounts, status ([1-5][0-9]{2}|-), attempt [1-3]$/,
  new RegExp(`^${ID}: (start|exchange|listing the accounts) failed: ${KIND}$`),
  /^the pasted text is not usable: (wrong-address|other-attempt|not-approved|no-code)$/,
  new RegExp(`^${ID}: stopped before the exchange$`),
  new RegExp(`^${ID}: not saved: (conflict|storage|stored-invalid)$`),
  new RegExp(
    `^${ID}: ${N} accounts (in another currency|without an id|that this route cannot import, such as credit cards)$`,
  ),
  new RegExp(
    `^${ID}: the bank reported errors with the list of accounts; an account can be missing$`,
  ),
  new RegExp(`^${ID}: not linked: (nothing-to-link|not-linked|stopped)$`),
  new RegExp(`^${ID}: the consent that imports use was not changed$`),
  new RegExp(`^${ID}: the stored consent cannot be read: (storage|stored-invalid)$`),
  LASTS_FORM,
];
/** The refusals that only an SB1 bank can give (T178). */
const SB1_REFUSAL_FORMS: readonly RegExp[] = [
  new RegExp(`^${ID}: (adapters[.]sb1|bank_key) is not set$`),
];
/** § Messages. */
const REFUSAL_FORMS: readonly RegExp[] = [
  /^usage: give <bank> \| status \[--check\] \| revoke \[--forget\] <bank>$/,
  /^give needs a terminal$/,
  /^the bank is not in the config, or does not use the aggregator$/,
  new RegExp(`^${ID}: (no account is configured|the credentials do not have the right form)$`),
  new RegExp(
    `^${ID}: (missing-profile-setting|unknown-field|unstable-field|profile-not-found|consent-too-long)$`,
  ),
  /^redirect_url must not have a parameter state, code or error$/,
  /^facts: cannot be read$/,
  /^fact [a-z0-9_]+(\.[a-z0-9_]+)+: (unknown|invalid)$/,
  /^store: [a-z]+(-[a-z]+)*$/,
  OTHER_ROUTE_FORM,
  /^stopped by a signal$/,
  /^unexpected error$/,
];
export const ERR_FORMS: readonly RegExp[] = [...ERR_RUN_FORMS, ...REFUSAL_FORMS];
const OTHER_ERR_FORMS: readonly RegExp[] = [
  ...OTHER_ERR_RUN_FORMS,
  ...SB1_ERR_RUN_FORMS,
  ...REFUSAL_FORMS,
];

/** The bank's address is the line after `OPEN_THIS`; it is the only line without a form. */
const isAddress = (out: readonly string[], i: number): boolean => out[i - 1] === OPEN_THIS;

type Forms = { readonly out: readonly RegExp[]; readonly err: readonly RegExp[] };
/** The forms of a command's lines; those of `give` differ for an SB1 bank, which is always `bank-a` here (T178). */
function formsOf(args: readonly string[]): Forms {
  if (args[0] !== "give")
    return { out: [...OTHER_OUT_FORMS, ...SB1_OUT_FORMS], err: OTHER_ERR_FORMS };
  if (args[1] !== "bank-a") return { out: OUT_FORMS, err: ERR_FORMS };
  const err = [...SB1_GIVE_ERR_RUN_FORMS, ...SB1_REFUSAL_FORMS, ...REFUSAL_FORMS];
  return { out: SB1_GIVE_OUT_FORMS, err };
}

function wrongLines(
  args: readonly string[],
  out: readonly string[],
  err: readonly string[],
): string[] {
  const { out: outForms, err: errForms } = formsOf(args);
  const wrongOut = out.filter((l, i) => !isAddress(out, i) && !outForms.some((f) => f.test(l)));
  const wrongErr = err.filter(
    (l) => !l.startsWith(PREFIX) || !errForms.some((f) => f.test(l.slice(PREFIX.length))),
  );
  return [...wrongOut, ...wrongErr].map((l) => `no form of the SPEC: ${l}`);
}

const texts = (value: unknown): string[] =>
  typeof value === "string"
    ? [value]
    : typeof value === "object" && value !== null
      ? Object.values(value).flatMap(texts)
      : [];

/** Every secret or personal text of this world, by where it may appear. */
export function secretsOf(w: World): {
  /** Never on a line and never in a prompt. */
  readonly secret: readonly string[];
  /** Never on a line, but in prompts. */
  readonly personal: readonly string[];
} {
  const plans = w.agg.planned;
  const fields = (name: string) =>
    plans.flatMap((p) => p.accounts.flatMap((a) => texts(a[name]))).filter((t) => t !== "");
  return {
    secret: [
      ...plans.map((p) => p.id),
      ...w.agg.open.keys(),
      ...w.agg.attempts.map((a) => a.state),
      ...w.codes,
      ...fields("uid"),
      ...fields("identification_hash"),
      ...PEM.split("\n").filter((l) => l.length > 20),
      STORE_KEY_HEX,
    ],
    personal: [
      ...fields("details"),
      ...fields("account_id").map((number) => number.replace("SYNTHETIC", "")),
    ],
  };
}

/** The refresh tokens, claim, account keys and match keys of a stored document of an SB1 bank (T156). */
function secretsOfAccess(doc: Partial<AccessDoc>): string[] {
  const { current, refreshing, unlinked } = doc;
  return [
    current?.refreshToken,
    ...(current?.links ?? []).flatMap(({ accountKey, matchKey }) => [accountKey, matchKey]),
    refreshing?.claim,
    unlinked?.refreshToken,
  ].filter((text): text is string => typeof text === "string" && text !== "");
}

/** The session ids, uids and match keys of a stored document, which may be one that is not valid. */
function secretsOfDoc(doc: Partial<StoredDoc> | null): string[] {
  if (isSb1Doc(doc)) return secretsOfAccess(doc as unknown as Partial<AccessDoc>);
  const { current, toEnd } = doc ?? {};
  return [
    ...(current == null ? [] : [current.sessionId]),
    ...(current?.links ?? []).flatMap(({ uid, matchKey }) => [uid, matchKey ?? ""]),
    ...(toEnd ?? []).map(({ sessionId }) => sessionId),
  ].filter((text) => text !== "");
}

/** `storedBefore`: the secrets of the document that was stored before the run. */
function leaks(
  w: World,
  storedBefore: readonly string[],
  out: readonly string[],
  err: readonly string[],
  asked: readonly Asked[],
): string[] {
  const { secret: ofWorld, personal } = secretsOf(w);
  const secret = [...ofWorld, ...storedBefore];
  // The config path may be on a line, and its random part can hold a short synthetic secret by chance.
  const lines = [...out.filter((_, i) => !isAddress(out, i)), ...err].map((line) =>
    line.replaceAll(w.setup.configPath, "<config>"),
  );
  const held = (list: readonly string[], text: string) => list.some((s) => text.includes(s));
  return [
    ...lines.filter((l) => held([...secret, ...personal], l)).map((l) => `secret on a line: ${l}`),
    ...asked.filter((a) => held(secret, a.prompt)).map((a) => `secret in a prompt: ${a.prompt}`),
  ];
}
