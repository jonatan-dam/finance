// Plays a sequence of refreshes and commands of two processes for an SB1 bank, with the command `give` among them, and
// checks § Invariants of this section (src/consent-command/SPEC.md § Login on the SB1 route) at every save, request and
// end of a run (T178). Test code only; nothing here is the implementation. The processes take turns at every read, save,
// request, question and wait. The fake bank keeps its own list of logins and tokens, so what holds is judged by what the
// bank gave and by the stored document, never by what the command says. Every value is synthetic.
//
// The commands open their store themselves, so a test file mocks `src/store/index.js` with `storeWith` around it.
import { AsyncLocalStorage } from "node:async_hooks";
import * as fc from "fast-check";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import { createSb1Login } from "../../src/adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/consent-command
import {
  readBankConsent,
  readSb1Consent,
  refreshSb1Access,
} from "../../src/consent-command/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { ConsentRepository, openStore, Store } from "../../src/store/index.js";
import { docD, emptyDoc, type StoredDoc } from "./consent-command.js";
import {
  type Asked,
  BANK,
  CODE,
  type Ran,
  REDIRECT,
  reply,
  saveAsOther,
  withoutRoute,
  withStore,
} from "./consent-give.js";
import {
  type AccessCurrent,
  type AccessDoc,
  docA,
  END,
  ID,
  OPTIONS,
  type Process,
  refusal,
  SB1_BANK,
} from "./consent-sb1.js";
import { CHECK, docIn, LIST_CALL, runSb1, sb1World, TOKEN_CALL } from "./consent-sb1-commands.js";
import { docB, FIRST_DAY, GIVE, listOf, runGive } from "./consent-sb1-give.js";
import type { JsonObject } from "./json.js";
import { clientOf, failure, type Reply } from "./sb1.js";
import { okOf } from "./scenarios.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const CLAIM_MS = 660_000;
const CONFIGURED = ["acc-001", "acc-002"];
/** More questions than this are answered with null, so that every run ends. */
const MAX_QUESTIONS = 16;
/** A change is tried three times. */
const TRIES = 3;

// ---- The store of the commands ----

export type StoreHooks = {
  wrap: ((consents: ConsentRepository) => ConsentRepository) | null;
  /** Every store that was opened, so that those of an ended process are closed too. */
  readonly opened: Store[];
};
export const storeHooks = (): StoreHooks => ({ wrap: null, opened: [] });

/** `openStore` with `hooks.wrap` around the consents. */
export const storeWith =
  (hooks: StoreHooks, real: typeof openStore): typeof openStore =>
  async (options) => {
    const opened = await real(options);
    if (!opened.ok || hooks.wrap === null) return opened;
    const store = opened.value;
    hooks.opened.push(store);
    const consents = hooks.wrap(store.consents);
    const value = new Proxy(store, {
      get(target, key) {
        if (key === "consents") return consents;
        const member: unknown = Reflect.get(target, key, target);
        return typeof member === "function" ? (member.bind(target) as unknown) : member;
      },
    });
    return { ok: true, value };
  };

// ---- The plan of a sequence ----

const ARGS = {
  status: ["status"],
  check: CHECK,
  revoke: ["revoke", SB1_BANK],
  forget: ["revoke", "--forget", SB1_BANK],
} as const;
type Other = keyof typeof ARGS;
/** "other": the test saves a document of the other route. */
type By = Other | "give" | "refresh" | "other";
type Step = { readonly kind: By } | { readonly kind: "wait"; readonly ms: number };

/** What fails, at the `n`th request, save, reading of the stop signal or call of a `give`. */
export type Fault =
  | "unsent"
  | "lost"
  | "malformed"
  | "503"
  | "refused"
  | "save"
  | "saves"
  | "stop"
  | "throw"
  | "crash-request"
  | "crash-save";

