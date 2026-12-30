// Helpers for the tests of src/import-command (T080; src/import-command/SPEC.md § Import command). Test code only;
// nothing here is the implementation. A "world" is one user's machine and the aggregator: temporary directories
// for the config, the secrets, the facts and the store, and a fake aggregator under the real adapter. Every value
// is synthetic.
//
// `command` runs one command. Whatever the test is about, it checks after every run: the code is 0, 1 or 2; the
// store is closed; every line has a form of the SPEC and holds no marker; the stored consent of an aggregator bank is
// unchanged, and so is that of an SB1 bank unless `http` got a request for one (T186); a line about a new login comes
// only for an SB1 bank, once, and beside exit code 2; exit
// code 1 means nothing on stdout, no request and no changed row; and any other command that did not end by an
// exception has exactly one line per configured account.
import { existsSync } from "node:fs";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import type { HttpClient, HttpRequest } from "../../src/adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import { configPathFromEnv, formatConfigIssues, loadConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/import-command
import { type ImportCommandIo, runImportCommand } from "../../src/import-command/index.js";
import type { StoredCurrent } from "./consent-command.js";
import {
  adapterIn,
  bankIn,
  profileIn,
  type Reply,
  reply,
  type Setup,
  setUp,
  withStore,
  writeConfig,
} from "./consent-give.js";
import { docOf, fact } from "./facts.js";
import { openFilesUnder, writeWithMode } from "./files.js";
import { clone, type Json, type JsonObject, readJson } from "./json.js";
import { withRaw } from "./scenarios.js";

type SetupFile = {
  readonly facts: { readonly id: string; readonly value: string; readonly unit: string }[];
  readonly fetch: JsonObject;
  readonly sync: JsonObject;
  readonly dedup_fields: string[];
  readonly consents: Readonly<Record<"bank-b" | "bank-c", StoredCurrent>>;
  readonly coffee: JsonObject;
};
const SETUP = readJson("fixtures/import-command/setup.json") as unknown as SetupFile;

export const PREFIX = "finance import: ";
export const BASE = "https://aggregator.example";
export const DAILY = "enable_banking.background_fetches_per_day";
export const PAUSE = "enable_banking.rate_limit_pause";
/** The eight facts in the order in which the command checks them. */
export const FACT_IDS: readonly string[] = SETUP.facts.map(({ id }) => id);
export const CONSENTS = SETUP.consents;
export const COFFEE = SETUP.coffee;
export const DAY = "2026-03-10";

/** An instant in local time of Europe/Oslo, in winter time: every date here is before 29 March. */
export const at = (time: string, day: string = DAY): Date => new Date(`${day}T${time}:00+01:00`);

// ---- Lines ----

/** The parts of a complete import. */
export const importLine = (inserted: number, updated = 0, events = 0, leftOut = 0): string =>
  `transactions inserted ${String(inserted)} updated ${String(updated)} events ${String(events)} ` +
  `left out ${String(leftOut)}, balance saved`;
/** The line of an account that was fetched and imported completely. */
export const done = (id: string, inserted = 0, updated = 0, events = 0, leftOut = 0): string =>
  `${id}: fetched, transactions ok, balance ok; import: ${importLine(inserted, updated, events, leftOut)}`;
export const skipped = (accountId: string, reason: string): string =>
  `${accountId}: skipped, ${reason}`;
/** The two lines of N1. */
export const N1: readonly string[] = [done("acc-003", 1), done("acc-004")];
/** The log of one account: one page, no retry. */
export const CALLS: readonly string[] = [
  "call transactions, status 200, attempt 1",
  "call balances, status 200, attempt 1",
];
export const withoutCalls = (lines: readonly string[]): string[] =>
  lines.filter((line) => !line.startsWith("call "));

const KIND = "[a-z]+(?:-[a-z]+)*";
const PARTS =
  `transactions (?:none|inserted \\d+ updated \\d+ events \\d+ left out \\d+` +
  `(?: incomplete(?: (?:errors|row-limit|skipped))+)?|failed ${KIND}), ` +
  `balance (?:none|saved|failed ${KIND})`;
const REASONS =
  "stopped|not-linked|no-consent|consent-expired|clock|paused|not-due|daily-limit|busy|bank-problem";
