// T177 SB1 adapter, fetching: the invariants, for any answers (SPEC.md § Invariants of fetching; also SF2, SF4,
// SF6, SF7, SF10 and SF11 for generated input).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure, reply, type Reply } from "../../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accountsBody,
  fetchAccount,
  GOOD_ACCOUNTS,
  GOOD_TRANSACTIONS,
  READER,
  readerHarness,
  requestsOf,
  storedPage,
  valueOf,
} from "../../../tests/helpers/sb1-reader.js";

/** Fails unless every kind was generated at least once. */
function expectSeen(seen: Readonly<Record<string, number>>) {
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
}

// ---- Any answers ----

/** A list with one item and no errors: only after this one a longer period can be asked for. */
const ONE_ITEM = '{"transactions":[{"n":1}]}';

/** An answer of any kind; the usual statuses are the most frequent ones. */
const anyAnswer: fc.Arbitrary<Reply> = fc.oneof(
  { weight: 2, arbitrary: fc.constantFrom(failure("network"), failure("timeout")) },
  {
    weight: 6,
    arbitrary: fc
      .tuple(
        fc.oneof(
          { weight: 4, arbitrary: fc.constantFrom(200, 401, 404, 429, 500, 503) },
          { weight: 1, arbitrary: fc.integer({ min: 100, max: 599 }) },
        ),
        fc.oneof(
          { weight: 2, arbitrary: fc.constantFrom(GOOD_ACCOUNTS, GOOD_TRANSACTIONS) },
          { weight: 2, arbitrary: fc.constant(ONE_ITEM) },
          { weight: 1, arbitrary: fc.json() },
          { weight: 1, arbitrary: fc.string() },
        ),
        fc.dictionary(fc.constantFrom("retry-after", "location"), fc.string()),
      )
      .map(([status, body, headers]) => reply(status, body, headers)),
  },
);
const anyAnswers = fc.array(anyAnswer, { minLength: 1, maxLength: 5 });

/** Only no answer and a 5xx are tried again. */
const isRetried = (answer: Reply): boolean =>
  !answer.ok || (answer.response.status >= 500 && answer.response.status <= 599);

/** How many requests these answers need; the stand-in gives the last one again and again. */
function requestsFor(answers: readonly Reply[], maxRetries: number): number {
  const first = answers.findIndex((answer) => !isRetried(answer));
  return first === -1 ? maxRetries + 1 : Math.min(first + 1, maxRetries + 1);
}

/** The status of the answer to request `n`, counted from 1; null when there was none. */
function statusOf(answers: readonly Reply[], n: number): number | null {
  const answer = answers[Math.min(n, answers.length) - 1];
  return answer?.ok === true ? answer.response.status : null;
}

/** Whether request `n` got a list with items and without errors. */
function gotItems(answers: readonly Reply[], n: number): boolean {
  const answer = answers[Math.min(n, answers.length) - 1];
  const status = statusOf(answers, n) ?? 0;
  return answer?.ok === true && answer.response.body === ONE_ITEM && status >= 200 && status < 300;
}

