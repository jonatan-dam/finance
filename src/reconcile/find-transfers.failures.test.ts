// T092 reconcile: an account that cannot be read ends the search for transfers, and no text of the stored data or the
// store is in a result (src/reconcile/SPEC.md § Reading the stored records, § Privacy of the transfers; acceptance
// criteria TM11 and TM12). Console is spied in every test (TM12). All data is synthetic.
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fakeImports, save, stateOf } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A,
  B,
  C,
  dataOf,
  groupOf,
  holding,
  into,
  matches,
  out,
  pair,
  storedTransfer,
  transferConfig,
  unbooked,
} from "../../tests/helpers/transfers.js";
import type { ImportDocument } from "../store/index.js";
import { findTransfers } from "./index.js";

installGuards();

type Fail = NonNullable<Parameters<typeof fakeImports>[1]>;

/** a1 and b1 are a pair, and so are b2 and c2: without one account, a pair of the others is still there. */
const [a1, b1] = [out("a1", mar(2)), into("b1", mar(2))];
const [b2, c2] = [out("b2", mar(9), 700), into("c2", mar(9), 700)];
const DATA = dataOf([a1, b1, b2, c2]);
const ORDER = [A, B, C] as const;
/** The failing account is the first, a middle and the last one. */
const EACH = ORDER.map((accountId) => ({ accountId }));

/** The calls up to and including the read of `accountId`. */
const readsTo = (accountId: (typeof ORDER)[number]) =>
  ORDER.slice(0, ORDER.indexOf(accountId) + 1).map((id) => `records ${id}`);

/** Expects the error `code` for `accountId`, without pairs, and no read of a later account. */
async function expectError(
  accountId: (typeof ORDER)[number],
  code: "storage" | "stored-invalid",
  about: string,
  given: { readonly records?: readonly ImportDocument[]; readonly answer?: Fail["answer"] },
): Promise<void> {
  const { imports, calls } = fakeImports(
    given.records === undefined ? DATA : { ...DATA, [accountId]: holding(given.records) },
    given.answer && { accountId, read: "records", answer: given.answer },
  );
  const result = await findTransfers(imports, transferConfig(3, ORDER));
  expect(result, about).toStrictEqual({ kind: "error", accountId, code });
  expect(calls, about).toEqual(readsTo(accountId));
}

describe("TM11 the account that cannot be read is named, without pairs, and no later one is read", () => {
  it("the accounts that the failures below start from give both pairs", async () => {
    const { imports, calls } = fakeImports(DATA);
    expect(await findTransfers(imports, transferConfig(3, ORDER))).toStrictEqual({
      kind: "matched",
      matches: matches([pair(a1, b1), pair(b2, c2)]),
    });
    expect(calls).toEqual(readsTo(C));
  });

  it.each(EACH)("an error of the store for $accountId gives storage", async ({ accountId }) => {
    for (const kind of ["storage", "not-found", "already-exists", "revision-conflict"] as const)
      await expectError(accountId, "storage", kind, {
        answer: () => Promise.resolve({ ok: false, error: { kind } }),
      });
  });

  it.each(EACH)(
    "a rejection for $accountId gives storage, whatever it is",
    async ({ accountId }) => {
      for (const error of [new Error("synthetic"), new RangeError("synthetic"), "text", undefined])
        await expectError(accountId, "storage", String(error), {
          // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a store must not be trusted
          answer: () => Promise.reject(error),
        });
      await expectError(accountId, "storage", "throws instead of rejecting", {
        answer: () => {
          throw new RangeError("synthetic");
        },
      });
    },
  );

  it.each(EACH)(
    "a record of $accountId that is not valid gives stored-invalid",
    async ({ accountId }) => {
      const good = DATA[accountId]?.records ?? [];
      expect(good.length).toBeGreaterThan(0);
      const record = { ...out("a9", mar(5), 300), accountId };
      const invalid: Readonly<Record<string, ImportDocument>> = {
        "no record": { id: "a9", document: { note: "synthetic, not a record" } },
        "a date that does not exist": storedTransfer(record, { bookingDate: "2026-02-30" }),
        "a booked record without a date": storedTransfer(record, { bookingDate: null }),
        "another account": storedTransfer(record, { accountId: "acc-009" }),
        "another id": { ...storedTransfer(record), id: "a8" },
        "a pending record with a booked key": storedTransfer(record, { status: "pending" }),
      };
      for (const [about, document] of Object.entries(invalid))
        await expectError(accountId, "stored-invalid", about, { records: [...good, document] });
    },
  );

  it.each(EACH)("the same id twice in $accountId gives stored-invalid", async ({ accountId }) => {
    const good = DATA[accountId]?.records ?? [];
    expect(good.length).toBeGreaterThan(0);
    const record = { ...out("a9", mar(5), 300), accountId };
    const booked = storedTransfer(record);
    const later = storedTransfer({ ...record, bookingDate: mar(20) });
    const pending = storedTransfer(record, unbooked("pending"));
    const vanished = storedTransfer(record, unbooked("vanished"));
    const twice: Readonly<Record<string, readonly ImportDocument[]>> = {
      "the same record": [booked, booked],
      "another date": [booked, later],
      "booked and pending": [booked, pending],
      "pending and vanished": [pending, vanished],
    };
    for (const [about, [first, second]] of Object.entries(twice))
      await expectError(accountId, "stored-invalid", about, {
        records: [first, ...good, second].filter((document) => document !== undefined),
      });
  });

  it("with two accounts that cannot be read, the first in config order is named", async () => {
    const invalid = holding([{ id: "x", document: { note: "synthetic, not a record" } }]);
    const { imports, calls } = fakeImports({ [A]: invalid, [B]: DATA[B] ?? invalid, [C]: invalid });
    expect(await findTransfers(imports, transferConfig(3, [B, C, A]))).toStrictEqual({
      kind: "error",
      accountId: C,
      code: "stored-invalid",
    });
    expect(calls).toEqual([`records ${B}`, `records ${C}`]);
  });

  it("a closed store gives storage for the first account", async () => {
    const { store } = await freshStore();
    await save(store.imports, A, { ...holding([storedTransfer(a1)]), state: stateOf(mar(28)) });
    store.close();
    expect(await findTransfers(store.imports, transferConfig(3, ORDER))).toStrictEqual({
      kind: "error",
      accountId: A,
      code: "storage",
    });
  });
});

