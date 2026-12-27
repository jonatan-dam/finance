// Shared helpers for the T021 Enable Banking adapter tests (src/adapters/enable-banking/*.test.ts).
// Everything is synthetic: the shared setup of SPEC.md § Synthetic examples (from
// fixtures/adapters/enable-banking/shared-setup.json), a fake HTTP client that records requests and
// answers from scripted replies, a fake clock, a fake sleep that records its waits and moves the clock,
// a log collector, and an RSA key pair generated at test time. No helper touches the network.
// Test code only; nothing here is implementation.
import { generateKeyPairSync, sign as rsaSign, verify as rsaVerify } from "node:crypto";
import * as fc from "fast-check";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { BankConfig, BankProfile, IsoDate } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import { createEnableBankingAdapter } from "../../src/adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import type {
  AccountLink,
  EbError,
  EbLogEntry,
  EbOptions,
  EbResult,
  EnableBankingAdapter,
  HttpClient,
  HttpRequest,
  RawBalances,
  RawTransactions,
  Signer,
} from "../../src/adapters/enable-banking/index.js";
import { readJson } from "./json.js";

// Deterministic property runs: a fixed seed, no time or randomness outside fast-check.
fc.configureGlobal({ seed: 4242, numRuns: 100, includeErrorInReport: true });

// ---- Shared setup (SPEC.md § Synthetic examples) ----

type SharedSetup = {
  options: EbOptions;
  keyId: string;
  link: AccountLink;
  window: { from: IsoDate; to: IsoDate };
  profileId: string;
  profile: BankProfile;
  bank: BankConfig;
  clock: string;
};

const SETUP = readJson(
  "fixtures/adapters/enable-banking/shared-setup.json",
) as unknown as SharedSetup;

export const OPTIONS: EbOptions = SETUP.options;
export const BASE_URL = SETUP.options.baseUrl;
export const KEY_ID = SETUP.keyId;
export const LINK: AccountLink = SETUP.link;
export const WINDOW = SETUP.window;
export const PROFILE_ID = SETUP.profileId;
export const PROFILE: BankProfile = SETUP.profile;
export const BANK: BankConfig = SETUP.bank;
/** "2026-03-01T00:00:00Z" (X1). */
export const CLOCK = SETUP.clock;
export const ACC = LINK.accountId;
export const UID = LINK.uid;
export const RAW_REF = "raw-syn-001";

/** The field list of SPEC.md § Parsing, in the SPEC's order. */
export const SPEC_FIELDS: readonly string[] = [
  "entry_reference",
  "transaction_id",
  "status",
  "booking_date",
  "value_date",
  "transaction_date",
  "amount",
  "currency",
  "credit_debit_indicator",
  "creditor_name",
  "creditor_account",
  "debtor_name",
  "debtor_account",
  "remittance_information",
  "merchant_category_code",
  "balance_after_transaction",
  "exchange_rate",
  "instructed_amount",
  "instructed_currency",
];

/** The six method and path patterns of A3 (paths after `baseUrl`, segments percent-encoded). */
export const ALLOWED_ROUTES: readonly { method: string; path: RegExp }[] = [
  { method: "POST", path: /^\/auth$/ },
  { method: "POST", path: /^\/sessions$/ },
  { method: "GET", path: /^\/sessions\/[^/]+$/ },
  { method: "DELETE", path: /^\/sessions\/[^/]+$/ },
  { method: "GET", path: /^\/accounts\/[^/]+\/transactions$/ },
  { method: "GET", path: /^\/accounts\/[^/]+\/balances$/ },
];

export function profileWith(over: Partial<BankProfile>): BankProfile {
  return { ...PROFILE, ...over };
}

/** A profile without `balance_type` (the key is absent, not undefined). */
export function profileWithout(key: keyof BankProfile): BankProfile {
  const copy: Record<string, unknown> = { ...PROFILE };
  Reflect.deleteProperty(copy, key);
  return copy as BankProfile;
}

// ---- RSA key pair made at test time, and a recording signer ----

const KEYS = generateKeyPairSync("rsa", { modulusLength: 2048 });

