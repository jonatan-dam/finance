// T109 sent alerts: get and save (src/store/SPEC.md § Sent alerts › Valid list, Calls; § Acceptance criteria ›
// Sent alerts SA3, SA4 and SA8; § Synthetic examples › Sent alerts N1–N11). "No row changes" is checked over
// every table of the file, through a separate connection. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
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
  withRaw,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { alertRow, alertRows, putAlertRow, sealAlerts } from "../../tests/helpers/sent-alerts.js";

installGuards();

const MAX = Number.MAX_SAFE_INTEGER;

const ok = (value: unknown) => ({ ok: true, value });

describe("SA3 and SA8 Synthetic examples › Sent alerts, N1–N11 in order", () => {
  for (const [how, reopen] of [
    ["on one open store, reopened at N7 only", false],
    ["with the store closed and reopened before every call", true],
  ] as const) {
    it(`every row gives the SPEC's result, ${how}`, async () => {
      const { dir, path, store: first } = await freshStore();
      let store = first;
      const reopenStore = async () => {
        store.close();
        store = await openOk(optionsFor(dir));
      };
      const a = async () => {
        if (reopen) await reopenStore();
        return store.sentAlerts;
      };
      const n2 = ok({ revision: 1, keys: ["consent-ending:14:c1"] });
      const n4 = ok({
        revision: 2,
        keys: ["consent-ending:14:c1", "consent-ending:3:c1", "other:x"],
      });
      // N1
      expect(await (await a()).get()).toStrictEqual(ok({ revision: 0, keys: [] }));
      // N2
      expect(await (await a()).save(0, ["consent-ending:14:c1"])).toStrictEqual(ok(1));
      expect(await (await a()).get()).toStrictEqual(n2);
      // N3
      expectError(await (await a()).save(0, ["other:x"]), { kind: "revision-conflict" });
      expect(await (await a()).get()).toStrictEqual(n2);
      // N4
      expect(
        await (await a()).save(1, ["consent-ending:14:c1", "consent-ending:3:c1", "other:x"]),
      ).toStrictEqual(ok(2));
      expect(await (await a()).get()).toStrictEqual(n4);
      // N5
      await expectRejects((await a()).save(2, ["other:x", "consent-ended:c1"]), RangeError);
      expect(await (await a()).get()).toStrictEqual(n4);
      // N6
      await expectRejects((await a()).save(2, ["other:x", "other:x"]), RangeError);
      expect(await (await a()).get()).toStrictEqual(n4);
      // N7
      await reopenStore();
      expect(await store.sentAlerts.get()).toStrictEqual(n4);
      // N8
      expect(await (await a()).save(2, [])).toStrictEqual(ok(3));
      expect(await (await a()).get()).toStrictEqual(ok({ revision: 3, keys: [] }));
      // N9
      expect(await (await a()).save(3, [])).toStrictEqual(ok(4));
      // N10
      expectError(await (await a()).save(9, []), { kind: "revision-conflict" });
      expect(await (await a()).get()).toStrictEqual(ok({ revision: 4, keys: [] }));
      // N11
      withRaw(path, (db) => {
        db.exec("UPDATE sent_alerts SET revision = 5");
      });
      const row = alertRow(path);
      expect(row.revision).toBe(5);
      expectError(await (await a()).get(), { kind: "storage" });
      expectError(await (await a()).save(5, []), { kind: "storage" });
      expectError(await (await a()).save(4, []), { kind: "revision-conflict" });
      expect(alertRow(path)).toEqual(row);
    });
  }
});

describe("SA3 every valid list reads back exactly", () => {
  /** In ascending code-unit order: `"\u{10000}"` begins with 0xD800, so it comes before `"\uffff"`. */
  const UNUSUAL = [
    "",
    "\0",
    'other:"quoted"\n',
    "other:X",
    "other:x",
    "unknown form, ø",
    "\ud800",
    "\u{10000}",
    "\udfff",
    "\uffff",
  ];

  it("the empty string, lone surrogates, code-unit order and keys of an unknown form, also after reopening", async () => {
    const { dir, store } = await freshStore();
    expect(await store.sentAlerts.save(0, UNUSUAL)).toStrictEqual(ok(1));
    expect(await store.sentAlerts.get()).toStrictEqual(ok({ revision: 1, keys: UNUSUAL }));
    store.close();
    const again = await openOk(optionsFor(dir));
    expect(await again.sentAlerts.get()).toStrictEqual(ok({ revision: 1, keys: UNUSUAL }));
  });

  it("a list with only the empty string is not the empty list", async () => {
    const { store } = await freshStore();
    okOf(await store.sentAlerts.save(0, [""]));
    expect(await store.sentAlerts.get()).toStrictEqual(ok({ revision: 1, keys: [""] }));
  });

  it("a list larger than maxScenarioBytes is accepted: there is no size limit", async () => {
    const { store } = await freshStore({ maxScenarioBytes: 100 });
    const keys = Array.from({ length: 5_000 }, (_, i) => `other:${String(10_000 + i)}`);
    expect(await store.sentAlerts.save(0, keys)).toStrictEqual(ok(1));
    expect(okOf(await store.sentAlerts.get()).keys).toEqual(keys);
  });
});

