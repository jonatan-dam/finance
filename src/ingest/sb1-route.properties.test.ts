// T184 ingest: the invariants of the SB1 route (src/ingest/SPEC.md § Invariants of the SB1 route; acceptance criterion
// SX12). The invariant on `incomplete` and `leftOut` is in sb1-route.parse.test.ts. fast-check with the fixed seed of
// tests/helpers/sb1-route.ts. All data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC_2, bankOf, runAt, stateOf } from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectSeen } from "../../tests/helpers/sb1-parse.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCESS_ERRORS,
  type AccessResult,
  arrived,
  bothParts,
  brokenToken,
  expectNone,
  failedPart,
  fetchFrom,
  GOES_ON,
  grant,
  limitedBy,
  minutesAfter,
  NO_LINK,
  noAccess,
  REFUSED,
  SB1,
  sb1Route,
  START,
} from "../../tests/helpers/sb1-route.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { consentWith, winter } from "../../tests/helpers/schedule.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Sb1ReadError } from "../adapters/sb1/index.js";

installGuards();

// ---- One route ----

type AccessPlan =
  | { readonly kind: "grant"; readonly minutes: number; readonly id: string }
  | { readonly kind: "error"; readonly name: string }
  | { readonly kind: "rejects" | "throws" | "broken-token" };
type ReaderPlan =
  | {
      readonly kind: "answer";
      readonly transactions?: Sb1ReadError;
      readonly balance?: Sb1ReadError;
    }
  | { readonly kind: "rejects" | "throws" };

const accessPlan: fc.Arbitrary<AccessPlan> = fc.oneof(
  {
    weight: 8,
    arbitrary: fc.record({
      kind: fc.constant("grant" as const),
      minutes: fc.constantFrom(-1, 0, 1, 5, NaN),
      id: fc.constantFrom("c1", "c2", "c3"),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("error" as const),
      name: fc.constantFrom(...Object.keys(ACCESS_ERRORS)),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constantFrom("rejects", "throws", "broken-token") }),
  },
);
const partError: fc.Arbitrary<Sb1ReadError | undefined> = fc.oneof(
  { weight: 6, arbitrary: fc.constant(undefined) },
  { weight: 3, arbitrary: fc.constant(REFUSED) },
  { weight: 1, arbitrary: fc.constantFrom(limitedBy(null), limitedBy(60)) },
  { weight: 1, arbitrary: fc.constantFrom(...Object.values(GOES_ON)) },
);
const readerPlan: fc.Arbitrary<ReaderPlan> = fc.oneof(
  {
    weight: 12,
    arbitrary: fc.tuple(partError, partError).map(([transactions, balance]) => ({
      kind: "answer" as const,
      ...(transactions === undefined ? {} : { transactions }),
      ...(balance === undefined ? {} : { balance }),
    })),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constantFrom("rejects", "throws") }) },
);
/** One `fetchAccount`: the account, how far the clock goes before it, and whether the clock then throws. */
const step = fc.record({
  accountId: fc.constantFrom(ACC, ACC, ACC_2, ACC_2, NO_LINK),
  minutes: fc.integer({ min: 0, max: 6 }),
  clockThrows: fc.integer({ min: 0, max: 9 }).map((n) => n === 0),
});
const MAX_STEPS = 6;
const scenario = fc.record({
  consentId: fc.constantFrom("c1", "c1", "c1", null),
  steps: fc.array(step, { minLength: 1, maxLength: MAX_STEPS }),
  // Two calls for each step are the most that the invariant allows.
  access: fc.array(accessPlan, { minLength: 2 * MAX_STEPS, maxLength: 2 * MAX_STEPS }),
  reader: fc.array(readerPlan, { minLength: 2 * MAX_STEPS, maxLength: 2 * MAX_STEPS }),
});
type Scenario = typeof scenario extends fc.Arbitrary<infer T> ? T : never;

const isRefusal = (plan: ReaderPlan | undefined) =>
  plan?.kind === "answer" &&
  (plan.transactions?.kind === "access-refused" || plan.balance?.kind === "access-refused");
const isSecondRefusal = (plan: ReaderPlan | undefined) =>
  plan?.kind === "answer" && plan.transactions?.kind === "access-refused";
const isLimited = (plan: ReaderPlan | undefined) =>
  plan?.kind === "answer" &&
  (plan.transactions?.kind === "rate-limited" || plan.balance?.kind === "rate-limited");