export type RecordingSigner = Signer & {
  readonly inputs: Uint8Array[];
  readonly signatures: string[];
};

/** A Signer over the test key pair that records each signing input and base64url signature. */
export function makeSigner(keyId: string = KEY_ID): RecordingSigner {
  const inputs: Uint8Array[] = [];
  const signatures: string[] = [];
  return {
    keyId,
    inputs,
    signatures,
    sign(signingInput: Uint8Array): Promise<Uint8Array> {
      inputs.push(Uint8Array.from(signingInput));
      const signature = rsaSign("sha256", signingInput, KEYS.privateKey);
      signatures.push(signature.toString("base64url"));
      return Promise.resolve(new Uint8Array(signature));
    },
  };
}

// ---- JWT inspection ----

export type DecodedJwt = {
  readonly token: string;
  readonly headerText: string;
  readonly claimsText: string;
  readonly header: unknown;
  readonly claims: Record<string, unknown>;
  readonly signingInput: string;
  readonly signature: string;
};

/** The value of the request's Authorization header, found case-insensitively; exactly one such header. */
export function authorization(req: HttpRequest): string {
  const names = Object.keys(req.headers).filter((k) => k.toLowerCase() === "authorization");
  expect(names, "one Authorization header").toHaveLength(1);
  return req.headers[names[0] ?? ""] ?? "";
}

/** The JWT of a request's `Authorization: Bearer <jwt>` header. */
export function bearer(req: HttpRequest): string {
  const value = authorization(req);
  expect(value).toMatch(/^Bearer [^ ]+$/);
  return value.slice("Bearer ".length);
}

/** Splits a compact JWT; each part must be base64url without padding. */
export function decodeJwt(token: string): DecodedJwt {
  expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  const [h = "", c = "", s = ""] = token.split(".");
  const headerText = Buffer.from(h, "base64url").toString("utf8");
  const claimsText = Buffer.from(c, "base64url").toString("utf8");
  return {
    token,
    headerText,
    claimsText,
    header: JSON.parse(headerText) as unknown,
    claims: JSON.parse(claimsText) as Record<string, unknown>,
    signingInput: `${h}.${c}`,
    signature: s,
  };
}

/** True when the token's RS256 signature verifies with the test public key. */
export function verifiesWithTestKey(token: string): boolean {
  const d = decodeJwt(token);
  return rsaVerify(
    "sha256",
    Buffer.from(d.signingInput, "utf8"),
    KEYS.publicKey,
    Buffer.from(d.signature, "base64url"),
  );
}

// ---- Fake HTTP client ----

export type Reply = Awaited<ReturnType<HttpClient>>;

/** A JSON answer (an object is serialised; a string is sent as is). */
export function reply(
  status: number,
  body: unknown = {},
  headers: Record<string, string> = {},
): Reply {
  return {
    ok: true,
    response: { status, headers, body: typeof body === "string" ? body : JSON.stringify(body) },
  };
}

export function transport(failure: "network" | "timeout"): Reply {
  return { ok: false, failure };
}

/** Body the fake sends for a request no test scripted; tests notice it through request counts. */
export const UNEXPECTED_BODY = '{"error":"TEST_UNEXPECTED_REQUEST"}';

export function pathOf(req: HttpRequest): string {
  return new URL(req.url).pathname;
}

/** "GET /accounts/uid-synth-1/transactions" (raw, still percent-encoded path). */
export function routeOf(req: HttpRequest): string {
  return `${req.method} ${pathOf(req)}`;
}

/**
 * A recording HttpClient. Replies are scripted per route ("METHOD /path", path as sent) and used in
 * order; a request with no scripted reply left gets status 418 with UNEXPECTED_BODY.
 */
export class FakeHttp {
  readonly requests: HttpRequest[] = [];
  private readonly queues = new Map<string, Reply[]>();

  on(route: string, ...replies: Reply[]): this {
    const queue = this.queues.get(route) ?? [];
    queue.push(...replies);
    this.queues.set(route, queue);
    return this;
  }

