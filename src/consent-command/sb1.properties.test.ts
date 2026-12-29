// T155 consent command: property tests of the SB1 route (src/consent-command/SPEC.md § Invariants of this section,
// all but the one about status, revoke and revoke --forget). Two processes, each with its own open store, take turns
// at every read, save, request and wait. A fake bank replaces the refresh token or not, and any one request or save
// fails. What `give` and `revoke` would save is saved by the test. Deterministic: a fixed seed.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { StoredDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccessDoc,
  accessWorld,
  docA,
  ID,
  OPTIONS,
  type Process,
  refusal,
  SB1_BANK,
} from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { clientOf, failure, type Reply, reply } from "../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { createSb1Login, type HttpRequest } from "../adapters/sb1/index.js";
import type { ConsentRepository } from "../store/index.js";
import { readBankConsent, readSb1Consent } from "./index.js";

installGuards();

/** Property runs use a real SQLite file; they get an explicit time limit. */
const SLOW = 120_000;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** The claim lasts 660000 ms (§ Getting an access token). */
const CLAIM_MS = 660_000;

// ---- Sequences of two processes ----

type Step =
  | { readonly kind: "refresh" | "give" | "revoke" }
  /** The clock moves on, also for the other process. */
  | { readonly kind: "wait"; readonly ms: number };

const step: fc.Arbitrary<Step> = fc.oneof(
  { weight: 7, arbitrary: fc.constant({ kind: "refresh" } as const) },
  { weight: 1, arbitrary: fc.constantFrom({ kind: "give" }, { kind: "revoke" }) },
  {
    weight: 3,
    arbitrary: fc
      .constantFrom(1, MINUTE, 6 * MINUTE, CLAIM_MS - 1, CLAIM_MS, 12 * MINUTE, 5 * DAY, 20 * DAY)
      .map((ms) => ({ kind: "wait", ms }) as const),
  },
);
const steps = fc.array(step, { minLength: 1, maxLength: 5 });

const plan = fc.record({
  a: steps,
  b: steps,
  /** Which of the waiting processes goes on, turn after turn. */
  picks: fc.array(fc.nat({ max: 1 }), { minLength: 8, maxLength: 40 }),
  replaces: fc.boolean(),
  rollsForward: fc.boolean(),
  /** The `n`th request or try to save fails; `lost`: the bank handles the request and its
   * answer gets lost; `saves`: every save from the `n`th on fails. */
  fault: fc.option(
    fc.record({
      at: fc.constantFrom("unsent", "lost", "503", "save", "saves"),
      n: fc.integer({ min: 1, max: 6 }),
    }),
    { freq: 3 },
  ),
});
type Plan = typeof plan extends fc.Arbitrary<infer T> ? T : never;

/** Lets one process go on at a time, from one turn to its next one. */
function turnTaker(picks: readonly number[]) {
  const waiting: (() => void)[] = [];
  return {
    turn: () => new Promise<void>((resolve) => waiting.push(resolve)),
    run: async (processes: readonly Promise<void>[]): Promise<void> => {
      const state = { ended: false };
      const all = Promise.all(processes).finally(() => {
        state.ended = true;
      });
      // A process that throws ends the loop; the error comes out at the end.
      all.catch(() => undefined);
      for (let i = 0; ; i += 1) {
        // Everything that can run without a turn has run after this.
        await new Promise(setImmediate);
        if (state.ended) break;
        const pick = (picks[i % picks.length] ?? 0) % Math.max(waiting.length, 1);
        waiting.splice(pick, 1)[0]?.();
      }
      await all;
    },
  };
}

/** One saved document, with the one before it. */
type Saved = {
  readonly by: "refresh" | "give" | "revoke";
  readonly process: Process;
  readonly before: AccessDoc;
  readonly after: AccessDoc;
};
type Grant = { readonly sent: string; readonly got: string; readonly access: string };

