// T204 ingest: the numbers of other accounts in an import run (src/ingest/SPEC.md § Numbers of other accounts;
// acceptance criteria OM5 with OX5, OM8 with a leftover, and the secrecy of OM10). `runImport` with a real store in a
// temporary directory; the reader and `access` are stand-ins, and each run gets a new route. All data is synthetic.
import { inspect } from "node:util";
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
  outcomeOf,
  RESPONSE,
  skipped,
  stateOf,
} from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { partly, SAVED } from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { item } from "../../tests/helpers/sb1-parse.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC_3,
  arrived,
  expectNone,
  fetchFrom,
  GOES_ON,
  limitedBy,
  minutesAfter,
  type ReaderRequest,
  REFUSED,
  runSb1,
  sb1Route,
  type Setup,
  storedFor,
  THREE_LINKS,
} from "../../tests/helpers/sb1-route.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { winter } from "../../tests/helpers/schedule.js";

installGuards();

const MORNING = winter(DAY, "06:05");
const SOON = winter(DAY, "06:20");
const AFTERNOON = winter(DAY, "16:00");
const of2 = { accountId: ACC_2 };

const freshImports = async () => (await freshStore()).store.imports;
/** A stored text of OX6: one item, `longer` null and this `others`. */
const oneItem = (request: ReaderRequest, others: string): string =>
  storedFor([item()], { longer: "null", others }, request.window);

describe("OM5 a rate limit at the extra request, in a run", () => {
  it("OX5 acc-001 is imported as not-shown and not paused; acc-002 is paused for 30 minutes without a call; both are fetched at 16:00", async () => {
    const imports = await freshImports();
    const answeredAt = minutesAfter(MORNING, 1);
    const first = await runSb1(imports, MORNING, {
      reader: (request, _, clock) => {
        clock.at = answeredAt;
        return arrived(request, {
          text: oneItem(request, "null"),
          requests: { most: 1, stoppedBy: limitedBy(1800) },
        });
      },
    });
    expect(first.outcomes).toStrictEqual([
      outcomeOf(FETCHED, {
        imported: { transactions: partly(["not-shown"], 1), balance: SAVED },
      }),
      outcomeOf(attempted("rate-limited", "rate-limited"), of2),
    ]);
    expect(first.calls()).toEqual([1, 1]);
    expect((await stateOf(imports)).pausedUntil).toBeNull();
    expect((await stateOf(imports, ACC_2)).pausedUntil).toBe(
      minutesAfter(answeredAt, 30).toISOString(),
    );

    const second = await runSb1(imports, SOON);
    expect(second.outcomes).toStrictEqual([skipped("not-due"), skipped("paused", of2)]);
    expect(second.calls()).toEqual([0, 0]);

    const third = await runSb1(imports, AFTERNOON);
    expect(third.outcomes.map((o) => o.fetch)).toStrictEqual([FETCHED, FETCHED]);
    expect(third.calls()).toEqual([1, 2]);
  });
});

describe("OM8 a leftover in a run", () => {
  for (const { others, transactions, importedTo } of [
    { others: "3", transactions: both(1).transactions, importedTo: DAY },
    { others: "null", transactions: partly(["not-shown"], 1), importedTo: null },
  ])
    it(`others ${others}: ${importedTo === null ? "not complete, and importedTo stays null" : "complete, and importedTo is the last day of its window"}; without a call`, async () => {
      const imports = await freshImports();
      const crashed = sb1Route({
        at: MORNING,
        reader: (request) => arrived(request, { text: oneItem(request, others) }),
      });
      await crashAfterCommit(imports, RESPONSE, MORNING, [bankOf(crashed.route)]);
      expect(crashed.calls()).toEqual([1, 1]);

      const { outcomes, calls } = await runSb1(imports, SOON, { accounts: [ACC] });
      expect(outcomes).toStrictEqual([
        skipped("not-due", { retried: { transactions, balance: SAVED } }),
      ]);
      expect(calls()).toEqual([0, 0]);
      const { state, records } = await holds(imports);
      expect(state.importedTo).toBe(importedTo);
      expect(records).toHaveLength(1);
    });
});

