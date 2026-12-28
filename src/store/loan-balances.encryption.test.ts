// T128 loan balances: encryption at rest and entries that cannot be read (src/store/SPEC.md § Loan balances ›
// Encryption, What is plain text, Calls; § Encryption; § Acceptance criteria › Loan balances LB5 and LB6). The test
// opens and seals blobs itself by the SPEC's format. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  entryAad,
  loanRow,
  loanRows,
  openEntry,
  putLoanRow,
  removeLoanRow,
  sealEntry,
} from "../../tests/helpers/loan-balances.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { INFO, sealForTest, subkey } from "../../tests/helpers/pushed-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  allFiles,
  distinctiveKey,
  expectError,
  freshStore,
  installGuards,
  keyK,
  keyK2,
  keySpellings,
  okOf,
} from "../../tests/helpers/scenarios.js";

installGuards();

const entry = (n: number) => ({ _synthetic: true, day: "2030-01-31", balance: n * 10_000 });

describe("LB5 no plain text at rest", () => {
  it("after entries with a marker, a day and an amount, no file in the store directory holds one of them or the key bytes", async () => {
    const key = distinctiveKey();
    const { dir, store } = await freshStore({ key });
    const documents = [
      { _synthetic: true, note: "notemark-LB5-k7r", day: "2087-11-23", balance: 918_273_645 },
      { _synthetic: true, note: "notemark-LB5-w2f", day: "2087-12-24", balance: 827_364_591 },
    ];
    const secrets = [
      ...documents.flatMap((d) => [d.note, d.day, String(d.balance)]),
      "_synthetic",
      ...keySpellings(key),
    ];
    const check = () => {
      const files = allFiles(dir);
      expect(files.length).toBeGreaterThan(0);
      for (const { path, bytes } of files) {
        for (const s of secrets)
          expect(bytes.includes(Buffer.from(s, "utf8")), `${s} in ${path}`).toBe(false);
        expect(bytes.includes(Buffer.from(key)), `key bytes in ${path}`).toBe(false);
      }
    };
    for (const d of documents) {
      okOf(await store.loanBalances.add("loan-a", d));
      check();
    }
    // The markers were stored: they come back from the read.
    expect(okOf(await store.loanBalances.list("loan-a"))).toStrictEqual(documents);
    store.close();
    check();
  });
});

describe("LB5 the stored form is that of the SPEC", () => {
  it("each blob opens with the subkey and associated data of § Loan balances, and holds exactly the JSON text of the document", async () => {
    const { path, store } = await freshStore();
    const documents = [entry(1), null, { a: undefined, b: [1, "ø"] }, "x"];
    for (const loanId of ["loan-a", "loan-b"]) {
      for (const d of documents) okOf(await store.loanBalances.add(loanId, d));
      const rows = loanRows(path, loanId);
      expect(rows).toHaveLength(documents.length);
      for (const [i, { number, blob }] of rows.entries()) {
        expect(number).toBe(i + 1);
        expect(blob[0]).toBe(0x01);
        expect(openEntry(keyK(), loanId, number, blob)).toBe(JSON.stringify(documents[i]));
        expect(openEntry(keyK2(), loanId, number, blob)).toBeNull();
      }
    }
  });

  it("entries that the test seals by the SPEC are read by list, and an add comes after them", async () => {
    const { path, store } = await freshStore();
    for (const number of [1, 2]) {
      const blob = sealEntry(keyK(), "loan-a", number, JSON.stringify(entry(number)));
      putLoanRow(path, { loanId: "loan-a", number, blob });
    }
    expect(okOf(await store.loanBalances.list("loan-a"))).toStrictEqual([entry(1), entry(2)]);
    okOf(await store.loanBalances.add("loan-a", entry(3)));
    expect(okOf(await store.loanBalances.list("loan-a"))).toStrictEqual([1, 2, 3].map(entry));
  });

  it("the same document added twice gives two different blobs, each with its own nonce", async () => {
    const { path, store } = await freshStore();
    for (let i = 0; i < 2; i += 1) okOf(await store.loanBalances.add("loan-a", entry(1)));
    const blobs = loanRows(path).map((row) => row.blob);
    expect(new Set(blobs.map((b) => b.toString("hex"))).size).toBe(2);
    expect(new Set(blobs.map((b) => b.subarray(1, 13).toString("hex"))).size).toBe(2);
  });
});

