// Helpers for the src/consent-command tests of the SB1 route (T155; src/consent-command/SPEC.md § Login on the
// SB1 route). Test code only; nothing here is the implementation. The real adapter runs on a fake HTTP client that
// plays the bank, and the real store runs in a temporary directory. Every token, id, date and fact is synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import {
  createSb1Login,
  type HttpRequest,
  type Sb1LogEntry,
  type Sb1Login,
  type Sb1LoginOptions,
  type Sb1ReaderOptions,
} from "../../src/adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { BankConfig, Sb1Config } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the module
import {
  refreshSb1Access,
  type Sb1AccessDeps,
  type Sb1AccessError,
} from "../../src/consent-command/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import { type FactIndex, type FactUnit, parseFacts } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { ConsentRepository, Store } from "../../src/store/index.js";
import { consentRows, openConsent } from "./consents.js";
import { docOf, fact, unknownFact, valueOf } from "./facts.js";
import { type JsonObject, readJson } from "./json.js";
import { clientOf, good, type Reply, reply } from "./sb1.js";
import { freshStore, keyK, okOf, openOk, optionsFor } from "./scenarios.js";

// ---- Documents (§ Stored document of an SB1 bank) ----

export type AccessLink = { accountId: string; accountKey: string; matchKey: string | null };
export type AccessCurrent = {
  id: string;
  refreshToken: string | null;
  validUntil: string;
  links: AccessLink[];
};
/** The stored form as the SPEC gives it, mutable for tests. */
export type AccessDoc = {
  route: "sb1";
  current: AccessCurrent | null;
  refreshing: { claim: string; until: string } | null;
  unlinked: { refreshToken: string; validUntil: string } | null;
  mayBeOpen: string[];
};
export type UsedAccessDoc = AccessDoc & { current: AccessCurrent };

/** The ten facts in the order of the table, without `sb1.personal_client.`. The first eight are needed. */
export const NEEDED_KEYS = [
  "api.authorize_url",
  "api.token_url",
  "api.client_authentication",
  "api.login_scope",
  "api.bank_parameter",
  "api.grant_refused_codes",
  "access_token_lifetime",
  "refresh_token_lifetime",
] as const;
export const OPTIONAL_KEYS = ["refresh_rolls_forward", "api.refresh_end_field"] as const;
export type NeededKey = (typeof NEEDED_KEYS)[number];
export type FactKey = NeededKey | (typeof OPTIONAL_KEYS)[number];
/** The four needed facts of § Options of the reader, in the order of the table; `STABLE_KEY` is the fifth there. */
export const READER_NEEDED_KEYS = [
  "api.base_url",
  "api.accept_header",
  "api.accounts_request",
  "api.transactions_request",
] as const;
export const STABLE_KEY = "api.account_id_stable";
export type ReaderKey = (typeof READER_NEEDED_KEYS)[number] | typeof STABLE_KEY;
/** A fact that no code reads (src/adapters/sb1/SPEC.md § Cut lists). A test can still add it to a facts file. */
export const ROW_LIMIT_KEY = "api.row_limit";
export type UnusedKey = typeof ROW_LIMIT_KEY;
export const sb1FactId = (key: FactKey | ReaderKey | UnusedKey): string =>
  `sb1.personal_client.${key}`;

type ValueAndUnit = { readonly value: string; readonly unit: FactUnit };
const FIXTURE = readJson("fixtures/consent-command/sb1.json") as unknown as {
  readonly document: UsedAccessDoc;
  readonly facts: Readonly<Record<FactKey, ValueAndUnit>>;
  readonly options: Sb1LoginOptions;
  readonly readerFacts: Readonly<Record<ReaderKey, ValueAndUnit>>;
  readonly readerOptions: Sb1ReaderOptions;
};

export const SB1_BANK = "bank-a";
/** `ID` of the examples. */
export const ID = "000000000000000000000000000000a1";
/** The end of `A`. */
export const END = "2026-03-21T10:00:00.000Z";
/** The clock of the refresh examples, and the end of a claim made then. */
export const NOW = "2026-03-11T10:00:00.000Z";
export const CLAIM_END = "2026-03-11T10:11:00.000Z";
/** The claim of another process. */
export const OTHER_CLAIM = "c".repeat(32);

