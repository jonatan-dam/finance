// T071 consents: get, save and bankIds (src/store/SPEC.md § Consents › Calls; § Acceptance criteria › Consents
// CO3, CO4 and CO7; § Synthetic examples › Consents K1–K8). "No row" is checked over every table of the file,
// through a separate connection. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  consentRow,
  consentRows,
  putConsentRow,
  sealConsent,
} from "../../tests/helpers/consents.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docOfBytes,
  errOf,
  expectError,
  expectRejects,
  freshStore,
  installGuards,
  keyK,
  okOf,
  openOk,
  optionsFor,
  rawDb,
} from "../../tests/helpers/scenarios.js";

installGuards();

const BANK = "bank-b";
const MAX = Number.MAX_SAFE_INTEGER;

const ok = (value: unknown) => ({ ok: true, value });

describe("CO3 and CO7 Synthetic examples › Consents, K1–K8 in order", () => {
  for (const [how, reopen] of [
    ["on one open store", false],
    ["with the store closed and reopened before every call", true],
  ] as const) {
    it(`every row gives the SPEC's result, ${how}`, async () => {
      const { dir, path, store: first } = await freshStore();
      let store = first;
      const c = async () => {
        if (reopen) {
          store.close();
          store = await openOk(optionsFor(dir));
        }
        return store.consents;
      };
      // K1
      expect(await (await c()).get("bank-b")).toStrictEqual(ok({ revision: 0, document: null }));
      expect(await (await c()).bankIds()).toStrictEqual(ok([]));
      // K2
      expect(await (await c()).save("bank-b", 0, { n: 1 })).toStrictEqual(ok(1));
      expect(await (await c()).get("bank-b")).toStrictEqual(
        ok({ revision: 1, document: { n: 1 } }),
      );
      // K3
      expectError(await (await c()).save("bank-b", 0, { n: 9 }), { kind: "revision-conflict" });
      expect(await (await c()).get("bank-b")).toStrictEqual(
        ok({ revision: 1, document: { n: 1 } }),
      );
      // K4
      expect(await (await c()).save("bank-b", 1, { n: 2 })).toStrictEqual(ok(2));
      expect(await (await c()).save("bank-a", 0, {})).toStrictEqual(ok(1));
      expect(await (await c()).bankIds()).toStrictEqual(ok(["bank-a", "bank-b"]));
      // K5
      expectError(await (await c()).save("bank-c", 3, {}), { kind: "revision-conflict" });
      expect(consentRows(path).map((r) => r.bankId)).toEqual(["bank-a", "bank-b"]);
      // K6
      await expectRejects((await c()).get("Bank-B"), RangeError);
      await expectRejects((await c()).save("bank-b", 2, undefined), TypeError);
      expect(await (await c()).get("bank-b")).toStrictEqual(
        ok({ revision: 2, document: { n: 2 } }),
      );
      // K7
      putConsentRow(path, { ...consentRow(path, "bank-b"), bankId: "bank-d" });
      expectError(await (await c()).get("bank-d"), { kind: "storage" });
      // K8
      expect(await (await c()).save("bank-a", 1, null)).toStrictEqual(ok(2));
      expect(await (await c()).get("bank-a")).toStrictEqual(ok({ revision: 2, document: null }));
    });
  }
});

describe("CO3 returned values and arguments are copies", () => {
  const doc = () => ({ _synthetic: true, sessions: [{ id: "session-one" }], links: { a: "1" } });

  it("changing the document after save resolves does not change what is stored", async () => {
    const { store } = await freshStore();
    const mine = doc();
    okOf(await store.consents.save(BANK, 0, mine));
    mine.sessions.push({ id: "session-two" });
    mine.links.a = "changed";
    expect(okOf(await store.consents.get(BANK)).document).toStrictEqual(doc());
  });

  it("changing the values that get and bankIds return does not change what is stored or returned next", async () => {
    const { store } = await freshStore();
    const c = store.consents;
    okOf(await c.save(BANK, 0, doc()));
    const got = okOf(await c.get(BANK)) as { revision: number; document: unknown };
    (got.document as ReturnType<typeof doc>).sessions.length = 0;
    got.revision = 7;
    (okOf(await c.bankIds()) as string[]).push("bank-x");
    expect(await c.get(BANK)).toStrictEqual(ok({ revision: 1, document: doc() }));
    expect(await c.bankIds()).toStrictEqual(ok([BANK]));
  });

  it("changing the empty record and the empty list of a new store does not change the next ones", async () => {
    const { store } = await freshStore();
    const c = store.consents;
    (okOf(await c.get(BANK)) as { revision: number }).revision = 7;
    (okOf(await c.bankIds()) as string[]).push("bank-x");
    expect(await c.get(BANK)).toStrictEqual(ok({ revision: 0, document: null }));
    expect(await c.bankIds()).toStrictEqual(ok([]));
  });
});