describe("OM10 no number and no error of the extra request is shown", () => {
  const NUMBER = 987654321;
  const ERRORS = [REFUSED, limitedBy(1800), ...Object.values(GOES_ON)];
  /** Everything that printing `value` can show. */
  const shown = (value: unknown): string =>
    JSON.stringify(value) + inspect(value, { showHidden: true, depth: Infinity });
  const requests = (error: (typeof ERRORS)[number]) => ({ most: NUMBER, stoppedBy: error });

  for (const error of ERRORS)
    it(`${error.kind} in a run: not in an outcome of the account, and the number in no outcome, no stored state and not in the route`, async () => {
      const imports = await freshImports();
      const reader: Setup["reader"] = (request) => arrived(request, { requests: requests(error) });
      const run = await runSb1(imports, MORNING, { reader });
      const [first] = run.outcomes;
      expect(first).toStrictEqual(outcomeOf(FETCHED, { imported: both(1) }));
      expectNone(shown(first), [error.kind]);

      // The route has the number: it passes it on, or it has stopped.
      const isLimited = error.kind === "rate-limited";
      expect(run.requests.map((r) => r.othersMost)).toEqual(isLimited ? [null] : [null, NUMBER]);
      expectNone(shown(run.outcomes), [String(NUMBER)]);
      for (const accountId of [ACC, ACC_2])
        expectNone(shown(await stateOf(imports, accountId)), [String(NUMBER)]);
      expectNone(shown(run.route), [String(NUMBER)]);
    });

  for (const error of ERRORS)
    it(`${error.kind} beside an error of the balance, then a reader that throws: no error and no printed route holds the number`, async () => {
      const { route } = sb1Route({
        input: { links: THREE_LINKS },
        reader: (request, n) => {
          if (n === 2) throw new Error(`synthetic ${String(NUMBER)}`);
          return arrived(request, { balance: GOES_ON.network, requests: requests(error) });
        },
      });
      const errors: unknown[] = [];
      for (const accountId of [ACC, ACC_2, ACC_3]) {
        const { transactions, balances } = await fetchFrom(route, accountId);
        for (const part of [transactions, balances]) if (!part.ok) errors.push(part.error);
        expectNone(shown(route), [String(NUMBER)]);
      }
      expect(errors[0]).toStrictEqual({ kind: "failed", code: "network" });
      // The second account has two errors; the third has one, or two when the route has stopped.
      expect(errors).toHaveLength(error.kind === "rate-limited" ? 5 : 4);
      expectNone(shown(errors), [String(NUMBER)]);
    });

  it("the numbers of a run are not in a parser error either", async () => {
    const { route } = sb1Route({
      reader: (request) => arrived(request, { requests: requests(GOES_ON.network) }),
    });
    await fetchFrom(route, ACC_2);
    const raw = { window: { from: DAY, to: DAY }, pages: ["<html>"] } as const;
    const results = [
      route.parseTransactions(ACC, raw, "raw:acc-001:1"),
      route.parseBalance(ACC, "<html>", "raw:acc-001:1"),
    ];
    for (const result of results)
      expect(result).toStrictEqual({ ok: false, error: "invalid-response" });
  });
});

describe("OM1 and OM8 the number in the stored text of the next account (§ Leftovers, and what is stored and shown)", () => {
  it("the text is that of the reader as it arrived, also when it holds the number of another account", async () => {
    const imports = await freshImports();
    const { outcomes } = await runSb1(imports, MORNING, {
      reader: (request) =>
        arrived(request, {
          text: oneItem(request, String(request.othersMost ?? null)),
          requests: { most: 3 },
        }),
    });
    expect(outcomes).toStrictEqual([
      outcomeOf(FETCHED, {
        imported: { transactions: partly(["not-shown"], 1), balance: SAVED },
      }),
      outcomeOf(FETCHED, { ...of2, imported: both(1) }),
    ]);
    const window = { from: "2025-12-10", to: DAY } as const;
    expect(okOf(await imports.raw(ACC_2, 1))).toMatchObject({
      transactions: {
        window,
        pages: [storedFor([item()], { longer: "null", others: "3" }, window)],
      },
    });
  });
});