describe("SA3 returned values and arguments are copies", () => {
  const keys = () => ["other:a", "other:b"];

  it("changing the input array right after save was called does not change what is stored", async () => {
    const { store } = await freshStore();
    const mine = keys();
    const saving = store.sentAlerts.save(0, mine);
    mine[0] = "other:changed";
    mine.push("other:c");
    expect(await saving).toStrictEqual(ok(1));
    expect(await store.sentAlerts.get()).toStrictEqual(ok({ revision: 1, keys: keys() }));
    mine.length = 0;
    expect(await store.sentAlerts.get()).toStrictEqual(ok({ revision: 1, keys: keys() }));
  });

  it("changing the value that get returns does not change what is stored or returned next", async () => {
    const { store } = await freshStore();
    okOf(await store.sentAlerts.save(0, keys()));
    const got = okOf(await store.sentAlerts.get()) as { revision: number; keys: string[] };
    got.keys.push("other:c");
    got.revision = 7;
    expect(await store.sentAlerts.get()).toStrictEqual(ok({ revision: 1, keys: keys() }));
  });

  it("changing the empty list of a new store does not change the next one", async () => {
    const { store } = await freshStore();
    const got = okOf(await store.sentAlerts.get()) as { revision: number; keys: string[] };
    got.keys.push("other:c");
    got.revision = 7;
    expect(await store.sentAlerts.get()).toStrictEqual(ok({ revision: 0, keys: [] }));
  });
});

describe("SA4 a save with another revision than the stored one", () => {
  it("gives revision-conflict and changes no row, with and without a saved list", async () => {
    const { path, store } = await freshStore();
    const a = store.sentAlerts;
    for (const revision of [1, MAX])
      expectError(await a.save(revision, ["other:x"]), { kind: "revision-conflict" });
    expect(alertRows(path)).toEqual([]);
    okOf(await a.save(0, ["other:a"]));
    okOf(await a.save(1, ["other:b"]));
    const before = dumpStore(path);
    for (const revision of [0, 1, 3, MAX])
      expectError(await a.save(revision, ["other:x"]), { kind: "revision-conflict" });
    expect(dumpStore(path)).toEqual(before);
    expect(await a.save(2, ["other:c"])).toStrictEqual(ok(3));
  });
});

describe("SA4 two open stores on one file", () => {
  it("of two saves with the same revision, 0 and later, exactly one succeeds; the other gives revision-conflict, and both stores read the saved list", async () => {
    const { dir, path, store: one } = await freshStore();
    const two = await openOk(optionsFor(dir));
    for (const revision of [0, 1, 2]) {
      const results = await Promise.all([
        one.sentAlerts.save(revision, ["by:one"]),
        two.sentAlerts.save(revision, ["by:two"]),
      ]);
      const [won] = results.filter((r) => r.ok);
      const [lost] = results.filter((r) => !r.ok);
      if (won === undefined || lost === undefined) throw new Error("expected one of each");
      expect(okOf(won)).toBe(revision + 1);
      expect(errOf(lost)).toStrictEqual({ kind: "revision-conflict" });
      const saved = ok({
        revision: revision + 1,
        keys: [won === results[0] ? "by:one" : "by:two"],
      });
      for (const { sentAlerts } of [one, two]) expect(await sentAlerts.get()).toStrictEqual(saved);
      expect(alertRow(path).revision).toBe(revision + 1);
    }
  });

  for (const revision of [0, 3]) {
    it(`a store that read revision ${String(revision)} before the other one saved cannot overwrite that save, and then reads it`, async () => {
      const { dir, path, store: one } = await freshStore();
      const two = await openOk(optionsFor(dir));
      for (let i = 0; i < revision; i += 1) okOf(await two.sentAlerts.save(i, ["other:old"]));
      expect(okOf(await one.sentAlerts.get()).revision).toBe(revision);
      okOf(await two.sentAlerts.save(revision, ["other:new"]));
      const before = dumpStore(path);
      expectError(await one.sentAlerts.save(revision, ["other:late"]), {
        kind: "revision-conflict",
      });
      expect(dumpStore(path)).toEqual(before);
      expect(await one.sentAlerts.get()).toStrictEqual(
        ok({ revision: revision + 1, keys: ["other:new"] }),
      );
    });
  }
});

describe("SA4 a revision above Number.MAX_SAFE_INTEGER", () => {
  /** A store whose list has the given revision, sealed by the test. */
  async function atRevision(revision: number) {
    const { path, store } = await freshStore();
    putAlertRow(path, { revision, blob: sealAlerts(keyK(), revision, '["other:x"]') });
    return { path, a: store.sentAlerts };
  }

  it("get reads the list at the highest revision; a save with it gives storage and changes no row", async () => {
    const { path, a } = await atRevision(MAX);
    expect(await a.get()).toStrictEqual(ok({ revision: MAX, keys: ["other:x"] }));
    const before = dumpStore(path);
    expectError(await a.save(MAX, ["other:y"]), { kind: "storage" });
    expect(dumpStore(path)).toEqual(before);
  });

  it("the revision before it is still accepted and gives the highest one", async () => {
    const { a } = await atRevision(MAX - 1);
    expect(await a.save(MAX - 1, ["other:y"])).toStrictEqual(ok(MAX));
    expect(await a.get()).toStrictEqual(ok({ revision: MAX, keys: ["other:y"] }));
  });
});

describe("SA4 a locked database", () => {
  it("with busyTimeoutMs 0, a save while another connection holds a write lock gives storage and changes no row; get still reads", async () => {
    const { path, store } = await freshStore({ busyTimeoutMs: 0 });
    const a = store.sentAlerts;
    const other = rawDb(path);
    /** A save with the right revision fails while the lock is held, and works after it. */
    const lockedSave = async (revision: number, keys: readonly string[]) => {
      const before = dumpStore(path);
      const list = await a.get();
      other.exec("BEGIN IMMEDIATE");
      expectError(await a.save(revision, ["other:late"]), { kind: "storage" });
      expect(await a.get()).toStrictEqual(list);
      other.exec("ROLLBACK");
      expect(dumpStore(path)).toEqual(before);
      expect(await a.save(revision, keys)).toStrictEqual(ok(revision + 1));
    };
    await lockedSave(0, ["other:a"]);
    await lockedSave(1, ["other:b"]);
  });
});