describe("CO3 documents and bank ids", () => {
  it("a document is stored as its JSON text: any JSON value, and an undefined property is dropped", async () => {
    const { store } = await freshStore();
    const c = store.consents;
    const cases: readonly [unknown, unknown][] = [
      [{ a: undefined, b: 1 }, { b: 1 }],
      [[], []],
      ["ø \u{1F600}", "ø \u{1F600}"],
      [0, 0],
      [false, false],
      [null, null],
    ];
    for (const [i, [document, stored]] of cases.entries()) {
      expect(await c.save(BANK, i, document)).toStrictEqual(ok(i + 1));
      expect(await c.get(BANK)).toStrictEqual(ok({ revision: i + 1, document: stored }));
    }
  });

  it("a document larger than maxScenarioBytes is accepted: there is no size limit", async () => {
    const { store } = await freshStore({ maxScenarioBytes: 100 });
    const document = docOfBytes(200_000);
    okOf(await store.consents.save(BANK, 0, document));
    expect(okOf(await store.consents.get(BANK)).document).toStrictEqual(document);
  });

  it("bankIds is in ascending code-unit order, whatever the order of the saves", async () => {
    const { store } = await freshStore();
    const ids = ["bankb", "bank-b", "b", "bank-10", "bank", "0-a", "bank-2", "bank-c"];
    for (const id of ids) okOf(await store.consents.save(id, 0, { _synthetic: true }));
    expect(okOf(await store.consents.bankIds())).toEqual([
      "0-a",
      "b",
      "bank",
      "bank-10",
      "bank-2",
      "bank-b",
      "bank-c",
      "bankb",
    ]);
  });

  it("a save changes only the row of its own bank", async () => {
    const { path, store } = await freshStore();
    const c = store.consents;
    for (const id of ["bank-a", BANK, "bank-c"]) okOf(await c.save(id, 0, { id }));
    const others = () => consentRows(path).filter((r) => r.bankId !== BANK);
    const before = others();
    okOf(await c.save(BANK, 1, { changed: true }));
    expect(others()).toEqual(before);
    expect(consentRow(path, BANK).revision).toBe(2);
  });
});

describe("CO4 a save with another revision than the stored one", () => {
  it("an older and a later revision, and any revision but 0 without a row, give revision-conflict and change no row", async () => {
    const { path, store } = await freshStore();
    const c = store.consents;
    okOf(await c.save(BANK, 0, { n: 1 }));
    okOf(await c.save(BANK, 1, { n: 2 }));
    const before = dumpStore(path);
    for (const revision of [0, 1, 3, MAX])
      expectError(await c.save(BANK, revision, { n: 9 }), { kind: "revision-conflict" });
    for (const revision of [1, MAX])
      expectError(await c.save("bank-new", revision, {}), { kind: "revision-conflict" });
    expect(dumpStore(path)).toEqual(before);
    expect(await c.save(BANK, 2, { n: 3 })).toStrictEqual(ok(3));
  });
});

describe("CO4 two open stores on one file", () => {
  it("of two saves with the same revision exactly one succeeds; the other gives revision-conflict", async () => {
    const { dir, path, store: one } = await freshStore();
    const two = await openOk(optionsFor(dir));
    for (const revision of [0, 1, 2]) {
      const results = await Promise.all([
        one.consents.save(BANK, revision, { by: "one" }),
        two.consents.save(BANK, revision, { by: "two" }),
      ]);
      const [won] = results.filter((r) => r.ok);
      const [lost] = results.filter((r) => !r.ok);
      if (won === undefined || lost === undefined) throw new Error("expected one of each");
      expect(okOf(won)).toBe(revision + 1);
      expect(errOf(lost)).toStrictEqual({ kind: "revision-conflict" });
      const by = won === results[0] ? "one" : "two";
      for (const { consents } of [one, two])
        expect(await consents.get(BANK)).toStrictEqual(
          ok({ revision: revision + 1, document: { by } }),
        );
      expect(consentRows(path)).toHaveLength(1);
    }
  });

  it("a store that read before the other one saved cannot overwrite that save", async () => {
    const { dir, path, store: one } = await freshStore();
    const two = await openOk(optionsFor(dir));
    okOf(await one.consents.save(BANK, 0, { n: 1 }));
    const { revision } = okOf(await two.consents.get(BANK));
    okOf(await one.consents.save(BANK, 1, { n: 2 }));
    const before = dumpStore(path);
    expectError(await two.consents.save(BANK, revision, { n: 9 }), { kind: "revision-conflict" });
    expect(dumpStore(path)).toEqual(before);
  });
});

describe("CO4 a revision above Number.MAX_SAFE_INTEGER", () => {
  /** A store whose bank has the given revision, set and sealed by the test. */
  async function atRevision(revision: number) {
    const { path, store } = await freshStore();
    const blob = sealConsent(keyK(), BANK, revision, '{"_synthetic":true}');
    putConsentRow(path, { bankId: BANK, revision, blob });
    return { path, c: store.consents };
  }

  it("a save on the highest revision gives storage and changes no row", async () => {
    const { path, c } = await atRevision(MAX);
    expect(await c.get(BANK)).toStrictEqual(ok({ revision: MAX, document: { _synthetic: true } }));
    const before = dumpStore(path);
    expectError(await c.save(BANK, MAX, { n: 1 }), { kind: "storage" });
    expect(dumpStore(path)).toEqual(before);
  });

  it("the revision before it is still accepted and gives the highest one", async () => {
    const { c } = await atRevision(MAX - 1);
    expect(await c.save(BANK, MAX - 1, { n: 1 })).toStrictEqual(ok(MAX));
    expect(await c.get(BANK)).toStrictEqual(ok({ revision: MAX, document: { n: 1 } }));
  });
});

describe("CO4 a locked database", () => {
  it("with busyTimeoutMs 0, a save while another connection holds a write lock gives storage and changes no row", async () => {
    const { path, store } = await freshStore({ busyTimeoutMs: 0 });
    const c = store.consents;
    okOf(await c.save(BANK, 0, { n: 1 }));
    const before = dumpStore(path);
    const other = rawDb(path);
    other.exec("BEGIN IMMEDIATE");
    expectError(await c.save(BANK, 1, { n: 2 }), { kind: "storage" });
    expectError(await c.save("bank-a", 0, {}), { kind: "storage" });
    other.exec("ROLLBACK");
    expect(dumpStore(path)).toEqual(before);
    expect(await c.save(BANK, 1, { n: 2 })).toStrictEqual(ok(2));
  });
});
