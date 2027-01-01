// T184 ingest: import runs over the SB1 route (src/ingest/SPEC.md § SB1 route; acceptance criteria SX11 and SX12,
// examples RX4 to RX9, and the leftover of SX4). `runImport` with a real store in a temporary directory; the reader
// and `access` are stand-ins, and each run gets a new route. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC_2,
  attempted,
  bankOf,
  both,
  crashAfterCommit,
  DAY,
  FETCHED,
  holds,
  NEXT,
  outcomeOf,
  RESPONSE,
  skipped,
  stateOf,
} from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { NONE, partly, SAVED } from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { item } from "../../tests/helpers/sb1-parse.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  arrived,
  dateOf,
  expectNone,
  grant,
  limitedBy,
  minutesAfter,
  noAccess,
  REFUSED,
  runSb1,
  SB1,
  sb1Route,
  storedFor,
  type Setup,
  textOf,
} from "../../tests/helpers/sb1-route.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { winter } from "../../tests/helpers/schedule.js";
import type { ImportRepository } from "../store/index.js";

installGuards();

const MORNING = winter(DAY, "06:05");
const SOON = winter(DAY, "06:20");
const AFTERNOON = winter(DAY, "16:00");
const THIRD = "2026-03-12";
const of2 = { accountId: ACC_2 };

const freshImports = async (): Promise<ImportRepository> => (await freshStore()).store.imports;
const expiredConsents = async (imports: ImportRepository) => [
  (await stateOf(imports)).expiredConsent,
  (await stateOf(imports, ACC_2)).expiredConsent,
];
/** Refuses every token for the transactions, and with them the balance. */
const refusing: Setup["reader"] = (request) =>
  arrived(request, { transactions: REFUSED, balance: REFUSED });