/** Runs the steps of a scenario on one route; gives what each step called and gave. */
async function play({ consentId, steps, access, reader }: Scenario) {
  let at = START;
  const fail = (): never => {
    throw new Error("synthetic");
  };
  const stand = sb1Route({
    access: (n): AccessResult | Promise<never> => {
      const plan = access[n - 1];
      if (plan === undefined) return expect.fail("more calls of access than two for each account");
      switch (plan.kind) {
        case "grant":
          return grant(`AT-${String(n)}`, minutesAfter(at, plan.minutes), plan.id);
        case "error":
          return noAccess(ACCESS_ERRORS[plan.name]?.error ?? { kind: "busy" });
        case "rejects":
          return Promise.reject(new Error("synthetic"));
        case "throws":
          return fail();
        case "broken-token":
          return brokenToken(minutesAfter(at, 5));
      }
    },
    reader: (request, n) => {
      const plan = reader[n - 1];
      if (plan === undefined) return expect.fail("more requests than two for each account");
      if (plan.kind === "answer") return arrived(request, plan);
      return plan.kind === "rejects" ? Promise.reject(new Error("synthetic")) : fail();
    },
    input: { consentId },
  });
  const played = [];
  for (const { accountId, minutes, clockThrows } of steps) {
    at = minutesAfter(at, minutes);
    stand.clock.at = clockThrows ? null : at;
    const [accessBefore, readerBefore] = stand.calls();
    const result = await fetchFrom(stand.route, accountId);
    const [accessAfter, readerAfter] = stand.calls();
    played.push({
      accountId,
      result,
      access: access.slice(accessBefore, accessAfter),
      accessCalls: accessAfter - accessBefore,
      reader: reader.slice(readerBefore, readerAfter),
      readerCalls: readerAfter - readerBefore,
    });
  }
  return { played, tokens: stand.tokens() };
}

const usable = (plan: AccessPlan | undefined) => plan === undefined || plan.kind === "grant";

describe("invariants of one route, for any answers of access and of the reader", () => {
  it("one fetchAccount calls access and the reader at most twice, and neither after the route has stopped", async () => {
    const seen = {
      access: 0,
      secondTry: 0,
      refusedTwice: 0,
      limited: 0,
      afterStop: 0,
      unlinked: 0,
    };
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        let stoppedBy: "access" | "refusedTwice" | "limited" | null = null;
        for (const p of (await play(s)).played) {
          expect(p.accessCalls).toBeLessThanOrEqual(2);
          expect(p.readerCalls).toBeLessThanOrEqual(2);
          if (p.accountId === NO_LINK) {
            seen.unlinked += 1;
            expect(p.result).toStrictEqual(bothParts(failedPart("invalid-response")));
          }
          if (stoppedBy !== null || p.accountId === NO_LINK || s.consentId === null) {
            if (stoppedBy !== null) seen.afterStop += 1;
            expect([p.accessCalls, p.readerCalls]).toEqual([0, 0]);
            continue;
          }
          if (p.readerCalls === 2) seen.secondTry += 1;
          if (!usable(p.access.at(-1))) stoppedBy = "access";
          else if (p.readerCalls === 2 && isSecondRefusal(p.reader.at(-1)))
            stoppedBy = "refusedTwice";
          else if (isLimited(p.reader.at(-1))) stoppedBy = "limited";
          if (stoppedBy !== null) seen[stoppedBy] += 1;
        }
      }),
    );
    expectSeen(seen);
  });

  it("the reader only gets a token that access gave, and never one that the bank has refused", async () => {
    const seen = { transactionsRefused: 0, balanceRefused: 0, usedAgain: 0 };
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const { tokens } = await play(s);
        const granted = s.access.flatMap((plan, i) =>
          plan.kind === "grant" ? [`AT-${String(i + 1)}`] : [],
        );
        const refused = new Set<string>();
        for (const [i, token] of tokens.entries()) {
          expect(granted).toContain(token);
          expect(refused).not.toContain(token);
          if (tokens.slice(0, i).includes(token)) seen.usedAgain += 1;
          const plan = s.reader[i];
          if (!isRefusal(plan)) continue;
          refused.add(token);
          seen[isSecondRefusal(plan) ? "transactionsRefused" : "balanceRefused"] += 1;
        }
      }),
    );
    expectSeen(seen);
  });

  it("a part is consent-expired only when consentId is null or access said no-consent or consent-expired", async () => {
    const seen = { withoutConsent: 0, byAccess: 0, refused: 0 };
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        let ended = s.consentId === null;
        for (const { result, access, reader } of (await play(s)).played) {
          const said = access.some(
            (p) => p.kind === "error" && (p.name === "no-consent" || p.name === "consent-expired"),
          );
          ended ||= said;
          if (said) seen.byAccess += 1;
          if (reader.some(isRefusal)) seen.refused += 1;
          for (const part of [result.transactions, result.balances]) {
            const expired = !part.ok && part.error.kind === "consent-expired";
            if (expired) expect(ended).toBe(true);
            if (expired && s.consentId === null) seen.withoutConsent += 1;
          }
        }
      }),
    );
    expectSeen(seen);
  });

  it("no error holds an access token or an account key", async () => {
    let errors = 0;
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        for (const { result } of (await play(s)).played)
          for (const part of [result.transactions, result.balances])
            if (!part.ok) {
              errors += 1;
              expectNone(JSON.stringify(part), ["AT-", "key-"]);
            }
      }),
    );
    expect(errors).toBeGreaterThan(0);
  });
});

