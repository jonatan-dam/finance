// T015 scenarios: documents at rest (src/store/SPEC.md § Acceptance criteria › Scenarios, Schema and
// Encryption (T015) › Open, schema and encryption S15–S17; § Encryption). The test opens stored
// blobs itself with the derivation the SPEC states (HKDF-SHA256 with empty salt and the two info
// strings, AES-256-GCM, blob = 0x01 ‖ nonce(12) ‖ ciphertext ‖ tag(16), associated data
// "scenario\0" + id + "\0" + revision or "key-check"), and tampers with rows through a raw
// node:sqlite connection. Errors are checked for exact fields and markers (S37); console is spied (S38).
import { createDecipheriv, hkdfSync } from "node:crypto";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  allFiles,
  distinctiveKey,
  docA,
  docB,
  expectError,
  freshStore,
  ID,
  installGuards,
  keyK,
  keyK2,
  MARKERS,
  okOf,
  openOk,
  optionsFor,
  rawBlob,
  rawRows,
  utf8Length,
  withRaw,
} from "../../tests/helpers/scenarios.js";
import type { Store } from "./index.js";

installGuards();

const ID2 = "scn-0000000000000002";

/** Opens a sealed blob as SPEC § Encryption describes; throws if it does not verify. */
function openBlob(key: Uint8Array, info: string, aad: string, blob: Uint8Array): string {
  const subkey = Buffer.from(hkdfSync("sha256", key, new Uint8Array(0), info, 32));
  if (blob[0] !== 0x01) throw new Error("format byte");
  const nonce = blob.subarray(1, 13);
  const tag = blob.subarray(blob.length - 16);
  const ciphertext = blob.subarray(13, blob.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", subkey, nonce);
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

function scenarioAad(id: string, revision: number): string {
  return `scenario\0${id}\0${String(revision)}`;
}

/** Replaces one row's blob (and optionally revision) through a raw connection. */
function setRow(path: string, id: string, blob: Uint8Array, revision?: number): void {
  withRaw(path, (db) => {
    if (revision === undefined)
      db.prepare("UPDATE scenarios SET document = ? WHERE id = ?").run(blob, id);
    else
      db.prepare("UPDATE scenarios SET document = ?, revision = ? WHERE id = ?").run(
        blob,
        revision,
        id,
      );
  });
}

async function expectStorageFromGetAndList(store: Store, id: string): Promise<void> {
  expectError(await store.scenarios.get(id), { kind: "storage" });
  expectError(await store.scenarios.list(), { kind: "storage" });
}

describe("S15 no file in the store directory holds the document marker or the key bytes", () => {
  it("checked after open, create, get, list, update and remove (journal files included)", async () => {
    const key = distinctiveKey();
    const marker = `${MARKERS.document}-s15`;
    const doc = { _synthetic: true, note: marker, nested: { list: [marker, 1, 2] } };
    const { dir, store } = await freshStore({ key: Uint8Array.from(key) });
    const needles = [Buffer.from(marker, "utf8"), Buffer.from(key)];
    const check = (step: string): void => {
      for (const file of allFiles(dir))
        for (const needle of needles)
          expect(file.bytes.includes(needle), `${step}: ${file.path} holds a secret`).toBe(false);
    };
    check("open");
    okOf(await store.scenarios.create(ID, doc));
    check("create");
    okOf(await store.scenarios.get(ID));
    check("get");
    okOf(await store.scenarios.list());
    check("list");
    okOf(await store.scenarios.update(ID, 1, { ...doc, extra: marker }));
    check("update");
    okOf(await store.scenarios.create(ID2, doc));
    okOf(await store.scenarios.remove(ID2, 1));
    check("remove");
    store.close();
    check("close");
  });
});

describe("S16 blob format: 0x01, 29 bytes longer than the JSON text, a fresh blob per save", () => {
  it("the stored blob starts with 0x01 and is the JSON text's UTF-8 length + 29", async () => {
    const { path, store } = await freshStore();
    const doc = { ...docA(), note: "ø and € are multi-byte" };
    okOf(await store.scenarios.create(ID, doc));
    const blob = rawBlob(path, ID);
    expect(blob[0]).toBe(0x01);
    expect(blob.length).toBe(utf8Length(JSON.stringify(doc)) + 29);
  });

  it("create, then update with the same document, store different blobs", async () => {
    const { path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    const first = rawBlob(path, ID);
    okOf(await store.scenarios.update(ID, 1, docA()));
    const second = rawBlob(path, ID);
    expect(second.length).toBe(first.length);
    expect(Buffer.from(second).equals(Buffer.from(first))).toBe(false);
  });

  it("SPEC § Encryption: the blob opens with the scenario subkey and its id and revision as AAD", async () => {
    const { path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    expect(
      openBlob(keyK(), "finance-store/scenario/v1", scenarioAad(ID, 1), rawBlob(path, ID)),
    ).toBe(JSON.stringify(docA()));
    okOf(await store.scenarios.update(ID, 1, docB()));
    expect(
      openBlob(keyK(), "finance-store/scenario/v1", scenarioAad(ID, 2), rawBlob(path, ID)),
    ).toBe(JSON.stringify(docB()));
  });

  it("SPEC § Encryption: the key-check row opens to the constant text with AAD key-check", async () => {
    const { path, store } = await freshStore();
    store.close();
    const value = withRaw(
      path,
      (db) =>
        (
          db.prepare("SELECT value FROM store_meta WHERE name = 'key-check'").get() as {
            value: Uint8Array;
          }
        ).value,
      true,
    );
    expect(openBlob(keyK(), "finance-store/key-check/v1", "key-check", value)).toBe(
      "finance-store key check v1",
    );
  });
});

describe("S17 a tampered or misplaced blob gives storage from get and from list", () => {
  it("a blob copied by the test to another row (other id)", async () => {
    const { dir, path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    okOf(await store.scenarios.create(ID2, docB()));
    store.close();
    setRow(path, ID2, rawBlob(path, ID));
    const again = await openOk(optionsFor(dir));
    await expectStorageFromGetAndList(again, ID2);
    expect(okOf(await again.scenarios.get(ID)).document).toEqual(docA());
  });

  it("a blob copied by the test into a new row with another id and the same revision", async () => {
    const { dir, path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    store.close();
    withRaw(path, (db) => {
      db.prepare("INSERT INTO scenarios (id, revision, document) VALUES (?, 1, ?)").run(
        ID2,
        rawBlob(path, ID),
      );
    });
    const again = await openOk(optionsFor(dir));
    await expectStorageFromGetAndList(again, ID2);
  });

  it("a row whose revision the test changed without re-sealing", async () => {
    const { dir, path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    store.close();
    setRow(path, ID, rawBlob(path, ID), 2);
    const again = await openOk(optionsFor(dir));
    await expectStorageFromGetAndList(again, ID);
  });

  for (const [name, at] of [
    ["in the nonce", () => 1],
    ["in the ciphertext", () => 13],
    ["in the tag (last byte)", (n: number) => n - 1],
  ] as const) {
    it(`a blob with one flipped byte ${name}`, async () => {
      const { dir, path, store } = await freshStore();
      okOf(await store.scenarios.create(ID, docA()));
      store.close();
      const blob = rawBlob(path, ID);
      const i = at(blob.length);
      blob[i] = (blob[i] ?? 0) ^ 0x01;
      setRow(path, ID, blob);
      const again = await openOk(optionsFor(dir));
      await expectStorageFromGetAndList(again, ID);
    });
  }

  it("a blob with format byte 0x02", async () => {
    const { dir, path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    store.close();
    const blob = rawBlob(path, ID);
    blob[0] = 0x02;
    setRow(path, ID, blob);
    const again = await openOk(optionsFor(dir));
    await expectStorageFromGetAndList(again, ID);
  });

  it("a blob of 28 bytes", async () => {
    const { dir, path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    store.close();
    setRow(path, ID, rawBlob(path, ID).subarray(0, 28));
    const again = await openOk(optionsFor(dir));
    await expectStorageFromGetAndList(again, ID);
  });

  it("a blob sealed under another key (copied between two stores, same id and revision)", async () => {
    const first = await freshStore();
    okOf(await first.store.scenarios.create(ID, docA()));
    const second = await freshStore({ key: keyK2() });
    okOf(await second.store.scenarios.create(ID, docB()));
    second.store.close();
    setRow(second.path, ID, rawBlob(first.path, ID));
    const again = await openOk(optionsFor(second.dir, { key: keyK2() }));
    await expectStorageFromGetAndList(again, ID);
  });

  it("a tampered row fails the call even when other rows are fine; nothing is changed", async () => {
    const { dir, path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    okOf(await store.scenarios.create(ID2, docB()));
    store.close();
    const blob = rawBlob(path, ID2);
    blob[20] = (blob[20] ?? 0) ^ 0xff;
    setRow(path, ID2, blob);
    const before = rawRows(path);
    const again = await openOk(optionsFor(dir));
    expectError(await again.scenarios.list(), { kind: "storage" });
    expect(rawRows(path)).toEqual(before);
  });
});
