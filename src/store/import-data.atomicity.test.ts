// T065 import data: a commit writes everything or nothing (src/store/SPEC.md § Import data › Commit; § Acceptance
// criteria › Import data IM4). "No row" is checked over every table of the file, through a separate
// connection. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addRow,
  changeRow,
  dumpStore,
  oneOfEach,
  sealFor,
} from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  errOf,
  expectError,
  freshStore,
  installGuards,
  keyK,
  okOf,
  openOk,
  optionsFor,
  rawDb,
} from "../../tests/helpers/scenarios.js";
import type { ImportChanges, RepositoryError } from "./index.js";

installGuards();

const A = "acc-001";
const MAX = Number.MAX_SAFE_INTEGER;

/** Valid changes to an account that holds `oneOfEach`: they touch every import table. */
const VALID = {
  state: { _synthetic: true, n: 2 },
  deleteRaws: [1],
  putRaw: { number: 2, document: { new: true } },
  insertRecords: [{ id: "r2", document: { new: true } }],
  updateRecords: [{ id: "r1", document: { changed: true } }],
  appendEvents: [{ new: true }],
  putBalance: { day: "2026-03-10", document: { changed: true } },
} satisfies ImportChanges;

describe("IM4 a commit that fails changes no row of any table, also after valid changes in the same call", () => {
  const cases: readonly [string, number, ImportChanges, RepositoryError["kind"]][] = [
    ["an old revision, with only valid changes", 0, VALID, "revision-conflict"],
    ["a later revision, with only valid changes", 2, VALID, "revision-conflict"],
    [
      "a raw number that exists, after a valid delete",
      1,
      { ...VALID, deleteRaws: [7], putRaw: { number: 1, document: {} } },
      "already-exists",
    ],
    [
      "a second inserted record whose id exists",
      1,
      {
        ...VALID,
        insertRecords: [...VALID.insertRecords, { id: "r1", document: {} }],
        updateRecords: [],
      },
      "already-exists",
    ],
    [
      "a second updated record whose id does not exist",
      1,
      { ...VALID, updateRecords: [...VALID.updateRecords, { id: "r9", document: {} }] },
      "not-found",
    ],
  ];
  for (const [what, revision, changes, kind] of cases) {
    it(`${what}: ${kind}`, async () => {
      const { path, store } = await freshStore();
      const m = store.imports;
      okOf(await m.commit(A, 0, oneOfEach()));
      okOf(await m.commit("acc-002", 0, oneOfEach()));
      const before = dumpStore(path);
      expectError(await m.commit(A, revision, changes), { kind });
      expect(dumpStore(path)).toEqual(before);
      // The control: the valid changes alone are accepted at the same stored revision.
      expect(await m.commit(A, 1, VALID)).toStrictEqual({ ok: true, value: 2 });
    });
  }
});

describe("IM4 two open stores on one file", () => {
  it("of two commits with the same revision exactly one succeeds; the other gives revision-conflict", async () => {
    const { dir, store: one } = await freshStore();
    const two = await openOk(optionsFor(dir));
    for (const revision of [0, 1]) {
      const results = await Promise.all([
        one.imports.commit(A, revision, { state: { by: "one" }, appendEvents: ["one"] }),
        two.imports.commit(A, revision, { state: { by: "two" }, appendEvents: ["two"] }),
      ]);
      const [won] = results.filter((r) => r.ok);
      const [lost] = results.filter((r) => !r.ok);
      if (won === undefined || lost === undefined) throw new Error("expected one of each");
      expect(okOf(won)).toBe(revision + 1);
      expect(errOf(lost)).toStrictEqual({ kind: "revision-conflict" });
      const by = won === results[0] ? "one" : "two";
      for (const { imports } of [one, two]) {
        expect(okOf(await imports.state(A))).toStrictEqual({
          revision: revision + 1,
          state: { by },
        });
        expect(okOf(await imports.events(A, revision))).toStrictEqual([
          { number: revision + 1, document: by },
        ]);
      }
    }
  });
});

describe("IM4 a revision or event number above Number.MAX_SAFE_INTEGER gives storage and changes no row", () => {
  /** A store whose account has the given revision, set and sealed by the test. */
  async function atRevision(revision: number) {
    const { path, store } = await freshStore();
    okOf(await store.imports.commit(A, 0, oneOfEach()));
    const blob = sealFor(keyK(), "import_accounts", A, revision, '{"_synthetic":true}');
    changeRow(path, "import_accounts", A, { place: revision, blob });
    return { path, m: store.imports };
  }

  /** A store whose account has events 1 and `number`, the second one added by the test. */
  async function atEvent(number: number) {
    const { path, store } = await freshStore();
    okOf(await store.imports.commit(A, 0, oneOfEach()));
    const blob = sealFor(keyK(), "import_events", A, number, '{"_synthetic":true}');
    addRow(path, "import_events", { accountId: A, place: number, blob });
    return { path, m: store.imports };
  }

  it("a commit on the highest revision", async () => {
    const { path, m } = await atRevision(MAX);
    expect(okOf(await m.state(A)).revision).toBe(MAX);
    const before = dumpStore(path);
    expectError(await m.commit(A, MAX, { state: {} }), { kind: "storage" });
    expectError(await m.commit(A, MAX, VALID), { kind: "storage" });
    expect(dumpStore(path)).toEqual(before);
  });

  it("the revision before it is still accepted and gives the highest one", async () => {
    const { m } = await atRevision(MAX - 1);
    expect(await m.commit(A, MAX - 1, VALID)).toStrictEqual({ ok: true, value: MAX });
    expect(await m.state(A)).toStrictEqual({
      ok: true,
      value: { revision: MAX, state: VALID.state },
    });
  });

  it("an event after the highest event number", async () => {
    const { path, m } = await atEvent(MAX);
    const before = dumpStore(path);
    expectError(await m.commit(A, 1, VALID), { kind: "storage" });
    expect(dumpStore(path)).toEqual(before);
  });

  it("a commit without events is still accepted there", async () => {
    const { m } = await atEvent(MAX);
    expect(await m.commit(A, 1, { ...VALID, appendEvents: [] })).toStrictEqual({
      ok: true,
      value: 2,
    });
  });

  it("one event before the highest number: one more is accepted, two are not", async () => {
    const { path, m } = await atEvent(MAX - 1);
    const before = dumpStore(path);
    expectError(await m.commit(A, 1, { state: {}, appendEvents: ["a", "b"] }), {
      kind: "storage",
    });
    expect(dumpStore(path)).toEqual(before);
    okOf(await m.commit(A, 1, { state: {}, appendEvents: ["a"] }));
    expect(okOf(await m.events(A, MAX - 1))).toStrictEqual([{ number: MAX, document: "a" }]);
  });
});

describe("IM4 a locked database", () => {
  it("with busyTimeoutMs 0, a commit while another connection holds a write lock gives storage and changes no row", async () => {
    const { path, store } = await freshStore({ busyTimeoutMs: 0 });
    const m = store.imports;
    okOf(await m.commit(A, 0, oneOfEach()));
    const before = dumpStore(path);
    const other = rawDb(path);
    other.exec("BEGIN IMMEDIATE");
    expectError(await m.commit(A, 1, VALID), { kind: "storage" });
    other.exec("ROLLBACK");
    expect(dumpStore(path)).toEqual(before);
    expect(await m.commit(A, 1, VALID)).toStrictEqual({ ok: true, value: 2 });
  });
});