const kinds = (weight: number, ...list: readonly By[]) => ({
  weight,
  arbitrary: fc.constantFrom(...list).map((kind): Step => ({ kind })),
});
const step: fc.Arbitrary<Step> = fc.oneof(
  kinds(6, "give"),
  kinds(3, "refresh", "check"),
  kinds(3, "revoke", "forget", "status"),
  kinds(1, "other"),
  {
    weight: 2,
    arbitrary: fc
      .constantFrom(1, MINUTE, CLAIM_MS - 1, CLAIM_MS, 5 * DAY, 20 * DAY)
      .map((ms): Step => ({ kind: "wait", ms })),
  },
);
const steps = fc.array(step, { minLength: 1, maxLength: 4 });

type Listed = { readonly key: number; readonly currency: string | null; readonly owner: boolean };
/** An account key of 0 stands for an account without a key. */
const listed: fc.Arbitrary<Listed> = fc.record({
  key: fc.nat({ max: 4 }),
  currency: fc.oneof(
    { weight: 6, arbitrary: fc.constant("NOK") },
    { weight: 1, arbitrary: fc.constantFrom("EUR", null) },
  ),
  owner: fc.oneof(
    { weight: 6, arbitrary: fc.constant(true) },
    { weight: 1, arbitrary: fc.constant(false) },
  ),
});
const list = fc.record({
  accounts: fc.oneof(
    { weight: 3, arbitrary: fc.uniqueArray(listed, { maxLength: 4, selector: ({ key }) => key }) },
    {
      weight: 2,
      arbitrary: fc.constant([1, 2].map((key): Listed => ({ key, currency: "NOK", owner: true }))),
    },
  ),
  errors: fc.boolean(),
});
const mostly = <const T>(value: T, ...rest: readonly T[]): fc.Arbitrary<T> =>
  fc.oneof(
    { weight: 8, arbitrary: fc.constant(value) },
    { weight: 1, arbitrary: fc.constantFrom(...rest) },
  );
const answers = <T>(one: fc.Arbitrary<T>) => fc.array(one, { minLength: 4, maxLength: 12 });

export const planWith = (...faults: readonly [Fault, ...Fault[]]) =>
  fc.record({
    a: steps,
    b: steps,
    picks: fc.array(fc.nat({ max: 1 }), { minLength: 8, maxLength: 40 }),
    first: fc.boolean(),
    replaces: fc.boolean(),
    rollsForward: fc.boolean(),
    endsEarlier: fc.boolean(),
    stable: fc.constantFrom("yes", "no", "unknown"),
    lists: fc.tuple(list, list),
    pastes: answers(mostly("good", "other", "refused", "no-code", null)),
    links: answers(
      fc.oneof(
        { weight: 6, arbitrary: fc.constantFrom("1", "2") },
        { weight: 3, arbitrary: fc.constantFrom("s", "", "x", "3", null) },
      ),
    ),
    ends: answers(mostly("save", "n", "x", null)),
    fault: fc.option(
      fc.record({ at: fc.constantFrom(...faults), n: fc.integer({ min: 1, max: 8 }) }),
      { freq: 4 },
    ),
  });
export type Plan =
  ReturnType<typeof planWith> extends fc.Arbitrary<infer T> ? Omit<T, "fault"> & PlanFault : never;
type PlanFault = { readonly fault: { readonly at: Fault; readonly n: number } | null };

/** What occurred in all sequences, so that no check is empty. */
export const newCounts = () => ({
  firstUsed: 0,
  renewed: 0,
  linksChanged: 0,
  notUsed: 0,
  refusedAtStart: 0,
  conflict: 0,
  cleaned: 0,
  noteRemoved: 0,
  noteStayed: 0,
  givesOverlap: 0,
  duringRefresh: 0,
  coveredByEnd: 0,
  listAsked: 0,
  checked: 0,
  revoked: 0,
  forgotten: 0,
  savedWhileRevoked: 0,
  otherForgotten: 0,
  newToken: 0,
  refusedToken: 0,
  newId: 0,
  newestToken: 0,
  claimsSeen: 0,
  agreed: 0,
});
export type Counts = ReturnType<typeof newCounts>;

