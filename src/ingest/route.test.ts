// T068 ingest: the aggregator route (src/ingest/SPEC.md § Aggregator route; acceptance criteria F23, F36
// and the route's part of F25 and F35; examples A1 to A5). The adapter is a fake that records its calls;
// the parsers are the adapter's own. All data is synthetic. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ebBalances,
  ebPage,
  INGEST,
  ITEMS,
  LINKS,
  PROFILE,
  W,
} from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, RULES } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { AccountFetch, AccountLink, EbError } from "../adapters/enable-banking/index.js";
import type { BankProfile } from "../config/index.js";
// Type-only imports: these fail `pnpm typecheck` if a SPEC type is not exported from index.ts.
import type { BankRoute, RawTransactionPages, RouteError } from "./index.js";
import { createEnableBankingRoute, planImport } from "./index.js";

installGuards();

const ACC_1: AccountLink = { accountId: "acc-001", uid: "uid-1" };
/** Never allowed in an error or a thrown message. */
const MARKER = "marker-Vq7";

/** The adapter's result for one account: one page "P1" and the body "B1" unless replaced. */
const resultFor = (accountId: string, over: Partial<AccountFetch> = {}): AccountFetch => ({
  accountId,
  transactions: { ok: true, value: { accountId, window: W, pages: ["P1"] } },
  balances: { ok: true, value: { accountId, body: "B1" } },
  ...over,
});

/** A route over a fake adapter that gives `answer`; `calls` holds the arguments of `fetchAccounts`. */
function routeOver(
  answer: () => Promise<readonly AccountFetch[]>,
  o: { readonly links?: readonly AccountLink[]; readonly profile?: BankProfile } = {},
): { readonly route: BankRoute; readonly calls: unknown[][] } {
  const calls: unknown[][] = [];
  const route = createEnableBankingRoute({
    adapter: {
      fetchAccounts: (...args) => {
        calls.push(args);
        return answer();
      },
    },
    profile: o.profile ?? PROFILE,
    ingest: INGEST,
    links: o.links ?? LINKS,
  });
  return { route, calls };
}

const answering = (...results: readonly AccountFetch[]) =>
  routeOver(() => Promise.resolve(results));

const failedWith = (code: string) => ({ ok: false, error: { kind: "failed", code } });
const INVALID_RESPONSE = {
  transactions: failedWith("invalid-response"),
  balances: failedWith("invalid-response"),
};
const P1 = { ok: true, value: { window: W, pages: ["P1"] } };
const B1 = { ok: true, value: "B1" };

/** What was thrown by `f`; fails when nothing was. */
function thrownBy(f: () => unknown): unknown {
  try {
    f();
  } catch (e) {
    return e;
  }
  return expect.fail("nothing was thrown");
}

/** The text of an error and of its causes holds none of `values`. */
function expectWithout(error: unknown, values: readonly string[]): void {
  for (let e = error; e !== undefined; e = e instanceof Error ? e.cause : undefined) {
    const text = e instanceof Error ? `${e.name} ${e.message}` : JSON.stringify(e);
    for (const value of values) expect(text).not.toContain(value);
  }
}

describe("F25 createEnableBankingRoute gives the results of examples A1 to A5", () => {
  it("A1 both parts ok: one call with the account's link and W; the pages with their window, and the body", async () => {
    const { route, calls } = answering(resultFor("acc-001"));
    expect(await route.fetchAccount("acc-001", W)).toStrictEqual({
      transactions: P1,
      balances: B1,
    });
    expect(calls).toStrictEqual([[[ACC_1], W]]);
  });

  it("A2 rate-limited without a time, and server-error", async () => {
    const { route } = answering(
      resultFor("acc-001", {
        transactions: { ok: false, error: { kind: "rate-limited", retryAfterSeconds: null } },
        balances: { ok: false, error: { kind: "server-error", status: 503, attempts: 3 } },
      }),
    );
    expect(await route.fetchAccount("acc-001", W)).toStrictEqual({
      transactions: { ok: false, error: { kind: "rate-limited", retryAfterSeconds: null } },
      balances: failedWith("server-error"),
    });
  });

  it("A3 an account without a link: invalid-response twice, and no call of fetchAccounts", async () => {
    const { route, calls } = answering(resultFor("acc-009"));
    expect(await route.fetchAccount("acc-009", W)).toStrictEqual(INVALID_RESPONSE);
    expect(calls).toEqual([]);
  });

  it("A4 the only result is for another account: invalid-response twice", async () => {
    const { route } = answering(resultFor("acc-002"));
    expect(await route.fetchAccount("acc-001", W)).toStrictEqual(INVALID_RESPONSE);
  });

  it("A5 one account id linked twice, or one uid linked twice: RangeError without the id or the uid", () => {
    const sameAccount = [ACC_1, { accountId: "acc-001", uid: "uid-2" }];
    const sameUid = [ACC_1, { accountId: "acc-002", uid: "uid-1" }];
    for (const links of [sameAccount, sameUid]) {
      const error = thrownBy(() => routeOver(() => Promise.resolve([]), { links }));
      expect(error).toBeInstanceOf(RangeError);
      expectWithout(error, ["acc-00", "uid-1", "uid-2"]);
    }
  });
});

