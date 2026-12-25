// T015 scenarios: repository behaviour (src/store/SPEC.md § Acceptance criteria › Scenarios, Schema
// and Encryption (T015) › Repository behaviour S19–S30; § Scenarios › Rules › Repository calls;
// § Synthetic examples › Scenarios rows 1–15, run in order). Errors are checked for exact fields and
// markers (S37); console is spied in every test (S38).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docA,
  docB,
  docOfBytes,
  expectError,
  expectRejects,
  freshStore,
  ID,
  installGuards,
  keyK2,
  MARKERS,
  modeOf,
  okOf,
  openOk,
  optionsFor,
  rawDb,
  rawRows,
  storePath,
  tempDir,
  userVersion,
  withRaw,
} from "../../tests/helpers/scenarios.js";
import { openStore } from "./index.js";

installGuards();

describe("Synthetic examples › Scenarios, rows 1–15 in order", () => {
  it("open, list, create, conflicts, remove, argument errors, size, wrong key, newer schema (rows 1 and 13 as amended in T071)", async () => {
    const dir = tempDir();
    const P = storePath(dir);
    const O = optionsFor(dir);
    // 1
    const opened = await openStore(O);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const store = opened.value;
    if (process.platform !== "win32") {
      expect(modeOf(`${dir}/store`)).toBe(0o700);
      expect(modeOf(P)).toBe(0o600);
    }
    expect(userVersion(P)).toBe(4);
    const s = store.scenarios;
    // 2
    expect(await s.list()).toStrictEqual({ ok: true, value: [] });
    // 3
    expect(await s.create(ID, docA())).toStrictEqual({
      ok: true,
      value: { id: ID, revision: 1, document: docA() },
    });
    // 4
    expect(await s.create(ID, docB())).toStrictEqual({
      ok: false,
      error: { kind: "already-exists" },
    });
    // 5
    expect(await s.update(ID, 1, docB())).toStrictEqual({
      ok: true,
      value: { id: ID, revision: 2, document: docB() },
    });
    // 6
    expectError(await s.update(ID, 1, docA()), { kind: "revision-conflict" });
    expect(okOf(await s.get(ID))).toStrictEqual({ id: ID, revision: 2, document: docB() });
    // 7
    expectError(await s.remove(ID, 1), { kind: "revision-conflict" });
    // 8
    expect(await s.remove(ID, 2)).toStrictEqual({ ok: true, value: null });
    expectError(await s.get(ID), { kind: "not-found" });
    // 9
    await expectRejects(s.get("Scn-1"), RangeError);
    // 10
    await expectRejects(s.create(ID, undefined), TypeError);
    // 11
    expectError(await s.create(ID, docOfBytes(65_537)), { kind: "storage" });
    expect(rawRows(P)).toEqual([]);
    // 12
    store.close();
    expectError(await openStore({ ...O, key: keyK2() }), { kind: "wrong-key" });
    // 13
    withRaw(P, (db) => {
      db.exec("PRAGMA user_version = 5");
    });
    expectError(await openStore(O), { kind: "schema-too-new", found: 5, supported: 4 });
    expect(userVersion(P)).toBe(5);
    // 14
    await expectRejects(openStore({ ...O, path: "app.db" }), RangeError);
    // 15
    await expectRejects(openStore({ ...O, busyTimeoutMs: 2_147_483_648 }), RangeError);
  });
});

describe("S19 list on a new store", () => {
  it("gives ok: true with []", async () => {
    const { store } = await freshStore();
    expect(await store.scenarios.list()).toStrictEqual({ ok: true, value: [] });
  });
});