const OUT_FORM = new RegExp(
  `^acc-\\d{3}: (?:skipped, (?:${REASONS})|fetched, transactions ${KIND}, balance ${KIND}|` +
    `error, (?:storage|stored-invalid|conflict))(?:; leftover: ${PARTS})?(?:; import: ${PARTS})?$`,
);
export const NO_ACCOUNT = "no account is configured";
export const UNEXPECTED = "unexpected error";
const ERR_FORMS: readonly RegExp[] = [
  /^call (?:transactions|balances), status (?:\d+|-), attempt \d+$/,
  /^bank-[a-z]: (?:profile-required|profile-not-found|wrong-adapter|unknown-field|unstable-field|missing-profile-setting)$/,
  /^bank-[a-z]: the credentials cannot be used: (?:invalid-credentials|invalid-ref|missing|unreadable|permissions|too-large|invalid-text|empty)$/,
  /^bank-[a-z]: the stored consent cannot be read: (?:storage|stored-invalid)$/,
  /^stopped by a signal$/,
  /^unexpected error$/,
  // § Lines and exit codes of the SB1 route
  /^call (?:refresh-tokens|balance), status (?:\d+|-), attempt \d+$/,
  /^bank-[a-z]: (?:adapters\.sb1|bank_key) is not set$/,
  /^bank-[a-z]: fact sb1\.personal_client\.[a-z_.]+: (?:unknown|invalid)$/,
  /^bank-[a-z]: ingest\.fetch\.overlap_days must be at least \d+ on this route, and not below ingest\.pending_match_window_days or the profile's pending_match\.window_days$/,
  /^(bank-[a-z]): a new login is needed: finance:consent (?:give \1|revoke --forget \1, then give \1)$/,
];
/** Besides the lines of `formatConfigIssues`, which `command` works out itself. */
const REFUSAL_FORMS: readonly RegExp[] = [
  /^the command takes no arguments$/,
  /^ingest\.fetch is not in the config$/,
  /^facts: cannot be read$/,
  /^fact enable_banking\.[a-z_.]+: (?:unknown|invalid)$/,
  /^secrets directory: [A-Za-z_. ]+$/,
  /^secret "store-(?:path|key)": [A-Za-z0-9_.\- ]+$/,
  /^store: (?:open-failed|schema-too-new|wrong-key|corrupt)$/,
  /^stopped by a signal before the run$/,
  /^sync\.max_fetches_per_day is above the fact enable_banking\.background_fetches_per_day$/,
  /^sync\.times has \d+ times, but the daily limit is \d+$/,
  /^unexpected error$/,
];

// ---- The machine ----

/** Changes the config document of the examples. */
export type Edit = (doc: JsonObject) => void;

/** Writes the config of § Synthetic examples: only `bank-b`, with acc-003 and acc-004. */
export function configure(setup: Setup, ...edits: readonly Edit[]): void {
  writeConfig(setup, (doc) => {
    doc.banks = [bankIn(doc)];
    doc.accounts = (doc.accounts as JsonObject[]).filter((a) => a.bank === "bank-b");
    doc.loans = []; // those of the example name acc-001
    profileIn(doc).dedup_fields = [...SETUP.dedup_fields];
    doc.sync = clone(SETUP.sync);
    (doc.ingest as JsonObject).fetch = clone(SETUP.fetch);
    adapterIn(doc).max_retries = 0;
    for (const edit of edits) edit(doc);
  });
}

/** The SB1 bank `bank-a` with acc-001 and without `adapters.sb1`, at the start of the config (N7). */
export const withBankA: Edit = (doc) => {
  const example = readJson("fixtures/config/valid.json") as JsonObject;
  (doc.banks as JsonObject[]).unshift((example.banks as JsonObject[])[0] as JsonObject);
  const accounts = doc.accounts as JsonObject[];
  accounts.unshift({ ...clone(accounts[0] as JsonObject), id: "acc-001", bank: "bank-a" });
};
export const syncOf =
  (over: JsonObject): Edit =>
  (doc) => {
    Object.assign(doc.sync as JsonObject, over);
  };
export const fetchOf =
  (over: JsonObject): Edit =>
  (doc) => {
    Object.assign((doc.ingest as JsonObject).fetch as JsonObject, over);
  };
