// Helpers for the tests of the SB1 route of src/import-command (T186; src/import-command/SPEC.md § Banks on the SB1
// route). Test code only; nothing here is the implementation. An `Sb1World` is the machine of `import-command.ts`
// with the setup of § Synthetic examples of the SB1 route, and a fake SB1 bank beside the fake aggregator. Every
// token, id, address and amount is synthetic.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import type { HttpRequest } from "../../src/adapters/enable-banking/index.js";
import {
  putSecret,
  type Reply,
  type Setup,
  stored,
  withoutBankB,
  withStore,
} from "./consent-give.js";
import {
  docA,
  type FactChanges,
  type ReaderFactChanges,
  readerFactList,
  SB1_BANK,
  sb1FactList,
  type UsedAccessDoc,
} from "./consent-sb1.js";
import { fact } from "./facts.js";
import {
  at,
  command,
  configure,
  configureFacts,
  type Edit,
  isSb1Request,
  type Over,
  type Ran,
  rows,
  saveConsent,
  skipped,
  world,
  type World,
  type WorldOptions,
} from "./import-command.js";
import { clone, type Json, type JsonObject, readJson } from "./json.js";
import { item, type Members, stored as storedText } from "./sb1-parse.js";
import { reply } from "./sb1.js";
import { okOf } from "./scenarios.js";
import { EMPTY_STATE } from "./schedule.js";

export { SB1_BANK };
export const PENDING = "sb1.personal_client.pending_transactions";
export const CLIENT_ID = "synthetic-client";
export const CLIENT_SECRET = "SECRET-SYNTH";
/** The content of a secret of an SB1 bank. */
export const clientText = (id = CLIENT_ID, secret = CLIENT_SECRET): string => `${id}\n${secret}`;

// ---- Lines ----

/** "SB1 calls" of the examples. */
export const REFRESH_CALL = "call refresh-tokens, status 200, attempt 1";
export const SB1_PAIR: readonly string[] = [
  "call transactions, status 200, attempt 1",
  "call balance, status 200, attempt 1",
];
/** The request for a longer period, which shows that a list with items is whole. */
export const LONGER_CALL = "call transactions, status 200, attempt 1";
/** `acc-001` has an item and so a request for the longer period; the list of `acc-002` is empty. */
export const SB1_CALLS: readonly string[] = [REFRESH_CALL, ...SB1_PAIR, LONGER_CALL, ...SB1_PAIR];
export const PROBLEMS: readonly string[] = [
  skipped("acc-001", "bank-problem"),
  skipped("acc-002", "bank-problem"),
];
export const fetchedWith = (id: string, code: string): string =>
  `${id}: fetched, transactions ${code}, balance ${code}`;
export const giveLine = (bank = SB1_BANK): string =>
  `${bank}: a new login is needed: finance:consent give ${bank}`;
export const forgetLine = (bank = SB1_BANK): string =>
  `${bank}: a new login is needed: finance:consent revoke --forget ${bank}, then give ${bank}`;
export const overlapLine = (needed: number): string =>
  `${SB1_BANK}: ingest.fetch.overlap_days must be at least ${String(needed)} on this route, and not below ` +
  "ingest.pending_match_window_days or the profile's pending_match.window_days";

// ---- The config ----

const EXAMPLE = readJson("config/example.json") as unknown as {
  readonly adapters: { readonly sb1: JsonObject };
};
export const bankOf = (doc: JsonObject, id: string): JsonObject => {
  const bank = (doc.banks as JsonObject[]).find((b) => b.id === id);
  if (bank === undefined) throw new Error(`test helper: no bank ${id}`);
  return bank;
};
/** An SB1 bank with these accounts, at the start of the config. */
export const withSb1Bank =
  (id: string, accountIds: readonly string[]): Edit =>
  (doc) => {
    const accounts = doc.accounts as JsonObject[];
    const like = accounts[0] as JsonObject;
    (doc.banks as JsonObject[]).unshift({
      id,
      adapter: "sb1",
      institution: "Synthetic Bank",
      profile: null,
      credentials_ref: `secret:${id}`,
    });
    accounts.unshift(...accountIds.map((a) => ({ ...clone(like), id: a, bank: id })));
  };
