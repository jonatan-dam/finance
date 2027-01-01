// T204 ingest: the number that the SB1 route passes for the other accounts of the bank, and what it does with the error
// of the extra request (src/ingest/SPEC.md § Numbers of other accounts; acceptance criteria OM1 to OM7 and the parser
// of OM8, examples OX1 to OX4 and OX6). "Number" is `requests.most` of an answer, and "calls" are those of `access` and
// of the reader, which are stand-ins that record their calls. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC_2 } from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { item } from "../../tests/helpers/sb1-parse.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC_3,
  answerPart,
  arrived,
  bothParts,
  failedPart,
  fetchFrom,
  GOES_ON,
  limitedBy,
  limitedPart,
  NO_LINK,
  pagesPart,
  REFUSED,
  SB1,
  sb1Route,
  storedFor,
  textOf,
  THREE_LINKS,
} from "../../tests/helpers/sb1-route.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Sb1ReadError } from "../adapters/sb1/index.js";

installGuards();

type Given = NonNullable<Parameters<typeof arrived>[1]>;
type Reply = Given | "rejects" | "throws";

/** An answer whose parts both arrive, with this number, and with this error of the extra request. */
const number = (most: number | null, stoppedBy: Sb1ReadError | null = null): Given => ({
  requests: { most, stoppedBy },
});
/** An answer in which the bank refused the token for the transactions; it has no number. */
const refusedFirst: Given = { transactions: REFUSED };

/** A route for the three accounts. Answer `n` of the reader is the `n`th of these, with `textOf(n)`. */
function routeWith(...replies: readonly Reply[]) {
  const stand = sb1Route({
    input: { links: THREE_LINKS },
    reader: (request, n) => {
      const reply = replies[n - 1];
      if (reply === "rejects") return Promise.reject(new Error("synthetic"));
      if (reply === "throws") throw new Error("synthetic");
      return arrived(request, { text: textOf(n), ...reply });
    },
  });
  return { ...stand, othersMost: () => stand.requests.map((r) => r.othersMost) };
}
type Stand = ReturnType<typeof routeWith>;

const ALL = [ACC, ACC_2, ACC_3] as const;
/** Asks for these accounts in order. */
async function fetchEach({ route }: Stand, accountIds: readonly string[] = ALL): Promise<void> {
  for (const accountId of accountIds) await fetchFrom(route, accountId);
}

describe("OM1 the request", () => {
  it("OX1 the numbers 3, 100 and 7: every call has exactly the four keys, with othersMost null, 3 and 100", async () => {
    const stand = routeWith(number(3), number(100), number(7));
    await fetchEach(stand);
    expect(stand.requests).toStrictEqual(
      [null, 3, 100].map((othersMost, i) => ({
        accessToken: "AT-1",
        link: THREE_LINKS[i],
        window: SB1.window,
        othersMost,
      })),
    );
  });

  it("an account never gets its own number: after 100 for acc-001 and 2 for acc-002, acc-001 gets 2", async () => {
    const stand = routeWith(number(100), number(2), number(5));
    await fetchEach(stand, [ACC, ACC_2, ACC]);
    expect(stand.othersMost()).toEqual([null, 100, 2]);
  });

  it("an account that is asked for twice in a row gets null both times", async () => {
    const stand = routeWith(number(100), number(100));
    await fetchEach(stand, [ACC, ACC]);
    expect(stand.othersMost()).toEqual([null, null]);
  });

  it("of an account that is asked for more than once the highest number counts, whichever came last", async () => {
    const lower = routeWith(number(100), number(2), number(5), number(2));
    await fetchEach(lower, [ACC, ACC_2, ACC, ACC_2]);
    expect(lower.othersMost()).toEqual([null, 100, 2, 100]);

    const higher = routeWith(number(5), number(2), number(100), number(2));
    await fetchEach(higher, [ACC, ACC_2, ACC, ACC_2]);
    expect(higher.othersMost()).toEqual([null, 5, 2, 100]);
  });
});