export const adapterOf =
  (over: JsonObject): Edit =>
  (doc) => {
    Object.assign(adapterIn(doc), over);
  };

/** Writes the facts of the examples, after `edit` has changed the list. */
export function configureFacts(
  setup: Pick<Setup, "factsPath">,
  edit: (facts: JsonObject[]) => JsonObject[] = (facts) => facts,
): void {
  const facts = SETUP.facts.map(({ id, value, unit }) => fact(id, { value, unit }));
  writeWithMode(setup.factsPath, JSON.stringify(docOf(edit(facts)), null, 2));
}
/** Replaces fields of one fact. */
export const factOf =
  (id: string, over: JsonObject) =>
  (facts: JsonObject[]): JsonObject[] =>
    facts.map((f) => (f.id === id ? { ...f, ...over } : f));

/** The document that the consent command stores for a consent in use. */
export const consentDoc = (current: StoredCurrent): Json => ({
  current,
  toEnd: [],
  mayBeOpen: [],
});

/** Saves `document` as the bank's next stored consent. */
export async function saveConsent(setup: Setup, bankId: string, document: Json): Promise<void> {
  await withStore(setup, async ({ consents }) => {
    const loaded = await consents.get(bankId);
    if (!loaded.ok) throw new Error("test helper: the consent was not loaded");
    const saved = await consents.save(bankId, loaded.value.revision, document);
    if (!saved.ok) throw new Error("test helper: the consent was not saved");
  });
}

export type World = {
  readonly setup: Setup;
  readonly agg: Aggregator;
  /** No line may hold one of these (IC9). */
  readonly markers: string[];
};

export type WorldOptions = {
  readonly config?: readonly Edit[];
  /** The banks whose consent of the examples is stored; `bank-b` by default. */
  readonly consents?: readonly ("bank-b" | "bank-c")[];
  /** Marked directories and credentials (`MARK` of consent-give.ts). */
  readonly marked?: boolean;
};

export async function world(o: WorldOptions = {}): Promise<World> {
  const setup = setUp(o.marked);
  configure(setup, ...(o.config ?? []));
  configureFacts(setup);
  for (const bankId of o.consents ?? ["bank-b"])
    await saveConsent(setup, bankId, consentDoc(CONSENTS[bankId]));
  return { setup, agg: new Aggregator(), markers: [] };
}

const TABLES = [
  "import_accounts",
  "import_records",
  "raw_responses",
  "import_events",
  "balances",
  "bank_consents",
] as const;
export type Rows = Readonly<Record<(typeof TABLES)[number], readonly string[]>>;

/** Every row of the import data and of `bank_consents`, byte for byte. A store without a file has none. */
export function rows(setup: Setup): Rows {
  const read = (table: string): string[] =>
    withRaw(
      setup.storePath,
      (db) =>
        db
          .prepare(`SELECT * FROM ${table}`)
          .all()
          .map((row) =>
            JSON.stringify(
              Object.values(row).map((v) =>
                v instanceof Uint8Array ? Buffer.from(v).toString("hex") : v,
              ),
            ),
          )
          .sort(),
      true,
    );
  const exists = existsSync(setup.storePath);
  return Object.fromEntries(
    TABLES.map((table) => [table, exists ? read(table) : []]),
  ) as unknown as Rows;
}

// ---- The fake aggregator ----

/** A balances answer with this amount in the balance type of the profile. */
export const balanceBody = (amount: string): JsonObject => ({
  balances: [
    {
      balance_type: "ITAV",
      balance_amount: { currency: "NOK", amount },
      reference_date: "2026-03-09",
    },
  ],
});
export const itemsBody = (items: readonly Json[], next?: string): JsonObject => ({
  transactions: [...items],
  ...(next === undefined ? {} : { continuation_key: next }),
});