/** A fresh copy of the document `A`, with other fields in `current` and in the document. */
export function docA(
  current: Partial<AccessCurrent> = {},
  rest: Partial<Omit<AccessDoc, "current">> = {},
): UsedAccessDoc {
  const a = structuredClone(FIXTURE.document);
  return { ...a, ...rest, current: { ...a.current, ...current } };
}

/** `A` with something in every part of the form. */
export const fullAccess = (): UsedAccessDoc =>
  docA(
    {},
    {
      refreshing: { claim: OTHER_CLAIM, until: CLAIM_END },
      unlinked: { refreshToken: "RT-0", validUntil: "2026-03-30T10:00:00.000Z" },
      mayBeOpen: ["2026-04-02T00:00:00.000Z"],
    },
  );

/** What a `revoke` saves when an access may still be open. */
export const revokedAccess = (...mayBeOpen: string[]): AccessDoc => ({
  route: "sb1",
  current: null,
  refreshing: null,
  unlinked: null,
  mayBeOpen,
});

// ---- Options (§ Options of the login) ----

/** A value with the unit of the setup, a value and a unit, or null when the file does not have the fact. */
export type FactChange = string | ValueAndUnit | null;
export type FactChanges = Partial<Record<FactKey, FactChange>>;

function factList<K extends FactKey | ReaderKey | UnusedKey>(
  setup: Readonly<Record<K, ValueAndUnit>>,
  keys: readonly K[],
  changes: { readonly [key in K]?: FactChange },
): JsonObject[] {
  return keys.flatMap((key): JsonObject[] => {
    const change: FactChange | undefined = changes[key];
    if (change === null) return [];
    const { value, unit } =
      typeof change === "string"
        ? { value: change, unit: setup[key].unit }
        : (change ?? setup[key]);
    const id = sb1FactId(key);
    return [value === "unknown" ? unknownFact(id, unit) : fact(id, { value, unit })];
  });
}

/** The entries of the setup's facts with `changes`, for a facts file. "unknown" makes an unknown fact. */
export const sb1FactList = (changes: FactChanges = {}): JsonObject[] =>
  factList<FactKey>(FIXTURE.facts, [...NEEDED_KEYS, ...OPTIONAL_KEYS], changes);

/** The same for the facts of the reader (T178). */
export type ReaderFactChanges = Partial<Record<ReaderKey | UnusedKey, FactChange>>;
/** The row limit is there only when `changes` has it. */
export function readerFactList(changes: ReaderFactChanges = {}): JsonObject[] {
  const unit = { value: "unknown", unit: "text" } as const;
  return [
    ...factList<ReaderKey>(FIXTURE.readerFacts, [...READER_NEEDED_KEYS, STABLE_KEY], changes),
    ...factList<UnusedKey>({ [ROW_LIMIT_KEY]: unit }, [ROW_LIMIT_KEY], {
      [ROW_LIMIT_KEY]: changes[ROW_LIMIT_KEY] ?? null,
    }),
  ];
}
export const readerFactsWith = (changes: ReaderFactChanges = {}): FactIndex =>
  valueOf(parseFacts(docOf(readerFactList(changes)), "synthetic-facts.json"));

/** The same entries through `parseFacts`. */
export const sb1FactsWith = (changes: FactChanges = {}): FactIndex =>
  valueOf(parseFacts(docOf(sb1FactList(changes)), "synthetic-facts.json"));

/** The options of P1; also those of the refresh examples. */
export const OPTIONS: Sb1LoginOptions = FIXTURE.options;
/** The options of Q1 (T178). */
export const READER_OPTIONS: Sb1ReaderOptions = FIXTURE.readerOptions;

export const SB1_CONFIG: Sb1Config = {
  redirect_url: "https://app.example/consent/callback",
  max_retries: 2,
  retry_backoff_ms: 1000,
  max_pages: 50,
  request_timeout_ms: 10_000,
};