describe("invariants for any answers", () => {
  it("fetchAccount: at most maxRetries + 1 GET requests for the balance, and the higher of that and 2 for transactions, one log entry for each", async () => {
    const seen = { refused: 0, bothAsked: 0, allRetriesUsed: 0, ok: 0, error: 0 };
    const extras = { asked: 0, afterRetry: 0, withoutRetries: 0, noneLeft: 0, balanceStops: 0 };
    await fc.assert(
      fc.asyncProperty(
        anyAnswers,
        anyAnswers,
        fc.integer({ min: 0, max: 3 }),
        async (transactions, accounts, maxRetries) => {
          const h = readerHarness({ transactions, accounts, options: { maxRetries } });
          const result = await fetchAccount(h);
          const first = requestsFor(transactions, maxRetries);
          const isRefused = statusOf(transactions, first) === 401;
          const second = isRefused ? 0 : requestsFor(accounts, maxRetries);

          // The longer period (§ Cut lists, Requests): once, and only in place of a retry that is left.
          const isOpen = gotItems(transactions, first);
          const isStopped = [401, 429].includes(statusOf(accounts, second) ?? 0);
          const isLeft = first < Math.max(maxRetries + 1, 2);
          const extra = isOpen && !isStopped && isLeft ? 1 : 0;

          expect(h.sentTo("transactions")).toHaveLength(first + extra);
          expect(first + extra).toBeLessThanOrEqual(Math.max(maxRetries + 1, 2));
          expect(requestsOf(result).sent).toBe(first + extra);
          expect(h.sentTo("accounts")).toHaveLength(second);
          expect(h.requests).toHaveLength(first + second + extra);
          expect(h.requests.every(({ method, body }) => method === "GET" && body === null)).toBe(
            true,
          );
          expect(h.sleeps).toHaveLength(first - 1 + Math.max(second - 1, 0));
          const entry =
            (op: "transactions" | "balance", answers: readonly Reply[]) =>
            (_: unknown, i: number) => ({
              op,
              method: "GET",
              status: statusOf(answers, i + 1),
              attempt: i + 1,
            });
          expect(h.logs).toStrictEqual([
            ...Array.from({ length: first }, entry("transactions", transactions)),
            ...Array.from({ length: second }, entry("balance", accounts)),
            ...Array.from({ length: extra }, () => ({
              op: "transactions",
              method: "GET",
              status: statusOf(transactions, first + 1),
              attempt: 1,
            })),
          ]);
          if (isRefused) expect(result.balance).toStrictEqual(result.transactions);

          seen[isRefused ? "refused" : "bothAsked"] += 1;
          if (maxRetries > 0 && first === maxRetries + 1) seen.allRetriesUsed += 1;
          extras.asked += extra;
          if (extra === 1 && first > 1) extras.afterRetry += 1;
          if (extra === 1 && maxRetries === 0) extras.withoutRetries += 1;
          if (isOpen && !isLeft) extras.noneLeft += 1;
          if (isOpen && isStopped) extras.balanceStops += 1;
          for (const { ok } of [result.transactions, result.balance])
            seen[ok ? "ok" : "error"] += 1;
        },
      ),
      { numRuns: 1_000 },
    );
    expectSeen(seen);
    expectSeen(extras);
  });

  it("listAccounts: at most maxRetries + 1 GET requests, all for the accounts", async () => {
    const seen = { allRetriesUsed: 0, ok: 0, error: 0 };
    await fc.assert(
      fc.asyncProperty(anyAnswers, fc.integer({ min: 0, max: 3 }), async (accounts, maxRetries) => {
        const h = readerHarness({ accounts, options: { maxRetries } });
        const { ok } = await h.reader.listAccounts(READER.accessToken);
        const count = requestsFor(accounts, maxRetries);
        expect(h.requests.map(({ method, url }) => `${method} ${url}`)).toEqual(
          Array.from({ length: count }, () => "GET https://api.example/syn/accounts?all=true"),
        );
        expect(h.logs).toHaveLength(count);
        seen[ok ? "ok" : "error"] += 1;
        if (maxRetries > 0 && count === maxRetries + 1) seen.allRetriesUsed += 1;
      }),
    );
    expectSeen(seen);
  });
});

// ---- Any account key ----