export type Part = "transactions" | "balances";
/** The uid and the part that a request asks for; null when the path is another one. */
export function askedFor(req: HttpRequest): { readonly uid: string; readonly part: Part } | null {
  const m = /^\/accounts\/([^/]+)\/(transactions|balances)$/.exec(new URL(req.url).pathname);
  return m === null ? null : { uid: decodeURIComponent(m[1] ?? ""), part: m[2] as Part };
}
/** The date range of a transactions request. */
export function windowOf(req: HttpRequest | undefined): (string | null)[] {
  if (req === undefined) throw new Error("test helper: there was no such request");
  const { searchParams } = new URL(req.url);
  return [searchParams.get("date_from"), searchParams.get("date_to")];
}
/** The key id in the header of the request's token. */
export function kidOf(req: HttpRequest): unknown {
  const value = Object.entries(req.headers).find(([name]) => /^authorization$/i.test(name))?.[1];
  const header = /^Bearer ([^.]+)\./.exec(value ?? "")?.[1];
  if (header === undefined) throw new Error("test helper: the request has no token");
  return (JSON.parse(Buffer.from(header, "base64url").toString()) as { kid?: unknown }).kid;
}

/** Answers instead of the default when it returns a reply; may also throw. `n` counts the world's requests from 1. */
export type Special = (
  uid: string,
  part: Part,
  n: number,
  req: HttpRequest,
) => Reply | Promise<Reply> | undefined;

export class Aggregator {
  /** The items and the balance of each account by uid; no items and 0.00 for any other. */
  readonly items: Record<string, readonly Json[]> = { "uid-3": [COFFEE] };
  readonly balance: Record<string, string> = { "uid-3": "1200.00" };
  on: Special = () => undefined;
  private count = 0;

  async answer(req: HttpRequest): Promise<Reply> {
    this.count += 1;
    const asked = askedFor(req);
    if (asked === null) return reply(418);
    const { uid, part } = asked;
    const special = await this.on(uid, part, this.count, req);
    if (special !== undefined) return special;
    return part === "transactions"
      ? reply(200, itemsBody(this.items[uid] ?? []))
      : reply(200, balanceBody(this.balance[uid] ?? "0.00"));
  }
}

// ---- The SB1 route (T186) ----

/** The hosts of the synthetic facts of the SB1 route (fixtures/consent-command/sb1.json). */
const SB1_HOSTS: readonly string[] = ["login.example", "api.example"];
/** A request for an SB1 bank, and not for the aggregator. */
export const isSb1Request = (req: Pick<HttpRequest, "url">): boolean =>
  SB1_HOSTS.includes(new URL(req.url).hostname);

/** Random bytes that differ at every call, and are the same in every run of the test. */
function countingBytes(): NonNullable<ImportCommandIo["randomBytes"]> {
  let calls = 0;
  return (count) => {
    calls += 1;
    return new Uint8Array(count).fill(calls % 256);
  };
}

// ---- One command ----

export type Step =
  | { readonly kind: "out" | "err"; readonly line: string }
  | { readonly kind: "request"; readonly req: HttpRequest }
  | { readonly kind: "sleep"; readonly ms: number };

export type Ran = {
  readonly code: 0 | 1 | 2;
  readonly out: readonly string[];
  /** Without the prefix. */
  readonly err: readonly string[];
  readonly requests: readonly HttpRequest[];
  readonly sleeps: readonly number[];
  /** Everything above in the order in which it happened. */
  readonly steps: readonly Step[];
};

/** `<uid> <part>` of each request. */
export const callsOf = (ran: Ran): string[] =>
  ran.requests.map((req) => {
    const asked = askedFor(req);
    return asked === null ? "other" : `${asked.uid} ${asked.part}`;
  });

export type Over = Partial<
  Pick<ImportCommandIo, "args" | "env" | "now" | "stopped" | "factsPath" | "http" | "randomBytes">
> & {
  /** `out` and `err` throw on every line, after the test has noted it. */
  readonly deaf?: boolean;
};

