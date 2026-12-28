// T128 loan balances: list and add (src/store/SPEC.md § Loan balances › Numbers, Calls; § Acceptance criteria ›
// Loan balances LB3, LB4 and LB9; § Synthetic examples › Loan balances L1–L9). "No row changes" is checked over
// every table of the file, through a separate connection. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  loanRow,
  loanRows,
  PATIENCE_MS,
  putLoanRow,
  removeLoanRow,
  sealEntry,
  withTwoProcesses,
} from "../../tests/helpers/loan-balances.js";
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
} from "../../tests/helpers/scenarios.js";

installGuards();

const MAX = Number.MAX_SAFE_INTEGER;

const ok = (value: unknown) => ({ ok: true, value });
const ADDED = ok(null);

/** A synthetic entry that differs from the others by `n`. */
const entry = (n: number, by = "test") => ({ _synthetic: true, by, n });

describe("LB3 and LB9 Synthetic examples › Loan balances, L1–L9 in order", () => {
  // The documents of the SPEC's examples, with invented round amounts in øre.
  const X1 = { version: 1, loanId: "loan-a", day: "2030-01-31", balance: 110_000 };
  const X2 = { ...X1, balance: 1_100_000 };
  const X3 = { ...X1, day: "2029-12-31", balance: 1_200_000 };
  const X4 = { ...X1, balance: null };
  const Y1 = { ...X1, loanId: "loan-b" };

  for (const [how, reopen] of [
    ["on one open store, reopened at L5 only", false],
    ["with the store closed and reopened before every call", true],
  ] as const) {
    it(`every row gives the SPEC's result, ${how}`, async () => {
      const { dir, path, store: first } = await freshStore();
      let store = first;
      const reopenStore = async () => {
        store.close();
        store = await openOk(optionsFor(dir));
      };
      const b = async () => {
        if (reopen) await reopenStore();
        return store.loanBalances;
      };
      // L1
      expect(await (await b()).list("loan-a")).toStrictEqual(ok([]));
      // L2
      expect(await (await b()).add("loan-a", X1)).toStrictEqual(ADDED);
      expect(await (await b()).list("loan-a")).toStrictEqual(ok([X1]));
      // L3
      expect(await (await b()).add("loan-a", X2)).toStrictEqual(ADDED);
      expect(await (await b()).add("loan-a", X3)).toStrictEqual(ADDED);
      expect(await (await b()).list("loan-a")).toStrictEqual(ok([X1, X2, X3]));
      // L4
      expect(await (await b()).add("loan-b", Y1)).toStrictEqual(ADDED);
      expect(await (await b()).list("loan-b")).toStrictEqual(ok([Y1]));
      expect(await (await b()).list("loan-a")).toStrictEqual(ok([X1, X2, X3]));
      // L5
      await reopenStore();
      expect(await (await b()).add("loan-a", X4)).toStrictEqual(ADDED);
      expect(await (await b()).list("loan-a")).toStrictEqual(ok([X1, X2, X3, X4]));
      // L6
      expect(await (await b()).add("loan-a", X4)).toStrictEqual(ADDED);
      const l6 = ok([X1, X2, X3, X4, X4]);
      expect(await (await b()).list("loan-a")).toStrictEqual(l6);
      // L7
      await expectRejects((await b()).add("Loan-A", X1), RangeError);
      await expectRejects((await b()).add("loan-a", undefined), TypeError);
      expect(await (await b()).list("loan-a")).toStrictEqual(l6);
      // L8
      putLoanRow(path, { ...loanRow(path, "loan-b", 1), loanId: "loan-c" });
      expectError(await (await b()).list("loan-c"), { kind: "storage" });
      // L9
      removeLoanRow(path, "loan-a", 2);
      expectError(await (await b()).list("loan-a"), { kind: "storage" });
      expect(await (await b()).list("loan-b")).toStrictEqual(ok([Y1]));
    });
  }
});

describe("LB3 the order is that in which the entries were added", () => {
  it("twelve entries whose days fall come back in the order added, also after reopening; their numbers are 1 to 12", async () => {
    const { dir, path, store } = await freshStore();
    const entries = Array.from({ length: 12 }, (_, i) => ({
      _synthetic: true,
      day: `2030-${String(12 - i).padStart(2, "0")}-28`,
      balance: 1_200_000 - i * 10_000,
    }));
    for (const e of entries) expect(await store.loanBalances.add("loan-a", e)).toStrictEqual(ADDED);
    expect(await store.loanBalances.list("loan-a")).toStrictEqual(ok(entries));
    expect(loanRows(path).map((row) => row.number)).toEqual(entries.map((_, i) => i + 1));
    store.close();
    const again = await openOk(optionsFor(dir));
    expect(await again.loanBalances.list("loan-a")).toStrictEqual(ok(entries));
  });
});