/** `bank-a` with both accounts first in the config, `adapters.sb1`, and the match window of 5 days. */
export const sb1Setup: Edit = (doc) => {
  withSb1Bank(SB1_BANK, ["acc-001", "acc-002"])(doc);
  (doc.adapters as JsonObject).sb1 = { ...clone(EXAMPLE.adapters.sb1), max_retries: 0 };
  (doc.ingest as JsonObject).pending_match_window_days = 5;
};
export const sb1AdapterOf =
  (over: JsonObject): Edit =>
  (doc) => {
    Object.assign((doc.adapters as JsonObject).sb1 as JsonObject, over);
  };
export const withoutSb1Settings: Edit = (doc) => {
  delete (doc.adapters as JsonObject).sb1;
};
/** Only SB1 banks, and no settings for the aggregator. */
export const onlySb1: Edit = (doc) => {
  withoutBankB(doc);
  delete (doc.adapters as JsonObject).enable_banking;
};
export const ingestOf =
  (over: JsonObject): Edit =>
  (doc) => {
    Object.assign(doc.ingest as JsonObject, over);
  };

// ---- The facts ----

export type FactsOver = {
  readonly login?: FactChanges;
  readonly reader?: ReaderFactChanges;
  /** The text of the fact on pending items; null leaves the fact out. */
  readonly pending?: string | JsonObject | null;
  /** Changes the facts that both routes had before T186. */
  readonly edit?: (facts: JsonObject[]) => JsonObject[];
};
/** Writes the facts of the examples of both routes. */
export function sb1Facts(setup: Pick<Setup, "factsPath">, o: FactsOver = {}): void {
  const pending = o.pending === undefined ? "unknown" : o.pending;
  configureFacts(setup, (facts) => [
    ...(o.edit?.(facts) ?? facts),
    ...sb1FactList(o.login),
    ...readerFactList(o.reader),
    ...(pending === null ? [] : [pendingFact(pending)]),
  ]);
}
function pendingFact(value: string | JsonObject): JsonObject {
  if (typeof value !== "string") return fact(PENDING, { unit: "text", ...value });
  if (value !== "unknown") return fact(PENDING, { value, unit: "text" });
  return fact(PENDING, {
    value,
    unit: "text",
    status: "unknown",
    label: "?",
    source: null,
    checked_on: null,
  });
}

// ---- The fake bank ----

/** Milliseconds of the start of a local day in winter time, as the bank writes a date. */
export const dateText = (day: string): string => String(at("00:00", day).getTime());
/** The booked item of `acc-001`: −45.00 on 2026-03-09. */
export const COFFEE_SB1: Members = {
  id: '"SYN-COFFEE"',
  date: dateText("2026-03-09"),
  interestDate: dateText("2026-03-09"),
  amount: "-45.00",
  description: '"COFFEE 1"',
};
export const itemsText = (items: readonly Members[], more: Members = {}): string =>
  `{"transactions":[${items.map((over) => item(over)).join(",")}]${Object.entries(more)
    .map(([name, text]) => `,${JSON.stringify(name)}:${text ?? "null"}`)
    .join("")}}`;

/** An older item, which only the longer period has. It is never imported. */
const OLDER: Members = {
  id: '"SYN-OLDER"',
  date: dateText("2025-02-03"),
  interestDate: dateText("2025-02-03"),
  amount: "-7.00",
  description: '"OLDER 1"',
};
/** The answer for the longer period: more items than any window of these tests has. */
const OLDER_ITEMS = itemsText(Array.from({ length: 100 }, () => OLDER));
const LONGER_DAYS = 366;
/** Whether a request for transactions asks for more than 366 days, both ends counted. */
export function isLonger(req: HttpRequest): boolean {
  const { searchParams } = new URL(req.url);
  const day = (name: string) => Date.parse(searchParams.get(name) ?? "") / (24 * 60 * 60 * 1000);
  return day("to") - day("from") >= LONGER_DAYS;
}