type Doc = AccessDoc | StoredDoc;
const isAccess = (doc: Doc): doc is AccessDoc => "route" in doc;
const currentOf = (doc: Doc): AccessCurrent | null => (isAccess(doc) ? doc.current : null);
const unlinkedOf = (doc: Doc): string | null =>
  isAccess(doc) ? (doc.unlinked?.refreshToken ?? null) : null;
const notesOf = (doc: Doc): readonly string[] => (isAccess(doc) ? doc.mayBeOpen : []);
const tokensIn = (doc: Doc): string[] =>
  [currentOf(doc)?.refreshToken, unlinkedOf(doc)].filter((t) => typeof t === "string");
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** One command or refresh of one process. */
type Run = {
  readonly by: By;
  readonly process: Process;
  saves: number;
  /** Saves that failed with `storage`, and those that found another revision. */
  failed: number;
  crowded: number;
  posts: number;
  questions: number;
  stopped: boolean;
  /** The number of the login that the bank gave to this `give`. */
  login: number | null;
  /** Its note, while no forget and no document of the other route has taken it out of the store. */
  noted: boolean;
  /** Step 6 was saved, and then a document of the other route. */
  used: boolean;
  replaced: boolean;
  /** Ends the process here: what waits for this never goes on. */
  readonly end: () => Promise<never>;
};

