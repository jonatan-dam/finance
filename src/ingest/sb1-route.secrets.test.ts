// T184 ingest: the SB1 route shows no token, account key, consent id or text of a bank or of a thrown error
// (src/ingest/SPEC.md § What is stored, and what is shown; acceptance criterion SX10). Every secret of a test is a
// marker that nothing else holds. That nothing is written to `console` is checked by the guards after every test.
// All data is synthetic.
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC_2 } from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { item, stored, storedAnswer } from "../../tests/helpers/sb1-parse.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCESS_ERRORS,
  arrived,
  brokenToken,
  expectNone,
  fetchFrom,
  GOES_ON,
  grant,
  limitedBy,
  minutesAfter,
  noAccess,
  REFUSED,
  SB1,
  sb1Input,
  type Setup,
  START,
} from "../../tests/helpers/sb1-route.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, okOf } from "../../tests/helpers/scenarios.js";
import { type BankRoute, createSb1Route } from "./index.js";

installGuards();

/** Part of every marker, so that no check can miss one. */
const MARK = "Zq7marker";
const KEY = `key-${MARK}-1`;
const CONSENT = `consent-${MARK}`;
const TEXT = `"text ${MARK}"`;

/** An answer whose every text holds a marker. */
const MARKED_ITEM = item({
  id: TEXT,
  nonUniqueId: TEXT,
  description: TEXT,
  transactionTitle: TEXT,
  remoteAccountName: TEXT,
  remoteAccountNumber: TEXT,
  typeCode: TEXT,
});
const MARKED_TEXT = stored([MARKED_ITEM], { more: { errors: `[${TEXT}]` } });
const MARKED_BODY = `{"currencyCode":"NOK","balance":1.00,"note":${TEXT}}`;

const boom = () => new Error(`thrown ${MARK}`, { cause: MARK });
const until = minutesAfter(START, SB1.accessMinutes);
const granted = (n: number) =>
  grant(`token-${MARK}-${String(n)}`, until, `${CONSENT}-${String(n)}`);

/** A route whose token, keys, consent ids and answers are markers. */
function markedRoute(setup: Setup = {}, now?: () => Date) {
  const { input, tokens } = sb1Input({
    access: granted,
    reader: (request) => arrived(request, { text: MARKED_TEXT, body: MARKED_BODY }),
    ...setup,
    input: {
      consentId: CONSENT,
      links: [
        { accountId: ACC, accountKey: KEY },
        { accountId: ACC_2, accountKey: `key-${MARK}-2` },
      ],
      ...setup.input,
    },
  });
  const route = okOf(createSb1Route(now === undefined ? input : { ...input, now }));
  return { route, tokens };
}

/** Everything that printing `value` can show. */
const shown = (value: unknown): string =>
  JSON.stringify(value) + inspect(value, { showHidden: true, depth: Infinity });

/** The errors of `fetchAccount`; fails when it rejects. */
async function errorsOf(route: BankRoute, accountId: string): Promise<unknown[]> {
  const { transactions, balances } = await fetchFrom(route, accountId);
  return [transactions, balances].flatMap((part) => (part.ok ? [] : [part.error]));
}

const throwing = (): never => {
  throw boom();
};

/** Setups in which `fetchAccount` gives at least one error. */
const FAILING: Readonly<Record<string, Setup>> = {
  ...Object.fromEntries(
    Object.entries(ACCESS_ERRORS).map(([name, { error }]) => [
      `access gives ${name}`,
      { access: () => noAccess(error) },
    ]),
  ),
  "access rejects": { access: () => Promise.reject(boom()) },
  "access throws": { access: throwing },
  "accessToken() throws": { access: () => brokenToken(until, `thrown ${MARK}`) },
  "access throws after a refusal": {
    access: (n) => (n === 1 ? granted(1) : throwing()),
    reader: (request) => arrived(request, { transactions: REFUSED, body: MARKED_BODY }),
  },
  "the reader rejects": { reader: () => Promise.reject(boom()) },
  "the reader throws": { reader: throwing },
  "both tokens are refused": {
    reader: (request) => arrived(request, { transactions: REFUSED, body: MARKED_BODY }),
  },
  "the balance is refused": {
    reader: (request) => arrived(request, { text: MARKED_TEXT, balance: REFUSED }),
  },
  "a rate limit": {
    reader: (request) => arrived(request, { text: MARKED_TEXT, balance: limitedBy(60) }),
  },
  ...Object.fromEntries(
    Object.values(GOES_ON).map((error) => [
      `the reader gives ${error.kind}`,
      { reader: (request) => arrived(request, { transactions: error, balance: error }) },
    ]),
  ),
  "no consent": { input: { consentId: null } },
  "no link": { input: { links: [{ accountId: "acc-008", accountKey: KEY }] } },
};