describe("TM12 no text of the stored data or the store is in a result", () => {
  const MARKER = "SYNTHETIC-MARKER";
  /** The markers are in every text of a record that is not its id or account. */
  const marked = {
    description: `${MARKER} description`,
    fields: { entry_reference: `${MARKER} field`, [`${MARKER} name`]: null },
    rawRef: `${MARKER} raw`,
    bookedKey: `${MARKER} key`,
    stableId: `${MARKER} stable`,
    lastSeen: `${MARKER} seen`,
  };
  const c1 = into("c1", mar(2));
  const withMarkers = {
    [A]: holding([storedTransfer(a1, marked)]),
    [B]: holding([storedTransfer(b1, marked)]),
    [C]: holding([storedTransfer(c1, marked)]),
  };
  const noMarkerIn = (result: unknown) => {
    expect(inspect(result, { depth: null, showHidden: true })).not.toContain(MARKER);
  };

  it("matched, with a pair and with an ambiguous group", async () => {
    const { imports } = fakeImports(withMarkers);
    const onePair = await findTransfers(imports, transferConfig(3, [A, B]));
    expect(onePair).toStrictEqual({ kind: "matched", matches: matches([pair(a1, b1)]) });
    noMarkerIn(onePair);
    const oneGroup = await findTransfers(imports, transferConfig(3, ORDER));
    expect(oneGroup).toStrictEqual({ kind: "matched", matches: groupOf(a1, b1, c1) });
    noMarkerIn(oneGroup);
  });

  it("an error for a record that is not valid", async () => {
    const wrong = storedTransfer(b1, { ...marked, bookingDate: `${MARKER} date` });
    const { imports } = fakeImports({ ...withMarkers, [B]: holding([wrong]) });
    const result = await findTransfers(imports, transferConfig(3, ORDER));
    expect(result).toStrictEqual({ kind: "error", accountId: B, code: "stored-invalid" });
    noMarkerIn(result);
  });

  it("an error for a rejection of the store", async () => {
    const { imports } = fakeImports(withMarkers, {
      accountId: B,
      read: "records",
      answer: () => Promise.reject(new Error(MARKER, { cause: { [MARKER]: MARKER } })),
    });
    const result = await findTransfers(imports, transferConfig(3, ORDER));
    expect(result).toStrictEqual({ kind: "error", accountId: B, code: "storage" });
    noMarkerIn(result);
  });
});