export async function command(w: World, now: Date, o: Over = {}): Promise<Ran> {
  const { setup, agg } = w;
  const steps: Step[] = [];
  const unprefixed: string[] = [];
  const say = (kind: "out" | "err") => (line: string) => {
    if (kind === "err" && !line.startsWith(PREFIX)) unprefixed.push(line);
    steps.push({ kind, line: kind === "err" ? line.slice(PREFIX.length) : line });
    if (o.deaf === true) throw new Error("synthetic failure of a closed output");
  };
  const answer: HttpClient = o.http ?? ((req) => agg.answer(req));
  const env = o.env ?? setup.env;
  const before = rows(setup);
  const code = await runImportCommand({
    args: o.args ?? [],
    env,
    repoDir: setup.repoDir,
    factsPath: o.factsPath ?? setup.factsPath,
    out: say("out"),
    err: say("err"),
    stopped: o.stopped ?? (() => false),
    now: o.now ?? (() => new Date(now)),
    sleep: (ms) => {
      steps.push({ kind: "sleep", ms });
      return Promise.resolve();
    },
    http: (req) => {
      steps.push({ kind: "request", req });
      return answer(req);
    },
    randomBytes: o.randomBytes ?? countingBytes(),
  });
  // Read at once: a store that is closed later than the command resolves is a fault.
  const open = openFilesUnder(setup.dataDir);
  const after = rows(setup);
  const lines = (kind: "out" | "err"): string[] =>
    steps.flatMap((s) => (s.kind === kind ? [s.line] : []));
  const ran: Ran = {
    code,
    out: lines("out"),
    err: lines("err"),
    requests: steps.flatMap((s) => (s.kind === "request" ? [s.req] : [])),
    sleeps: steps.flatMap((s) => (s.kind === "sleep" ? [s.ms] : [])),
    steps,
  };
  expect([0, 1, 2]).toContain(code);
  expect(open, "open files of the store").toEqual([]);
  expect(unprefixed, "lines on stderr without the prefix").toEqual([]);
  const sb1Banks = checkLines(w, env, ran);
  // The first column is the id of the bank.
  const mayChange = (row: string): boolean =>
    ran.requests.some(isSb1Request) &&
    sb1Banks.includes((JSON.parse(row) as readonly unknown[])[0] as string);
  const kept = ({ bank_consents }: Rows): string[] => bank_consents.filter((r) => !mayChange(r));
  expect(kept(after), "the stored consents").toEqual(kept(before));
  if (code === 1) {
    expect(ran.out, "a refusal writes nothing on stdout").toEqual([]);
    expect(ran.requests, "a refusal sends no request").toEqual([]);
    expect(after, "a refusal changes no row").toEqual(before);
  }
  return ran;
}

/** Checks the lines of one command, and gives the ids of the configured SB1 banks. */
function checkLines({ markers }: World, env: ImportCommandIo["env"], ran: Ran): readonly string[] {
  const path = configPathFromEnv(env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  const configLines = loaded.ok ? [] : formatConfigIssues(loaded.error).split("\n");
  for (const line of ran.out)
    if (line !== NO_ACCOUNT) expect(line, "a form of § Output").toMatch(OUT_FORM);
  const forms = ran.code === 1 ? REFUSAL_FORMS.concat(ERR_FORMS) : ERR_FORMS;
  const others = ran.err.filter((line) => !configLines.includes(line));
  expect(
    others.filter((line) => !forms.some((form) => form.test(line))),
    "lines on stderr without a form of § Output or § Messages",
  ).toEqual([]);
  // The lines about the config may hold its path, and no other marker is in the config of a test with markers.
  for (const line of [...ran.out, ...others])
    for (const marker of markers) expect(line).not.toContain(marker);
  const sb1Banks = loaded.ok
    ? loaded.value.banks.filter(({ adapter }) => adapter === "sb1").map(({ id }) => id)
    : [];
  const logins = ran.err.filter((line) => line.includes(": a new login is needed: "));
  const loginBanks = logins.map((line) => line.slice(0, line.indexOf(":")));
  expect(new Set(loginBanks).size, "at most one line about a new login per bank").toBe(
    logins.length,
  );
  expect(loginBanks.filter((id) => !sb1Banks.includes(id))).toEqual([]);
  if (logins.length > 0) expect(ran.code, "the code beside a line about a new login").toBe(2);
  if (ran.code === 1 || ran.err.includes(UNEXPECTED)) return sb1Banks;
  if (!loaded.ok) throw new Error("a config that is not valid must give exit code 1");
  const ids = loaded.value.accounts.map(({ id }) => id);
  if (ids.length === 0) expect(ran.out).toEqual([NO_ACCOUNT]);
  else expect(ran.out.map((l) => l.slice(0, l.indexOf(":"))).sort()).toEqual(ids.sort());
  return sb1Banks;
}