export const sb1Bank = (bankKey?: string): BankConfig => ({
  id: SB1_BANK,
  adapter: "sb1",
  institution: "Synthetic Bank",
  profile: null,
  credentials_ref: "secret:bank-a" as BankConfig["credentials_ref"],
  ...(bankKey === undefined ? {} : { bank_key: bankKey }),
});

// ---- A world for refreshes: one bank, one clock, two processes with a store each ----

/** The secret and other texts of the examples; the test of secrecy replaces them by markers. */
export type Texts = {
  readonly sent: string;
  readonly access: string;
  readonly next: string;
  /** What another process has received (F14). */
  readonly third: string;
  readonly keys: readonly [string, string];
  readonly matchKey: string;
  readonly clientId: string;
  readonly clientSecret: string;
  /** A text that the bank adds to every answer. */
  readonly bankText: string;
};
export const PLAIN: Texts = {
  sent: "RT-1",
  access: "AT-2",
  next: "RT-2",
  third: "RT-3",
  keys: ["K-1", "K-2"],
  matchKey: "m1",
  clientId: "synthetic-client",
  clientSecret: "SECRET-SYNTH",
  bankText: "text of the bank",
};

/** `A` with the texts of `t`. */
export function docWith(
  t: Texts,
  current: Partial<AccessCurrent> = {},
  rest: Partial<Omit<AccessDoc, "current">> = {},
): UsedAccessDoc {
  const links = [
    { accountId: "acc-001", accountKey: t.keys[0], matchKey: t.matchKey },
    { accountId: "acc-002", accountKey: t.keys[1], matchKey: null },
  ];
  return docA({ refreshToken: t.sent, links, ...current }, rest);
}

/** The answer `NEW`; a field that is `undefined` is left out. */
export const newAnswer = (t: Texts = PLAIN, over: Readonly<Record<string, unknown>> = {}): Reply =>
  good({
    access_token: t.access,
    refresh_token: t.next,
    expires_in: undefined,
    note: t.bankText,
    ...over,
  });
/** The answer of F4. */
export const refusal = (t: Texts = PLAIN): Reply =>
  reply(400, { error: "invalid_grant", error_description: t.bankText });

export type Process = "a" | "b";
type SaveError = "storage" | "revision-conflict";

export type AccessWorld = {
  readonly dir: string;
  readonly path: string;
  /** The clock of both processes and of the adapter. */
  readonly clock: { at: string };
  readonly stores: Readonly<Record<Process, Store>>;
  readonly requests: HttpRequest[];
  readonly logs: Sb1LogEntry[];
  readonly sleeps: number[];
  /** What was asked of `randomBytes`, and the hex text of what it gave. */
  readonly randoms: { readonly count: number; readonly hex: string }[];
  /** Every try to save by a refresh, also one that failed. */
  readonly saves: { readonly by: Process; readonly document: AccessDoc }[];
  /** One answer per request; the last one is given again. */
  answers: Reply[];
  /** Runs while a request is open, before its answer. */
  onRequest: (() => void | Promise<void>) | null;
  /** Runs at each reading of the clock by a refresh, before the time is taken; `n` counts from 1. */
  onNow: ((n: number) => void) | null;
  onSleep: (() => void | Promise<void>) | null;
  /** The error of the `n`th try to save by a refresh, counted from 1; null saves. */
  failSave: ((n: number) => SaveError | null) | null;
  deps(process?: Process, over?: Partial<Sb1AccessDeps>): Sb1AccessDeps;
  /** `refreshSb1Access` for `bank-a` by one process. */
  refresh(process?: Process, over?: Partial<Sb1AccessDeps>, consentId?: string): AccessPromise;
  /** The stored document, opened by the test itself; null when there is no row. */
  stored(): unknown;
  revision(): number;
  /** Saves a document at once, as another command would, through the store of process b. */
  saveAsOther(document: unknown): Promise<void>;
};
type AccessPromise = ReturnType<typeof refreshSb1Access>;
export type AccessResult = Awaited<AccessPromise>;

export type WorldSetup = {
  /** What the store holds for `bank-a`; null for nothing. */
  readonly document?: object | null;
  readonly texts?: Texts;
  readonly options?: Partial<Sb1LoginOptions>;
  readonly at?: string;
};

