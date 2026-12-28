// T137 investment entries: list and add (src/store/SPEC.md § Investment entries › Numbers, Calls; § Acceptance
// criteria › Investment entries IS3, IS4, IS5 and IS10; § Synthetic examples › Investment entries J1–J10). "No row
// changes" is checked over every table of the file, through a separate connection. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  investmentRow,
  investmentRows,
  putInvestmentRow,
  removeInvestmentRow,
  sealInvestment,
  withTwoProcesses,
} from "../../tests/helpers/investment-entries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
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

installGuards();

const MAX = Number.MAX_SAFE_INTEGER;

/** Time limit for a test that starts processes or adds thousands of entries. */
const PATIENCE_MS = 60_000;

const ok = (value: unknown) => ({ ok: true, value });
const ADDED = ok(null);
const STORAGE = { kind: "storage" } as const;

/** A synthetic entry that differs from the others by `n`. */
const entry = (n: number, by = "test") => ({ _synthetic: true, by, n });
const entries = (...numbers: number[]) => numbers.map((n) => entry(n));

/** The numbers of the stored rows, in order. */
const numbersIn = (path: string) => investmentRows(path).map((row) => row.number);

describe("IS3 and IS10 Synthetic examples › Investment entries, J1–J10 in order", () => {
  // The documents of the SPEC's examples, with invented names and round amounts in øre.
  const F1 = {
    version: 1,
    kind: "fund",
    fundId: "fund-a",
    fund: { name: "Example fund A", group: null },
  };
  const F2 = { ...F1, fundId: "fund-b", fund: { name: "Example fund B", group: null } };
  const movement = { fundId: "fund-a", type: "purchase", day: "2030-01-10", amount: 100_000 };
  const M1 = { version: 1, kind: "movement", movementId: "m1", movement };
  const M2 = { ...M1, movement: { ...movement, amount: 10_000 } };
  const V1 = { version: 1, kind: "value", fundId: "fund-a", day: "2029-12-31", value: 110_000 };
  const V2 = { ...V1, value: null };

  for (const [how, reopen] of [
    ["on one open store, reopened at J5 only", false],
    ["with the store closed and reopened before every call", true],
  ] as const) {
    it(`every row gives the SPEC's result, ${how}`, async () => {
      const { dir, path, store: first } = await freshStore();
      let store = first;
      const reopenStore = async () => {
        store.close();
        store = await openOk(optionsFor(dir));
      };
      const e = async () => {
        if (reopen) await reopenStore();
        return store.investmentEntries;
      };
      // J1
      expect(await (await e()).list()).toStrictEqual(ok([]));
      // J2
      expect(await (await e()).add([F1])).toStrictEqual(ADDED);
      expect(await (await e()).list()).toStrictEqual(ok([F1]));
      // J3
      expect(await (await e()).add([M1, F2, V1])).toStrictEqual(ADDED);
      expect(await (await e()).list()).toStrictEqual(ok([F1, M1, F2, V1]));
      // J4
      expect(await (await e()).add([])).toStrictEqual(ADDED);
      expect(await (await e()).list()).toStrictEqual(ok([F1, M1, F2, V1]));
      // J5
      await reopenStore();
      expect(await (await e()).add([M2])).toStrictEqual(ADDED);
      expect(await (await e()).list()).toStrictEqual(ok([F1, M1, F2, V1, M2]));
      // J6
      expect(await (await e()).add([V2, V2])).toStrictEqual(ADDED);
      const j6 = ok([F1, M1, F2, V1, M2, V2, V2]);
      expect(await (await e()).list()).toStrictEqual(j6);
      // J7
      await expectRejects((await e()).add([F1, undefined]), TypeError);
      await expectRejects((await e()).add(F1 as unknown as unknown[]), TypeError);
      expect(await (await e()).list()).toStrictEqual(j6);
      // J8
      const seventh = investmentRow(path, 7);
      putInvestmentRow(path, { ...investmentRow(path, 6), number: 7 });
      expectError(await (await e()).list(), STORAGE);
      // J9
      putInvestmentRow(path, seventh);
      expect(await (await e()).list()).toStrictEqual(j6);
      removeInvestmentRow(path, 2);
      expectError(await (await e()).list(), STORAGE);
      // J10
      expect(await (await e()).add([M1])).toStrictEqual(ADDED);
      expectError(await (await e()).list(), STORAGE);
      expect(numbersIn(path)).toEqual([1, 3, 4, 5, 6, 7, 8]);
    });
  }
});

