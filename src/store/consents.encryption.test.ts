// T071 consents: encryption at rest (src/store/SPEC.md § Consents › Encryption, Calls; § Encryption;
// § Acceptance criteria › Consents CO5). The test opens and seals blobs itself by the SPEC's format. Console is
// spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  consentRow,
  type ConsentRow,
  openConsent,
  putConsentRow,
  sealConsent,
} from "../../tests/helpers/consents.js";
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
import type { ConsentRepository } from "./index.js";

installGuards();

const BANK = "bank-b";
const DOC = { _synthetic: true, note: "synthetic ø" };

/** Distinctive synthetic markers for a session id, an account link and a property name. */
const MARK = {
  session: "sessionmark-CO5-k7r",
  link: "linkmark-CO5-w2f",
  property: "propertymark-CO5-d9s",
} as const;

describe("CO5 no plain text at rest", () => {
  it("after saves with markers in the document, no file in the store directory holds a marker or the key bytes", async () => {
    const key = distinctiveKey();
    const { dir, store } = await freshStore({ key });
    const check = () => {
      const files = allFiles(dir);
      expect(files.length).toBeGreaterThan(0);
      for (const { path, bytes } of files) {
        for (const s of [...Object.values(MARK), ...keySpellings(key)])
          expect(bytes.includes(Buffer.from(s, "utf8")), `${s} in ${path}`).toBe(false);
        expect(bytes.includes(Buffer.from(key)), `key bytes in ${path}`).toBe(false);
      }
    };
    const document = {
      _synthetic: true,
      sessions: [MARK.session],
      links: { [MARK.property]: MARK.link },
    };
    okOf(await store.consents.save(BANK, 0, document));
    check();
    okOf(await store.consents.save(BANK, 1, document));
    check();
    // The markers were stored: they come back from the read.
    expect(okOf(await store.consents.get(BANK)).document).toStrictEqual(document);
    store.close();
    check();
  });
});

describe("CO5 the stored form is that of the SPEC", () => {
  it("the blob opens with the subkey and associated data of § Consents, and holds the JSON text of the document", async () => {
    const { path, store } = await freshStore();
    for (const revision of [1, 2]) {
      okOf(await store.consents.save(BANK, revision - 1, DOC));
      const row = consentRow(path, BANK);
      expect(row.revision).toBe(revision);
      expect(row.blob[0]).toBe(0x01);
      expect(openConsent(keyK(), BANK, revision, row.blob)).toBe(JSON.stringify(DOC));
      expect(openConsent(keyK2(), BANK, revision, row.blob)).toBeNull();
    }
  });

  it("a row that the test seals by the SPEC is read by get and listed by bankIds", async () => {
    const { path, store } = await freshStore();
    const blob = sealConsent(keyK(), BANK, 12, JSON.stringify(DOC));
    putConsentRow(path, { bankId: BANK, revision: 12, blob });
    expect(await store.consents.get(BANK)).toStrictEqual({
      ok: true,
      value: { revision: 12, document: DOC },
    });
    expect(okOf(await store.consents.bankIds())).toEqual([BANK]);
  });

  it("saves of the same document store different blobs, each with its own nonce", async () => {
    const { path, store } = await freshStore();
    const blobs: Buffer[] = [];
    for (const [bankId, revision] of [
      [BANK, 0],
      [BANK, 1],
      ["bank-c", 0],
    ] as const) {
      okOf(await store.consents.save(bankId, revision, DOC));
      blobs.push(consentRow(path, bankId).blob);
    }
    expect(new Set(blobs.map((b) => b.toString("hex"))).size).toBe(3);
    expect(new Set(blobs.map((b) => b.subarray(1, 13).toString("hex"))).size).toBe(3);
  });
});

/** `get` gives storage for the row, `bankIds` still lists it, and `save` can still replace it. */
async function expectUnreadable(c: ConsentRepository, bankId: string, revision: number) {
  expectError(await c.get(bankId), { kind: "storage" });
  expect(okOf(await c.bankIds())).toContain(bankId);
  expect(await c.save(bankId, revision, DOC)).toStrictEqual({ ok: true, value: revision + 1 });
  expect(await c.get(bankId)).toStrictEqual({
    ok: true,
    value: { revision: revision + 1, document: DOC },
  });
}

describe("CO5 an unreadable blob gives storage from get; bankIds still lists the row and save can replace it", () => {
  /** A store with `BANK` saved once, and that row. */
  async function savedOnce() {
    const { path, store } = await freshStore();
    okOf(await store.consents.save(BANK, 0, DOC));
    return { path, c: store.consents, row: consentRow(path, BANK) };
  }

  it("a blob copied to another bank id, while the bank it came from stays readable", async () => {
    const { path, c, row } = await savedOnce();
    putConsentRow(path, { ...row, bankId: "bank-d" });
    await expectUnreadable(c, "bank-d", 1);
    expect(okOf(await c.get(BANK))).toStrictEqual({ revision: 1, document: DOC });
  });

  it("a blob copied to another revision of the same bank", async () => {
    const { path, c, row } = await savedOnce();
    for (const revision of [2, 10]) {
      putConsentRow(path, { ...row, revision });
      await expectUnreadable(c, BANK, revision);
    }
  });

  it("a blob with one flipped byte, in the format byte, nonce, text or tag", async () => {
    const { path, c, row } = await savedOnce();
    for (const at of [0, 1, 13, row.blob.length - 1]) {
      const blob = Buffer.from(row.blob);
      blob[at] = (blob[at] ?? 0) ^ 0x01;
      putConsentRow(path, { ...row, blob });
      await expectUnreadable(c, BANK, 1);
    }
  });

  const other: readonly [string, (row: ConsentRow) => Buffer][] = [
    ["an empty blob", () => Buffer.alloc(0)],
    ["a blob cut to 28 bytes", (row) => row.blob.subarray(0, 28)],
    ["a blob sealed with another data key", () => sealConsent(keyK2(), BANK, 1, "{}")],
    [
      "a blob sealed with the subkey of the scenarios",
      () => sealForTest(subkey(keyK(), INFO.scenario), "{}", `bank-consent\0${BANK}\x001`),
    ],
    ["a sealed text that is not JSON", () => sealConsent(keyK(), BANK, 1, "{not json")],
    ["a sealed empty text", () => sealConsent(keyK(), BANK, 1, "")],
  ];
  for (const [what, make] of other) {
    it(what, async () => {
      const { path, c, row } = await savedOnce();
      putConsentRow(path, { ...row, blob: make(row) });
      await expectUnreadable(c, BANK, 1);
    });
  }
});