describe("SX11 the access token in a run", () => {
  it("RX4 one refresh: both accounts are fetched with one call of access, and at 06:20 none is needed", async () => {
    const imports = await freshImports();
    const first = await runSb1(imports, MORNING);
    expect(first.outcomes).toStrictEqual([
      outcomeOf(FETCHED, { imported: both(1) }),
      outcomeOf(FETCHED, { ...of2, imported: both(1) }),
    ]);
    expect(first.consentIds).toEqual(["c1"]);
    const window = { from: "2025-12-10", to: DAY };
    expect(first.requests).toStrictEqual(
      SB1.links.map((link, i) => ({
        accessToken: "AT-1",
        link,
        window,
        // 100 is the number of every answer of the stand-in.
        othersMost: i === 0 ? null : 100,
      })),
    );
    for (const [i, accountId] of [ACC, ACC_2].entries()) {
      const { state, balances } = await holds(imports, accountId);
      expect(state.importedTo).toBe(DAY);
      const rawRef = `raw:${accountId}:1`;
      expect(balances).toStrictEqual([
        {
          day: DAY,
          document: {
            accountId,
            amount: 150000,
            balanceType: "balance",
            referenceDate: null,
            rawRef,
          },
        },
      ]);
      expect(okOf(await imports.raw(accountId, 1))).toStrictEqual({
        day: DAY,
        transactions: { window, pages: [textOf(i + 1, window)] },
        balances: SB1.balance,
      });
    }

    const second = await runSb1(imports, SOON);
    expect(second.outcomes).toStrictEqual([skipped("not-due"), skipped("not-due", of2)]);
    expect(second.calls()).toEqual([0, 0]);
  });

  it("RX5 login needed: acc-002 is skipped without an attempt, and after a login with c2 both are fetched", async () => {
    const imports = await freshImports();
    const first = await runSb1(imports, MORNING, {
      access: () => noAccess({ kind: "consent-expired" }),
    });
    expect(first.outcomes).toStrictEqual([
      outcomeOf(attempted("consent-expired", "consent-expired")),
      skipped("consent-expired", of2),
    ]);
    expect(first.calls()).toEqual([1, 0]);
    expect((await stateOf(imports)).expiredConsent).toBe("c1");
    expect(okOf(await imports.state(ACC_2)).state).toBeNull();

    const second = await runSb1(imports, AFTERNOON, {
      consentId: "c2",
      access: (n) => grant(`AT-${String(n)}`, minutesAfter(AFTERNOON, 5), "c2"),
    });
    expect(second.outcomes.map((o) => o.fetch)).toStrictEqual([FETCHED, FETCHED]);
    expect(second.consentIds).toEqual(["c2"]);
  });

  it("RX6 refused twice: access-refused for all, expiredConsent null, and at 16:00 both are fetched with c1", async () => {
    const imports = await freshImports();
    const refused = attempted("access-refused", "access-refused");
    const first = await runSb1(imports, MORNING, { reader: refusing });
    expect(first.outcomes).toStrictEqual([outcomeOf(refused), outcomeOf(refused, of2)]);
    expect(first.calls()).toEqual([2, 2]);
    expect(await expiredConsents(imports)).toEqual([null, null]);

    const second = await runSb1(imports, AFTERNOON);
    expect(second.outcomes.map((o) => o.fetch)).toStrictEqual([FETCHED, FETCHED]);
    expect(second.consentIds).toEqual(["c1"]);
  });

  it("RX7 new id: the second call of access has c2, and its conflict expires nothing", async () => {
    const imports = await freshImports();
    const { outcomes, consentIds, calls } = await runSb1(imports, MORNING, {
      access: (n) =>
        n === 1 ? grant("AT-1", minutesAfter(MORNING, 5), "c2") : noAccess({ kind: "conflict" }),
      // The answer takes five minutes, so AT-1 has ended when acc-002 starts.
      reader: (request, n, clock) => {
        clock.at = minutesAfter(MORNING, 5);
        return arrived(request, { text: textOf(n, request.window) });
      },
    });
    expect(outcomes).toStrictEqual([
      outcomeOf(FETCHED, { imported: both(1) }),
      outcomeOf(attempted("access-conflict", "access-conflict"), of2),
    ]);
    expect(consentIds).toEqual(["c1", "c2"]);
    expect(calls()).toEqual([2, 1]);
    expect(await expiredConsents(imports)).toEqual([null, null]);
  });

  it("RX9 rate limit: the balance is saved, both accounts are paused for 30 minutes, and fetched at 16:00", async () => {
    const imports = await freshImports();
    const answeredAt = minutesAfter(MORNING, 1);
    const first = await runSb1(imports, MORNING, {
      reader: (request, _, clock) => {
        clock.at = answeredAt;
        return arrived(request, { transactions: limitedBy(1800) });
      },
    });
    expect(first.outcomes).toStrictEqual([
      outcomeOf(attempted("rate-limited", "ok"), {
        imported: { transactions: NONE, balance: SAVED },
      }),
      outcomeOf(attempted("rate-limited", "rate-limited"), of2),
    ]);
    expect(first.calls()).toEqual([1, 1]);
    expect((await holds(imports)).balances).toHaveLength(1);
    const paused = minutesAfter(answeredAt, 30).toISOString();
    for (const accountId of [ACC, ACC_2])
      expect((await stateOf(imports, accountId)).pausedUntil).toBe(paused);

    const second = await runSb1(imports, SOON);
    expect(second.outcomes).toStrictEqual([skipped("paused"), skipped("paused", of2)]);
    expect(second.calls()).toEqual([0, 0]);

    const third = await runSb1(imports, AFTERNOON);
    expect(third.outcomes.map((o) => o.fetch)).toStrictEqual([FETCHED, FETCHED]);
    expect(third.calls()).toEqual([1, 2]);
  });
});

describe("SX4 a leftover of an earlier run is imported without a token", () => {
  it("also when the account is not due, and with neither a link nor a consent", async () => {
    for (const input of [{}, { consentId: null, links: [] }]) {
      const imports = await freshImports();
      const crashed = sb1Route({ at: MORNING });
      await crashAfterCommit(imports, RESPONSE, MORNING, [bankOf(crashed.route)]);
      expect(crashed.calls()).toEqual([1, 1]);
      const { outcomes, calls } = await runSb1(imports, SOON, { accounts: [ACC], input });
      expect(outcomes).toStrictEqual([skipped("not-due", { retried: both(1) })]);
      expect(calls()).toEqual([0, 0]);
      expect((await stateOf(imports)).importedTo).toBe(DAY);
    }
  });
});