describe("S20 create", () => {
  it("gives { id, revision: 1, document } with the document deep-equal to the input", async () => {
    const { store } = await freshStore();
    const doc = { ...docA(), months: [1, 2, 3], nested: { flag: false, none: null, text: "ø" } };
    expect(await store.scenarios.create(ID, doc)).toStrictEqual({
      ok: true,
      value: { id: ID, revision: 1, document: doc },
    });
  });

  it("a second create with the same id gives already-exists and leaves the first document", async () => {
    const { path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    const before = rawRows(path);
    expectError(await store.scenarios.create(ID, docB()), { kind: "already-exists" });
    expect(rawRows(path)).toEqual(before);
    expect(okOf(await store.scenarios.get(ID))).toStrictEqual({
      id: ID,
      revision: 1,
      document: docA(),
    });
  });

  it("top-level JSON values other than objects are documents too (string, number, null, array)", async () => {
    const { store } = await freshStore();
    for (const [i, doc] of (["synthetic", 7, null, [true, "x"]] as const).entries())
      expect(okOf(await store.scenarios.create(`scn-${String(i)}`, doc)).document).toStrictEqual(
        doc,
      );
  });
});

describe("S21 update", () => {
  it("with the stored revision gives revision + 1 and the new document, twice in a row", async () => {
    const { store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    expect(okOf(await store.scenarios.update(ID, 1, docB()))).toStrictEqual({
      id: ID,
      revision: 2,
      document: docB(),
    });
    expect(okOf(await store.scenarios.update(ID, 2, docA()))).toStrictEqual({
      id: ID,
      revision: 3,
      document: docA(),
    });
    expect(okOf(await store.scenarios.get(ID))).toStrictEqual({
      id: ID,
      revision: 3,
      document: docA(),
    });
  });

  for (const stale of [1, 3, 99]) {
    it(`with revision ${String(stale)} while 2 is stored: revision-conflict; get gives the old row`, async () => {
      const { path, store } = await freshStore();
      okOf(await store.scenarios.create(ID, docA()));
      okOf(await store.scenarios.update(ID, 1, docB()));
      const before = rawRows(path);
      expectError(await store.scenarios.update(ID, stale, docA()), { kind: "revision-conflict" });
      expect(rawRows(path)).toEqual(before);
      expect(okOf(await store.scenarios.get(ID))).toStrictEqual({
        id: ID,
        revision: 2,
        document: docB(),
      });
    });
  }
});

describe("S22 not-found for a missing id", () => {
  it("update, remove and get of a missing id give not-found; nothing is written", async () => {
    const { path, store } = await freshStore();
    okOf(await store.scenarios.create("scn-other", docA()));
    const before = rawRows(path);
    expectError(await store.scenarios.update(ID, 1, docB()), { kind: "not-found" });
    expectError(await store.scenarios.remove(ID, 1), { kind: "not-found" });
    expectError(await store.scenarios.get(ID), { kind: "not-found" });
    expect(rawRows(path)).toEqual(before);
  });
});

describe("S23 remove", () => {
  it("with the stored revision gives ok: true with null and the row is gone", async () => {
    const { path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    okOf(await store.scenarios.update(ID, 1, docB()));
    expect(await store.scenarios.remove(ID, 2)).toStrictEqual({ ok: true, value: null });
    expect(rawRows(path)).toEqual([]);
    expectError(await store.scenarios.get(ID), { kind: "not-found" });
    expect(okOf(await store.scenarios.list())).toEqual([]);
  });

  for (const stale of [2, 5]) {
    it(`with revision ${String(stale)} while 1 is stored: revision-conflict and the row stays`, async () => {
      const { path, store } = await freshStore();
      okOf(await store.scenarios.create(ID, docA()));
      const before = rawRows(path);
      expectError(await store.scenarios.remove(ID, stale), { kind: "revision-conflict" });
      expect(rawRows(path)).toEqual(before);
      expect(okOf(await store.scenarios.get(ID)).document).toEqual(docA());
    });
  }

  it("an id can be created again after remove, starting at revision 1", async () => {
    const { store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    okOf(await store.scenarios.remove(ID, 1));
    expect(okOf(await store.scenarios.create(ID, docB())).revision).toBe(1);
  });
});

describe("S24 list returns every record sorted by id", () => {
  it("ids scn-b, scn-a, scn-c created in that order come back scn-a, scn-b, scn-c", async () => {
    const { store } = await freshStore();
    for (const id of ["scn-b", "scn-a", "scn-c"])
      okOf(await store.scenarios.create(id, { ...docA(), name: `Synthetic ${id}` }));
    okOf(await store.scenarios.update("scn-c", 1, docB()));
    expect(okOf(await store.scenarios.list())).toStrictEqual([
      { id: "scn-a", revision: 1, document: { ...docA(), name: "Synthetic scn-a" } },
      { id: "scn-b", revision: 1, document: { ...docA(), name: "Synthetic scn-b" } },
      { id: "scn-c", revision: 2, document: docB() },
    ]);
  });

  it("digits sort before letters and a prefix before its extensions (BINARY order)", async () => {
    const { store } = await freshStore();
    for (const id of ["b", "a-1", "a", "9", "a0"]) okOf(await store.scenarios.create(id, docA()));
    expect(okOf(await store.scenarios.list()).map((r) => r.id)).toEqual([
      "9",
      "a",
      "a-1",
      "a0",
      "b",
    ]);
  });
});

describe("S25 the size cap is the UTF-8 length of the JSON text", () => {
  const MAX = 200;

  it("create: exactly maxScenarioBytes is stored; one byte more gives storage, nothing written", async () => {
    // docOfBytes checks the UTF-8 length itself; the UTF-16 length is shorter (multi-byte "ø").
    expect(JSON.stringify(docOfBytes(MAX)).length).toBeLessThan(MAX);
    const { path, store } = await freshStore({ maxScenarioBytes: MAX });
    expect(okOf(await store.scenarios.create("scn-exact", docOfBytes(MAX))).document).toEqual(
      docOfBytes(MAX),
    );
    const before = rawRows(path);
    expectError(await store.scenarios.create("scn-over", docOfBytes(MAX + 1)), { kind: "storage" });
    expect(rawRows(path)).toEqual(before);
  });

  it("update: exactly maxScenarioBytes is stored; one byte more gives storage, the row unchanged", async () => {
    const { path, store } = await freshStore({ maxScenarioBytes: MAX });
    okOf(await store.scenarios.create(ID, docA()));
    const before = rawRows(path);
    expectError(await store.scenarios.update(ID, 1, docOfBytes(MAX + 1)), { kind: "storage" });
    expect(rawRows(path)).toEqual(before);
    expect(okOf(await store.scenarios.get(ID))).toStrictEqual({
      id: ID,
      revision: 1,
      document: docA(),
    });
    expect(okOf(await store.scenarios.update(ID, 1, docOfBytes(MAX))).revision).toBe(2);
  });

  it("an oversized document for a missing id or a stale revision still gives storage (size first)", async () => {
    const { store } = await freshStore({ maxScenarioBytes: MAX });
    okOf(await store.scenarios.create(ID, docA()));
    expectError(await store.scenarios.update("scn-missing", 1, docOfBytes(MAX + 1)), {
      kind: "storage",
    });
    expectError(await store.scenarios.update(ID, 9, docOfBytes(MAX + 1)), { kind: "storage" });
    expectError(await store.scenarios.create(ID, docOfBytes(MAX + 1)), { kind: "storage" });
  });
});

describe("S26 update beyond Number.MAX_SAFE_INTEGER", () => {
  it("a row whose stored revision the test set to MAX_SAFE_INTEGER gives storage, row unchanged", async () => {
    const { dir, path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    store.close();
    withRaw(path, (db) => {
      db.prepare("UPDATE scenarios SET revision = ? WHERE id = ?").run(Number.MAX_SAFE_INTEGER, ID);
    });
    const before = rawRows(path);
    expect(before[0]?.revision).toBe(Number.MAX_SAFE_INTEGER);
    const again = await openOk(optionsFor(dir));
    expectError(await again.scenarios.update(ID, Number.MAX_SAFE_INTEGER, docB()), {
      kind: "storage",
    });
    expect(rawRows(path)).toEqual(before);
  });
});

describe("S27 returned and passed-in documents are not shared with the store", () => {
  it("mutating the input document after create resolves does not change the next get", async () => {
    const { store } = await freshStore();
    const doc = { ...docA(), list: [1, 2] };
    okOf(await store.scenarios.create(ID, doc));
    doc.name = "changed";
    doc.list.push(3);
    expect(okOf(await store.scenarios.get(ID)).document).toEqual({ ...docA(), list: [1, 2] });
  });

  it("mutating a returned document (create, get, list, update) does not change the next get", async () => {
    const { store } = await freshStore();
    const created = okOf(await store.scenarios.create(ID, { ...docA(), list: [1] }));
    (created.document as { name: string }).name = "changed by caller";
    const got = okOf(await store.scenarios.get(ID));
    (got.document as { list: number[] }).list.push(99);
    const listed = okOf(await store.scenarios.list());
    (listed[0]?.document as { version: number }).version = 42;
    expect(okOf(await store.scenarios.get(ID)).document).toEqual({ ...docA(), list: [1] });
    const updated = okOf(await store.scenarios.update(ID, 1, docB()));
    (updated.document as { name: string }).name = "changed again";
    expect(okOf(await store.scenarios.get(ID)).document).toEqual(docB());
  });

  it("two gets return distinct objects", async () => {
    const { store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    const a = okOf(await store.scenarios.get(ID)).document;
    const b = okOf(await store.scenarios.get(ID)).document;
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });
});

describe("S28 after close()", () => {
  it("every repository method gives storage; a second close() does not throw", async () => {
    const { path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    store.close();
    const before = rawRows(path);
    expectError(await store.scenarios.list(), { kind: "storage" });
    expectError(await store.scenarios.get(ID), { kind: "storage" });
    expectError(await store.scenarios.create("scn-new", docB()), { kind: "storage" });
    expectError(await store.scenarios.update(ID, 1, docB()), { kind: "storage" });
    expectError(await store.scenarios.remove(ID, 1), { kind: "storage" });
    expect(() => {
      store.close();
    }).not.toThrow();
    expect(rawRows(path)).toEqual(before);
  });

  it("argument checks still come first after close (RangeError, TypeError)", async () => {
    const { store } = await freshStore();
    store.close();
    await expectRejects(store.scenarios.get("Bad"), RangeError);
    await expectRejects(store.scenarios.create(ID, undefined), TypeError);
  });
});

describe("S29 two stores opened on the same file", () => {
  it("an update through one is seen by the other; the old revision then conflicts", async () => {
    const dir = tempDir();
    const first = await openOk(optionsFor(dir));
    const second = await openOk(optionsFor(dir));
    okOf(await first.scenarios.create(ID, docA()));
    expect(okOf(await second.scenarios.get(ID))).toStrictEqual({
      id: ID,
      revision: 1,
      document: docA(),
    });
    okOf(await first.scenarios.update(ID, 1, docB()));
    expect(okOf(await second.scenarios.get(ID))).toStrictEqual({
      id: ID,
      revision: 2,
      document: docB(),
    });
    expectError(await second.scenarios.update(ID, 1, docA()), { kind: "revision-conflict" });
    expect(okOf(await first.scenarios.get(ID))).toStrictEqual({
      id: ID,
      revision: 2,
      document: docB(),
    });
  });
});

describe("S30 a write while another connection holds the write lock", () => {
  it("with busyTimeoutMs 0 gives storage; the row is unchanged after the lock is released", async () => {
    const { path, store } = await freshStore({ busyTimeoutMs: 0 });
    okOf(await store.scenarios.create(ID, docA()));
    const before = rawRows(path);
    const locker = rawDb(path);
    locker.exec("BEGIN IMMEDIATE");
    try {
      expectError(await store.scenarios.update(ID, 1, docB()), { kind: "storage" });
      expectError(await store.scenarios.create("scn-new", docB()), { kind: "storage" });
      expectError(await store.scenarios.remove(ID, 1), { kind: "storage" });
    } finally {
      locker.exec("ROLLBACK");
      locker.close();
    }
    expect(rawRows(path)).toEqual(before);
    expect(okOf(await store.scenarios.get(ID))).toStrictEqual({
      id: ID,
      revision: 1,
      document: docA(),
    });
    // The store is usable again once the lock is gone.
    expect(okOf(await store.scenarios.update(ID, 1, docB())).revision).toBe(2);
  });
});

describe("S37 repository errors carry only their kind and no marker", () => {
  it("not-found, already-exists, revision-conflict and storage for a marker document", async () => {
    const { store } = await freshStore({ maxScenarioBytes: 200 });
    const doc = { _synthetic: true, note: MARKERS.document };
    okOf(await store.scenarios.create(ID, doc));
    expectError(await store.scenarios.create(ID, doc), { kind: "already-exists" });
    expectError(await store.scenarios.update(ID, 7, doc), { kind: "revision-conflict" });
    expectError(await store.scenarios.get("scn-missing"), { kind: "not-found" });
    expectError(await store.scenarios.create("scn-big", { ...doc, pad: "x".repeat(300) }), {
      kind: "storage",
    });
  });
});
