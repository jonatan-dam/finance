// T137 investment entries: encryption at rest and entries that cannot be read (src/store/SPEC.md § Investment entries
// › Encryption, What is plain text, Calls; § Encryption; § Acceptance criteria › Investment entries IS6 and IS7).
// The test opens and seals blobs itself by the SPEC's format. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  investmentAad,
  investmentRow,
  investmentRows,
  openInvestment,
  putInvestmentRow,
  removeInvestmentRow,
  sealInvestment,
} from "../../tests/helpers/investment-entries.js";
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

const entry = (n: number) => ({ _synthetic: true, day: "2030-01-31", value: n * 10_000 });

describe("IS6 no plain text at rest", () => {
  it("after entries with a name, an id, a day and an amount, no file in the store directory holds one of them or the key bytes", async () => {
    const key = distinctiveKey();
    const { dir, store } = await freshStore({ key });
    const documents = [
      { _synthetic: true, kind: "fund", fundId: "idmark-k7r", name: "Namemark IS6 w2f" },
      { _synthetic: true, kind: "movement", movementId: "idmark-p4d", day: "2087-11-23" },
      { _synthetic: true, kind: "value", fundId: "idmark-k7r", value: 918_273_645 },
    ];
    const secrets = [
      "idmark-",
      "Namemark",
      "2087-11-23",
      "918273645",
      "_synthetic",
      "movement",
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
    okOf(await store.investmentEntries.add(documents));
    check();
    // The markers were stored: they come back from the read.
    expect(okOf(await store.investmentEntries.list())).toStrictEqual(documents);
    store.close();
    check();
  });
});

describe("IS6 the stored form is that of the SPEC", () => {
  it("each blob opens with the subkey and associated data of § Investment entries, and holds exactly the JSON text of the document", async () => {
    const { path, store } = await freshStore();
    const documents = [entry(1), null, { a: undefined, b: [1, "ø"] }, "x"];
    okOf(await store.investmentEntries.add(documents.slice(0, 3)));
    okOf(await store.investmentEntries.add(documents.slice(3)));
    const rows = investmentRows(path);
    expect(rows).toHaveLength(documents.length);
    for (const [i, { number, blob }] of rows.entries()) {
      expect(number).toBe(i + 1);
      expect(blob[0]).toBe(0x01);
      expect(openInvestment(keyK(), number, blob)).toBe(JSON.stringify(documents[i]));
      expect(openInvestment(keyK2(), number, blob)).toBeNull();
    }
  });

  it("entries that the test seals by the SPEC are read by list, and an add comes after them", async () => {
    const { path, store } = await freshStore();
    for (const number of [1, 2]) {
      const blob = sealInvestment(keyK(), number, JSON.stringify(entry(number)));
      putInvestmentRow(path, { number, blob });
    }
    expect(okOf(await store.investmentEntries.list())).toStrictEqual([entry(1), entry(2)]);
    okOf(await store.investmentEntries.add([entry(3)]));
    expect(okOf(await store.investmentEntries.list())).toStrictEqual([1, 2, 3].map(entry));
  });

  it("the same document twice in one call gives two different blobs, each with its own nonce", async () => {
    const { path, store } = await freshStore();
    okOf(await store.investmentEntries.add([entry(1), entry(1)]));
    const blobs = investmentRows(path).map((row) => row.blob);
    expect(new Set(blobs.map((b) => b.toString("hex"))).size).toBe(2);
    expect(new Set(blobs.map((b) => b.subarray(1, 13).toString("hex"))).size).toBe(2);
  });
});

/** Replaces the blob of one entry, which exists. */
function replaceBlob(path: string, number: number, change: (blob: Buffer) => Buffer): void {
  putInvestmentRow(path, { number, blob: change(investmentRow(path, number).blob) });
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

/** What the test changes in a store with three entries. */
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
      const [one, three] = [investmentRow(path, 1), investmentRow(path, 3)];
      putInvestmentRow(path, { number: 1, blob: three.blob });
      putInvestmentRow(path, { number: 3, blob: one.blob });
    },
  ],
  [
    "a document sealed with the subkey of the scenarios",
    (path) => {
      replaceBlob(path, 2, () =>
        sealForTest(subkey(keyK(), INFO.scenario), text, investmentAad(2)),
      );
    },
  ],
  [
    "a document sealed with the subkey of the loan balances",
    (path) => {
      replaceBlob(path, 2, () =>
        sealForTest(subkey(keyK(), "finance-store/loan-balance/v1"), text, investmentAad(2)),
      );
    },
  ],
  [
    "a document sealed with another data key",
    (path) => {
      replaceBlob(path, 2, () => sealInvestment(keyK2(), 2, text));
    },
  ],
  [
    "a text that is not JSON",
    (path) => {
      replaceBlob(path, 2, () => sealInvestment(keyK(), 2, '{"_synthetic":true'));
    },
  ],
  [
    "an empty text",
    (path) => {
      replaceBlob(path, 3, () => sealInvestment(keyK(), 3, ""));
    },
  ],
  [
    "entry 1 removed",
    (path) => {
      removeInvestmentRow(path, 1);
    },
  ],
  [
    "entry 2 removed",
    (path) => {
      removeInvestmentRow(path, 2);
    },
  ],
];

describe("IS7 an entry that cannot be read or is missing gives storage from list, and add changes no row that was there", () => {
  for (const [what, change] of UNREADABLE) {
    it(`${what}: storage; an add gives ok as entries 4 and 5, and list still gives storage`, async () => {
      const { path, store } = await freshStore();
      const e = store.investmentEntries;
      okOf(await e.add([1, 2, 3].map(entry)));
      change(path);
      const before = investmentRows(path);
      expectError(await e.list(), { kind: "storage" });
      expect(investmentRows(path)).toEqual(before);

      expect(await e.add([entry(4), entry(5)])).toStrictEqual({ ok: true, value: null });
      const after = investmentRows(path);
      expect(after.slice(0, before.length)).toEqual(before);
      expect(after.slice(before.length).map((row) => row.number)).toEqual([4, 5]);
      expectError(await e.list(), { kind: "storage" });
    });
  }
});