describe("SX11 secrecy in a run", () => {
  const MARK = "Zq7marker";
  const TOKEN = `token-${MARK}`;
  const KEY = `key-${MARK}`;
  const CONSENT = `consent-${MARK}`;
  const TEXT = `"text ${MARK}"`;
  const LINKS = [
    { accountId: ACC, accountKey: `${KEY}-1` },
    { accountId: ACC_2, accountKey: `${KEY}-2` },
  ];
  /** With the days of a first import, which every account is asked for. */
  const marked = storedFor(
    [item({ description: TEXT, remoteAccountName: TEXT }), item({ bookingStatus: TEXT })],
    { more: { errors: `[${TEXT}]` } },
    { from: "2025-12-10", to: DAY },
  );
  const body = `{"currencyCode":"NOK","balance":1.00,"note":${TEXT}}`;
  const boom = () => Promise.reject(new Error(`${TOKEN} ${KEY} ${CONSENT}`));

  const cases: Readonly<Record<string, { readonly setup: Setup; readonly parts: string }>> = {
    "both parts arrive": { setup: {}, parts: "ok, ok" },
    "every token is refused": {
      setup: { reader: refusing },
      parts: "access-refused, access-refused",
    },
    "the consent has expired": {
      setup: { access: () => noAccess({ kind: "consent-expired" }) },
      parts: "consent-expired, consent-expired",
    },
    "access rejects": { setup: { access: boom }, parts: "unexpected, unexpected" },
    "the reader rejects": { setup: { reader: boom }, parts: "unexpected, unexpected" },
    "the balance is rate-limited": {
      setup: {
        reader: (request) => arrived(request, { text: marked, balance: limitedBy(60) }),
      },
      parts: "ok, rate-limited",
    },
    "the texts cannot be parsed": {
      setup: { reader: (request) => arrived(request, { text: MARK, body: MARK }) },
      parts: "ok, ok",
    },
  };

  for (const [name, { setup, parts }] of Object.entries(cases))
    it(`${name}: no outcome holds a marker, and no state or raw response a token or an account key`, async () => {
      const imports = await freshImports();
      const { outcomes } = await runSb1(imports, MORNING, {
        access: (n) => grant(`${TOKEN}-${String(n)}`, minutesAfter(MORNING, 5), CONSENT),
        reader: (request) => arrived(request, { text: marked, body }),
        ...setup,
        consentId: CONSENT,
        input: { links: LINKS },
      });
      const [first] = outcomes;
      if (first?.fetch.kind !== "attempted") return expect.fail("acc-001 was not attempted");
      expect(`${first.fetch.transactions}, ${first.fetch.balances}`).toBe(parts);
      expectNone(JSON.stringify(outcomes), [MARK]);

      let raws = 0;
      for (const accountId of [ACC, ACC_2]) {
        const { state } = okOf(await imports.state(accountId));
        expectNone(JSON.stringify(state), [TOKEN, KEY]);
        const numbers = state === null ? [] : (await stateOf(imports, accountId)).raws;
        for (const { number } of numbers) {
          const text = JSON.stringify(okOf(await imports.raw(accountId, number)));
          expect(text).toContain(MARK); // the answer itself is stored, so a marker would be seen
          expectNone(text, [TOKEN, KEY]);
          raws += 1;
        }
      }
      expect(raws > 0).toBe(parts.includes("ok"));
    });
});

describe("SX12 answers that are not complete, in a run", () => {
  it("RX8 the incomplete answer adds its readable item, and importedTo moves with the next complete one", async () => {
    const imports = await freshImports();
    const only = { accounts: [ACC] };
    const coffee = item({ date: dateOf("2026-03-09"), amount: "-45.00" });
    const books = item({ date: dateOf(NEXT), amount: "-99.00" });
    const shop = { date: dateOf(NEXT), amount: "-30.00" };
    const giving =
      (...items: readonly string[]): NonNullable<Setup["reader"]> =>
      (request) =>
        arrived(request, { text: storedFor(items, {}, request.window) });

    const first = await runSb1(imports, MORNING, { ...only, reader: giving(coffee) });
    expect(first.outcomes).toStrictEqual([outcomeOf(FETCHED, { imported: both(1) })]);
    expect((await stateOf(imports)).importedTo).toBe(DAY);

    const second = await runSb1(imports, winter(NEXT, "06:05"), {
      ...only,
      reader: giving(books, item({ ...shop, bookingStatus: '"X"' })),
    });
    expect(second.outcomes).toStrictEqual([
      outcomeOf(FETCHED, {
        imported: { transactions: partly(["skipped"], 1, 0, 0, 1), balance: SAVED },
      }),
    ]);
    expect((await stateOf(imports)).importedTo).toBe(DAY);

    const third = await runSb1(imports, winter(THIRD, "06:05"), {
      ...only,
      reader: giving(coffee, books, item(shop)),
    });
    expect(third.requests.map((r) => r.window)).toStrictEqual([{ from: "2026-02-28", to: THIRD }]);
    expect(third.outcomes).toStrictEqual([outcomeOf(FETCHED, { imported: both(1) })]);
    const { state, records } = await holds(imports);
    expect(state.importedTo).toBe(THIRD);
    expect(records.map((r) => (r as { readonly amount: number }).amount).sort()).toEqual(
      [-4500, -9900, -3000].sort(),
    );
  });
});