/** The setup of the refresh examples: the store holds `A`, the clock stands at NOW, the answer is `NEW`. */
export async function accessWorld(setup: WorldSetup = {}): Promise<AccessWorld> {
  const texts = setup.texts ?? PLAIN;
  const { dir, path, store } = await freshStore();
  const stores = { a: store, b: await openOk(optionsFor(dir)) };
  const clock = { at: setup.at ?? NOW };
  const now = () => new Date(clock.at);
  let clockReads = 0;

  const row = () => consentRows(path).find((r) => r.bankId === SB1_BANK);
  const consentsOf = (by: Process): ConsentRepository => ({
    get: (bankId) => stores[by].consents.get(bankId),
    bankIds: () => stores[by].consents.bankIds(),
    save(bankId, revision, document) {
      w.saves.push({ by, document: structuredClone(document) as AccessDoc });
      const kind = w.failSave?.(w.saves.length) ?? null;
      if (kind !== null) return Promise.resolve({ ok: false, error: { kind } });
      return stores[by].consents.save(bankId, revision, document);
    },
  });

  const login: Sb1Login = createSb1Login(
    {
      async http(request) {
        w.requests.push(request);
        const answer = w.answers.length > 1 ? w.answers.shift() : w.answers[0];
        if (answer === undefined) throw new Error("test: no answer is prepared");
        await w.onRequest?.();
        return answer;
      },
      client: clientOf(texts.clientId, texts.clientSecret),
      now,
      log: (entry) => {
        w.logs.push(entry);
      },
    },
    { ...OPTIONS, ...setup.options },
  );

  const w: AccessWorld = {
    dir,
    path,
    clock,
    stores,
    requests: [],
    logs: [],
    sleeps: [],
    randoms: [],
    saves: [],
    answers: [newAnswer(texts)],
    onRequest: null,
    onNow: null,
    onSleep: null,
    failSave: null,
    deps: (process = "a", over = {}) => ({
      consents: consentsOf(process),
      login,
      now: () => {
        clockReads += 1;
        w.onNow?.(clockReads);
        return now();
      },
      sleep: async (ms) => {
        w.sleeps.push(ms);
        await w.onSleep?.();
      },
      randomBytes: (count) => {
        // Different at every call; the first byte is below 16, so a hex text without its zeros is noticed.
        const bytes = new Uint8Array(count).fill(0xe0 + w.randoms.length);
        bytes[0] = w.randoms.length;
        w.randoms.push({ count, hex: Buffer.from(bytes).toString("hex") });
        return bytes;
      },
      ...over,
    }),
    refresh: (process = "a", over = {}, consentId = ID) =>
      refreshSb1Access(w.deps(process, over), SB1_BANK, consentId),
    stored() {
      const r = row();
      if (r === undefined) return null;
      const text = openConsent(keyK(), SB1_BANK, r.revision, r.blob);
      if (text === null) throw new Error("test: the stored document does not open");
      return JSON.parse(text) as unknown;
    },
    revision: () => row()?.revision ?? 0,
    async saveAsOther(document) {
      const { revision } = okOf(await stores.b.consents.get(SB1_BANK));
      okOf(await stores.b.consents.save(SB1_BANK, revision, document));
    },
  };
  const document = setup.document === undefined ? docWith(texts) : setup.document;
  if (document !== null) await w.saveAsOther(document);
  return w;
}

/** A result as plain data, to compare with `granted` and `refused`: exactly its keys, and the token that it gives. */
export function plain(result: AccessResult): unknown {
  if (!result.ok) return result;
  const { accessToken, ...rest } = result.value;
  return { ok: true, value: { ...rest, token: accessToken() } };
}
export const granted = (
  id: string,
  validUntil: string = END,
  token: string = PLAIN.access,
  until = "2026-03-11T10:05:00.000Z",
) => ({
  ok: true,
  value: {
    token,
    accessTokenUntil: new Date(until),
    consent: { id, validUntil: new Date(validUntil) },
  },
});
export const refused = (error: Sb1AccessError) => ({ ok: false, error });