export type Sb1Op = "refresh-tokens" | "transactions" | "balance" | "other";
export type Sb1Special = (
  op: Sb1Op,
  /** The account key of a request for transactions; the text "" for any other request. */
  key: string,
  /** Counts the requests to this bank from 1. */
  n: number,
  req: HttpRequest,
) => Reply | undefined | Promise<Reply | undefined>;

export function opOf(req: HttpRequest): Sb1Op {
  const { hostname, pathname } = new URL(req.url);
  const at = `${req.method} ${hostname}${pathname}`;
  if (at === "POST login.example/token") return "refresh-tokens";
  if (at === "GET api.example/syn/transactions") return "transactions";
  return at === "GET api.example/syn/accounts" ? "balance" : "other";
}
export const formOf = (req: HttpRequest | undefined): URLSearchParams =>
  new URLSearchParams((req as { readonly body?: string } | undefined)?.body ?? "");
export const headerOf = (req: HttpRequest, wanted: string): string | undefined =>
  Object.entries(req.headers).find(([name]) => name.toLowerCase() === wanted)?.[1];

/**
 * One SB1 bank that is as strict as a real one can be: a refresh token works once, and only the last access token
 * opens an account. `on` answers first.
 */
export class Sb1Bank {
  /** The refresh token that works now. */
  valid = "RT-1";
  /** The access token that was given last; "" for none. */
  access = "";
  /** The texts of a pair of tokens; the count of the refreshes makes them different. */
  names: { access: string; refresh: string } = { access: "AT-", refresh: "RT-" };
  /** Other fields of the answer to a refresh. */
  more: JsonObject = {};
  answers: Record<string, string> = { "K-1": itemsText([COFFEE_SB1]) };
  /** The answers for the longer period; an account that is not here has many older items. */
  longer: Record<string, string> = {};
  balances: Record<string, string> = { "K-1": "1200.00", "K-2": "0.00" };
  readonly requests: HttpRequest[] = [];
  on: Sb1Special = () => undefined;
  private refreshes = 1;

  async answer(req: HttpRequest): Promise<Reply> {
    this.requests.push(req);
    const op = opOf(req);
    const key = op === "transactions" ? (new URL(req.url).searchParams.get("account") ?? "") : "";
    const special = await this.on(op, key, this.requests.length, req);
    if (special !== undefined) return special;
    if (op === "refresh-tokens") return this.refresh(req);
    if (op === "other") return reply(418);
    if (this.access === "" || headerOf(req, "authorization") !== `Bearer ${this.access}`)
      return reply(401);
    if (op === "transactions" && isLonger(req)) return reply(200, this.longer[key] ?? OLDER_ITEMS);
    if (op === "transactions") return reply(200, this.answers[key] ?? itemsText([]));
    const accounts = Object.entries(this.balances).map(
      ([k, balance]) =>
        `{"key":${JSON.stringify(k)},"owner":{"name":"SYNTH OWNER"},"name":"SYNTH ACCOUNT","currencyCode":"NOK",` +
        `"balance":${balance},"availableBalance":${balance}}`,
    );
    return reply(200, `{"accounts":[${accounts.join(",")}]}`);
  }
  private refresh(req: HttpRequest): Reply {
    if (formOf(req).get("refresh_token") !== this.valid)
      return reply(400, { error: "invalid_grant" });
    this.refreshes += 1;
    this.access = `${this.names.access}${String(this.refreshes)}`;
    this.valid = `${this.names.refresh}${String(this.refreshes)}`;
    return reply(200, {
      access_token: this.access,
      refresh_token: this.valid,
      token_type: "Bearer",
      ...this.more,
    });
  }
}
export const opsOf = (requests: readonly HttpRequest[]): Sb1Op[] =>
  requests.filter(isSb1Request).map(opOf);

