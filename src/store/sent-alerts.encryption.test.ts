// T109 sent alerts: encryption at rest and rows that cannot be read (src/store/SPEC.md § Sent alerts ›
// Encryption, Calls; § Encryption; § Acceptance criteria › Sent alerts SA5 and SA6). The test opens and seals
// blobs itself by the SPEC's format. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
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
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  alertRow,
  alertsAad,
  openAlerts,
  putAlertRow,
  sealAlerts,
} from "../../tests/helpers/sent-alerts.js";

installGuards();

const KEYS = ["consent-ending:14:c1", "other:ø", "\ud800"];

describe("SA5 no plain text at rest", () => {
  it("after saves with markers in the keys, no file in the store directory holds a marker or the key bytes", async () => {
    const marks = ["consent-ended:idmark-SA5-k7r", "tax-card-gap:amountmark-SA5-w2f"];
    const key = distinctiveKey();
    const { dir, store } = await freshStore({ key });
    const secrets = ["idmark-SA5-k7r", "amountmark-SA5-w2f", "consent-ended", "tax-card-gap"];
    const check = () => {
      const files = allFiles(dir);
      expect(files.length).toBeGreaterThan(0);
      for (const { path, bytes } of files) {
        for (const s of [...secrets, ...keySpellings(key)])
          expect(bytes.includes(Buffer.from(s, "utf8")), `${s} in ${path}`).toBe(false);
        expect(bytes.includes(Buffer.from(key)), `key bytes in ${path}`).toBe(false);
      }
    };
    okOf(await store.sentAlerts.save(0, marks));
    check();
    okOf(await store.sentAlerts.save(1, marks));
    check();
    // The markers were stored: they come back from the read.
    expect(okOf(await store.sentAlerts.get()).keys).toStrictEqual(marks);
    store.close();
    check();
  });
});

describe("SA5 the stored form is that of the SPEC", () => {
  it("the blob opens with the subkey and associated data of § Sent alerts, and holds exactly the JSON text of the list", async () => {
    const { path, store } = await freshStore();
    for (const [i, keys] of [KEYS, [], ["other:x"]].entries()) {
      okOf(await store.sentAlerts.save(i, keys));
      const { revision, blob } = alertRow(path);
      expect(revision).toBe(i + 1);
      expect(blob[0]).toBe(0x01);
      expect(openAlerts(keyK(), revision, blob)).toBe(JSON.stringify(keys));
      expect(openAlerts(keyK2(), revision, blob)).toBeNull();
    }
  });

  it("a row that the test seals by the SPEC is read by get, and a save replaces it", async () => {
    const { path, store } = await freshStore();
    putAlertRow(path, { revision: 12, blob: sealAlerts(keyK(), 12, JSON.stringify(KEYS)) });
    expect(okOf(await store.sentAlerts.get())).toStrictEqual({ revision: 12, keys: KEYS });
    expect(okOf(await store.sentAlerts.save(12, []))).toBe(13);
    expect(okOf(await store.sentAlerts.get())).toStrictEqual({ revision: 13, keys: [] });
  });

  it("two saves of the same list store different blobs, each with its own nonce", async () => {
    const { path, store } = await freshStore();
    const blobs: Buffer[] = [];
    for (const revision of [0, 1]) {
      okOf(await store.sentAlerts.save(revision, KEYS));
      blobs.push(alertRow(path).blob);
    }
    expect(new Set(blobs.map((b) => b.toString("hex"))).size).toBe(2);
    expect(new Set(blobs.map((b) => b.subarray(1, 13).toString("hex"))).size).toBe(2);
  });
});

/** The revision of every row below, unless the case changes it. */
const REVISION = 3;

/** A sealed text for the row, with the right subkey and associated data. */
const text = (t: string) => () => ({ revision: REVISION, blob: sealAlerts(keyK(), REVISION, t) });

type Saved = { readonly revision: number; readonly blob: Buffer };

/** The saved row with the byte at `at` flipped; a negative `at` counts from the end. */
const flipped =
  (at: number) =>
  ({ revision, blob }: Saved): Saved => {
    const changed = Buffer.from(blob);
    const i = at < 0 ? changed.length + at : at;
    changed[i] = (changed[i] ?? 0) ^ 0x01;
    return { revision, blob: changed };
  };

/** A valid list sealed for the row with the subkey of another table. */
const otherSubkey = (info: string) => () => ({
  revision: REVISION,
  blob: sealForTest(subkey(keyK(), info), '["a"]', alertsAad(REVISION)),
});

const UNREADABLE: readonly [string, (saved: Saved) => Saved][] = [
  ["a blob with a flipped format byte", flipped(0)],
  ["a blob with a flipped byte in the nonce", flipped(1)],
  ["a blob with a flipped byte in the text", flipped(13)],
  ["a blob with a flipped byte in the tag", flipped(-1)],
  ["an empty blob", ({ revision }) => ({ revision, blob: Buffer.alloc(0) })],
  ["a row whose revision was raised", ({ blob }) => ({ revision: REVISION + 1, blob })],
  ["a row whose revision was lowered", ({ blob }) => ({ revision: REVISION - 1, blob })],
  ["a list sealed with the subkey of the scenarios", otherSubkey(INFO.scenario)],
  ["a list sealed with the subkey of the pushed lists", otherSubkey(INFO.pushedList)],
  ["a list sealed with the subkey of the consents", otherSubkey("finance-store/bank-consent/v1")],
  [
    "a list sealed with another data key",
    () => ({ revision: REVISION, blob: sealAlerts(keyK2(), REVISION, '["a"]') }),
  ],
  ["a text that is not JSON", text('["a"')],
  ["an empty text", text("")],
  ["the text null", text("null")],
  ["the text {}", text("{}")],
  ['the text "a"', text('"a"')],
  ['the text ["a", 1]', text('["a", 1]')],
  ['the text [1, "a"]', text('[1, "a"]')],
  ['the text ["a", null]', text('["a", null]')],
  ['the text ["b", "a"]', text('["b", "a"]')],
  ['the text ["a", "a"]', text('["a", "a"]')],
  [
    "a list in code-point order, not code-unit order",
    text(JSON.stringify(["\uffff", "\u{10000}"])),
  ],
];

describe("SA6 a row that cannot be read gives storage from get and from save, and is never replaced", () => {
  for (const [what, change] of UNREADABLE) {
    it(`${what}: storage; a save with another revision gives revision-conflict; the row stays`, async () => {
      const { path, store } = await freshStore();
      const a = store.sentAlerts;
      for (let i = 0; i < REVISION; i += 1) okOf(await a.save(i, KEYS));
      const row = change(alertRow(path));
      putAlertRow(path, row);
      const before = dumpStore(path);
      expectError(await a.get(), { kind: "storage" });
      expectError(await a.save(row.revision, []), { kind: "storage" });
      expectError(await a.save(row.revision, ["other:x"]), { kind: "storage" });
      for (const other of [0, row.revision - 1, row.revision + 1])
        expectError(await a.save(other, ["other:x"]), { kind: "revision-conflict" });
      expect(dumpStore(path)).toEqual(before);
      expectError(await a.get(), { kind: "storage" });
    });
  }
});