describe("SX10 no error of fetchAccount holds a marker, and neither does the route", () => {
  for (const [name, setup] of Object.entries(FAILING))
    it(name, async () => {
      const { route } = markedRoute(setup);
      const errors = [...(await errorsOf(route, ACC)), ...(await errorsOf(route, ACC_2))];
      expect(errors.length).toBeGreaterThanOrEqual(2);
      expectNone(shown(errors), [MARK]);
      expectNone(shown(route), [MARK]);
    });

  it("now throws: the answers arrive, and the route shows nothing", async () => {
    const { route, tokens } = markedRoute({}, throwing);
    expect(await errorsOf(route, ACC)).toEqual([]);
    expect(await errorsOf(route, ACC_2)).toEqual([]);
    expect(tokens()).toEqual([`token-${MARK}-1`, `token-${MARK}-2`]);
    expectNone(shown(route), [MARK]);
  });
});

describe("SX10 printing the route", () => {
  it("shows no marker before, between and after requests, while it holds a token", async () => {
    const { route, tokens } = markedRoute();
    expectNone(shown(route), [MARK]);
    for (const accountId of [ACC, ACC_2]) {
      const result = await fetchFrom(route, accountId);
      expect(shown(result)).toContain(MARK); // the answer itself is passed on to be stored
      expectNone(shown(route), [MARK]);
    }
    expect(tokens()).toEqual([`token-${MARK}-1`, `token-${MARK}-1`]);
  });
});

describe("SX10 no error of the parsers holds a marker", () => {
  it("parseTransactions and parseBalance, with markers in every text and in the reference", () => {
    const { route } = markedRoute();
    const window = SB1.window;
    const results = [
      ...[MARK, storedAnswer(`{"transactions":${TEXT}}`), `[${TEXT}]`].map((page) =>
        route.parseTransactions(ACC, { window, pages: [page] }, MARK),
      ),
      ...[
        MARK,
        `[${TEXT}]`,
        `{"currencyCode":${TEXT},"balance":1.00}`,
        `{"currencyCode":"NOK","balance":${TEXT}}`,
        `{"currencyCode":"NOK","balance":1e3,"note":${TEXT}}`,
      ].map((body) => route.parseBalance(ACC, body, MARK)),
    ];
    for (const result of results) {
      expect(result.ok).toBe(false);
      expectNone(shown(result), [MARK]);
    }
  });

  it("the reasons and the count of an incomplete answer hold none either", () => {
    const text = stored([MARKED_ITEM, item({ bookingStatus: TEXT })], {
      more: { errors: `[${TEXT}]` },
    });
    const { leftOut, incomplete } = okOf(
      markedRoute().route.parseTransactions(ACC, { window: SB1.window, pages: [text] }, MARK),
    );
    expect({ leftOut, incomplete }).toStrictEqual({
      leftOut: 1,
      incomplete: ["errors", "skipped"],
    });
  });
});

describe("SX10 no message of a wiring error holds a marker", () => {
  it("two links with one marked account id, or with one marked account key", () => {
    const id = `acc-${MARK}`;
    const { input } = sb1Input({ input: { consentId: CONSENT } });
    for (const links of [
      [
        { accountId: id, accountKey: KEY },
        { accountId: id, accountKey: `${KEY}0` },
      ],
      [
        { accountId: id, accountKey: KEY },
        { accountId: `${id}0`, accountKey: KEY },
      ],
    ]) {
      let caught: unknown;
      try {
        createSb1Route({ ...input, links });
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(RangeError);
      expectNone(shown(caught), [MARK]);
    }
  });
});