// ---- The machine ----

export type Sb1World = World & { readonly bank: Sb1Bank };
export type Sb1WorldOptions = Pick<WorldOptions, "marked"> & {
  /** After `sb1Setup`. */
  readonly config?: readonly Edit[];
  readonly facts?: FactsOver;
  /** What the store holds for `bank-a`; null for nothing. `A` by default. */
  readonly document?: object | null;
  readonly consents?: readonly ("bank-b" | "bank-c")[];
};

export async function sb1World(o: Sb1WorldOptions = {}): Promise<Sb1World> {
  const w = await world({
    config: [sb1Setup, ...(o.config ?? [])],
    ...(o.marked === undefined ? {} : { marked: o.marked }),
    ...(o.consents === undefined ? {} : { consents: o.consents }),
  });
  sb1Facts(w.setup, o.facts);
  putSecret(w.setup, SB1_BANK, clientText());
  const document = o.document === undefined ? docA() : o.document;
  if (document !== null) await saveConsent(w.setup, SB1_BANK, document as Json);
  return { ...w, bank: new Sb1Bank() };
}
/** Writes the config again, with other changes. */
export const reconfigure = (w: Sb1World, ...edits: readonly Edit[]): void => {
  configure(w.setup, sb1Setup, ...edits);
};
export const removeSecret = (w: Sb1World, name: string = SB1_BANK): void => {
  rmSync(join(w.setup.secretsDir, name));
};

/** `command` with each request at the fake that it is for. */
export const run = (w: Sb1World, now: Date = at("06:05"), o: Over = {}): Promise<Ran> =>
  command(w, now, {
    http: (req) => (isSb1Request(req) ? w.bank.answer(req) : w.agg.answer(req)),
    ...o,
  });

export const accessDoc = (w: World, bankId: string = SB1_BANK): UsedAccessDoc =>
  stored(w.setup, bankId).doc as unknown as UsedAccessDoc;
/** The row of a bank in `bank_consents`, byte for byte, also when the store cannot open it. */
export const consentRowOf = (w: World, bankId: string = SB1_BANK): string => {
  const found = rows(w.setup).bank_consents.filter((r) => r.startsWith(`["${bankId}",`));
  expect(found, `the stored consent of ${bankId}`).toHaveLength(1);
  return found[0] ?? "";
};

// ---- Two SB1 banks ----

export const OTHER_BANK = "bank-d";
export const OTHER_ACCOUNT = "acc-006";
export const OTHER_CLIENT = { id: "synthetic-client-2", secret: "SECRET-SYNTH-2" } as const;
/** The place of `bank-d` and of its account in the config; `bank-a` always comes before `bank-b`. */
export type Place = "first" | "last";
/** `bank-d` has a `bank_key`, so it also works when the facts ask for one. */
const withOtherBank =
  (place: Place): Edit =>
  (doc) => {
    withSb1Bank(OTHER_BANK, [OTHER_ACCOUNT])(doc);
    bankOf(doc, OTHER_BANK).bank_key = "bank-x";
    if (place === "first") return;
    for (const list of [doc.banks, doc.accounts] as JsonObject[][]) list.push(...list.splice(0, 1));
  };
/** What the store holds for `bank-d`. */
export const otherDoc = (current: Partial<UsedAccessDoc["current"]> = {}): UsedAccessDoc =>
  docA({
    id: "d".repeat(32),
    refreshToken: "RT-901",
    links: [{ accountId: OTHER_ACCOUNT, accountKey: "K-6", matchKey: null }],
    ...current,
  });