describe("LB3 each loan has its own list and its own numbers", () => {
  it("entries added in turn to loans with alike ids never appear in the list of another; a loan without entries gives []", async () => {
    const { path, store } = await freshStore();
    const ids = ["loan-a", "loan-a1", "loan-a-1", "loan", "0", "a-"];
    for (let n = 1; n <= 3; n += 1)
      for (const id of ids)
        expect(await store.loanBalances.add(id, entry(n, id))).toStrictEqual(ADDED);
    for (const id of ids) {
      expect(await store.loanBalances.list(id)).toStrictEqual(
        ok([entry(1, id), entry(2, id), entry(3, id)]),
      );
      expect(loanRows(path, id).map((row) => row.number)).toEqual([1, 2, 3]);
    }
    expect(await store.loanBalances.list("loan-b")).toStrictEqual(ok([]));
  });
});

describe("LB3 any JSON value is a document", () => {
  it("null, [], a text, other JSON values and an object with an undefined field read back as their JSON, also after reopening", async () => {
    const { dir, store } = await freshStore();
    const documents = [null, [], "x", { a: undefined, b: 1 }, {}, "", 0, false, [undefined, "ø"]];
    for (const d of documents)
      expect(await store.loanBalances.add("loan-a", d)).toStrictEqual(ADDED);
    const expected = ok(documents.map((d) => JSON.parse(JSON.stringify(d)) as unknown));
    expect(await store.loanBalances.list("loan-a")).toStrictEqual(expected);
    store.close();
    const again = await openOk(optionsFor(dir));
    expect(await again.loanBalances.list("loan-a")).toStrictEqual(expected);
  });

  it("a document larger than maxScenarioBytes is accepted: there is no size limit", async () => {
    const { store } = await freshStore({ maxScenarioBytes: 100 });
    const large = { _synthetic: true, note: "ø".repeat(50_000) };
    expect(await store.loanBalances.add("loan-a", large)).toStrictEqual(ADDED);
    expect(await store.loanBalances.list("loan-a")).toStrictEqual(ok([large]));
  });
});

describe("LB3 returned values and arguments are copies", () => {
  it("changing the document right after add was called, or later, does not change what is stored", async () => {
    const { store } = await freshStore();
    const mine = { _synthetic: true, balance: 110_000, notes: ["first"] };
    const adding = store.loanBalances.add("loan-a", mine);
    mine.balance = 1;
    mine.notes.push("changed");
    expect(await adding).toStrictEqual(ADDED);
    mine.notes.length = 0;
    expect(await store.loanBalances.list("loan-a")).toStrictEqual(
      ok([{ _synthetic: true, balance: 110_000, notes: ["first"] }]),
    );
  });

  it("changing a returned list or a document in it does not change what is stored or returned next", async () => {
    const { store } = await freshStore();
    okOf(await store.loanBalances.add("loan-a", entry(1)));
    for (const loanId of ["loan-a", "loan-b"]) {
      const expected = ok(loanId === "loan-a" ? [entry(1)] : []);
      const got = okOf(await store.loanBalances.list(loanId)) as { n: number }[];
      for (const document of got) document.n = 9;
      got.push({ n: 10 });
      expect(await store.loanBalances.list(loanId)).toStrictEqual(expected);
    }
  });
});

describe("LB4 two open stores on one file", () => {
  it("both add to one loan in turn: every add gives ok, and both list all entries in the order of the calls", async () => {
    const { dir, store: one } = await freshStore();
    const two = await openOk(optionsFor(dir));
    const expected: unknown[] = [];
    for (let n = 1; n <= 6; n += 1) {
      for (const [by, store] of [
        ["one", one],
        ["two", two],
      ] as const) {
        expect(await store.loanBalances.add("loan-a", entry(n, by))).toStrictEqual(ADDED);
        expected.push(entry(n, by));
        for (const { loanBalances } of [one, two])
          expect(await loanBalances.list("loan-a")).toStrictEqual(ok(expected));
      }
    }
    expect(expected).toHaveLength(12);
  });
});