// ---- Runs, refreshes and logins ----

/** What happens to the access when a run asks for a token. */
const REFRESHES = [
  "same-id",
  "new-id",
  "consent-expired",
  "no-consent",
  "busy",
  "network",
  "rejects",
] as const;
const event = fc.oneof(
  { weight: 1, arbitrary: fc.constant({ kind: "login" as const }) },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant("run" as const),
      refreshes: fc.array(
        fc.oneof(
          { weight: 5, arbitrary: fc.constantFrom("same-id" as const, "new-id" as const) },
          { weight: 3, arbitrary: fc.constantFrom(...REFRESHES) },
        ),
        { minLength: 4, maxLength: 4 },
      ),
      answers: fc.array(partError, { minLength: 4, maxLength: 4 }),
      /** Minutes that each answer takes: at 5 the token has ended before the next account. */
      minutes: fc.constantFrom(0, 5),
    }),
  },
);

/** The sync times of consecutive days: 06:05 and 16:05, from 03-10 on. */
const syncTime = (i: number): Date =>
  winter(`2026-03-${String(10 + Math.floor(i / 2))}`, i % 2 === 0 ? "06:05" : "16:05");

describe("invariants of runs, refreshes and logins", () => {
  it("while the stored access is valid, a run skips no account because of a stored expiredConsent; no outcome or state holds a token or a key", async () => {
    const seen = { storedExpired: 0, refused: 0, newId: 0, ended: 0, login: 0 };
    await fc.assert(
      fc.asyncProperty(fc.array(event, { minLength: 2, maxLength: 7 }), async (events) => {
        const { imports } = (await freshStore()).store;
        // The stored access, as the consent command keeps it: a login and a refresh that moves the end give a new id.
        const stored = { id: 1, access: "valid" as "valid" | "ended" | "none" };
        for (const [i, e] of events.entries()) {
          if (e.kind === "login") {
            stored.id += 1;
            stored.access = "valid";
            seen.login += 1;
            continue;
          }
          const at = syncTime(i);
          const wasValid = stored.access === "valid";
          let endedInRun = false;
          const consentId = stored.access === "none" ? null : `c${String(stored.id)}`;
          const stand = sb1Route({
            at,
            access: (n, asked, clock) => {
              const refresh = e.refreshes[n - 1];
              if (asked !== `c${String(stored.id)}`) return noAccess({ kind: "conflict" });
              switch (refresh) {
                case "new-id":
                  stored.id += 1;
                  seen.newId += 1;
                  break;
                case "consent-expired":
                case "no-consent":
                  stored.access = refresh === "no-consent" ? "none" : "ended";
                  endedInRun = true;
                  seen.ended += 1;
                  return noAccess({ kind: refresh });
                case "busy":
                  return noAccess({ kind: "busy" });
                case "network":
                  return noAccess({ kind: "refresh-failed", cause: GOES_ON.network });
                case "rejects":
                  return Promise.reject(new Error("synthetic"));
                default:
              }
              const until = minutesAfter(clock.at ?? at, SB1.accessMinutes);
              return grant(`AT-${String(n)}`, until, `c${String(stored.id)}`);
            },
            reader: (request, n, clock) => {
              clock.at = minutesAfter(clock.at ?? at, e.minutes);
              const error = e.answers[n - 1];
              if (error?.kind === "access-refused") seen.refused += 1;
              return arrived(request, { transactions: error, balance: error });
            },
            input: { consentId },
          });
          if (wasValid)
            for (const accountId of [ACC, ACC_2]) {
              const { state } = okOf(await imports.state(accountId));
              if (state !== null && (await stateOf(imports, accountId)).expiredConsent !== null)
                seen.storedExpired += 1;
            }

          const consent =
            consentId === null
              ? null
              : consentWith({ id: consentId, ...(wasValid ? {} : { validUntil: at }) });
          const bank = bankOf(stand.route, [ACC, ACC_2], { consent });
          const outcomes = await runAt(imports, at, [bank], { deps: { now: stand.clock.now } });

          for (const [k, { fetch }] of outcomes.entries()) {
            const isExpired = fetch.kind === "skipped" && fetch.reason === "consent-expired";
            // Only an account after the one for which `access` said it may be skipped in this run.
            if (wasValid && isExpired) expect([k, endedInRun]).toEqual([1, true]);
          }
          expectNone(JSON.stringify(outcomes), ["AT-", "key-"]);
          for (const accountId of [ACC, ACC_2])
            expectNone(JSON.stringify(okOf(await imports.state(accountId))), ["AT-", "key-"]);
        }
      }),
      { numRuns: 60 },
    );
    expectSeen(seen);
  }, 60_000);
});
