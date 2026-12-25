// T065 import data: commit and the reads (src/store/SPEC.md § Import data › Commit, Reads; § Acceptance
// criteria › Import data IM3 and IM7; § Synthetic examples › Import data M1–M10). Documents are short synthetic
// stand-ins, because store does not look inside them. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { oneOfEach, readAll } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectError,
  expectRejects,
  freshStore,
  installGuards,
  okOf,
  openOk,
  optionsFor,
  tempDir,
} from "../../tests/helpers/scenarios.js";
import type { ImportChanges, ImportRepository } from "./index.js";

installGuards();

const ok = <T>(value: T) => ({ ok: true, value });
const A = "acc-001";
const B = "acc-002";

describe("IM7 Synthetic examples › Import data, M1–M10 in order", () => {
  for (const reopen of [false, true]) {
    const how = reopen ? "the store closed and reopened before every row" : "one open store";
    it(`M1 to M10 with ${how}`, async () => {
      const options = optionsFor(tempDir());
      let store = await openOk(options);
      const next = async (): Promise<ImportRepository> => {
        if (reopen) {
          store.close();
          store = await openOk(options);
        }
        return store.imports;
      };
      // M1
      let m = await next();
      expect(await m.state(A)).toStrictEqual(ok({ revision: 0, state: null }));
      expect(await m.records(A)).toStrictEqual(ok({ revision: 0, records: [] }));
      expect(await m.events(A, 0)).toStrictEqual(ok([]));
      expect(await m.balances(A)).toStrictEqual(ok([]));
      // M2
      m = await next();
      expect(
        await m.commit(A, 0, {
          state: { n: 1 },
          putRaw: { number: 1, document: { pages: ["{}"] } },
        }),
      ).toStrictEqual(ok(1));
      expect(await m.state(A)).toStrictEqual(ok({ revision: 1, state: { n: 1 } }));
      expect(await m.raw(A, 1)).toStrictEqual(ok({ pages: ["{}"] }));
      // M3
      m = await next();
      expect(
        await m.commit(A, 1, {
          state: { n: 2 },
          insertRecords: [
            { id: "r2", document: { a: 2 } },
            { id: "r1", document: { a: 1 } },
          ],
          appendEvents: [{ e: "x" }, { e: "y" }],
          putBalance: { day: "2026-03-10", document: { amount: 120000 } },
        }),
      ).toStrictEqual(ok(2));
      const afterM3 = ok({
        revision: 2,
        records: [
          { id: "r1", document: { a: 1 } },
          { id: "r2", document: { a: 2 } },
        ],
      });
      expect(await m.records(A)).toStrictEqual(afterM3);
      expect(await m.events(A, 1)).toStrictEqual(ok([{ number: 2, document: { e: "y" } }]));
      // M4
      m = await next();
      expectError(await m.commit(A, 1, { state: { n: 9 } }), { kind: "revision-conflict" });
      expect(await m.state(A)).toStrictEqual(ok({ revision: 2, state: { n: 2 } }));
      // M5
      m = await next();
      expectError(
        await m.commit(A, 2, {
          state: { n: 9 },
          updateRecords: [{ id: "r1", document: { a: 5 } }],
          insertRecords: [{ id: "r2", document: {} }],
        }),
        { kind: "already-exists" },
      );
      expect(await m.records(A)).toStrictEqual(afterM3);
      // M6
      m = await next();
      expectError(
        await m.commit(A, 2, { state: { n: 9 }, updateRecords: [{ id: "r9", document: {} }] }),
        { kind: "not-found" },
      );
      expect(await m.state(A)).toStrictEqual(ok({ revision: 2, state: { n: 2 } }));
      // M7
      m = await next();
      expect(
        await m.commit(A, 2, {
          state: { n: 3 },
          deleteRaws: [1, 7],
          putBalance: { day: "2026-03-10", document: { amount: 90000 } },
        }),
      ).toStrictEqual(ok(3));
      expectError(await m.raw(A, 1), { kind: "not-found" });
      expect(await m.balances(A)).toStrictEqual(
        ok([{ day: "2026-03-10", document: { amount: 90000 } }]),
      );
      // M8
      m = await next();
      await expectRejects(
        m.commit(A, 3, { state: {}, putBalance: { day: "2026-02-30", document: {} } }),
        RangeError,
      );
      expect(await m.state(A)).toStrictEqual(ok({ revision: 3, state: { n: 3 } }));
      // M9
      m = await next();
      expect(await m.state(B)).toStrictEqual(ok({ revision: 0, state: null }));
      // M10
      m = await next();
      const withNull = { state: {}, insertRecords: [{ id: "r3", document: {} }, null] };
      await expectRejects(m.commit(A, 3, withNull as unknown as ImportChanges), RangeError);
      expect(await m.state(A)).toStrictEqual(ok({ revision: 3, state: { n: 3 } }));
      expect(await m.records(A)).toStrictEqual(ok({ ...afterM3.value, revision: 3 }));
    });
  }
});

