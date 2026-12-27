// T061 pushed lists: property tests (src/store/SPEC.md § Invariants › Pushed lists (property tests, T061);
// § Acceptance criteria › Pushed lists PL3–PL5). A model test against an in-memory map, also with the store
// closed and reopened between calls; rejected calls change no row; and the stored blob never shows its
// content. Deterministic: the fixed seed of tests/helpers/scenarios.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  listBlob,
  listRows,
  listsOf,
  openList,
  rowsText,
} from "../../tests/helpers/pushed-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  installGuards,
  keyK2,
  okOf,
  openOk,
  optionsFor,
  tempDir,
} from "../../tests/helpers/scenarios.js";
import type { Store } from "./index.js";

installGuards();

/** Property runs open real SQLite files; they get an explicit time limit (as in T059). */
const SLOW = 60_000;

const ACCOUNTS = ["acc-001", "acc-002", "acc-003"] as const;
const ACTUALS = ["act-001", "act-002", "act-009"] as const;

/** Any valid id list: sorted in code-unit order, without repeats; any characters. */
const idList = fc
  .uniqueArray(fc.string({ minLength: 1, maxLength: 12, unit: "binary" }), { maxLength: 6 })
  .map((ids) => [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));

type Op =
  | { readonly op: "get"; readonly account: string; readonly actual: string }
  | {
      readonly op: "save";
      readonly account: string;
      readonly actual: string;
      readonly ids: string[];
    }
  | { readonly op: "reopen" };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    op: fc.constant("get" as const),
    account: fc.constantFrom(...ACCOUNTS),
    actual: fc.constantFrom(...ACTUALS),
  }),
  fc.record({
    op: fc.constant("save" as const),
    account: fc.constantFrom(...ACCOUNTS),
    actual: fc.constantFrom(...ACTUALS),
    ids: idList,
  }),
  fc.constant({ op: "reopen" as const }),
);

describe("Invariant: model test of get and save against an in-memory map, with reopening", () => {
  it(
    "every result equals the model's; get with another Actual account id gives []",
    async () => {
      await fc.assert(
        fc.asyncProperty(fc.array(opArb, { maxLength: 12 }), async (ops) => {
          const dir = tempDir();
          const options = optionsFor(dir);
          let store: Store = await openOk(options);
          const model = new Map<string, { actual: string; ids: string[] }>();
          for (const o of ops) {
            if (o.op === "reopen") {
              store.close();
              store = await openOk(options);
            } else if (o.op === "save") {
              expect(await listsOf(store).save(o.account, o.actual, o.ids)).toStrictEqual({
                ok: true,
                value: null,
              });
              model.set(o.account, { actual: o.actual, ids: [...o.ids] });
            } else {
              const saved = model.get(o.account);
              const expected = saved?.actual === o.actual ? saved.ids : [];
              expect(await listsOf(store).get(o.account, o.actual)).toStrictEqual({
                ok: true,
                value: expected,
              });
            }
          }
          expect(listRows(options.path).map((r) => r.accountId)).toEqual([...model.keys()].sort());
          store.close();
        }),
        { numRuns: 25 },
      );
    },
    SLOW,
  );
});

/** Arguments that must be refused, as [accountId, actualAccountId, ids]. */
const badCall = fc.oneof(
  fc.tuple(
    fc.string({ maxLength: 8 }).filter((s) => !/^[a-z0-9][a-z0-9-]*$/.test(s)),
    fc.constantFrom(...ACTUALS),
    idList,
  ),
  fc.tuple(fc.constantFrom(...ACCOUNTS), fc.constant(""), idList),
  fc.tuple(
    fc.constantFrom(...ACCOUNTS),
    fc.constantFrom(...ACTUALS),
    idList.filter((ids) => ids.length >= 2).map((ids) => [...ids].reverse()),
  ),
  fc.tuple(
    fc.constantFrom(...ACCOUNTS),
    fc.constantFrom(...ACTUALS),
    fc.string({ minLength: 1, maxLength: 4 }).map((id) => [id, id]),
  ),
);

describe("Invariant: a call that rejects never changes the stored rows; save never changes another account's row", () => {
  it(
    "refused get and save leave every row as it was",
    async () => {
      const dir = tempDir();
      const options = optionsFor(dir);
      const store = await openOk(options);
      const p = listsOf(store);
      okOf(await p.save("acc-001", "act-001", ["r1", "r2"]));
      okOf(await p.save("acc-002", "act-002", ["x1"]));
      await fc.assert(
        fc.asyncProperty(badCall, async ([account, actual, ids]) => {
          const before = rowsText(options.path);
          await expect(p.save(account, actual, ids)).rejects.toBeInstanceOf(RangeError);
          if (account === "" || !/^[a-z0-9][a-z0-9-]*$/.test(account) || actual === "")
            await expect(p.get(account, actual)).rejects.toBeInstanceOf(RangeError);
          expect(rowsText(options.path)).toEqual(before);
        }),
        { numRuns: 40 },
      );
    },
    SLOW,
  );

  it(
    "a successful save changes the row of its own account only",
    async () => {
      const dir = tempDir();
      const options = optionsFor(dir);
      const store = await openOk(options);
      const p = listsOf(store);
      for (const a of ACCOUNTS) okOf(await p.save(a, "act-001", ["r0"]));
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(...ACCOUNTS),
          fc.constantFrom(...ACTUALS),
          idList,
          async (account, actual, ids) => {
            const before = listRows(options.path).filter((r) => r.accountId !== account);
            okOf(await p.save(account, actual, ids));
            expect(listRows(options.path).filter((r) => r.accountId !== account)).toEqual(before);
          },
        ),
        { numRuns: 30 },
      );
    },
    SLOW,
  );
});

describe("Invariant: the stored blob shows nothing and opens only with its key and account id", () => {
  it(
    "the blob holds neither the JSON text, nor an id, nor the Actual account id; another key or account id does not open it",
    async () => {
      const dir = tempDir();
      const options = optionsFor(dir);
      const store = await openOk(options);
      const p = listsOf(store);
      await fc.assert(
        fc.asyncProperty(
          fc
            .uniqueArray(fc.string({ minLength: 4, maxLength: 16 }), { maxLength: 5 })
            .map((ids) => [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))),
          fc.string({ minLength: 4, maxLength: 16 }),
          async (ids, actual) => {
            okOf(await p.save("acc-001", actual, ids));
            const blob = Buffer.from(listBlob(options.path, "acc-001"));
            const text = JSON.stringify({ actualAccountId: actual, ids });
            for (const s of [text, actual, ...ids])
              expect(blob.includes(Buffer.from(s, "utf8"))).toBe(false);
            expect(openList(options.key, "acc-001", blob)).toBe(text);
            expect(openList(keyK2(), "acc-001", blob)).toBeNull();
            expect(openList(options.key, "acc-002", blob)).toBeNull();
          },
        ),
        { numRuns: 30 },
      );
    },
    SLOW,
  );
});