describe("OM2 what counts", () => {
  it("OX2 (a) the numbers null, 0 and 5: null, null and 0", async () => {
    const stand = routeWith(number(null), number(0), number(5));
    await fetchEach(stand);
    expect(stand.othersMost()).toEqual([null, null, 0]);
  });

  it("OX2 (b) 4 beside a balance with network, null beside transactions with server-error, then 1: null, 4 and 4", async () => {
    const stand = routeWith(
      { balance: GOES_ON.network, ...number(4) },
      { transactions: GOES_ON["server-error"], ...number(null) },
      number(1),
    );
    await fetchEach(stand);
    expect(stand.othersMost()).toEqual([null, 4, 4]);
  });

  for (const failure of ["rejects", "throws"] as const)
    it(`after a reader that ${failure} the next account gets what it would have got without that account`, async () => {
      const second = routeWith(number(6), failure, number(1));
      await fetchEach(second);
      expect(second.othersMost()).toEqual([null, 6, 6]);

      const first = routeWith(failure, number(6), number(1));
      await fetchEach(first);
      expect(first.othersMost()).toEqual([null, null, 6]);
    });

  for (const error of [REFUSED, ...Object.values(GOES_ON)]) {
    it(`a number counts beside the error ${error.kind} of the balance`, async () => {
      const stand = routeWith({ balance: error, ...number(8) }, number(1));
      await fetchEach(stand, [ACC, ACC_2]);
      expect(stand.othersMost()).toEqual([null, 8]);
    });

    it(`a number counts beside the error ${error.kind} of the extra request`, async () => {
      const stand = routeWith(number(8, error), number(1));
      await fetchEach(stand, [ACC, ACC_2]);
      expect(stand.othersMost()).toEqual([null, 8]);
    });
  }
});

describe("OM3 the second call of an account", () => {
  it("OX3 (a) AT-1 refused for acc-001, and 4 in the answer to AT-2: null, null, and 4 for acc-002", async () => {
    const stand = routeWith(refusedFirst, number(4), number(1));
    await fetchEach(stand, [ACC, ACC_2]);
    expect(stand.othersMost()).toEqual([null, null, 4]);
    expect(stand.tokens()).toEqual(["AT-1", "AT-2", "AT-2"]);
  });

  it("OX3 (b) 100 for acc-001, AT-1 refused for acc-002, and 2 in the answer to AT-2: null, 100, 100 and 100", async () => {
    const stand = routeWith(number(100), refusedFirst, number(2), number(1));
    await fetchEach(stand);
    expect(stand.othersMost()).toEqual([null, 100, 100, 100]);
    expect(stand.requests.map((r) => r.link.accountId)).toEqual([ACC, ACC_2, ACC_2, ACC_3]);
    expect(stand.tokens()).toEqual(["AT-1", "AT-1", "AT-2", "AT-2"]);
  });
});

describe("OM4 the bank refuses the token at the extra request", () => {
  it("OX4 both parts are kept, with calls 1 / 1; acc-002 is asked for with AT-2 and othersMost 1, calls 2 / 2", async () => {
    const stand = routeWith(number(1, REFUSED), number(1));
    expect(await fetchFrom(stand.route, ACC)).toStrictEqual(answerPart(1));
    expect(stand.calls()).toEqual([1, 1]);
    expect(await fetchFrom(stand.route, ACC_2)).toStrictEqual(answerPart(2));
    expect(stand.calls()).toEqual([2, 2]);
    expect(stand.tokens()).toEqual(["AT-1", "AT-2"]);
    expect(stand.othersMost()).toEqual([null, 1]);
  });

  it("in the second answer of the account: both parts are kept, no third request, and the next account gets AT-3", async () => {
    const stand = routeWith(refusedFirst, number(1, REFUSED), number(1));
    expect(await fetchFrom(stand.route, ACC)).toStrictEqual(answerPart(2));
    expect(stand.calls()).toEqual([2, 2]);
    expect(await fetchFrom(stand.route, ACC_2)).toStrictEqual(answerPart(3));
    expect(stand.calls()).toEqual([3, 3]);
    expect(stand.tokens()).toEqual(["AT-1", "AT-2", "AT-3"]);
  });

  it("beside another error of the balance: that error stays as it is, and the next account gets a new token", async () => {
    const stand = routeWith({ balance: GOES_ON.network, ...number(1, REFUSED) }, number(1));
    expect(await fetchFrom(stand.route, ACC)).toStrictEqual({
      transactions: pagesPart(textOf(1)),
      balances: failedPart("network"),
    });
    await fetchFrom(stand.route, ACC_2);
    expect(stand.tokens()).toEqual(["AT-1", "AT-2"]);
  });
});

