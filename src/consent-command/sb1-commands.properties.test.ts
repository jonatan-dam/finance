// T156 consent command: the property tests of § Invariants of this section (src/consent-command/SPEC.md § Login on the SB1
// route) with `status`, `status --check`, `revoke` and `revoke --forget` in the sequences. Two processes take turns at
// every read, save, request and wait; any one request or save fails. What a `give` would save is saved by the test, and
// so is a document of the other route. The commands open their store themselves, so the turns are put around the
// repository that `openStore` gives. Deterministic: a fixed seed.
import { AsyncLocalStorage } from "node:async_hooks";
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD, emptyDoc, type StoredDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { BANK, saveAsOther, withoutRoute, withStore } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccessDoc,
  docA,
  ID,
  OPTIONS,
  type Process,
  refusal,
  SB1_BANK,
} from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CHECK,
  docIn,
  runSb1,
  sb1World,
  TOKEN_CALL,
} from "../../tests/helpers/consent-sb1-commands.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { clientOf, failure, type Reply, reply } from "../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { createSb1Login } from "../adapters/sb1/index.js";
import type * as StoreModule from "../store/index.js";
import type { ConsentRepository, Store } from "../store/index.js";
import { refreshSb1Access } from "./index.js";

const hooks = vi.hoisted(() => ({
  wrap: null as ((consents: ConsentRepository) => ConsentRepository) | null,
}));
vi.mock("../store/index.js", async (original) => {
  const real = await original<typeof StoreModule>();
  const openStore: typeof real.openStore = async (options) => {
    const opened = await real.openStore(options);
    if (!opened.ok || hooks.wrap === null) return opened;
    const store = opened.value;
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
  return { ...real, openStore };
});

afterEach(() => {
  hooks.wrap = null;
  removeTempDirs();
});

const SLOW = 180_000;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const CLAIM_MS = 660_000;

const ARGS = {
  status: ["status"],
  check: CHECK,
  revoke: ["revoke", SB1_BANK],
  forget: ["revoke", "--forget", SB1_BANK],
} as const;
type Command = keyof typeof ARGS;
/** "give" and "other": the test saves a new login, or a document of the other route. */
type By = Command | "refresh" | "give" | "other";
type Step = { readonly kind: By } | { readonly kind: "wait"; readonly ms: number };
const kinds = (weight: number, ...list: readonly By[]) => ({
  weight,
  arbitrary: fc.constantFrom(...list).map((kind): Step => ({ kind })),
});
const step: fc.Arbitrary<Step> = fc.oneof(
  kinds(5, "check"),
  kinds(3, "refresh", "give"),
  kinds(3, "status", "revoke", "forget"),
  kinds(1, "other"),
  {
    weight: 2,
    arbitrary: fc
      .constantFrom(1, MINUTE, CLAIM_MS - 1, CLAIM_MS, 5 * DAY, 20 * DAY)
      .map((ms): Step => ({ kind: "wait", ms })),
  },
);
const steps = fc.array(step, { minLength: 1, maxLength: 4 });
const plan = fc.record({
  a: steps,
  b: steps,
  picks: fc.array(fc.nat({ max: 1 }), { minLength: 8, maxLength: 40 }),
  replaces: fc.boolean(),
  rollsForward: fc.boolean(),
  fault: fc.option(
    fc.record({
      at: fc.constantFrom("unsent", "lost", "503", "save", "saves"),
      n: fc.integer({ min: 1, max: 5 }),
    }),
    { freq: 3 },
  ),
});
type Plan = typeof plan extends fc.Arbitrary<infer T> ? T : never;

type Doc = AccessDoc | StoredDoc;
const isAccess = (doc: Doc): doc is AccessDoc => "route" in doc;
const tokensIn = (doc: Doc): unknown[] =>
  isAccess(doc) ? [doc.current?.refreshToken, doc.unlinked?.refreshToken].filter(Boolean) : [];

/** What occurred in all runs, so that no check is empty. */
const newCounts = () => ({
  checked: 0,
  checkFailed: 0,
  notActive: 0,
  revoked: 0,
  forgotten: 0,
  notSaved: 0,
  otherRefused: 0,
  otherForgotten: 0,
  newToken: 0,
  refusedToken: 0,
  newId: 0,
  newestToken: 0,
  claimsSeen: 0,
  savedWhileRevoked: 0,
});

async function play(p: Plan, seen: ReturnType<typeof newCounts>): Promise<void> {
  hooks.wrap = null;
  const other = docA({ refreshToken: "RT-OTHER" });
  const w = await sb1World({
    config: withoutRoute,
    others: { [BANK]: other },
    facts: { refresh_rolls_forward: p.rollsForward ? "yes" : "no" },
  });
  const doc = () => docIn(w) as Doc;
  const now = () => Date.parse(w.clock.at);
  const later = (ms: number) => new Date(now() + ms).toISOString();

  // ---- Turns ----
  const who = new AsyncLocalStorage<{ readonly process: Process; readonly by: By }>();
  const waiting: (() => void)[] = [];
  const turn = () => new Promise<void>((resolve) => waiting.push(resolve));

  // ---- Every save, and what holds for each ----
  const history: { by: By; before: Doc; after: Doc }[] = [];
  const claims = new Map<Process, { claim: string; until: string; index: number }>();
  let lastLogin = Date.parse("2026-03-01T10:00:00Z");
  /** A `revoke` or a forget has ended with exit code 0, and no login has followed. */
  let revoked = false;
  let tries = 0;
  function record(by: By, process: Process, before: Doc): void {
    const after = doc();
    history.push({ by, before, after });
    expect(JSON.stringify(after)).not.toContain("AT-");
    expect(by).not.toBe("status");
    if (revoked) {
      expect(tokensIn(after)).toEqual([]);
      seen.savedWhileRevoked += 1;
    }
    // One of the other route that is not empty is replaced by a forget only.
    if (!isAccess(before) && before.current !== null) {
      expect(["forget", "give", "other"]).toContain(by);
      if (by === "forget") seen.otherForgotten += 1;
    }
    if (!isAccess(after)) return;
    const { current, refreshing } = after;
    if (current !== null && !p.rollsForward)
      expect(Date.parse(current.validUntil)).toBeLessThanOrEqual(
        lastLogin + OPTIONS.refreshTokenDays * DAY,
      );
    if (
      refreshing !== null &&
      refreshing.claim !== (isAccess(before) ? before.refreshing?.claim : null)
    )
      claims.set(process, { ...refreshing, index: history.length });
  }
  hooks.wrap = (consents) => ({
    bankIds: () => consents.bankIds(),
    async get(bankId) {
      if (who.getStore() !== undefined) await turn();
      return consents.get(bankId);
    },
    async save(bankId, revision, document) {
      const actor = who.getStore();
      if (actor === undefined) return consents.save(bankId, revision, document);
      await turn();
      expect(bankId).toBe(SB1_BANK);
      tries += 1;
      const { at, n } = p.fault ?? { at: null, n: 0 };
      if ((at === "save" && tries === n) || (at === "saves" && tries >= n))
        return { ok: false, error: { kind: "storage" } };
      const before = doc();
      const saved = await consents.save(bankId, revision, document);
      if (saved.ok) record(actor.by, actor.process, before);
      return saved;
    },
  });

  // ---- The bank: it knows which login a refresh token belongs to ----
  const loginOf = new Map([["RT-1", 0]]);
  const newest = ["RT-1"];
  const valid = new Set(["RT-1"]);
  const grants: { sent: string; got: string }[] = [];
  const refusals: string[] = [];
  let requests = 0;
  const bank = (sent: string): Reply => {
    if (!valid.has(sent)) {
      refusals.push(sent);
      return refusal();
    }
    const n = String(grants.length + 1);
    const got = p.replaces ? `RT-N${n}` : sent;
    if (p.replaces) valid.delete(sent);
    valid.add(got);
    const number = loginOf.get(sent) ?? -1;
    loginOf.set(got, number);
    newest[number] = got;
    grants.push({ sent, got });
    const next = p.replaces ? { refresh_token: got } : {};
    return reply(200, { access_token: `AT-${n}`, token_type: "Bearer", ...next });
  };
  w.agg.on.other = async () => {
    const sent = new URLSearchParams(w.agg.requests.at(-1)?.body ?? "").get("refresh_token") ?? "";
    await turn();
    const own = claims.get(who.getStore()?.process ?? "a");
    if (own === undefined) throw new Error("a request without a claim");
    // While the own claim counts and no command has cleared it, the store holds it: no other process sends.
    const cleared = history.slice(own.index).some(({ by }) => by !== "refresh" && by !== "check");
    if (now() < Date.parse(own.until) && !cleared) {
      expect(doc()).toMatchObject({ refreshing: { claim: own.claim } });
      seen.claimsSeen += 1;
    }
    requests += 1;
    const fault = p.fault?.n === requests ? p.fault.at : null;
    if (fault === "unsent") return failure("network");
    if (fault === "503") return reply(503);
    const answer = bank(sent);
    await turn();
    return fault === "lost" ? failure("timeout") : answer;
  };

  // ---- The steps ----
  const logins = new Map([[ID, 0]]);
  let randoms = 0;
  async function refresh(store: Store): Promise<void> {
    const read = doc();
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
    await refreshSb1Access({ ...deps, sleep: turn, randomBytes }, SB1_BANK, read.current?.id ?? ID);
  }

  /** What the test saves at once: a login, or a document of the other route. */
  function saveNow(kind: "give" | "other", process: Process): void {
    const before = doc();
    let next: Doc = docD();
    revoked = false;
    if (kind === "give") {
      const number = newest.length;
      const refreshToken = `RT-L${String(number)}`;
      newest.push(refreshToken);
      loginOf.set(refreshToken, number);
      valid.add(refreshToken);
      const id = String(number).padStart(32, "0");
      logins.set(id, number);
      lastLogin = now();
      next = docA({ id, refreshToken, validUntil: later(OPTIONS.refreshTokenDays * DAY) });
    }
    saveAsOther(w.setup, () => next, SB1_BANK);
    record(kind, process, before);
  }

  async function command(kind: Command): Promise<void> {
    const start = history.length;
    const ran = await runSb1(w, ARGS[kind], { sleep: turn });
    const text = ran.said.join("\n");
    if (kind === "check") {
      expect([[], [TOKEN_CALL]]).toContainEqual(ran.calls);
      const shown = ran.out.join("\n");
      if (shown.includes("checked, active")) seen.checked += 1;
      if (shown.includes("checked, not active")) seen.notActive += 1;
      if (text.includes("check failed")) seen.checkFailed += 1;
    } else expect(ran.calls).toEqual([]);
    if (text.includes("other route")) seen.otherRefused += 1;
    if (kind !== "revoke" && kind !== "forget") return;
    if (text.includes("not saved")) seen.notSaved += 1;
    const loggedIn = history.slice(start).some(({ by }) => by === "give" || by === "other");
    if (ran.code !== 0 || loggedIn) return;
    expect(tokensIn(doc())).toEqual([]);
    revoked = true;
    seen[kind === "revoke" ? "revoked" : "forgotten"] += 1;
  }

  async function process(name: Process, store: Store): Promise<void> {
    for (const s of p[name]) {
      await turn();
      if (s.kind === "wait") w.clock.at = later(s.ms);
      else if (s.kind === "give" || s.kind === "other") saveNow(s.kind, name);
      else {
        const { kind } = s;
        await who.run({ process: name, by: kind }, () =>
          kind === "refresh" ? refresh(store) : command(kind),
        );
      }
    }
  }

  // The stores of the refreshes stay open all the time, so a command that leaves its own open is still noticed.
  await withStore(w.setup, (a) =>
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
    }),
  );
  hooks.wrap = null;

  // ---- Every change by a refresh, of an import or of the check ----
  const refusedOf = new Map<string, string>();
  for (const { by, before, after } of history) {
    if (by !== "refresh" && by !== "check") continue;
    if (!isAccess(after)) throw new Error("a refresh saved another route");
    // Before it there can be the empty document that a forget has left, which counts as empty for both routes.
    if (!isAccess(before)) expect(before).toEqual(emptyDoc());
    const [old, next] = [isAccess(before) ? before.current : null, after.current];
    expect(next?.links).toEqual(old?.links);
    if (old === null || next === null) continue;
    if (next.refreshToken === null && old.refreshToken !== null) {
      expect(refusals).toContain(old.refreshToken);
      refusedOf.set(old.id, old.refreshToken);
      seen.refusedToken += 1;
    } else if (next.refreshToken !== old.refreshToken) {
      const sent = old.refreshToken ?? refusedOf.get(old.id);
      expect(grants).toContainEqual({ sent, got: next.refreshToken });
      seen.newToken += 1;
    }
    expect(next.id !== old.id).toBe(Date.parse(next.validUntil) > Date.parse(old.validUntil));
    if (next.id === old.id) continue;
    expect(logins.has(next.id)).toBe(false);
    logins.set(next.id, logins.get(old.id) ?? -1);
    seen.newId += 1;
  }

  const waited = [...p.a, ...p.b].reduce((sum, s) => sum + (s.kind === "wait" ? s.ms : 0), 0);
  const last = doc();
  if (p.fault === null && waited < CLAIM_MS && isAccess(last) && last.current !== null) {
    expect(last.current.refreshToken).toBe(newest[logins.get(last.current.id) ?? -1]);
    if (grants.length > 0) seen.newestToken += 1;
  }
  // The document of the other bank, and the kind of request.
  expect(docIn(w, BANK)).toEqual(other);
  expect(new Set(w.agg.calls).size).toBeLessThanOrEqual(1);
  for (const { url, method } of w.agg.requests)
    expect([method, url]).toEqual(["POST", OPTIONS.tokenUrl]);
}

describe("Invariants of the stored access with the commands of T156, in sequences of two processes", () => {
  it(
    "no older token, links and other documents stay, one request at a time, only the check sends, and no token after a revoke",
    async () => {
      const seen = newCounts();
      await fc.assert(
        fc.asyncProperty(plan, async (p) => {
          await play(p, seen);
        }),
        { seed: 156_001, numRuns: 400 },
      );
      for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
    },
    SLOW,
  );
});