describe("IM3 commit: what each field does", () => {
  it("only state: the revision grows by 1 each time, the state is replaced, and nothing else changes", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    okOf(await m.commit(A, 0, oneOfEach()));
    const before = await readAll(m, A);
    expect(await m.commit(A, 1, { state: { _synthetic: true, n: 2 } })).toStrictEqual(ok(2));
    expect(await m.commit(A, 2, { state: null })).toStrictEqual(ok(3));
    const records = okOf(before.records).records;
    expect(await readAll(m, A)).toStrictEqual({
      ...before,
      state: ok({ revision: 3, state: null }),
      records: ok({ revision: 3, records }),
    });
  });

  it("an optional field that is undefined counts as absent", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    okOf(await m.commit(A, 0, oneOfEach()));
    const before = await readAll(m, A);
    const changes = {
      state: { n: 2 },
      deleteRaws: undefined,
      putRaw: undefined,
      insertRecords: undefined,
      updateRecords: undefined,
      appendEvents: undefined,
      putBalance: undefined,
    } as unknown as ImportChanges;
    expect(await m.commit(A, 1, changes)).toStrictEqual(ok(2));
    const after = await readAll(m, A);
    expect([after.raws, after.events, after.balances]).toStrictEqual([
      before.raws,
      before.events,
      before.balances,
    ]);
    expect(okOf(after.records).records).toStrictEqual(okOf(before.records).records);
  });

  it("updateRecords replaces a document and insertRecords adds one, in the same commit", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    okOf(await m.commit(A, 0, { state: {}, insertRecords: [{ id: "r1", document: { a: 1 } }] }));
    okOf(
      await m.commit(A, 1, {
        state: {},
        insertRecords: [{ id: "r0", document: { a: 0 } }],
        updateRecords: [{ id: "r1", document: { b: 5 } }],
      }),
    );
    expect(await m.records(A)).toStrictEqual(
      ok({
        revision: 2,
        records: [
          { id: "r0", document: { a: 0 } },
          { id: "r1", document: { b: 5 } },
        ],
      }),
    );
  });

  it("a commit may delete a raw response and put another one with the same number", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    okOf(await m.commit(A, 0, { state: {}, putRaw: { number: 5, document: { old: true } } }));
    okOf(
      await m.commit(A, 1, {
        state: {},
        deleteRaws: [5],
        putRaw: { number: 5, document: { old: false } },
      }),
    );
    expect(await m.raw(A, 5)).toStrictEqual(ok({ old: false }));
  });

  it("putRaw with a number that exists gives already-exists, and the old document stays", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    okOf(await m.commit(A, 0, { state: {}, putRaw: { number: 5, document: { old: true } } }));
    expectError(await m.commit(A, 1, { state: {}, putRaw: { number: 5, document: {} } }), {
      kind: "already-exists",
    });
    expect(await m.raw(A, 5)).toStrictEqual(ok({ old: true }));
  });

  it("events get the numbers 1, 2, 3, … over several commits, in the order given", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    okOf(await m.commit(A, 0, { state: {}, appendEvents: ["first", "second"] }));
    okOf(await m.commit(A, 1, { state: {}, appendEvents: [] }));
    okOf(await m.commit(A, 2, { state: {}, appendEvents: ["third"] }));
    const all = [
      { number: 1, document: "first" },
      { number: 2, document: "second" },
      { number: 3, document: "third" },
    ];
    expect(await m.events(A, 0)).toStrictEqual(ok(all));
    expect(await m.events(A, 2)).toStrictEqual(ok(all.slice(2)));
    expect(await m.events(A, 3)).toStrictEqual(ok([]));
    expect(await m.events(A, Number.MAX_SAFE_INTEGER)).toStrictEqual(ok([]));
  });

  it("a first commit with a revision above 0 gives revision-conflict, and so does revision 0 on a saved account", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    expectError(await m.commit(A, 1, { state: {} }), { kind: "revision-conflict" });
    expect(await m.state(A)).toStrictEqual(ok({ revision: 0, state: null }));
    okOf(await m.commit(A, 0, { state: {} }));
    expectError(await m.commit(A, 0, { state: { n: 9 } }), { kind: "revision-conflict" });
    expect(await m.state(A)).toStrictEqual(ok({ revision: 1, state: {} }));
  });
});

