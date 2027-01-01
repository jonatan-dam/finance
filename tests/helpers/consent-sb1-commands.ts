// Helpers for the tests of `status`, `status --check`, `revoke` and `revoke --forget` for an SB1 bank (T156;
// src/consent-command/SPEC.md § The commands for an SB1 bank, § Details of status and revoke, § Synthetic examples of
// this section, "Commands without a login"), and the answers of the fake bank that `give` needs too (T178; the runs of
// `give` are in consent-sb1-give.ts). Test code only; nothing here is the implementation. It puts the setup of
// those examples on the "world" of consent-give.ts: the fake bank answers `POST /token` there. Every value is synthetic.
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import {
  allDocs,
  type Answer,
  BANK,
  give,
  type GiveOptions,
  OPEN_THIS,
  putSecret,
  type Ran,
  type Reply,
  type Setup,
  stored,
  withBankA,
  world,
  type World,
  type WorldOptions,
  writeFacts,
} from "./consent-give.js";
import {
  type AccessDoc,
  docWith,
  type FactChanges,
  newAnswer,
  NOW,
  PLAIN,
  type ReaderFactChanges,
  readerFactList,
  SB1_BANK,
  sb1FactList,
  type Texts,
} from "./consent-sb1.js";
import { consentRows } from "./consents.js";
import type { JsonObject } from "./json.js";

export const CHECK = ["status", "--check"];
export const TOKEN_CALL = "POST /token";
/** The request for the list of accounts (T178). */
export const LIST_CALL = "GET /syn/accounts";
/** The end of `A` as the SPEC shows it in Europe/Oslo. */
export const SHOWN = "2026-03-21 11:00";
export const AFTER_END = "2026-03-25T10:00:00.000Z";

/** Texts that no line and no file of the store may hold (SL12). The claims are found by `claimsIn`. */
export const MARKED: Texts = {
  sent: "sentmark-sl12x",
  access: "accessmark-sl12x",
  next: "nextmark-sl12x",
  third: "thirdmark-sl12x",
  keys: ["kkkkkk-mark-1", "kkkkkk-mark-2"],
  matchKey: "mmmmmm-mark",
  clientId: "clientmark-sl12x",
  clientSecret: "ssssss-mark",
  bankText: "textmark-sl12x",
};
const textsOf = ({ keys, ...rest }: Texts): string[] => [...keys, ...Object.values(rest)];

// ---- Lines ----

export const linked = (bankId: string = SB1_BANK, word = "linked"): string[] =>
  (bankId === BANK ? ["acc-003", "acc-004"] : ["acc-001", "acc-002"]).map(
    (id) => `${bankId}: ${id} ${word}`,
  );
export const notLinked = (bankId?: string): string[] => linked(bankId, "not linked");
export const lasts = (bankId: string = SB1_BANK, shown = SHOWN): string =>
  `${bankId}: access that the app no longer uses may last until ${shown}; end it at the bank by hand`;
export const otherRoute = (bankId: string = SB1_BANK): string =>
  `${bankId}: what is stored is for the other route; remove it with revoke --forget`;
export const checkFailed = (kind: string, bankId: string = SB1_BANK): string =>
  `${bankId}: check failed: ${kind}`;
/** The lines of T1. */
export const USABLE = [`${SB1_BANK}: usable until ${SHOWN}`, ...linked()];
/** The lines of T2 and of T5. */
export const NO_CONSENT = [`${SB1_BANK}: no consent`, ...notLinked()];
export const REFUSED = [`${SB1_BANK}: expired on 2026-03-11 11:00`, ...linked()];

/** The lines about one bank. */
export const about = (lines: readonly string[], bankId: string = SB1_BANK): string[] =>
  lines.filter((line) => line.startsWith(`${bankId}: `));

// ---- The world of the examples ----

/** Puts `adapters.sb1` in a config document. */
export function withSb1Settings(doc: JsonObject): void {
  (doc.adapters as JsonObject).sb1 = {
    redirect_url: "https://app.example/consent/callback",
    max_retries: 2,
    retry_backoff_ms: 1000,
    max_pages: 50,
    request_timeout_ms: 10_000,
  };
}

export type Sb1WorldOptions = Omit<WorldOptions, "doc" | "marked"> & {
  /** What the store holds for `bank-a`: `A` by default, null for nothing. */
  readonly doc?: object | null;
  readonly texts?: Texts;
  readonly facts?: FactChanges;
  readonly at?: string;
  /** What the bank answers; may change the world first. `NEW` by default. */
  readonly answer?: (w: World) => Reply;
  readonly readerFacts?: ReaderFactChanges;
  /** What the bank answers to an exchange and to the request for the list of accounts (T178); may change the world first. */
  readonly exchange?: BankAnswer;
  readonly list?: BankAnswer;
};
export type BankAnswer = (w: World) => Reply | Promise<Reply>;