describe("IS3 the order is that in which the entries were given", () => {
  it("twelve entries whose days fall, added in calls of 1, 4, 2 and 5, come back in the order given, also after reopening; their numbers are 1 to 12", async () => {
    const { dir, path, store } = await freshStore();
    const documents = Array.from({ length: 12 }, (_, i) => ({
      _synthetic: true,
      day: `2030-${String(12 - i).padStart(2, "0")}-28`,
      value: 1_200_000 - i * 10_000,
    }));
    let from = 0;
    for (const size of [1, 4, 2, 5]) {
      const call = documents.slice(from, from + size);
      expect(call).toHaveLength(size);
      expect(await store.investmentEntries.add(call)).toStrictEqual(ADDED);
      from += size;
      expect(await store.investmentEntries.list()).toStrictEqual(ok(documents.slice(0, from)));
    }
    expect(from).toBe(12);
    expect(numbersIn(path)).toEqual(documents.map((_, i) => i + 1));
    store.close();
    const again = await openOk(optionsFor(dir));
    expect(await again.investmentEntries.list()).toStrictEqual(ok(documents));
  });

  it(
    "one call with 2 000 documents gives ok, and list returns them in the order given",
    async () => {
      const { path, store } = await freshStore();
      const documents = Array.from({ length: 2_000 }, (_, i) => entry(2_000 - i));
      expect(await store.investmentEntries.add(documents)).toStrictEqual(ADDED);
      expect(await store.investmentEntries.list()).toStrictEqual(ok(documents));
      expect(numbersIn(path)).toEqual(documents.map((_, i) => i + 1));
    },
    PATIENCE_MS,
  );
});

describe("IS3 any JSON value is a document", () => {
  it("null, [], a text, an object with an undefined field and other JSON values, added in one call, read back as their JSON, also after reopening", async () => {
    const { dir, store } = await freshStore();
    const documents = [null, [], "x", { a: undefined, b: 1 }, {}, "", 0, false, [undefined, "ø"]];
    expect(await store.investmentEntries.add(documents)).toStrictEqual(ADDED);
    const expected = ok(documents.map((d) => JSON.parse(JSON.stringify(d)) as unknown));
    expect(await store.investmentEntries.list()).toStrictEqual(expected);
    store.close();
    const again = await openOk(optionsFor(dir));
    expect(await again.investmentEntries.list()).toStrictEqual(expected);
  });

  it("a document larger than maxScenarioBytes is accepted: there is no size limit", async () => {
    const { store } = await freshStore({ maxScenarioBytes: 100 });
    const large = { _synthetic: true, note: "ø".repeat(50_000) };
    expect(await store.investmentEntries.add([entry(1), large])).toStrictEqual(ADDED);
    expect(await store.investmentEntries.list()).toStrictEqual(ok([entry(1), large]));
  });
});

describe("IS3 returned values and arguments are copies", () => {
  it("changing the array or a document in it right after add was called, or later, does not change what is stored", async () => {
    const { store } = await freshStore();
    const first = { _synthetic: true, value: 110_000, notes: ["first"] };
    const mine: unknown[] = [first, entry(2)];
    const adding = store.investmentEntries.add(mine);
    first.value = 1;
    first.notes.push("changed");
    mine[1] = entry(9);
    mine.push(entry(3));
    expect(await adding).toStrictEqual(ADDED);
    first.notes.length = 0;
    mine.length = 0;
    expect(await store.investmentEntries.list()).toStrictEqual(
      ok([{ _synthetic: true, value: 110_000, notes: ["first"] }, entry(2)]),
    );
  });

  it("changing a returned list or a document in it does not change what is stored or returned next, also when it is empty", async () => {
    const { store } = await freshStore();
    for (const expected of [[], entries(1, 2)]) {
      okOf(await store.investmentEntries.add(expected));
      const got = okOf(await store.investmentEntries.list()) as { n: number }[];
      expect(got).toHaveLength(expected.length);
      for (const document of got) document.n = 9;
      got.push({ n: 10 });
      expect(await store.investmentEntries.list()).toStrictEqual(ok(expected));
    }
  });
});