describe("invariant of the request for transactions", () => {
  it("any usable account key comes back unchanged from the query, and nothing else changes", async () => {
    const seen = { longest: 0, other: 0, encoded: 0 };
    const character = fc.integer({ min: 0x21, max: 0x7e }).map((code) => String.fromCharCode(code));
    const key = fc.oneof(
      fc.string({ unit: character, minLength: 1, maxLength: 40 }),
      fc.string({ unit: character, minLength: 1, maxLength: 512 }),
      fc.string({ unit: character, minLength: 512, maxLength: 512 }),
    );
    await fc.assert(
      fc.asyncProperty(key, async (accountKey) => {
        const h = readerHarness();
        await fetchAccount(h, { link: { accountId: "acc-001", accountKey } });
        const encoded = encodeURIComponent(accountKey);
        const url = `https://api.example/syn/transactions?account=${encoded}&from=2026-03-01&to=2026-03-31`;
        expect(h.requests[0]?.url).toBe(url);
        expect(new URL(url).searchParams.get("account")).toBe(accountKey);
        seen[accountKey.length === 512 ? "longest" : "other"] += 1;
        if (encoded !== accountKey) seen.encoded += 1;
      }),
    );
    expectSeen(seen);
  });
});

// ---- Any list of accounts ----

/** White space that JSON allows between two tokens. */
const space = fc.constantFrom("", "", " ", "\n\t ");
/** A JSON number as a text, also one that no float holds. */
const numberText = fc.oneof(
  fc.constantFrom("0", "-0", "1500.00", "1e3", "-1.50E-7", "1e400", "12345678901234567890.10"),
  fc
    .tuple(fc.constantFrom("", "-"), fc.nat(), fc.constantFrom("", ".0", ".5", ".50", ".125"))
    .map((parts) => parts.join("")),
);
/** The JSON text of a balance, or null when the entry has no such member. */
const amount = fc.oneof(
  { weight: 4, arbitrary: numberText },
  { weight: 1, arbitrary: fc.constantFrom(null, "null", '"1.50"', "true", "[1.50]") },
);
const currency = fc.constantFrom('"NOK"', '"EUR"', '"kr"', "null", "7", null);
const isNumber = (text: string | null): text is string => text !== null && /^-?\d/.test(text);
const isCurrency = (text: string | null): text is string =>
  text !== null && /^"[A-Z]{3}"$/.test(text);

/** An entry as a JSON text with its members in any order; other members hold any JSON. */
const entryWith = (key: string) =>
  fc
    .record({
      balance: amount,
      availableBalance: amount,
      currencyCode: currency,
      others: fc.tuple(fc.json(), fc.json(), fc.json()),
      space,
    })
    .chain(({ balance, availableBalance, currencyCode, others, space: s }) => {
      const members = Object.entries({
        key: JSON.stringify(key),
        name: others[0],
        owner: others[1],
        syn: others[2],
        balance,
        availableBalance,
        currencyCode,
      }).flatMap(([name, text]) => (text === null ? [] : [`"${name}"${s}:${s}${text}`]));
      return fc
        .shuffledSubarray(members, { minLength: members.length, maxLength: members.length })
        .map((shuffled) => ({
          text: `{${s}${shuffled.join(`${s},${s}`)}${s}}`,
          balance,
          availableBalance,
          currencyCode,
        }));
    });
const otherEntry = fc.oneof(
  entryWith("k-2").map(({ text }) => text),
  fc.json(),
);

describe("invariant of the stored balance", () => {
  it("for any list it holds only the three members, each number as it is written", async () => {
    const seen = { number: 0, noNumber: 0, currency: 0, noCurrency: 0 };
    await fc.assert(
      fc.asyncProperty(
        fc.array(otherEntry, { maxLength: 3 }),
        entryWith(READER.link.accountKey),
        fc.array(otherEntry, { maxLength: 3 }),
        fc.json(),
        async (before, entry, behind, errors) => {
          const body = `{"errors":${errors},"accounts":[${[...before, entry.text, ...behind].join(",")}]}`;
          const h = readerHarness({ accounts: [reply(200, body)] });
          const stored = valueOf((await fetchAccount(h)).balance);
          const number = (text: string | null) => (isNumber(text) ? text : "null");
          const code = isCurrency(entry.currencyCode) ? entry.currencyCode : "null";
          expect(stored).toStrictEqual({
            accountId: "acc-001",
            body: `{"balance":${number(entry.balance)},"availableBalance":${number(entry.availableBalance)},"currencyCode":${code}}`,
          });
          for (const text of [entry.balance, entry.availableBalance])
            seen[isNumber(text) ? "number" : "noNumber"] += 1;
          seen[isCurrency(entry.currencyCode) ? "currency" : "noCurrency"] += 1;
        },
      ),
    );
    expectSeen(seen);
  });
});

