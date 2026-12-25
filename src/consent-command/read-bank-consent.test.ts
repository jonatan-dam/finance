// T073 consent command: readBankConsent (src/consent-command/SPEC.md § Reading for an import; acceptance criteria
// CC13, CC23 and CC21 for the examples I1 to I10). The documents are saved through the real store, in a
// temporary directory with a synthetic key. What makes a document invalid is in stored-document.test.ts.
// Console is spied in every test.
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD, emptyDoc, fullDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { consentRow, putConsentRow, sealConsent } from "../../tests/helpers/consents.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectRejects,
  freshStore,
  installGuards,
  keyK,
  okOf,
} from "../../tests/helpers/scenarios.js";
import type { ConsentRepository, RepositoryError } from "../store/index.js";
import { readBankConsent } from "./index.js";

installGuards();

const BANK = "bank-b";

/** A new store in which the documents were saved for `bank-b`, one after the other. */
async function storeWith(...documents: readonly unknown[]) {
  const { path, store } = await freshStore();
  for (const [revision, document] of documents.entries())
    okOf(await store.consents.save(BANK, revision, document));
  return { path, store, consents: store.consents };
}

/** C of the examples: the consent of D. */
const C = {
  id: "0123456789abcdef0123456789abcdef",
  validUntil: new Date("2026-05-30T10:00:00.000Z"),
};
const link = (accountId: string, uid: string) => ({ accountId, uid });
const ok = (consent: typeof C | null, ...links: readonly object[]) => ({
  ok: true,
  value: { consent, links },
});
/** Exactly the key `kind` (compared with toStrictEqual). */
const failed = (kind: "storage" | "stored-invalid") => ({ ok: false, error: { kind } });

describe("CC21 Synthetic examples, readBankConsent", () => {
  const withValidUntil = (validUntil: string) => {
    const doc = docD();
    doc.current.validUntil = validUntil;
    return doc;
  };
  const ended = [{ sessionId: "S-1", validUntil: "2026-05-30T10:00:00.000Z" }];

  const examples: readonly [string, readonly unknown[], readonly string[], unknown][] = [
    ["I1 nothing is saved", [], ["acc-003"], ok(null)],
    [
      "I2 both links, in the order asked for",
      [docD()],
      ["acc-004", "acc-003"],
      ok(C, link("acc-004", "u2"), link("acc-003", "u1")),
    ],
    [
      "I3 an id without a link, and an id asked for twice",
      [docD()],
      ["acc-004", "acc-009", "acc-004"],
      ok(C, link("acc-004", "u2")),
    ],
    ["I4 no ids", [docD()], [], ok(C)],
    [
      "I5 the session still has to be ended",
      [{ ...docD(), current: null, toEnd: ended }],
      ["acc-003"],
      ok(null),
    ],
    [
      "I6 an expired consent",
      [withValidUntil("2020-01-01T00:00:00.000Z")],
      ["acc-003"],
      ok({ ...C, validUntil: new Date("2020-01-01T00:00:00.000Z") }, link("acc-003", "u1")),
    ],
    [
      "I7 an instant without milliseconds",
      [withValidUntil("2026-05-30T10:00:00Z")],
      ["acc-003"],
      failed("stored-invalid"),
    ],
    [
      "I8 the session of current is also in toEnd",
      [{ ...docD(), toEnd: ended }],
      ["acc-003"],
      failed("stored-invalid"),
    ],
    ["I9 null with revision 1", [null], ["acc-003"], failed("stored-invalid")],
  ];
  for (const [name, saved, accountIds, expected] of examples)
    it(name, async () => {
      const { consents } = await storeWith(...saved);
      expect(await readBankConsent(consents, BANK, accountIds)).toStrictEqual(expected);
    });

  it("I10 a call for Bank-B rejects with RangeError", async () => {
    const { consents } = await storeWith(docD());
    await expectRejects(readBankConsent(consents, "Bank-B", ["acc-003"]), RangeError);
  });
});