  readonly client: HttpClient = (req) => {
    this.requests.push(req);
    const next = this.queues.get(routeOf(req))?.shift();
    return Promise.resolve(next ?? reply(418, UNEXPECTED_BODY));
  };

  /** Requests sent to one route. */
  to(route: string): HttpRequest[] {
    return this.requests.filter((r) => routeOf(r) === route);
  }
}

export const TX_ROUTE = `GET /accounts/${UID}/transactions`;
export const BAL_ROUTE = `GET /accounts/${UID}/balances`;
export function txRoute(uid: string): string {
  return `GET /accounts/${uid}/transactions`;
}
export function balRoute(uid: string): string {
  return `GET /accounts/${uid}/balances`;
}

// ---- Fake clock, sleep and log ----

export type Harness = {
  readonly adapter: EnableBankingAdapter;
  readonly http: FakeHttp;
  readonly signer: RecordingSigner;
  readonly clock: { ms: number };
  /** Every `sleep(ms)` call, in order. Each one also moves the fake clock forward by `ms`. */
  readonly sleeps: number[];
  readonly logs: EbLogEntry[];
  readonly options: EbOptions;
};

/** An adapter over the fakes, with the shared options (overridable) and the clock at `clock`. */
export function harness(
  over: { options?: Partial<EbOptions>; clock?: string; http?: FakeHttp; keyId?: string } = {},
): Harness {
  const http = over.http ?? new FakeHttp();
  const signer = makeSigner(over.keyId ?? KEY_ID);
  const clock = { ms: Date.parse(over.clock ?? CLOCK) };
  const sleeps: number[] = [];
  const logs: EbLogEntry[] = [];
  const options: EbOptions = { ...OPTIONS, ...over.options };
  const adapter = createEnableBankingAdapter(
    {
      http: http.client,
      signer,
      now: () => new Date(clock.ms),
      sleep: (ms) => {
        sleeps.push(ms);
        clock.ms += ms;
        return Promise.resolve();
      },
      log: (entry) => {
        logs.push(entry);
      },
    },
    options,
  );
  return { adapter, http, signer, clock, sleeps, logs, options };
}

// ---- Results ----

export function ok<T>(r: EbResult<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error ${JSON.stringify(r.error)}`);
  return r.value;
}

export function err<T>(r: EbResult<T>): EbError {
  if (r.ok) throw new Error("expected an error, got ok");
  return r.error;
}

// ---- Transaction pages (API shapes, synthetic values) ----

export type Item = Record<string, unknown>;

/** A booked NOK debit with a booking date; fields overridable (undefined removes a key). */
export function item(over: Item = {}): Item {
  const base: Item = {
    entry_reference: "ref-syn-1",
    status: "BOOK",
    booking_date: "2026-03-02",
    transaction_amount: { currency: "NOK", amount: "125.50" },
    credit_debit_indicator: "DBIT",
    remittance_information: ["SHOP 1"],
  };
  const merged: Item = { ...base, ...over };
  for (const [k, v] of Object.entries(merged))
    if (v === undefined) Reflect.deleteProperty(merged, k);
  return merged;
}

/** One transactions page as JSON text; `key` undefined leaves `continuation_key` out. */
export function page(items: readonly Item[], key?: string | null): string {
  const body: Record<string, unknown> = { transactions: items };
  if (key !== undefined) body.continuation_key = key;
  return JSON.stringify(body);
}

export function rawTx(pages: readonly string[], window = WINDOW): RawTransactions {
  return { accountId: ACC, window, pages };
}

export function rawBal(body: unknown): RawBalances {
  return { accountId: ACC, body: typeof body === "string" ? body : JSON.stringify(body) };
}

/** X21's balances body. */
export const X21_BALANCES = {
  balances: [
    {
      balance_type: "CLBD",
      balance_amount: { currency: "NOK", amount: "1500.00" },
      reference_date: "2026-03-01",
    },
    {
      balance_type: "ITAV",
      balance_amount: { currency: "NOK", amount: "1200.00" },
      reference_date: "2026-03-01",
    },
  ],
};