/** Replaces the blob of one entry of `loan-a`, which exists. */
function replaceBlob(path: string, number: number, change: (blob: Buffer) => Buffer): void {
  const row = loanRow(path, "loan-a", number);
  putLoanRow(path, { ...row, blob: change(row.blob) });
}

/** The blob with the byte at `at` flipped; a negative `at` counts from the end. */
const flipped = (at: number) => (blob: Buffer) => {
  const changed = Buffer.from(blob);
  const i = at < 0 ? changed.length + at : at;
  changed[i] = (changed[i] ?? 0) ^ 0x01;
  return changed;
};

const flips = [
  ["the format byte", 0],
  ["the nonce", 1],
  ["the text", 13],
  ["the tag", -1],
] as const;
const text = JSON.stringify(entry(2));

/** What the test changes in a store whose loans `loan-a` and `loan-b` have three entries each. */
const UNREADABLE: readonly [string, (path: string) => void][] = [
  ...[1, 2, 3].flatMap((number) =>
    flips.map(([where, at]): [string, (path: string) => void] => [
      `a flipped byte in ${where} of entry ${String(number)}`,
      (path) => {
        replaceBlob(path, number, flipped(at));
      },
    ]),
  ),
  [
    "an empty blob",
    (path) => {
      replaceBlob(path, 2, () => Buffer.alloc(0));
    },
  ],
  [
    "the blobs of entries 1 and 3 exchanged",
    (path) => {
      const [one, three] = [loanRow(path, "loan-a", 1), loanRow(path, "loan-a", 3)];
      putLoanRow(path, { ...one, blob: three.blob });
      putLoanRow(path, { ...three, blob: one.blob });
    },
  ],
  [
    "a blob copied from the same number of another loan",
    (path) => {
      replaceBlob(path, 2, () => loanRow(path, "loan-b", 2).blob);
    },
  ],
  [
    "a document sealed with the subkey of the scenarios",
    (path) => {
      replaceBlob(path, 2, () =>
        sealForTest(subkey(keyK(), INFO.scenario), text, entryAad("loan-a", 2)),
      );
    },
  ],
  [
    "a document sealed with the subkey of the account balances",
    (path) => {
      replaceBlob(path, 2, () =>
        sealForTest(subkey(keyK(), "finance-store/balance/v1"), text, entryAad("loan-a", 2)),
      );
    },
  ],
  [
    "a document sealed with another data key",
    (path) => {
      replaceBlob(path, 2, () => sealEntry(keyK2(), "loan-a", 2, text));
    },
  ],
  [
    "a text that is not JSON",
    (path) => {
      replaceBlob(path, 2, () => sealEntry(keyK(), "loan-a", 2, '{"_synthetic":true'));
    },
  ],
  [
    "an empty text",
    (path) => {
      replaceBlob(path, 3, () => sealEntry(keyK(), "loan-a", 3, ""));
    },
  ],
  [
    "entry 1 removed",
    (path) => {
      removeLoanRow(path, "loan-a", 1);
    },
  ],
  [
    "entry 2 removed",
    (path) => {
      removeLoanRow(path, "loan-a", 2);
    },
  ],
];

/** An open store whose loans `loan-a` and `loan-b` have three entries each. */
async function threeEntriesEach() {
  const { path, store } = await freshStore();
  for (const loanId of ["loan-a", "loan-b"])
    for (const n of [1, 2, 3]) okOf(await store.loanBalances.add(loanId, entry(n)));
  return { path, b: store.loanBalances };
}

describe("LB6 an entry that cannot be read or is missing gives storage from list, and add changes no row that was there", () => {
  for (const [what, change] of UNREADABLE) {
    it(`${what}: storage; the other loan is still ok; an add gives ok as entry 4, and list still gives storage`, async () => {
      const { path, b } = await threeEntriesEach();
      change(path);
      const before = loanRows(path);
      expectError(await b.list("loan-a"), { kind: "storage" });
      expect(okOf(await b.list("loan-b"))).toStrictEqual([1, 2, 3].map(entry));
      expect(loanRows(path)).toEqual(before);

      expect(await b.add("loan-a", entry(4))).toStrictEqual({ ok: true, value: null });
      const after = loanRows(path);
      const isNew = (row: (typeof after)[number]) => row.loanId === "loan-a" && row.number === 4;
      expect(after.filter((row) => !isNew(row))).toEqual(before);
      expect(after.filter(isNew)).toHaveLength(1);
      expectError(await b.list("loan-a"), { kind: "storage" });
      expect(okOf(await b.list("loan-b"))).toStrictEqual([1, 2, 3].map(entry));
    });
  }
});