describe("invariant of the stored transactions", () => {
  it("any JSON body is stored unchanged, with the days of the window and the number of the longer period", async () => {
    const seen = { items: 0, noItems: 0 };
    /** With the number of items of a list `transactions`; both requests get the same answer. */
    const withNumber = fc.oneof(
      fc
        .oneof(
          fc.json(),
          numberText,
          entryWith("k-2").map(({ text }) => text),
        )
        .map((json) => ({ json, longer: null })),
      fc.array(fc.json(), { maxLength: 4 }).map((items) => ({
        json: `{"transactions":[${items.join(",")}]}`,
        longer: items.length === 0 ? null : items.length,
      })),
    );
    await fc.assert(
      fc.asyncProperty(withNumber, space, async ({ json, longer }, s) => {
        const body = `${s}${json}${s}`;
        const h = readerHarness({ transactions: [reply(200, body)] });
        const { pages } = valueOf((await fetchAccount(h)).transactions);
        expect(pages).toStrictEqual([storedPage(body, { longer })]);
        seen[longer === null ? "noItems" : "items"] += 1;
      }),
    );
    expectSeen(seen);
  });
});

describe("invariant of the list of accounts", () => {
  it("every entry is an account or is counted once, and a name is clean and at most 40 long", async () => {
    const seen = { account: 0, withoutKey: 0, withoutOwner: 0, name: 0, longName: 0, noName: 0 };
    const entry = fc.record({
      kind: fc.constantFrom("account", "withoutKey", "withoutOwner"),
      name: fc.oneof(
        fc.string({ unit: "binary", maxLength: 60 }),
        fc.string({ unit: "grapheme", minLength: 41, maxLength: 60 }),
        fc.constantFrom("", "\u0007", null),
      ),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(entry, { maxLength: 6 }), async (entries) => {
        const texts = entries.map(({ kind, name }, i) =>
          JSON.stringify({
            key: kind === "withoutKey" ? `k ${String(i)}` : `k-${String(i)}`,
            ...(kind === "withoutOwner" ? {} : { owner: {} }),
            accountNumber: `NUMBER${String(i)}1234`,
            name,
          }),
        );
        const h = readerHarness({ accounts: [reply(200, accountsBody(...texts))] });
        const result = valueOf(await h.reader.listAccounts(READER.accessToken));
        const count = (kind: string) => entries.filter((e) => e.kind === kind).length;
        expect(result.accounts.map(({ accountKey }) => accountKey)).toEqual(
          entries.flatMap(({ kind }, i) => (kind === "account" ? [`k-${String(i)}`] : [])),
        );
        expect(result.accountsWithoutKey).toBe(count("withoutKey"));
        expect(result.accountsWithoutOwner).toBe(count("withoutOwner"));
        expect(JSON.stringify(result)).not.toContain("NUMBER");
        for (const { name, numberEnd } of result.accounts) {
          expect(numberEnd).toBe("1234");
          if (name === null) {
            seen.noName += 1;
            continue;
          }
          expect(name).not.toMatch(/[\p{C}\p{Zl}\p{Zp}]/u);
          expect(name).toMatch(/^\S/u);
          expect(Array.from(name).length).toBeLessThanOrEqual(40);
          seen.name += 1;
          if (Array.from(name).length === 40) seen.longName += 1;
        }
        for (const { kind } of entries) seen[kind] += 1;
      }),
    );
    expectSeen(seen);
  });
});