describe("IM3 reads: order, JSON values and fresh results", () => {
  it("records come in code-unit order, not in insert, locale, hash or UTF-8 byte order", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    // In code units U+1F600 (first unit D83D) comes before U+E000; in UTF-8 bytes it comes after.
    const sorted = ["B", "Z", "a", "z", "ø", "\u{1F600}", "\uE000"];
    const inserted = ["z", "\uE000", "B", "ø", "a", "\u{1F600}", "Z"];
    okOf(
      await m.commit(A, 0, {
        state: {},
        insertRecords: inserted.map((id) => ({ id, document: { copy: id } })),
      }),
    );
    expect(await m.records(A)).toStrictEqual(
      ok({ revision: 1, records: sorted.map((id) => ({ id, document: { copy: id } })) }),
    );
  });

  it("balances come ascending by day, whatever the order of the commits", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    const days = ["2026-03-10", "2025-12-31", "2026-01-02", "2024-02-29"];
    for (const [i, day] of days.entries())
      okOf(await m.commit(A, i, { state: {}, putBalance: { day, document: { day } } }));
    expect(okOf(await m.balances(A)).map((b) => b.day)).toEqual([...days].sort());
  });

  it("a raw number without a row gives not-found, also when other numbers exist", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    expectError(await m.raw(A, 1), { kind: "not-found" });
    okOf(await m.commit(A, 0, oneOfEach()));
    expectError(await m.raw(A, 2), { kind: "not-found" });
  });

  it("any JSON value is a document; nested undefined is dropped as by JSON.stringify", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    const values = [null, false, 0, "", "ø\u{1F600}\0", [], [1, [2]], { a: { b: null } }];
    okOf(
      await m.commit(A, 0, {
        state: { a: undefined, b: 1 },
        insertRecords: values.map((document, i) => ({ id: `r${String(i)}`, document })),
        appendEvents: values,
        putRaw: { number: 1, document: null },
        putBalance: { day: "2026-03-10", document: null },
      }),
    );
    expect(await m.state(A)).toStrictEqual(ok({ revision: 1, state: { b: 1 } }));
    expect(okOf(await m.records(A)).records.map((r) => r.document)).toStrictEqual(values);
    expect(okOf(await m.events(A, 0)).map((e) => e.document)).toStrictEqual(values);
    expect(await m.raw(A, 1)).toStrictEqual(ok(null));
    expect(await m.balances(A)).toStrictEqual(ok([{ day: "2026-03-10", document: null }]));
  });

  it("changing a returned value does not change what the next read gives", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    okOf(await m.commit(A, 0, oneOfEach()));
    const before = JSON.stringify(await readAll(m, A));
    const returned = await readAll(m, A);
    overwrite(returned);
    expect(JSON.stringify(returned)).not.toBe(before);
    expect(JSON.stringify(await readAll(m, A))).toBe(before);
  });

  it("changing an argument after commit resolves does not change what is stored", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    const first = oneOfEach();
    okOf(await m.commit(A, 0, first));
    const before = JSON.stringify(await readAll(m, A));
    overwrite(first);
    expect(JSON.stringify(await readAll(m, A))).toBe(before);
    const second = {
      state: {},
      updateRecords: [{ id: "r1", document: { _synthetic: true, n: 2 } }],
    };
    okOf(await m.commit(A, 1, second));
    const updated = JSON.stringify(await readAll(m, A));
    overwrite(second);
    expect(JSON.stringify(await readAll(m, A))).toBe(updated);
  });
});

/** Replaces every text and number inside `value`, at any depth, and adds an element to every array. */
function overwrite(value: unknown): void {
  if (typeof value !== "object" || value === null) return;
  const target = value as Record<string, unknown>;
  for (const [name, inner] of Object.entries(target)) {
    if (typeof inner === "object") overwrite(inner);
    else target[name] = typeof inner === "number" ? 99 : "changed by the test";
  }
  if (Array.isArray(value)) value.push("added by the test");
}

describe("IM3 accounts are separate", () => {
  it("two accounts can hold the same record id, raw number, event number and day", async () => {
    const { store } = await freshStore();
    const m = store.imports;
    okOf(await m.commit(A, 0, oneOfEach("of account one")));
    okOf(await m.commit(B, 0, oneOfEach("of account two")));
    for (const [account, note] of [
      [A, "of account one"],
      [B, "of account two"],
    ] as const) {
      const c = oneOfEach(note);
      expect(await readAll(m, account, [1])).toStrictEqual({
        state: ok({ revision: 1, state: c.state }),
        records: ok({ revision: 1, records: c.insertRecords }),
        raws: [ok(c.putRaw?.document)],
        events: ok([{ number: 1, document: c.appendEvents?.[0] }]),
        balances: ok([c.putBalance]),
      });
    }
  });

  it("updating, deleting and replacing in one account changes no read of the other, also after reopening", async () => {
    const { dir, store } = await freshStore();
    const m = store.imports;
    okOf(await m.commit(A, 0, oneOfEach("of account one")));
    okOf(await m.commit(B, 0, oneOfEach("of account two")));
    const other = await readAll(m, B);
    okOf(
      await m.commit(A, 1, {
        state: { n: 2 },
        deleteRaws: [1],
        updateRecords: [{ id: "r1", document: { changed: true } }],
        appendEvents: [{ second: true }],
        putBalance: { day: "2026-03-10", document: { changed: true } },
      }),
    );
    expect(await readAll(m, B)).toStrictEqual(other);
    const mine = await readAll(m, A);
    store.close();
    const again = (await openOk(optionsFor(dir))).imports;
    expect(await readAll(again, B)).toStrictEqual(other);
    expect(await readAll(again, A)).toStrictEqual(mine);
  });
});