describe("IS4 all of the documents of a call are stored, or none", () => {
  it("a trigger that refuses the second of three rows: storage and no row changes; without the trigger the same call gives ok", async () => {
    const { path, store } = await freshStore();
    const e = store.investmentEntries;
    okOf(await e.add(entries(1)));
    withRaw(path, (db) => {
      db.exec(
        `CREATE TRIGGER refuse_one BEFORE INSERT ON investment_entries WHEN NEW.number = 3
         BEGIN SELECT RAISE(ABORT, 'synthetic refusal'); END`,
      );
    });
    const before = dumpStore(path);
    expectError(await e.add(entries(2, 3, 4)), STORAGE);
    expect(dumpStore(path)).toEqual(before);
    expect(await e.list()).toStrictEqual(ok(entries(1)));
    withRaw(path, (db) => {
      db.exec("DROP TRIGGER refuse_one");
    });
    expect(await e.add(entries(2, 3, 4))).toStrictEqual(ADDED);
    expect(await e.list()).toStrictEqual(ok(entries(1, 2, 3, 4)));
  });

  /** A store with one entry at the given number, sealed by the test. */
  async function atNumber(number: number) {
    const { path, store } = await freshStore();
    putInvestmentRow(path, {
      number,
      blob: sealInvestment(keyK(), number, JSON.stringify(entry(1))),
    });
    return { path, e: store.investmentEntries };
  }

  it("two numbers left for three documents: storage and no row changes; once the row at the high number is gone, the same call gives ok", async () => {
    const { path, e } = await atNumber(MAX - 2);
    const before = dumpStore(path);
    expectError(await e.add(entries(2, 3, 4)), STORAGE);
    expect(dumpStore(path)).toEqual(before);
    removeInvestmentRow(path, MAX - 2);
    expect(await e.add(entries(2, 3, 4))).toStrictEqual(ADDED);
    expect(await e.list()).toStrictEqual(ok(entries(2, 3, 4)));
  });

  it("two numbers left for two documents: ok up to Number.MAX_SAFE_INTEGER; after that one document gives storage and the empty array ok", async () => {
    const { path, e } = await atNumber(MAX - 2);
    expect(await e.add(entries(2, 3))).toStrictEqual(ADDED);
    expect(numbersIn(path)).toEqual([MAX - 2, MAX - 1, MAX]);
    const before = dumpStore(path);
    expectError(await e.add(entries(4)), STORAGE);
    expect(await e.add([])).toStrictEqual(ADDED);
    expect(dumpStore(path)).toEqual(before);
  });

  it("with busyTimeoutMs 0, an add of three documents or of none while another connection holds a write lock gives storage and changes no row; list still reads, and the same calls then give ok", async () => {
    const { path, store } = await freshStore({ busyTimeoutMs: 0 });
    const e = store.investmentEntries;
    okOf(await e.add(entries(1)));
    const other = rawDb(path);
    const before = dumpStore(path);
    other.exec("BEGIN IMMEDIATE");
    expectError(await e.add(entries(2, 3, 4)), STORAGE);
    expectError(await e.add([]), STORAGE);
    expect(await e.list()).toStrictEqual(ok(entries(1)));
    other.exec("ROLLBACK");
    expect(dumpStore(path)).toEqual(before);
    expect(await e.add([])).toStrictEqual(ADDED);
    expect(dumpStore(path)).toEqual(before);
    expect(await e.add(entries(2, 3, 4))).toStrictEqual(ADDED);
    expect(await e.list()).toStrictEqual(ok(entries(1, 2, 3, 4)));
  });
});