describe("CC13 the consent and the links", () => {
  it("after a revoke that left the empty document, consent is null and there are no links", async () => {
    const { consents } = await storeWith(docD(), emptyDoc());
    expect(await readBankConsent(consents, BANK, ["acc-003", "acc-004"])).toStrictEqual(ok(null));
  });

  it("the newest document is read, at every call again", async () => {
    const { consents } = await storeWith(emptyDoc(), docD());
    expect(await readBankConsent(consents, BANK, ["acc-003"])).toStrictEqual(
      ok(C, link("acc-003", "u1")),
    );
    const renewed = docD();
    renewed.current.id = "f".repeat(32);
    renewed.current.sessionId = "S-2";
    renewed.current.links = [{ accountId: "acc-003", uid: "u3", matchKey: "m1" }];
    okOf(await consents.save(BANK, 2, renewed));
    expect(await readBankConsent(consents, BANK, ["acc-003"])).toStrictEqual(
      ok({ ...C, id: "f".repeat(32) }, link("acc-003", "u3")),
    );
  });

  it("only the document of the bank asked for is read", async () => {
    const { consents } = await storeWith(docD());
    const other = docD();
    other.current.id = "a".repeat(32);
    other.current.links = [{ accountId: "acc-003", uid: "u9", matchKey: null }];
    okOf(await consents.save("bank-c", 0, other));
    okOf(await consents.save("bank-d", 0, null));
    expect(await readBankConsent(consents, BANK, ["acc-003"])).toStrictEqual(
      ok(C, link("acc-003", "u1")),
    );
    expect(await readBankConsent(consents, "bank-c", ["acc-003"])).toStrictEqual(
      ok({ ...C, id: "a".repeat(32) }, link("acc-003", "u9")),
    );
    expect(await readBankConsent(consents, "bank-a", ["acc-003"])).toStrictEqual(ok(null));
  });

  it("no result, of a valid or an invalid document, holds a session id or a match key", async () => {
    const MARK = "marker-CC13";
    const doc = fullDoc();
    doc.current.sessionId = `${MARK}-session`;
    for (const [i, l] of doc.current.links.entries()) l.matchKey = `${MARK}-match-${String(i)}`;
    doc.toEnd = [{ sessionId: `${MARK}-end`, validUntil: "2026-04-01T00:00:00.000Z" }];
    const { consents } = await storeWith(doc, { ...doc, extra: MARK });
    const texts: string[] = [];
    // Revision 2 is not valid; after it the valid document is saved again.
    for (const expected of [
      failed("stored-invalid"),
      ok(C, link("acc-003", "u1"), link("acc-004", "u2")),
    ]) {
      const result = await readBankConsent(consents, BANK, ["acc-003", "acc-004"]);
      expect(result).toStrictEqual(expected);
      texts.push(inspect(result, { depth: null, showHidden: true }));
      if (!result.ok) okOf(await consents.save(BANK, 2, doc));
    }
    expect(texts).toHaveLength(2);
    for (const text of texts) expect(text).not.toContain(MARK);
  });
});

describe("CC23 the links of the accounts asked for", () => {
  it("they follow the order asked for, once each at the first place, whatever the order stored", async () => {
    const { consents } = await storeWith(docD());
    const one = link("acc-003", "u1");
    const two = link("acc-004", "u2");
    for (const [ids, links] of [
      [
        ["acc-003", "acc-004"],
        [one, two],
      ],
      [
        ["acc-004", "acc-003", "acc-004", "acc-003"],
        [two, one],
      ],
      [["acc-003", "acc-003"], [one]],
      [
        ["acc-009", "acc-004", "acc-003"],
        [two, one],
      ],
      [["acc-009"], []],
    ] as const)
      expect(await readBankConsent(consents, BANK, ids), ids.join()).toStrictEqual(ok(C, ...links));
  });

  it("ids are only compared: other forms, part of an id and names of object members find no link", async () => {
    const { consents } = await storeWith(docD());
    const ids = ["", "ACC-003", "acc-00", "acc-003 ", "u1", "constructor", "__proto__", "toString"];
    expect(await readBankConsent(consents, BANK, ids)).toStrictEqual(ok(C));
  });

  it("the list of ids is not changed", async () => {
    const { consents } = await storeWith(docD());
    const ids = ["acc-004", "acc-009", "acc-004", "acc-003"];
    okOf(await readBankConsent(consents, BANK, ids));
    expect(ids).toEqual(["acc-004", "acc-009", "acc-004", "acc-003"]);
  });
});