describe("OM5 a rate limit at the extra request", () => {
  for (const seconds of [1800, 0, null])
    it(`${seconds === null ? "no time" : `${String(seconds)} seconds`}: both parts are kept, and later accounts are rate-limited with the same, without a call`, async () => {
      const stand = routeWith(number(1, limitedBy(seconds)));
      expect(await fetchFrom(stand.route, ACC)).toStrictEqual(answerPart(1));
      for (const accountId of [ACC_2, ACC_3, ACC])
        expect(await fetchFrom(stand.route, accountId)).toStrictEqual(
          bothParts(limitedPart(seconds)),
        );
      expect(await fetchFrom(stand.route, NO_LINK)).toStrictEqual(
        bothParts(failedPart("invalid-response")),
      );
      expect(stand.calls()).toEqual([1, 1]);
    });

  it("in the second answer of an account: both parts are kept, and the route stops with calls 2 / 2", async () => {
    const stand = routeWith(refusedFirst, number(1, limitedBy(60)));
    expect(await fetchFrom(stand.route, ACC)).toStrictEqual(answerPart(2));
    expect(await fetchFrom(stand.route, ACC_2)).toStrictEqual(bothParts(limitedPart(60)));
    expect(stand.calls()).toEqual([2, 2]);
  });
});

describe("OM6 other errors of the extra request", () => {
  for (const error of [...Object.values(GOES_ON), null])
    it(`${error?.kind ?? "null"}: both parts as they arrived, and the next account with the same token`, async () => {
      const stand = routeWith(number(1, error), {
        balance: GOES_ON["client-error"],
        ...number(1, error),
      });
      expect(await fetchFrom(stand.route, ACC)).toStrictEqual(answerPart(1));
      expect(await fetchFrom(stand.route, ACC_2)).toStrictEqual({
        transactions: pagesPart(textOf(2)),
        balances: failedPart("client-error"),
      });
      expect(await fetchFrom(stand.route, ACC_3)).toStrictEqual(answerPart(3));
      expect(stand.tokens()).toEqual(["AT-1", "AT-1", "AT-1"]);
      expect(stand.calls()).toEqual([1, 3]);
    });
});

describe("OM7 one run, one bank", () => {
  it("a new route passes null for its first account, whatever numbers earlier routes got", async () => {
    // The first account of each route is another one, so a number that was kept would not be its own.
    for (const order of [ALL, [ACC_2, ACC_3, ACC], [ACC_3, ACC, ACC_2]]) {
      const stand = routeWith(number(100), number(7), number(1));
      await fetchEach(stand, order);
      expect(stand.othersMost()).toEqual([null, 100, 100]);
    }
  });

  it("two routes that are used in turns never pass each other's numbers", async () => {
    const a = routeWith(number(100), number(1), number(1));
    const b = routeWith(number(7), number(9), number(1));
    await fetchFrom(a.route, ACC);
    await fetchFrom(b.route, ACC_2);
    await fetchFrom(a.route, ACC_2);
    await fetchFrom(b.route, ACC);
    await fetchFrom(a.route, ACC_3);
    await fetchFrom(b.route, ACC_3);
    expect(a.othersMost()).toEqual([null, 100, 100]);
    expect(b.othersMost()).toEqual([null, 7, 9]);
  });
});

describe("OM8 OX6 a stored text is judged by itself alone", () => {
  for (const { others, incomplete } of [
    { others: "null", incomplete: ["not-shown"] },
    { others: "3", incomplete: undefined },
    { others: "1", incomplete: ["not-shown"] },
  ])
    it(`one item, longer null and others ${others}: ${incomplete?.join() ?? "no key incomplete"}, on a new route, on one with numbers and on one that has stopped`, async () => {
      const raw = {
        window: SB1.window,
        pages: [storedFor([item()], { longer: "null", others })],
      };
      const parse = ({ route }: Stand) => okOf(route.parseTransactions(ACC, raw, "raw:acc-001:1"));

      const { batch, ...rest } = parse(routeWith());
      expect(rest).toStrictEqual({
        leftOut: 0,
        ...(incomplete === undefined ? {} : { incomplete }),
      });
      expect(batch.transactions).toHaveLength(1);

      const withNumbers = routeWith(number(100), number(50));
      await fetchEach(withNumbers, [ACC_2, ACC]);
      expect(withNumbers.calls()).toEqual([1, 2]);
      expect(parse(withNumbers)).toStrictEqual({ batch, ...rest });

      const stopped = routeWith({ balance: limitedBy(60), ...number(100) });
      await fetchEach(stopped, [ACC_2, ACC]);
      expect(stopped.calls()).toEqual([1, 1]);
      expect(parse(stopped)).toStrictEqual({ batch, ...rest });
    });
});