/** A bank that knows its refresh tokens; `login` tells which login a token belongs to. */
function fakeBank(replaces: boolean) {
  const login = new Map([["RT-1", 0]]);
  const newest = new Map([[0, "RT-1"]]);
  const valid = new Set(["RT-1"]);
  const grants: Grant[] = [];
  const refusals: string[] = [];
  return {
    newest,
    grants,
    refusals,
    logIn(): { token: string; number: number } {
      const number = newest.size;
      const token = `RT-L${String(number)}`;
      login.set(token, number);
      newest.set(number, token);
      valid.add(token);
      return { token, number };
    },
    answer(request: HttpRequest): Reply {
      const sent = new URLSearchParams(request.body ?? "").get("refresh_token") ?? "";
      if (!valid.has(sent)) {
        refusals.push(sent);
        return refusal();
      }
      const n = String(grants.length + 1);
      const got = replaces ? `RT-N${n}` : sent;
      const number = login.get(sent) ?? -1;
      if (replaces) valid.delete(sent);
      valid.add(got);
      login.set(got, number);
      newest.set(number, got);
      grants.push({ sent, got, access: `AT-${n}` });
      return reply(200, {
        access_token: `AT-${n}`,
        token_type: "Bearer",
        ...(replaces ? { refresh_token: got } : {}),
      });
    },
  };
}

/** What occurred in all runs, so that no check is empty. */
const newCounts = () => ({
  granted: 0,
  busy: 0,
  conflict: 0,
  "consent-expired": 0,
  "refresh-failed": 0,
  "not-saved": 0,
  "no-consent": 0,
  storage: 0,
  newId: 0,
  refusedToken: 0,
  newestToken: 0,
  claimsSeen: 0,
});