describe("IS5 two open stores on one file", () => {
  it("both add in turn: every add gives ok, and both list all entries in the order of the calls", async () => {
    const { dir, store: one } = await freshStore();
    const two = await openOk(optionsFor(dir));
    const expected: unknown[] = [];
    for (let n = 1; n <= 4; n += 1) {
      for (const [by, store] of [
        ["one", one],
        ["two", two],
      ] as const) {
        const call = [entry(n, by), entry(n + 100, by)];
        expect(await store.investmentEntries.add(call)).toStrictEqual(ADDED);
        expected.push(...call);
        for (const { investmentEntries } of [one, two])
          expect(await investmentEntries.list()).toStrictEqual(ok(expected));
      }
    }
    expect(expected).toHaveLength(16);
  });

  it("list gives the entries of before a transaction of another connection that is not committed, and the new ones after the commit", async () => {
    const { path, store } = await freshStore();
    const e = store.investmentEntries;
    okOf(await e.add(entries(1, 2)));
    const other = rawDb(path);
    other.exec("BEGIN IMMEDIATE");
    const insert = other.prepare("INSERT INTO investment_entries (number, document) VALUES (?, ?)");
    for (const n of [3, 4]) insert.run(n, sealInvestment(keyK(), n, JSON.stringify(entry(n))));
    expect(await e.list()).toStrictEqual(ok(entries(1, 2)));
    other.exec("COMMIT");
    expect(await e.list()).toStrictEqual(ok(entries(1, 2, 3, 4)));
  });
});

describe("IS5 two processes", () => {
  it(
    "each makes 10 calls with 3 entries at the same time: every add gives ok, and the list holds all 60, the 3 of a call next to each other and the calls of each process in its own order",
    async () => {
      const { path, store } = await freshStore();
      const CALLS = 10;
      const names = ["one", "two"] as const;
      const callsOf = (by: string) =>
        Array.from({ length: CALLS }, (_, call) =>
          [0, 1, 2].map((part) => ({ _synthetic: true, by, call, part })),
        );
      await withTwoProcesses(async (...processes) => {
        for (const { ask } of processes)
          expect(
            await ask({ do: "open", path, key: [...keyK()], busyTimeoutMs: 10_000 }),
          ).toStrictEqual({ done: true });
        const replies = await Promise.all(
          processes.map(({ ask }, i) => ask({ do: "add", calls: callsOf(names[i] ?? "") })),
        );
        const allAdded = { results: Array.from({ length: CALLS }, () => ADDED) };
        expect(replies).toStrictEqual([allAdded, allAdded]);
      });
      const all = okOf(await store.investmentEntries.list()) as { by: string }[];
      expect(all).toHaveLength(2 * CALLS * 3);
      const inThrees = Array.from({ length: 2 * CALLS }, (_, i) => all.slice(i * 3, i * 3 + 3));
      for (const by of names)
        expect(inThrees.filter((call) => call[0]?.by === by)).toStrictEqual(callsOf(by));
    },
    PATIENCE_MS,
  );

  it(
    "an add that waits while another process inserts an entry reads the highest number after it has the lock, so its entries come next",
    async () => {
      const { path, store } = await freshStore({ busyTimeoutMs: 10_000 });
      okOf(await store.investmentEntries.add(entries(1)));
      await withTwoProcesses(async ({ ask }) => {
        const blobHex = sealInvestment(keyK(), 2, JSON.stringify(entry(2))).toString("hex");
        expect(
          await ask({ do: "hold-insert", path, number: 2, blobHex, holdMs: 400 }),
        ).toStrictEqual({ done: true });
        expect(await store.investmentEntries.add(entries(3, 4))).toStrictEqual(ADDED);
      });
      expect(await store.investmentEntries.list()).toStrictEqual(ok(entries(1, 2, 3, 4)));
    },
    PATIENCE_MS,
  );
});