export type PairWorld = Sb1World & { readonly other: Sb1Bank };
/**
 * The setup of the examples and a second SB1 bank that works: `bank-d` with its own client, tokens, account and answers
 * (one booked item of -60.00, the balance 600.00). Both banks have the same addresses, because they share the facts.
 */
export async function pairWorld(
  place: Place,
  { otherDocument, ...o }: Sb1WorldOptions & { readonly otherDocument?: object | null } = {},
): Promise<PairWorld> {
  const w = await sb1World({ ...o, config: [withOtherBank(place), ...(o.config ?? [])] });
  putSecret(w.setup, OTHER_BANK, clientText(OTHER_CLIENT.id, OTHER_CLIENT.secret));
  const document = otherDocument === undefined ? otherDoc() : otherDocument;
  if (document !== null) await saveConsent(w.setup, OTHER_BANK, document as Json);
  const other = new Sb1Bank();
  other.valid = "RT-901";
  other.names = { access: "AT-90", refresh: "RT-90" };
  other.answers = { "K-6": itemsText([{ ...COFFEE_SB1, id: '"SYN-SIX"', amount: "-60.00" }]) };
  other.balances = { "K-6": "600.00" };
  return { ...w, other };
}
/**
 * `run` with two SB1 banks. A refresh is answered by the bank that knows the client id and the secret, and a `GET` by the
 * bank that gave the access token, so a request with the client or a token of the other bank never works.
 */
export function runPair(w: PairWorld, now?: Date): Promise<Ran> {
  const clients = [
    { bank: w.bank, id: CLIENT_ID, secret: CLIENT_SECRET },
    { bank: w.other, ...OTHER_CLIENT },
  ];
  const askedBank = (req: HttpRequest): Sb1Bank | undefined => {
    const form = formOf(req);
    return clients.find(({ bank, id, secret }) =>
      opOf(req) === "refresh-tokens"
        ? form.get("client_id") === id && form.get("client_secret") === secret
        : bank.access !== "" && headerOf(req, "authorization") === `Bearer ${bank.access}`,
    )?.bank;
  };
  return run(w, now, {
    http: (req) => {
      if (!isSb1Request(req)) return w.agg.answer(req);
      return askedBank(req)?.answer(req) ?? Promise.resolve(reply(401, { error: "synthetic" }));
    },
  });
}

/**
 * An earlier run that stored both answers for `acc-001` on the evening before and ended before the import. `text` is
 * the answer with the transactions.
 */
export async function leaveResponse(
  w: World,
  text: string = storedText([item(COFFEE_SB1)], {
    longer: "100",
    from: '"2025-12-09"',
    to: '"2026-03-09"',
  }),
): Promise<void> {
  const day = "2026-03-09" as const;
  await withStore(w.setup, async ({ imports }) => {
    const { revision, state } = okOf(await imports.state("acc-001"));
    expect([null, undefined], "the account has no state yet").toContain(state);
    okOf(
      await imports.commit("acc-001", revision, {
        state: LEFT_STATE,
        putRaw: {
          number: 1,
          document: {
            day,
            transactions: { window: { from: "2025-12-09", to: day }, pages: [text] },
            balances: '{"balance":1200.00,"availableBalance":1200.00,"currencyCode":"NOK"}',
          },
        },
      }),
    );
  });
}
const LEFT_STATE = {
  ...EMPTY_STATE,
  attempts: 1,
  lastAttempt: { at: { day: "2026-03-09", time: "16:05" }, countThatDay: 1 },
  raws: [{ number: 1, day: "2026-03-09" }],
  pendingTransactions: 1,
  pendingBalance: 1,
};

/** Everything that was imported for an account. */
export const importedOf = (w: World, accountId: string) =>
  withStore(w.setup, async ({ imports }) => ({
    records: okOf(await imports.records(accountId)).records.map((r) => r.document as JsonObject),
    balances: okOf(await imports.balances(accountId)),
    events: okOf(await imports.events(accountId, 0)).map((e) => e.document as JsonObject),
  }));