describe("LB4 two processes", () => {
  it(
    "each adds 20 entries to one loan at the same time: every add gives ok, and the list holds all 40, those of each process in its own order",
    async () => {
      const { path, store } = await freshStore();
      const ENTRIES = 20;
      const names = ["one", "two"] as const;
      const documentsOf = (by: string) =>
        Array.from({ length: ENTRIES }, (_, i) => entry(i + 1, by));
      await withTwoProcesses(async (...processes) => {
        for (const { ask } of processes)
          expect(
            await ask({ do: "open", path, key: [...keyK()], busyTimeoutMs: 10_000 }),
          ).toStrictEqual({ done: true });
        const replies = await Promise.all(
          processes.map(({ ask }, i) =>
            ask({ do: "add", loanId: "loan-a", documents: documentsOf(names[i] ?? "") }),
          ),
        );
        const allAdded = { results: Array.from({ length: ENTRIES }, () => ADDED) };
        expect(replies).toStrictEqual([allAdded, allAdded]);
      });
      const all = okOf(await store.loanBalances.list("loan-a")) as { by: string }[];
      expect(all).toHaveLength(2 * ENTRIES);
      for (const by of names)
        expect(all.filter((document) => document.by === by)).toStrictEqual(documentsOf(by));
    },
    PATIENCE_MS,
  );

  it(
    "an add that waits while another process inserts an entry reads the highest number after it has the lock, so its entry comes next",
    async () => {
      const { path, store } = await freshStore({ busyTimeoutMs: 10_000 });
      okOf(await store.loanBalances.add("loan-a", entry(1)));
      await withTwoProcesses(async ({ ask }) => {
        const blobHex = sealEntry(keyK(), "loan-a", 2, JSON.stringify(entry(2))).toString("hex");
        expect(
          await ask({ do: "hold-insert", path, loanId: "loan-a", number: 2, blobHex, holdMs: 400 }),
        ).toStrictEqual({ done: true });
        expect(await store.loanBalances.add("loan-a", entry(3))).toStrictEqual(ADDED);
      });
      expect(await store.loanBalances.list("loan-a")).toStrictEqual(
        ok([entry(1), entry(2), entry(3)]),
      );
    },
    PATIENCE_MS,
  );
});

describe("LB4 a number above Number.MAX_SAFE_INTEGER", () => {
  /** A store whose loan has one entry with the given number, sealed by the test. */
  async function atNumber(number: number) {
    const { path, store } = await freshStore();
    const blob = sealEntry(keyK(), "loan-a", number, JSON.stringify(entry(1)));
    putLoanRow(path, { loanId: "loan-a", number, blob });
    return { path, b: store.loanBalances };
  }

  it("with an entry at the highest number, add gives storage and changes no row; another loan still takes one", async () => {
    const { path, b } = await atNumber(MAX);
    const before = dumpStore(path);
    expectError(await b.add("loan-a", entry(2)), { kind: "storage" });
    expect(dumpStore(path)).toEqual(before);
    expect(await b.add("loan-b", entry(2))).toStrictEqual(ADDED);
  });

  it("with an entry at the number before it, add still gives ok and uses the highest number", async () => {
    const { path, b } = await atNumber(MAX - 1);
    expect(await b.add("loan-a", entry(2))).toStrictEqual(ADDED);
    expect(loanRows(path).map((row) => row.number)).toEqual([MAX - 1, MAX]);
  });
});

describe("LB4 a locked database", () => {
  it("with busyTimeoutMs 0, an add while another connection holds a write lock gives storage and changes no row; list still reads, and a later add gives ok", async () => {
    const { path, store } = await freshStore({ busyTimeoutMs: 0 });
    const b = store.loanBalances;
    const other = rawDb(path);
    const expected: unknown[] = [];
    for (const n of [1, 2]) {
      const before = dumpStore(path);
      other.exec("BEGIN IMMEDIATE");
      expectError(await b.add("loan-a", entry(n)), { kind: "storage" });
      expect(await b.list("loan-a")).toStrictEqual(ok(expected));
      other.exec("ROLLBACK");
      expect(dumpStore(path)).toEqual(before);
      expect(await b.add("loan-a", entry(n))).toStrictEqual(ADDED);
      expected.push(entry(n));
      expect(await b.list("loan-a")).toStrictEqual(ok(expected));
    }
  });
});