/** A world with every claim that was in the store before or after a run, or at a request. */
export type Sb1World = World & { readonly claims: Set<string> };

/** The claims in the stored documents of all banks, opened by the test itself. A document that does not open has none. */
const claimsIn = (setup: Setup): string[] =>
  allDocs(setup).flatMap((doc) => {
    const claim = (doc as unknown as Partial<AccessDoc> | null)?.refreshing?.claim;
    return typeof claim === "string" ? [claim] : [];
  });

/** `bank-a` with two accounts before `bank-b`, the facts and the secret of both, and the clock of the examples. */
export async function sb1World(o: Sb1WorldOptions = {}): Promise<Sb1World> {
  const texts = o.texts ?? PLAIN;
  const doc = o.doc === undefined ? docWith(texts) : o.doc;
  const w = await world({
    ...o,
    doc: undefined,
    config: (config) => {
      withBankA("acc-001", "acc-002")(config);
      withSb1Settings(config);
      o.config?.(config);
    },
    others: { ...(doc === null ? {} : { [SB1_BANK]: doc }), ...o.others },
  });
  putSb1Facts(w.setup, o.facts, o.readerFacts);
  putClient(w.setup, texts);
  w.clock.at = o.at ?? NOW;
  const claims = new Set<string>();
  w.agg.on.other = () => {
    // The claim of a refresh is in the store now, and usually gone when the run ends.
    for (const claim of claimsIn(w.setup)) claims.add(claim);
    if (w.agg.calls.at(-1) === LIST_CALL && o.list !== undefined) return o.list(w);
    const form = new URLSearchParams(w.agg.requests.at(-1)?.body ?? "");
    if (form.get("grant_type") === "authorization_code" && o.exchange !== undefined)
      return o.exchange(w);
    return o.answer === undefined ? newAnswer(texts) : o.answer(w);
  };
  return Object.assign(w, { claims });
}

export const putSb1Facts = (
  setup: Setup,
  changes: FactChanges = {},
  ofReader: ReaderFactChanges = {},
): void => {
  writeFacts(setup, (facts) => [...facts, ...sb1FactList(changes), ...readerFactList(ofReader)]);
};
export const putClient = (setup: Setup, t: Texts = PLAIN, name: string = SB1_BANK): string =>
  putSecret(setup, name, `${t.clientId}\n${t.clientSecret}\n`);
export const removeClient = (setup: Setup): void => {
  rmSync(join(setup.secretsDir, SB1_BANK), { force: true });
};

/** The stored document of a bank of either route, opened by the test itself. */
export const docIn = (w: World, bankId: string = SB1_BANK): unknown => stored(w.setup, bankId).doc;
/** Every row as it is in the file, to see that nothing was written. */
export const rowsOf = (w: World): unknown => consentRows(w.setup.storePath);

/**
 * Runs a command and checks what holds for each: no line but the bank's address, and no prompt, holds a text of `texts` or
 * a claim, and no file of the store directory holds a claim, or with markers a text of `texts` (a short plain text can be
 * in sealed bytes by chance).
 */
export async function runSb1(
  w: Sb1World,
  args: readonly string[],
  o: GiveOptions & { readonly texts?: Texts; readonly answers?: readonly Answer[] } = {},
): Promise<Ran> {
  const { texts = PLAIN, answers = [], ...options } = o;
  const noteClaims = (): void => {
    for (const claim of claimsIn(w.setup)) w.claims.add(claim);
  };
  noteClaims();
  const ran = await give(w, answers, { args, interactive: args[0] === "give", ...options });
  noteClaims();
  const lines = [...ran.out.filter((_, i) => ran.out[i - 1] !== OPEN_THIS), ...ran.err];
  for (const text of [...textsOf(texts), ...w.claims])
    expect([...lines, ...ran.prompts].filter((l) => l.includes(text))).toEqual([]);
  expectSealed(w, [...(texts === PLAIN ? [] : textsOf(texts)), ...w.claims]);
  return ran;
}

/** No file of the store directory holds one of these texts as UTF-8. */
export function expectSealed(w: World, sealed: readonly string[]): void {
  const names = readdirSync(w.setup.dataDir);
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) {
    const bytes = readFileSync(join(w.setup.dataDir, name));
    expect(sealed.filter((text) => bytes.includes(text, 0, "utf8"))).toEqual([]);
  }
}

/**
 * A `stopped` that calls `act` once, at the `n`th reading, and never stops. The first reading is the last step of the
 * start; in `revoke` that is right after the document was loaded.
 */
export function atReading(n: number, act: () => void): () => boolean {
  let readings = 0;
  return () => {
    readings += 1;
    if (readings === n) act();
    return false;
  };
}