async function play(p: Plan, seen: ReturnType<typeof newCounts>): Promise<void> {
  const w = await accessWorld();
  const { turn, run } = turnTaker(p.picks);
  const bank = fakeBank(p.replaces);
  const history: Saved[] = [];
  const claims = { a: new Set<string>(), b: new Set<string>() };
  const logins = new Map([[ID, 0]]);
  let lastLogin = Date.parse("2026-03-01T10:00:00Z");
  let requests = 0;
  let tries = 0;
  const now = () => Date.parse(w.clock.at);
  const doc = () => w.stored() as AccessDoc;
  const later = (ms: number) => new Date(now() + ms).toISOString();

  function save(by: Saved["by"], process: Process, before: AccessDoc): void {
    const after = doc();
    history.push({ by, process, before, after });
    expect(JSON.stringify(after)).not.toContain("AT-");
    const { current } = after;
    if (current !== null && !p.rollsForward)
      expect(Date.parse(current.validUntil)).toBeLessThanOrEqual(
        lastLogin + OPTIONS.refreshTokenDays * DAY,
      );
  }

  /** What `give` or `revoke` saves at the end, in one go. */
  async function command(kind: "give" | "revoke", process: Process): Promise<void> {
    await turn();
    const before = doc();
    const old = before.current;
    const mayBeOpen =
      old !== null && old.refreshToken !== null && Date.parse(old.validUntil) > now()
        ? [...before.mayBeOpen, old.validUntil]
        : before.mayBeOpen;
    let current: AccessDoc["current"] = null;
    if (kind === "give") {
      const { token, number } = bank.logIn();
      const id = String(number).padStart(32, "0");
      lastLogin = now();
      logins.set(id, number);
      current = docA({
        id,
        refreshToken: token,
        validUntil: later(OPTIONS.refreshTokenDays * DAY),
      }).current;
    }
    await w.saveAsOther({ ...before, current, refreshing: null, mayBeOpen });
    save(kind, process, before);
  }

  async function refresh(process: Process): Promise<void> {
    const { consents } = w.stores[process];
    await turn();
    const read = okOf(await readSb1Consent(consents, SB1_BANK, []));
    const id = read.consent?.id ?? ID;
    let sent = 0;

    const turning: ConsentRepository = {
      ...consents,
      async get(bankId) {
        await turn();
        return consents.get(bankId);
      },
      async save(bankId, revision, document) {
        await turn();
        tries += 1;
        const { at, n } = p.fault ?? { at: null, n: 0 };
        if ((at === "save" && tries === n) || (at === "saves" && tries >= n))
          return { ok: false, error: { kind: "storage" } };
        const before = doc();
        const saved = await consents.save(bankId, revision, document);
        if (saved.ok) {
          save("refresh", process, before);
          const claim = doc().refreshing?.claim;
          // A claim that was not there before is the one of this process.
          if (claim !== undefined && claim !== before.refreshing?.claim) claims[process].add(claim);
        }
        return saved;
      },
    };
    /** The claim that this process has saved last, and whether a `give` or `revoke` has cleared it since. */
    const ownClaim = () => {
      const at = history.findLastIndex((h) => claims[process].has(h.after.refreshing?.claim ?? ""));
      const refreshing = history[at]?.after.refreshing;
      if (refreshing === null || refreshing === undefined)
        throw new Error("a request without a claim");
      return { ...refreshing, cleared: history.slice(at + 1).some((h) => h.by !== "refresh") };
    };

    const login = createSb1Login(
      {
        async http(request) {
          await turn();
          sent += 1;
          requests += 1;
          const n = requests;
          expect(request.method).toBe("POST");
          expect(request.url).toBe(OPTIONS.tokenUrl);
          const own = ownClaim();
          // While the own claim counts and no command has cleared it, the store holds it: no other process sends.
          if (now() < Date.parse(own.until) && !own.cleared) {
            expect(doc().refreshing?.claim).toBe(own.claim);
            seen.claimsSeen += 1;
          }
          const fault = p.fault?.n === n ? p.fault.at : null;
          if (fault === "unsent") return failure("network");
          if (fault === "503") return reply(503);
          const answer = bank.answer(request);
          await turn();
          return fault === "lost" ? failure("timeout") : answer;
        },
        client: clientOf("synthetic-client", "SECRET-SYNTH"),
        now: () => new Date(w.clock.at),
      },
      { ...OPTIONS, refreshRollsForward: p.rollsForward },
    );
    const result = await w.refresh(process, { consents: turning, login, sleep: turn }, id);
    expect(sent).toBeLessThanOrEqual(1);
    if (!result.ok) {
      const { kind } = result.error;
      if (kind === "stored-invalid") throw new Error("a document is not valid");
      seen[kind] += 1;
      return;
    }
    seen.granted += 1;
    expect(sent).toBe(1);
    // The refresh token that goes with the access token was saved by this process, with the consent of the result.
    const access = result.value.accessToken();
    const grant = bank.grants.find((g) => g.access === access);
    const mine = history.filter((h) => h.by === "refresh" && h.process === process).at(-1);
    expect(grant).toBeDefined();
    expect(mine?.after.current?.refreshToken).toBe(grant?.got);
    expect(result.value.consent).toStrictEqual({
      id: mine?.after.current?.id,
      validUntil: new Date(mine?.after.current?.validUntil ?? ""),
    });
  }

  const process = async (name: Process): Promise<void> => {
    for (const s of p[name]) {
      if (s.kind === "refresh") await refresh(name);
      else if (s.kind === "wait") {
        await turn();
        w.clock.at = later(s.ms);
      } else await command(s.kind, name);
    }
  };
  await run([process("a"), process("b")]);

  // ---- Every change that a refresh has saved ----
  /** The token that each id had when the bank refused it. */
  const refusedOf = new Map<string, string>();
  for (const { by, before, after } of history) {
    const [old, next] = [before.current, after.current];
    if (by !== "refresh") continue;
    if (old === null || next === null) {
      expect(next).toEqual(old);
      continue;
    }
    expect(next.links).toEqual(old.links);
    if (next.refreshToken === null && old.refreshToken !== null) {
      expect(bank.refusals).toContain(old.refreshToken);
      refusedOf.set(old.id, old.refreshToken);
      seen.refusedToken += 1;
    } else if (next.refreshToken !== old.refreshToken) {
      const sent = old.refreshToken ?? refusedOf.get(old.id);
      expect(bank.grants).toContainEqual(
        expect.objectContaining({ sent, got: next.refreshToken }) as Grant,
      );
    }
    // The id changes exactly when the end becomes later, and then to one that no login has had.
    expect(next.id !== old.id).toBe(Date.parse(next.validUntil) > Date.parse(old.validUntil));
    if (next.id !== old.id) {
      expect(logins.has(next.id)).toBe(false);
      logins.set(next.id, logins.get(old.id) ?? -1);
      seen.newId += 1;
    }
  }

  // Without a lost answer, a failed save or a claim that has run out, the newest token of the login is stored.
  const waited = [...p.a, ...p.b].reduce((sum, s) => sum + (s.kind === "wait" ? s.ms : 0), 0);
  const { current } = doc();
  if (p.fault === null && waited < CLAIM_MS && current !== null) {
    expect(current.refreshToken).toBe(bank.newest.get(logins.get(current.id) ?? -1));
    if (bank.grants.length > 0) seen.newestToken += 1;
  }
}