/** Plays one plan in a world of its own. */
export async function play(p: Plan, seen: Counts, hooks: StoreHooks): Promise<void> {
  hooks.wrap = null;
  const otherDoc = docA({ refreshToken: "RT-OTHER" });
  const w = await sb1World({
    config: withoutRoute,
    doc: p.first ? null : docB(),
    others: { [BANK]: otherDoc },
    facts: { refresh_rolls_forward: p.rollsForward ? "yes" : "no" },
    readerFacts: { "api.account_id_stable": p.stable },
    ...(p.first ? { at: FIRST_DAY } : {}),
  });
  const doc = () => docIn(w) as Doc;
  const now = () => Date.parse(w.clock.at);
  const later = (ms: number) => new Date(now() + ms).toISOString();
  const faultAt = (n: number): Fault | null => (p.fault?.n === n ? p.fault.at : null);
  /** What failed first in a save or a request. A command handles an exception there, so it is kept for the end. */
  const failed: unknown[] = [];
  const kept = <T>(check: () => T): T => {
    try {
      return check();
    } catch (error) {
      failed.push(error);
      throw error;
    }
  };

  // ---- Turns ----
  const who = new AsyncLocalStorage<Run>();
  const waiting: (() => void)[] = [];
  const turn = () => new Promise<void>((resolve) => waiting.push(resolve));
  const running = new Set<Run>();

  // ---- The bank: it knows which login a refresh token belongs to ----
  const loginOf = new Map([["RT-1", 0]]);
  /** By login: the end that the app counts, and the newest token. The first is there before the sequence starts. */
  const ends = [p.first ? "" : END];
  const newest = ["RT-1"];
  const valid = new Set(p.first ? [] : ["RT-1"]);
  /** The logins with a refused token, and those that a forget has taken out of the document. */
  const refused = new Set<number>();
  const forgotten = new Set<number>();
  const grants: { sent: string; got: string }[] = [];
  const numberOf = (token: string): number => {
    const number = loginOf.get(token);
    if (number === undefined) throw new Error("a token that the bank never gave");
    return number;
  };

  /** **No login without a word.** */
  function expectKnown(): void {
    if (p.rollsForward) return;
    const stored = doc();
    for (const [number, end] of ends.entries()) {
      if (end === "" || Date.parse(end) <= now()) continue;
      if (refused.has(number) || forgotten.has(number)) continue;
      if (currentOf(stored)?.validUntil === end) continue;
      const latest = Math.max(...notesOf(stored).map((t) => Date.parse(t)));
      expect(latest, `the end of login ${String(number)}`).toBeGreaterThanOrEqual(Date.parse(end));
      seen.coveredByEnd += 1;
    }
  }

  // ---- Every save, and what holds for each ----
  type Entry = { readonly by: By; readonly clears: boolean; readonly loggedIn: boolean };
  const history: Entry[] = [];
  const claims = new Map<Process, { claim: string; until: string; index: number }>();
  const ids = new Map([[ID, 0]]);
  const refusedOf = new Map<string, string>();
  /** A `revoke` or a forget has ended with exit code 0, and no login has followed. */
  let revoked = false;
  let tries = 0;

  /** A change by a refresh, of an import or of the check. */
  function recordRefresh(before: Doc, after: Doc): void {
    if (!isAccess(after)) throw new Error("a refresh saved another route");
    // Before it there can be the empty document that a forget has left, which counts as empty for both routes.
    if (!isAccess(before)) expect(before).toEqual(emptyDoc());
    expect(unlinkedOf(after) === null || unlinkedOf(after) === unlinkedOf(before)).toBe(true);
    const [old, next] = [currentOf(before), after.current];
    expect(next?.links).toEqual(old?.links);
    if (old === null || next === null) return;
    if (next.refreshToken === null && old.refreshToken !== null) {
      expect(refused).toContain(numberOf(old.refreshToken));
      refusedOf.set(old.id, old.refreshToken);
      seen.refusedToken += 1;
    } else if (next.refreshToken !== old.refreshToken) {
      const sent = old.refreshToken ?? refusedOf.get(old.id);
      expect(grants).toContainEqual({ sent, got: next.refreshToken });
      seen.newToken += 1;
    }
    expect(next.id !== old.id).toBe(Date.parse(next.validUntil) > Date.parse(old.validUntil));
    if (next.id === old.id) return;
    expect(ids.has(next.id)).toBe(false);
    ids.set(next.id, ids.get(old.id) ?? -1);
    seen.newId += 1;
  }

  /** A change by a `give`: only step 6 touches `current` and the claim. */
  function recordGive(run: Run, before: Doc, after: Doc): void {
    if (!isAccess(after)) throw new Error("give saved another route");
    if (!isAccess(before)) expect(before).toEqual(emptyDoc());
    expect(run.used).toBe(false);
    if (run.saves === 1) {
      // The note comes before the login, and is later than any end that the login can get.
      expect(run.login).toBeNull();
      expect(Date.parse(after.mayBeOpen.at(-1) ?? "")).toBeGreaterThan(
        now() + (OPTIONS.refreshTokenDays - 1) * DAY,
      );
      run.noted = true;
    }
    if (same(currentOf(before), after.current)) {
      expect(after.refreshing).toEqual(isAccess(before) ? before.refreshing : null);
      if (run.login === null && run.saves > 1) seen.noteRemoved += 1;
      if (unlinkedOf(before) !== null && unlinkedOf(after) === null) seen.cleaned += 1;
      return;
    }
    const { current } = after;
    if (current === null || run.login === null) throw new Error("give used no login");
    run.used = true;
    expect([after.refreshing, after.unlinked]).toEqual([null, null]);
    expect(current.refreshToken).toBe(newest[run.login]);
    expect(unlinkedOf(before)).toBe(current.refreshToken);
    expect(current.validUntil).toBe(ends[run.login]);
    expect(ids.has(current.id)).toBe(false);
    ids.set(current.id, run.login);
    // Each link is of a configured account and of an account in NOK that the bank has listed for this login.
    const offered = listOfLogin(run.login)
      .accounts.filter(({ key, currency, owner }) => key > 0 && currency === "NOK" && owner)
      .map(({ key }) => `K-${String(key)}`);
    for (const { accountId, accountKey, matchKey } of current.links) {
      expect(CONFIGURED).toContain(accountId);
      expect(offered).toContain(accountKey);
      expect(matchKey).toBe(p.stable === "yes" ? accountKey : null);
    }
    const earlier = currentOf(before);
    seen[earlier === null ? "firstUsed" : "renewed"] += 1;
    if (earlier !== null && !same(earlier.links, current.links)) seen.linksChanged += 1;
  }

  function record(run: Run | null, by: By, before: Doc): void {
    const after = doc();
    expect(JSON.stringify(after)).not.toContain("AT-");
    expect(by).not.toBe("status");
    if (run !== null) run.saves += 1;
    if (run !== null && by === "give") recordGive(run, before, after);
    else if (by === "refresh" || by === "check") recordRefresh(before, after);
    const had = tokensIn(before);
    const loggedIn =
      by === "other" || (by === "give" && tokensIn(after).some((t) => !had.includes(t)));
    const step6 = by === "give" && run?.used === true;
    const clears = by === "other" || by === "revoke" || by === "forget" || step6;
    history.push({ by, clears, loggedIn });

    if (by === "forget" || by === "other") {
      for (const number of ends.keys()) forgotten.add(number);
      for (const other of running) other.noted = false;
      for (const other of running) if (by === "other" && other.used) other.replaced = true;
    }
    // Step 4 of a `give` puts its login in the document, also after a forget.
    const unlinked = unlinkedOf(after);
    if (by === "give" && loggedIn && unlinked !== null) forgotten.delete(numberOf(unlinked));

    if (loggedIn) revoked = false;
    if (revoked) {
      expect(tokensIn(after)).toEqual([]);
      seen.savedWhileRevoked += 1;
    }
    // One of the other route that is not empty is replaced by a forget only.
    if (!isAccess(before) && before.current !== null) {
      expect(["forget", "other"]).toContain(by);
      if (by === "forget") seen.otherForgotten += 1;
    }
    if (!clears) expect(currentOf(after)?.links).toEqual(currentOf(before)?.links);
    const current = currentOf(after);
    if (current !== null && current.refreshToken !== null && !p.rollsForward)
      expect(current.validUntil).toBe(ends[numberOf(current.refreshToken)]);
    const claim = isAccess(after) ? after.refreshing : null;
    if (claim !== null && claim.claim !== (isAccess(before) ? before.refreshing?.claim : null)) {
      expect(["refresh", "check"]).toContain(by);
      if (run !== null) claims.set(run.process, { ...claim, index: history.length });
    }
    expectKnown();
  }

  hooks.wrap = (consents) => ({
    bankIds: () => consents.bankIds(),
    async get(bankId) {
      if (who.getStore() !== undefined) await turn();
      return consents.get(bankId);
    },
    async save(bankId, revision, document) {
      const run = who.getStore();
      if (run === undefined) return consents.save(bankId, revision, document);
      await turn();
      expect(bankId).toBe(SB1_BANK);
      tries += 1;
      if (faultAt(tries) === "save" || (p.fault?.at === "saves" && tries >= p.fault.n)) {
        run.failed += 1;
        return { ok: false, error: { kind: "storage" } };
      }
      const before = doc();
      const saved = await consents.save(bankId, revision, document);
      if (!saved.ok) run.crowded += 1;
      else
        kept(() => {
          record(run, run.by, before);
        });
      if (faultAt(tries) === "crash-save") await run.end();
      return saved;
    },
  });

  // ---- The answers of the bank ----
  const listOfLogin = (number: number) => p.lists[number % 2 === 0 ? 0 : 1];
  const tokens = (access: string, next: string | null): Reply =>
    reply(200, {
      access_token: access,
      token_type: "Bearer",
      ...(next === null ? {} : { refresh_token: next }),
    });

  function exchanged(run: Run, end: string): Reply {
    const number = newest.length;
    const token = `RT-L${String(number)}`;
    newest.push(token);
    ends.push(end);
    loginOf.set(token, number);
    // Whether a new login ends the earlier ones is unknown (fact `sb1.personal_client.api.new_login_effect`).
    if (p.endsEarlier) valid.clear();
    valid.add(token);
    run.login = number;
    if (!run.noted) forgotten.add(number);
    return tokens(`AT-L${String(number)}`, token);
  }

  function refreshed(sent: string): Reply {
    const number = numberOf(sent);
    if (!valid.has(sent)) {
      refused.add(number);
      return refusal();
    }
    const got = p.replaces ? `RT-N${String(grants.length + 1)}` : sent;
    if (p.replaces) valid.delete(sent);
    valid.add(got);
    loginOf.set(got, number);
    newest[number] = got;
    grants.push({ sent, got });
    return tokens(`AT-N${String(grants.length)}`, p.replaces ? got : null);
  }

  const accountsOf = (number: number): Reply => {
    const { accounts, errors } = listOfLogin(number);
    const body = accounts.map(
      ({ key, currency, owner }): JsonObject => ({
        ...(key === 0 ? {} : { key: `K-${String(key)}` }),
        name: `Example ${String(key)}`,
        accountNumber: `0000000000${String(key)}`,
        ...(owner ? { owner: { note: "text of the bank" } } : {}),
        ...(currency === null ? {} : { currencyCode: currency }),
      }),
    );
    return listOf(body, errors ? { errors: ["text of the bank"] } : {});
  };

  /** What holds when a refresh token is sent. */
  function expectClaimed(run: Run): void {
    const own = claims.get(run.process);
    if (own === undefined) throw new Error("a refresh without a claim");
    // While the own claim counts and no command has cleared it, the store holds it: no other process sends.
    const cleared = history.slice(own.index).some(({ clears }) => clears);
    if (now() >= Date.parse(own.until) || cleared) return;
    expect(doc()).toMatchObject({ refreshing: { claim: own.claim } });
    seen.claimsSeen += 1;
  }

  /** The request of the run that is asking, answered as if nothing fails. */
  function answerTo(run: Run, body: string, bearer: string): () => Reply {
    if (w.agg.calls.at(-1) === LIST_CALL) {
      const { login } = run;
      if (run.by !== "give" || login === null)
        throw new Error("a request for a list without a login");
      expect(bearer).toBe(`Bearer AT-L${String(login)}`);
      // Step 4 was saved. Only another login, a revoke or a forget can have taken its token out since.
      expect(run.saves).toBeGreaterThanOrEqual(2);
      seen.listAsked += 1;
      return () => accountsOf(login);
    }
    run.posts += 1;
    expect(run.posts).toBe(1);
    const form = new URLSearchParams(body);
    if (run.by === "give") {
      expect([form.get("grant_type"), form.get("code")]).toEqual(["authorization_code", CODE]);
      // Its note is the one change that it has saved.
      expect(run.saves).toBe(1);
      if (run.noted)
        expect(Math.max(...notesOf(doc()).map((t) => Date.parse(t)))).toBeGreaterThanOrEqual(
          now() + OPTIONS.refreshTokenDays * DAY,
        );
      // The end counts from the request, whenever the answer comes.
      const end = later(OPTIONS.refreshTokenDays * DAY);
      return () => exchanged(run, end);
    }
    expect(["refresh", "check"]).toContain(run.by);
    expect(form.get("grant_type")).toBe("refresh_token");
    expectClaimed(run);
    return () => refreshed(form.get("refresh_token") ?? "");
  }

  let requests = 0;
  let calls = 0;
  /** True at the call of a `give` that throws. */
  const throws = (run: Run): boolean => {
    if (run.by === "give") calls += 1;
    return run.by === "give" && faultAt(calls) === "throw";
  };
  w.agg.on.other = async () => {
    const run = who.getStore();
    const request = w.agg.requests.at(-1);
    if (run === undefined || request === undefined) throw new Error("a request of no run");
    const bearer = Object.entries(request.headers).find(
      ([k]) => k.toLowerCase() === "authorization",
    );
    const forList = w.agg.calls.at(-1) === LIST_CALL;
    const answer = kept(() => answerTo(run, request.body ?? "", bearer?.[1] ?? ""));
    requests += 1;
    const fault = faultAt(requests);
    const boom = throws(run);
    await turn();
    if (fault === "unsent") return failure("network");
    if (fault === "503") return reply(503);
    if (fault === "refused" && run.by === "give") return forList ? reply(401) : refusal();
    const given = kept(answer);
    kept(expectKnown);
    await turn();
    if (fault === "crash-request") await run.end();
    if (boom) throw new Error("synthetic exception");
    if (fault === "lost") return failure("timeout");
    return fault === "malformed" ? reply(200, "not json") : given;
  };

  // ---- The runs ----
  let randoms = 0;
  async function refresh(store: Store): Promise<void> {
    const login = createSb1Login(
      {
        http: (request) => w.agg.answer(request),
        client: clientOf("synthetic-client", "SECRET-SYNTH"),
        now: () => new Date(w.clock.at),
      },
      { ...OPTIONS, refreshRollsForward: p.rollsForward },
    );
    const randomBytes = (count: number) => new Uint8Array(count).fill(0xa0 + (randoms += 1));
    const deps = { consents: store.consents, login, now: () => new Date(w.clock.at) };
    const id = currentOf(doc())?.id ?? ID;
    await refreshSb1Access({ ...deps, sleep: turn, randomBytes }, SB1_BANK, id);
  }

  const talk = { pastes: 0, links: 0, ends: 0 };
  const next = <T>(name: keyof typeof talk, from: readonly T[]): T =>
    from[talk[name]++ % from.length] as T;
  function answerOf({ prompt, hidden, state }: Asked): string | null {
    if (hidden) {
      const paste = next("pastes", p.pastes);
      const texts = {
        good: `${REDIRECT}?state=${state}&code=${CODE}`,
        other: `${REDIRECT}?state=x${state}&code=${CODE}`,
        refused: `${REDIRECT}?state=${state}&error=x`,
        "no-code": `${REDIRECT}?state=${state}`,
      };
      return paste === null ? null : texts[paste];
    }
    if (!prompt.endsWith("n starts again: ")) return next("links", p.links);
    const end = next("ends", p.ends);
    return end === "save" ? (prompt.includes("\nyes saves") ? "yes" : "y") : end;
  }

  let readings = 0;
  let bytes = 0;
  async function giveRun(run: Run): Promise<void> {
    for (const other of running) {
      if (other !== run && other.by === "give") seen.givesOverlap += 1;
      if (other.by === "refresh" || other.by === "check") seen.duringRefresh += 1;
    }
    const ran: Ran = await runGive(w, [], {
      args: GIVE,
      sleep: turn,
      stopped: () => {
        readings += 1;
        run.stopped ||= faultAt(readings) === "stop";
        return run.stopped;
      },
      randomBytes: (count) => {
        if (throws(run)) throw new Error("synthetic exception");
        bytes += 1;
        return new Uint8Array(count).fill(bytes);
      },
      answer: async (asked) => {
        run.questions += 1;
        const boom = throws(run);
        await turn();
        if (boom) throw new Error("synthetic exception");
        return run.questions > MAX_QUESTIONS ? null : answerOf(asked);
      },
    });
    const text = [...ran.out, ...ran.err].join("\n");
    expect(text).not.toMatch(/[AR]T-/);
    expect(ran.calls.filter((call) => call === TOKEN_CALL).length).toBeLessThanOrEqual(1);
    if (ran.said.includes(`${SB1_BANK}: not saved: conflict`)) seen.conflict += 1;
    if (ran.code === 1) {
      expect([ran.calls, run.saves, run.failed, run.crowded]).toEqual([[], 0, 0, 0]);
      seen.refusedAtStart += 1;
      return;
    }
    // `recordGive` has seen that nothing but step 6 changed `current`.
    if (!run.replaced) expect(ran.code).toBe(run.used ? 0 : 2);
    if (!run.used) seen.notUsed += 1;
    if (ran.calls.length > 0 && run.saves === 1) seen.noteStayed += 1;
    if (run.login !== null && run.failed === 0 && run.crowded < TRIES)
      expect(unlinkedOf(doc())).not.toBe(`RT-L${String(run.login)}`);
  }

  async function command(run: Run, kind: Other): Promise<void> {
    const start = history.length;
    const ran = await runSb1(w, ARGS[kind], { sleep: turn });
    if (kind === "check") {
      expect([[], [TOKEN_CALL]]).toContainEqual(ran.calls);
      if (ran.out.join("\n").includes("checked, active")) seen.checked += 1;
    } else expect(ran.calls).toEqual([]);
    if (kind === "status") expect(run.saves).toBe(0);
    if (kind !== "revoke" && kind !== "forget") return;
    if (ran.code !== 0 || history.slice(start).some(({ loggedIn }) => loggedIn)) return;
    expect(tokensIn(doc())).toEqual([]);
    revoked = true;
    seen[kind === "revoke" ? "revoked" : "forgotten"] += 1;
  }

  async function start(by: Exclude<By, "other">, process: Process, store: Store): Promise<void> {
    let ended: () => void = () => undefined;
    const died = new Promise<void>((resolve) => {
      ended = resolve;
    });
    const run: Run = {
      by,
      process,
      saves: 0,
      failed: 0,
      crowded: 0,
      posts: 0,
      questions: 0,
      stopped: false,
      login: null,
      noted: false,
      used: false,
      replaced: false,
      end: () => {
        ended();
        return new Promise<never>(() => undefined);
      },
    };
    running.add(run);
    const work = who.run(run, () =>
      by === "refresh" ? refresh(store) : by === "give" ? giveRun(run) : command(run, by),
    );
    await Promise.race([work, died]);
    running.delete(run);
  }

  /** Between the note and the save of the login the clock moves by minutes only: the note has one day to spare. */
  function wait(ms: number): void {
    const inExchange = [...running].some(({ by, questions }) => by === "give" && questions > 0);
    w.clock.at = later(inExchange ? Math.min(ms, CLAIM_MS) : ms);
  }

  async function process(name: Process, store: Store): Promise<void> {
    for (const s of p[name]) {
      await turn();
      if (s.kind === "wait") wait(s.ms);
      else if (s.kind === "other") {
        const before = doc();
        saveAsOther(w.setup, () => docD(), SB1_BANK);
        record(null, "other", before);
      } else await start(s.kind, name, store);
    }
  }

  // The stores of the refreshes stay open all the time, so a command that leaves its own open is still noticed.
  const played = withStore(w.setup, (a) =>
    withStore(w.setup, async (b) => {
      await a.consents.get(SB1_BANK);
      await b.consents.get(SB1_BANK);
      let ended = false;
      const all = Promise.all([process("a", a), process("b", b)]).finally(() => {
        ended = true;
      });
      all.catch(() => undefined);
      const isEnded = () => ended;
      for (let i = 0; ; i += 1) {
        await new Promise(setImmediate);
        if (isEnded()) break;
        const pick = (p.picks[i % p.picks.length] ?? 0) % Math.max(waiting.length, 1);
        waiting.splice(pick, 1)[0]?.();
      }
      await all;
      expectKnown();
      // Both readers see the same consent, but the second gives none for a document of the other route.
      const any = okOf(await readBankConsent(a.consents, SB1_BANK, CONFIGURED));
      const sb1 = okOf(await readSb1Consent(a.consents, SB1_BANK, CONFIGURED));
      expect(sb1.consent).toEqual(isAccess(doc()) ? any.consent : null);
      if (sb1.consent !== null) seen.agreed += 1;
    }),
  );
  try {
    await played;
  } catch (error) {
    if (failed.length === 0) throw error;
  } finally {
    hooks.wrap = null;
    // A process that has ended leaves its store open.
    for (const store of hooks.opened.splice(0)) store.close();
  }
  if (failed.length > 0) throw failed[0];

  const waited = [...p.a, ...p.b].reduce((sum, s) => sum + (s.kind === "wait" ? s.ms : 0), 0);
  const current = currentOf(doc());
  const login = ids.get(current?.id ?? "") ?? -1;
  if (p.fault === null && waited < CLAIM_MS && current !== null && !refused.has(login)) {
    expect(current.refreshToken).toBe(newest[login]);
    seen.newestToken += 1;
  }
  // The document of the other bank, and the only two kinds of request.
  expect(docIn(w, BANK)).toEqual(otherDoc);
  for (const { url, method } of w.agg.requests)
    expect([`POST ${OPTIONS.tokenUrl}`, "GET https://api.example/syn/accounts?all=true"]).toContain(
      `${method} ${url}`,
    );
}