describe("F23 fetchAccount", () => {
  it("each call asks once, with only that account's link and the given window", async () => {
    const calls: unknown[][] = [];
    const route = createEnableBankingRoute({
      adapter: {
        fetchAccounts: (links, window) => {
          calls.push([links, window]);
          return Promise.resolve(links.map((link) => resultFor(link.accountId)));
        },
      },
      profile: PROFILE,
      ingest: INGEST,
      links: LINKS,
    });
    const other = { from: "2026-03-01", to: "2026-03-12" };
    await route.fetchAccount("acc-002", other);
    await route.fetchAccount("acc-001", W);
    expect(calls).toStrictEqual([
      [[{ accountId: "acc-002", uid: "uid-2" }], other],
      [[ACC_1], W],
    ]);
  });

  it("an answer with no result, or with two: invalid-response twice", async () => {
    const mine = resultFor("acc-001");
    for (const results of [[], [mine, mine], [mine, resultFor("acc-002")]]) {
      const { route, calls } = answering(...results);
      expect(await route.fetchAccount("acc-001", W)).toStrictEqual(INVALID_RESPONSE);
      expect(calls).toHaveLength(1);
    }
  });

  it("a route without links can be made, and has no account", async () => {
    const { route, calls } = routeOver(() => Promise.resolve([]), { links: [] });
    expect(await route.fetchAccount("acc-001", W)).toStrictEqual(INVALID_RESPONSE);
    expect(calls).toEqual([]);
  });

  it("several pages stay in their order", async () => {
    const pages = ["P1", "P2", "P3"];
    const { route } = answering(
      resultFor("acc-001", {
        transactions: { ok: true, value: { accountId: "acc-001", window: W, pages } },
      }),
    );
    const { transactions } = await route.fetchAccount("acc-001", W);
    expect(transactions).toStrictEqual({ ok: true, value: { window: W, pages } });
  });

  it("F35 rejects when the adapter rejects, without the text of the adapter's error", async () => {
    const { route, calls } = routeOver(() => Promise.reject(new Error(`uid-1 ${MARKER}`)));
    const error: unknown = await route.fetchAccount("acc-001", W).then(
      () => expect.fail("fetchAccount did not reject"),
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(Error);
    expectWithout(error, [MARKER, "uid-1"]);
    expect(calls).toHaveLength(1);
  });
});

// Every kind of EbError; the type makes a missing kind a type error. Texts hold the marker (F35).
const EB_ERRORS: { readonly [K in EbError["kind"]]: Extract<EbError, { readonly kind: K }> } = {
  "profile-required": { kind: "profile-required", bankId: MARKER },
  "profile-not-found": { kind: "profile-not-found", bankId: MARKER, profileId: MARKER },
  "wrong-adapter": { kind: "wrong-adapter", bankId: MARKER },
  "unknown-field": { kind: "unknown-field", profileId: MARKER, setting: MARKER, field: MARKER },
  "unstable-field": { kind: "unstable-field", profileId: MARKER, setting: MARKER, field: MARKER },
  "missing-profile-setting": {
    kind: "missing-profile-setting",
    profileId: MARKER,
    setting: MARKER,
  },
  "consent-too-long": { kind: "consent-too-long", consentDays: 200, maxDays: 100 },
  "state-mismatch": { kind: "state-mismatch" },
  "consent-expired": { kind: "consent-expired" },
  "rate-limited": { kind: "rate-limited", retryAfterSeconds: 120 },
  "client-error": { kind: "client-error", status: 400, code: MARKER },
  "server-error": { kind: "server-error", status: 503, attempts: 3 },
  network: { kind: "network", cause: "timeout", attempts: 3 },
  "pagination-loop": { kind: "pagination-loop" },
  "pagination-limit": { kind: "pagination-limit", pages: 3 },
  "invalid-response": { kind: "invalid-response", detail: "json" },
  "invalid-window": { kind: "invalid-window" },
  "unsupported-currency": { kind: "unsupported-currency", currency: MARKER },
  "invalid-amount": { kind: "invalid-amount", index: 4 },
  "missing-date": { kind: "missing-date", index: 4 },
  "missing-balance-type": { kind: "missing-balance-type", balanceType: MARKER },
};

describe("F23 fetchAccount passes rate-limited and consent-expired on, and gives only the kind of any other error", () => {
  for (const error of Object.values(EB_ERRORS)) {
    const passedOn = error.kind === "rate-limited" || error.kind === "consent-expired";
    const expected = passedOn ? { ok: false, error } : failedWith(error.kind);

    it(`${error.kind}, in either part or in both`, async () => {
      const refused = { ok: false, error } as const;
      const first = answering(resultFor("acc-001", { transactions: refused }));
      expect(await first.route.fetchAccount("acc-001", W)).toStrictEqual({
        transactions: expected,
        balances: B1,
      });
      const second = answering(resultFor("acc-001", { balances: refused }));
      expect(await second.route.fetchAccount("acc-001", W)).toStrictEqual({
        transactions: P1,
        balances: expected,
      });
      const both = answering(resultFor("acc-001", { transactions: refused, balances: refused }));
      expect(await both.route.fetchAccount("acc-001", W)).toStrictEqual({
        transactions: expected,
        balances: expected,
      });
    });
  }
});

describe("F23 the parsers are the adapter's, with the profile", () => {
  const raw: RawTransactionPages = {
    window: W,
    pages: [ebPage(ITEMS.coffee, ITEMS.informational), ebPage(ITEMS.informational)],
  };

  it("parseTransactions gives the batch of the account, and leftOut counts the skipped items", () => {
    const { route, calls } = answering();
    const result = route.parseTransactions("acc-001", raw, "raw:acc-001:1");
    expect(result).toMatchObject({
      ok: true,
      value: {
        leftOut: 2,
        batch: {
          accountId: "acc-001",
          window: W,
          pendingComplete: true,
          transactions: [
            {
              accountId: "acc-001",
              status: "booked",
              amount: -4500,
              bookingDate: "2026-03-09",
              description: "COFFEE 1",
              rawRef: "raw:acc-001:1",
            },
          ],
        },
      },
    });
    if (!result.ok) return;
    expect(Object.keys(result.value).sort()).toEqual(["batch", "leftOut"]);
    expect(result.value.batch.transactions).toHaveLength(1);
    expect(planImport([], result.value.batch, route.rules, "2026-03-10").ok).toBe(true);
    expect(calls).toEqual([]);
  });

  it("parseBalance gives the balance of the profile's type", () => {
    const { route, calls } = answering();
    expect(route.parseBalance("acc-001", ebBalances("1200.00"), "raw:acc-001:1")).toStrictEqual({
      ok: true,
      value: {
        accountId: "acc-001",
        amount: m(120000),
        balanceType: "ITAV",
        referenceDate: null,
        rawRef: "raw:acc-001:1",
      },
    });
    expect(calls).toEqual([]);
  });

  it("an account without a link can still be parsed (a response from an earlier consent)", () => {
    const { route } = routeOver(() => Promise.resolve([]), { links: [] });
    expect(route.parseTransactions("acc-009", raw, "r")).toMatchObject({
      ok: true,
      value: { batch: { accountId: "acc-009" } },
    });
    expect(route.parseBalance("acc-009", ebBalances("0.00"), "r")).toMatchObject({
      ok: true,
      value: { accountId: "acc-009", amount: 0 },
    });
  });

  it("the profile's amount sign and balance type are used", () => {
    const profile: BankProfile = {
      ...PROFILE,
      amount_sign: "debit_positive",
      balance_type: "CLBD",
    };
    const { route } = routeOver(() => Promise.resolve([]), { profile });
    const item = { ...(ITEMS.coffee as object), credit_debit_indicator: null };
    const result = route.parseTransactions("acc-001", { window: W, pages: [ebPage(item)] }, "r");
    expect(result).toMatchObject({
      ok: true,
      value: { batch: { transactions: [{ amount: -4500 }] } },
    });
    expect(route.parseBalance("acc-001", ebBalances("1.00"), "r")).toStrictEqual({
      ok: false,
      error: "missing-balance-type",
    });
  });

  it("F35 an error is only its kind", () => {
    const { route } = answering();
    const badAmount = { balance_type: "ITAV", balance_amount: { currency: MARKER, amount: "1" } };
    expect(
      route.parseTransactions("acc-001", { window: W, pages: [ebPage(ITEMS.coffeeInEuro)] }, "r"),
    ).toStrictEqual({ ok: false, error: "unsupported-currency" });
    expect(
      route.parseTransactions("acc-001", { window: W, pages: [MARKER] }, MARKER),
    ).toStrictEqual({ ok: false, error: "invalid-response" });
    expect(
      route.parseBalance("acc-001", JSON.stringify({ balances: [badAmount] }), MARKER),
    ).toStrictEqual({ ok: false, error: "unsupported-currency" });
  });
});

describe("F23 rules", () => {
  it("are the rules of the profile and the ingest config", () => {
    expect(answering().route.rules).toStrictEqual(RULES);
    const profile: BankProfile = {
      ...PROFILE,
      pending_has_stable_id: true,
      stable_id_field: "entry_reference",
      pending_match: { window_days: 7 },
    };
    expect(routeOver(() => Promise.resolve([]), { profile }).route.rules).toStrictEqual({
      ...RULES,
      pendingHasStableId: true,
      stableIdField: "entry_reference",
      matchWindowDays: 7,
    });
  });
});

describe("F36 index.ts exports the types of the route (checked by the type checker)", () => {
  it("RouteError has exactly the three SPEC kinds", async () => {
    const kinds: { readonly [K in RouteError["kind"]]: true } = {
      "rate-limited": true,
      "consent-expired": true,
      failed: true,
    };
    const { route } = answering(
      resultFor("acc-001", { balances: { ok: false, error: EB_ERRORS.network } }),
    );
    const { balances } = await route.fetchAccount("acc-001", W);
    expect(balances.ok ? "" : balances.error.kind).toBe("failed");
    expect(Object.keys(kinds)).toHaveLength(3);
  });
});