describe("Invariants of the stored access: sequences of two processes that take turns", () => {
  it(
    "no older token, no access token without its refresh token in the store, one request at a time, and the rules of validUntil and id",
    async () => {
      const seen = newCounts();
      await fc.assert(
        fc.asyncProperty(plan, async (p) => {
          await play(p, seen);
        }),
        { seed: 155_002, numRuns: 400 },
      );
      for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
    },
    SLOW,
  );
});

// ---- Reading: any valid document of either route ----

const instant = fc
  .date({ min: new Date(0), max: new Date("2100-01-01T00:00:00Z"), noInvalidDate: true })
  .map((date) => date.toISOString());
const hex = fc.stringMatching(/^[0-9a-f]{32}$/);
const token = fc.stringMatching(/^[!-~]{1,40}$/);
const name = fc.oneof(
  fc.constantFrom("acc-001", "acc-002", "__proto__", "constructor", " "),
  fc.string({ minLength: 1 }),
);
const names = fc.integer({ min: 1, max: 4 }).chain((count) => {
  const list = fc.uniqueArray(name, { minLength: count, maxLength: count });
  return fc.tuple(list, list);
});
const matchKey = fc.option(fc.string());

const accessDocument: fc.Arbitrary<AccessDoc> = fc
  .record({
    current: fc.option(
      fc
        .record({ id: hex, refreshToken: fc.option(token), validUntil: instant, names, matchKey })
        .map(({ names: [ids, keys], matchKey: key, ...rest }) => ({
          ...rest,
          links: ids.map((accountId, i) => ({
            accountId,
            accountKey: keys[i] ?? "",
            matchKey: key,
          })),
        })),
      { freq: 5 },
    ),
    refreshing: fc.option(fc.record({ claim: hex, until: instant })),
    unlinked: fc.option(fc.record({ refreshToken: token, validUntil: instant })),
    mayBeOpen: fc.array(instant, { maxLength: 3 }),
  })
  .map(({ current, refreshing, ...rest }) => ({
    route: "sb1",
    current,
    refreshing: current === null ? null : refreshing,
    ...rest,
  }));

