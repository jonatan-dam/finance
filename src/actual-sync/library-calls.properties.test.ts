// T057 Library calls: the invariants of src/actual-sync/SPEC.md § Invariants, "Property tests for the library
// calls", with a stand-in library in memory and a recorded `fetch`. fast-check runs with the fixed seed of
// tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ADDRESS_KINDS, guardFetch } from "../../tests/helpers/fetch-server.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_SITES,
  type Answer,
  type Answers,
  BUDGETS,
  CODES,
  DONE,
  FAILING,
  gives,
  libraryError,
  named,
  opened,
  readyFor,
  rejects,
  session,
  START,
  throws,
  transaction,
  without,
} from "../../tests/helpers/library-calls.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure, LIBRARY_ERROR_KINDS } from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed (fc.configureGlobal)

// ---- The replaced fetch ----

const SERVER = "https://actual.example:5006";
const REDIRECTS = [301, 302, 303, 307, 308];

const ownAddress = fc
  .constantFrom("/", "/sync/sync", "/account/validate?x=1", "//other.example/", "/a#b")
  .map((path) => `${SERVER}${path}`);
const otherAddress = fc.constantFrom(
  "http://actual.example:5006/sync",
  "https://actual.example/sync",
  "https://actual.example:5007/sync",
  "https://other.example:5006/sync",
  "https://actual.example.other.example:5006/sync",
  "https://other.example/?https://actual.example:5006/",
  "data:text/plain,invented",
);

const request = fc.record({
  to: fc.oneof(
    { weight: 3, arbitrary: fc.record({ address: ownAddress, own: fc.constant(true) }) },
    { weight: 1, arbitrary: fc.record({ address: otherAddress, own: fc.constant(false) }) },
  ),
  kind: fc.constantFrom(...ADDRESS_KINDS),
  options: fc.constantFrom<RequestInit[]>(
    {},
    { method: "POST", body: "invented" },
    { redirect: "follow" },
    { redirect: "error" },
    { redirect: "manual", method: "DELETE" },
  ),
  /** What the real fetch gives: an answer with this status, or a failure (null). */
  status: fc.constantFrom(200, 204, 304, 400, 500, null, ...REDIRECTS),
});

describe("guardFetch, for any sequence of requests and answers", () => {
  it('calls the real fetch only with addresses of the server\'s origin and with redirect: "manual"', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(request, { maxLength: 12 }), async (requests) => {
        const got: { readonly origin: string; readonly redirect: string }[] = [];
        let status: number | null = 200;
        const { fetch: guarded, refused } = guardFetch(SERVER, (...args) => {
          const { url, redirect } = new Request(...args);
          got.push({ origin: new URL(url).origin, redirect });
          return status === null
            ? Promise.reject(new Error("no contact"))
            : Promise.resolve(new Response(null, { status }));
        });
        let first: "redirect" | "address" | null = null;
        let passed = 0;
        for (const one of requests) {
          status = one.status;
          const outcome = await guarded(...one.kind.args(one.to.address, one.options)).then(
            (answer) => answer.status,
            (error: unknown) => (error instanceof TypeError ? "refused" : "failed"),
          );
          if (one.to.own) passed += 1;
          const isRedirect = status !== null && REDIRECTS.includes(status);
          if (!one.to.own || isRedirect) {
            expect(outcome).toBe("refused");
            first ??= one.to.own ? "redirect" : "address";
          } else expect(outcome).toBe(status ?? "failed");
          expect(refused()).toBe(first);
          expect(got).toHaveLength(passed);
        }
        for (const one of got) expect(one).toEqual({ origin: SERVER, redirect: "manual" });
      }),
    );
  });
});

// ---- Reading ----

const date = fc
  .record({
    y: fc.integer({ min: 2000, max: 2040 }),
    mo: fc.integer({ min: 1, max: 12 }),
    d: fc.integer({ min: 1, max: 28 }),
  })
  .map(({ y, mo, d }) => [y, mo, d].map((n) => String(n).padStart(2, "0")).join("-"));
const amount = fc.oneof(fc.maxSafeInteger(), fc.integer({ min: -100_000, max: 100_000 }));

/** A right transaction of the library, with an id of its own. */
const right = fc
  .record({
    date,
    amount,
    imported_id: fc.option(fc.string({ unit: "grapheme" })),
    cleared: fc.boolean(),
    reconciled: fc.boolean(),
    is_parent: fc.boolean(),
    transfer_id: fc.option(fc.string({ minLength: 1 })),
  })
  .map((fields) => transaction(fields));
const numbered = (items: readonly object[]) =>
  items.map((item, i) => ({ ...item, id: `e-${String(i)}` }));

/** The same transaction, but with one field missing or with any value at all. */
const spoilt = fc
  .tuple(
    right,
    fc.constantFrom("amount", "date", "cleared", "reconciled", "is_parent", "is_child"),
    fc.option(fc.oneof(fc.double(), fc.string(), fc.constantFrom(null, 0, 1, true))),
  )
  .map(([item, field, value]) =>
    value === null ? without(item, field) : { ...item, [field]: value },
  );