describe("CC13 and CC23 errors of the store give storage", () => {
  it("a blob with one flipped byte, a blob of another revision and a sealed text that is not JSON", async () => {
    const { path, consents } = await storeWith(docD());
    const row = consentRow(path, BANK);
    const flipped = Buffer.from(row.blob);
    flipped[20] = (flipped[20] ?? 0) ^ 0x01;
    for (const damaged of [
      { ...row, blob: flipped },
      { ...row, revision: 2 },
      { ...row, blob: sealConsent(keyK(), BANK, 1, "{not json") },
    ]) {
      putConsentRow(path, damaged);
      expect(await readBankConsent(consents, BANK, ["acc-003"])).toStrictEqual(failed("storage"));
    }
    putConsentRow(path, row);
    expect(await readBankConsent(consents, BANK, [])).toStrictEqual(ok(C));
  });

  it("after close(), with a document and without one", async () => {
    const { store, consents } = await storeWith(docD());
    store.close();
    expect(await readBankConsent(consents, BANK, ["acc-003"])).toStrictEqual(failed("storage"));
    expect(await readBankConsent(consents, "bank-a", [])).toStrictEqual(failed("storage"));
  });

  it("every kind of error that get can give", async () => {
    const kinds: readonly RepositoryError["kind"][] = [
      "not-found",
      "already-exists",
      "revision-conflict",
      "storage",
    ];
    for (const kind of kinds) {
      const { consents } = recording(() => Promise.resolve({ ok: false, error: { kind } }));
      expect(await readBankConsent(consents, BANK, ["acc-003"]), kind).toStrictEqual(
        failed("storage"),
      );
    }
  });
});

/** A repository that notes every call; only `get` gives a result. */
function recording(get: ConsentRepository["get"]) {
  const calls: string[] = [];
  const refuse = (name: string) => () => {
    calls.push(name);
    return Promise.reject(new Error(`${name} was called`));
  };
  const consents: ConsentRepository = {
    get(bankId) {
      calls.push(`get ${bankId}`);
      return get(bankId);
    },
    save: refuse("save"),
    bankIds: refuse("bankIds"),
  };
  return { calls, consents };
}

describe("CC23 the calls to the store", () => {
  it("each call uses get once and nothing else, for a consent, an invalid document and an error", async () => {
    for (const [result, expected] of [
      [{ ok: true, value: { revision: 1, document: docD() } }, ok(C, link("acc-003", "u1"))],
      [{ ok: true, value: { revision: 0, document: null } }, ok(null)],
      [{ ok: true, value: { revision: 1, document: {} } }, failed("stored-invalid")],
      [{ ok: false, error: { kind: "storage" } }, failed("storage")],
    ] as const) {
      const { calls, consents } = recording(() => Promise.resolve(result));
      expect(await readBankConsent(consents, BANK, ["acc-003"])).toStrictEqual(expected);
      expect(calls).toEqual([`get ${BANK}`]);
    }
  });

  it("a wrong bankId rejects with RangeError, whatever the ids asked for", async () => {
    const { consents } = await storeWith(docD());
    for (const bankId of ["", "Bank-B", "-b", "bank b", "bank-b\n", "bank_b"])
      for (const ids of [[], ["acc-003"]])
        await expectRejects(readBankConsent(consents, bankId, ids), RangeError);
  });

  it("no call changes a row: with a consent, without one, with an invalid document and with a wrong bankId", async () => {
    const { path, consents } = await storeWith(docD());
    okOf(await consents.save("bank-c", 0, { current: null }));
    const before = dumpStore(path);
    expect(okOf(await readBankConsent(consents, BANK, ["acc-003"])).links).toHaveLength(1);
    expect(okOf(await readBankConsent(consents, "bank-a", ["acc-003"])).consent).toBeNull();
    expect(await readBankConsent(consents, "bank-c", [])).toStrictEqual(failed("stored-invalid"));
    await expectRejects(readBankConsent(consents, "Bank-B", []), RangeError);
    expect(dumpStore(path)).toEqual(before);
  });
});