const aggregatorDocument: fc.Arbitrary<StoredDoc> = fc
  .record({
    current: fc.option(
      fc
        .record({ id: hex, validUntil: instant, names, matchKey })
        .map(({ names: [ids, uids], matchKey: key, ...rest }) => ({
          ...rest,
          sessionId: "S-1",
          links: ids.map((accountId, i) => ({ accountId, uid: uids[i] ?? "", matchKey: key })),
        })),
      { freq: 5 },
    ),
    toEnd: fc.array(instant, { maxLength: 1 }),
    mayBeOpen: fc.array(instant, { maxLength: 2 }),
  })
  .map(({ toEnd, ...rest }) => ({
    ...rest,
    toEnd: toEnd.map((validUntil) => ({ sessionId: "S-0", validUntil })),
  }));

describe("Invariant: every valid document of either route", () => {
  it(
    "readBankConsent and readSb1Consent agree on consent, but the second gives null for an aggregator bank; nothing changes",
    async () => {
      const { path, store } = await freshStore();
      const { consents } = store;
      const seen = { access: 0, aggregator: 0, none: 0, links: 0 };
      let revision = 0;
      const document = fc.oneof(accessDocument, aggregatorDocument);
      await fc.assert(
        fc.asyncProperty(document, fc.array(name, { maxLength: 4 }), async (saved, others) => {
          revision = okOf(await consents.save(SB1_BANK, revision, saved));
          const before = dumpStore(path);
          const ids = [...others, ...(saved.current?.links ?? []).map((l) => l.accountId)];
          const any = okOf(await readBankConsent(consents, SB1_BANK, ids));
          const sb1 = okOf(await readSb1Consent(consents, SB1_BANK, ids));
          expect(dumpStore(path)).toEqual(before);

          const { current } = saved;
          expect(any.consent).toStrictEqual(
            current === null ? null : { id: current.id, validUntil: new Date(current.validUntil) },
          );
          if (current === null) seen.none += 1;
          if (!("route" in saved)) {
            expect(sb1).toStrictEqual({ consent: null, links: [] });
            seen.aggregator += 1;
            return;
          }
          seen.access += 1;
          expect(sb1.consent).toStrictEqual(any.consent);
          expect(any.links).toEqual([]);
          const links = new Map(saved.current?.links.map((l) => [l.accountId, l.accountKey]));
          expect(sb1.links).toStrictEqual(
            [...new Set(ids)].flatMap((accountId) => {
              const accountKey = links.get(accountId);
              return accountKey === undefined ? [] : [{ accountId, accountKey }];
            }),
          );
          seen.links += sb1.links.length;
        }),
        { seed: 155_003, numRuns: 200 },
      );
      for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
    },
    SLOW,
  );

  it(
    "refreshSb1Access never changes one of the other route, or the document of another bank",
    async () => {
      const w = await accessWorld({ document: null });
      const { consents } = w.stores.b;
      const seen = { sameId: 0, none: 0, otherBank: 0 };
      let revision = 0;
      let bankB = 0;
      await fc.assert(
        fc.asyncProperty(aggregatorDocument, accessDocument, async (other, access) => {
          // The other bank has a document of this route, which a refresh of `bank-a` could mistake for its own.
          bankB = okOf(await consents.save("bank-b", bankB, access));
          revision = okOf(await consents.save(SB1_BANK, revision, other));
          const before = dumpStore(w.path);
          const id = other.current?.id ?? access.current?.id ?? ID;
          expect(await w.refresh("a", {}, id)).toStrictEqual({
            ok: false,
            error: { kind: "no-consent" },
          });
          expect(dumpStore(w.path)).toEqual(before);
          seen[other.current === null ? "none" : "sameId"] += 1;

          // With A in the store the refresh is made, and only the row of `bank-a` changes.
          revision = okOf(await consents.save(SB1_BANK, revision, docA()));
          expect((await w.refresh()).ok).toBe(true);
          expect(w.revision()).toBe(revision + 2);
          revision = w.revision();
          expect(okOf(await consents.get("bank-b"))).toEqual({ revision: bankB, document: access });
          seen.otherBank += 1;
        }),
        { seed: 155_004, numRuns: 100 },
      );
      for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
    },
    SLOW,
  );
});