describe("entries, for any list of transactions from the library", () => {
  it("a right list gives as many entries, with the same values in the same order", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(right, { maxLength: 20 }).map(numbered), async (list) => {
        const { client } = await opened({ getTransactions: gives(list) });
        const expected = (list as ReturnType<typeof transaction>[]).map((t) => ({
          actualId: t.id,
          importedId: t.imported_id,
          amount: t.amount,
          date: t.date,
          cleared: t.cleared,
          reconciled: t.reconciled,
          split: t.is_parent,
          transfer: typeof t.transfer_id === "string",
        }));
        expect(await client.entries("act-001")).toStrictEqual({ ok: true, value: expected });
      }),
    );
  });

  it("a list with wrong items gives the same ids and amounts, or invalid-response", async () => {
    const list = fc
      .array(fc.oneof({ weight: 5, arbitrary: right }, { weight: 1, arbitrary: spoilt }), {
        maxLength: 12,
      })
      .map(numbered);
    await fc.assert(
      fc.asyncProperty(list, async (items) => {
        const { client } = await opened({ getTransactions: gives(items) });
        const result = await client.entries("act-001");
        if (!result.ok) {
          expect(result).toStrictEqual(failure("invalid-response"));
          return;
        }
        expect(result.value.map((e) => [e.actualId, e.amount])).toStrictEqual(
          items.map((item) => [item.id, "amount" in item ? item.amount : "no amount"]),
        );
      }),
    );
  });
});

// ---- Errors ----

const anyError = fc.oneof(
  fc.anything(),
  fc
    .tuple(fc.oneof(fc.constantFrom(...CODES.map(([code]) => code)), fc.anything()), fc.string())
    .map(([code, message]) => libraryError(code, message)),
);

describe("any error that the library throws", () => {
  it("gives a result with only ok and a LibraryErrorKind, in every call", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...ALL_SITES),
        fc.constantFrom(...FAILING),
        anyError,
        fc.constantFrom(undefined, "redirect" as const, "address" as const),
        async (site, [, fails], error, refused) => {
          const s = await readyFor(site);
          s.answer({ [site.method]: fails(error) });
          if (refused) s.refuse(refused);
          await site.make(s.client);
          expect(s.results).toHaveLength(1);
          const [result] = s.results as [Record<string, unknown>];
          expect(Reflect.ownKeys(result).sort()).toEqual(["error", "ok"]);
          expect(result["ok"]).toBe(false);
          expect(LIBRARY_ERROR_KINDS).toContain(result["error"]);
        },
      ),
    );
  });
});

// ---- Opening ----

const anyAnswer: fc.Arbitrary<Answer> = fc.oneof(
  { weight: 4, arbitrary: fc.anything().map(gives) },
  { weight: 1, arbitrary: anyError.map(rejects) },
  { weight: 1, arbitrary: anyError.map(throws) },
);
const budgets: fc.Arbitrary<Answer> = fc.oneof(
  { weight: 5, arbitrary: fc.constant(gives(BUDGETS)) },
  { weight: 1, arbitrary: anyAnswer },
);

describe("open, whatever the library answers or throws", () => {
  it("gives ok only after loadBudget and then sync have succeeded", async () => {
    let oks = 0;
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          init: anyAnswer,
          downloadBudget: anyAnswer,
          getBudgets: budgets,
          loadBudget: anyAnswer,
          sync: anyAnswer,
          getServerVersion: anyAnswer,
        }),
        async (answers) => {
          const succeeded: string[] = [];
          const noted: Answers = Object.fromEntries(
            Object.entries(answers).map(([method, answer]) => [
              method,
              async () => {
                const value = await answer();
                succeeded.push(method);
                return value;
              },
            ]),
          );
          const { client, calls } = session(noted);
          const result = await client.open(START);
          if (result.ok) {
            oks += 1;
            expect(succeeded.slice(0, 5)).toEqual([
              "init",
              "downloadBudget",
              "getBudgets",
              "loadBudget",
              "sync",
            ]);
          } else {
            // Nothing follows the step that failed, so it is the last one that was called.
            expect(named(calls)).not.toContain("getServerVersion");
          }
        },
      ),
    );
    expect(oks, "some runs open the budget").toBeGreaterThan(10);
  });
});

// ---- Writing ----

describe("create, for any list", () => {
  it("gives the library the same ids, dates, amounts and cleared statuses, in one call", async () => {
    const create = fc.record({
      importedId: fc.string({ unit: "grapheme", minLength: 1 }),
      date,
      amount: amount.map(m),
      payeeName: fc.option(fc.string({ unit: "grapheme", minLength: 1 })),
      cleared: fc.boolean(),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(create, { minLength: 1, maxLength: 20 }), async (creates) => {
        const { client, calls } = await opened();
        expect(await client.create("act-001", creates)).toStrictEqual(DONE);
        expect(calls).toStrictEqual([
          [
            "addTransactions",
            "act-001",
            creates.map((c) => ({
              date: c.date,
              amount: c.amount,
              cleared: c.cleared,
              imported_id: c.importedId,
              ...(c.payeeName === null ? {} : { payee_name: c.payeeName }),
            })),
            { learnCategories: false, runTransfers: false },
          ],
        ]);
      }),
    );
  });
});
