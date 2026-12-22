// T061 pushed lists: exports, migration 2, get and save, encryption and arguments (src/store/SPEC.md
// § Pushed lists; § Acceptance criteria › Pushed lists (T061) PL1–PL6; § Synthetic examples › Pushed
// lists P1–P9). Database files are prepared and inspected through a raw node:sqlite connection of the
// test, and the test seals and opens blobs itself by § Encryption. Console is spied in every test.
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ALL_TABLES } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  listBlob,
  listRows,
  listsOf,
  makeVersion1Store,
  openList,
  putListRow,
  rowsText,
  sealList,
} from "../../tests/helpers/pushed-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  allFiles,
  distinctiveKey,
  docA,
  expectError,
  fileSha,
  freshStore,
  ID,
  installGuards,
  keySpellings,
  okOf,
  openOk,
  optionsFor,
  storePath,
  tableNames,
  tempDir,
  userVersion,
  withRaw,
} from "../../tests/helpers/scenarios.js";
import type { MoneyResult } from "../core/index.js";
import type { PushedListRepository, RepositoryError } from "./index.js";
import { openStore } from "./index.js";

installGuards();

/** Distinctive synthetic markers for PL4 and PL5. */
const MARK = {
  id: "idmark-PL4-q8z",
  actual: "actualmark-PL4-w3v",
  account: "ACCOUNTMARK-PL5",
} as const;

/** The result is exactly `{ ok: true, value }`. */
const expectList = (r: MoneyResult<readonly string[], RepositoryError>, value: string[]) => {
  expect(r).toStrictEqual({ ok: true, value });
};

/** Rejects with RangeError, and the message holds none of `markers`. */
async function expectRangeError(call: () => Promise<unknown>, markers: readonly string[] = []) {
  let caught: unknown;
  try {
    await call();
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(RangeError);
  for (const m of [...markers, ...Object.values(MARK)])
    expect((caught as Error).message).not.toContain(m);
}

describe("PL1 index.ts exports the type PushedListRepository, and an open store has pushedLists", () => {
  it("the type has get and save with the SPEC signatures", () => {
    expectTypeOf<PushedListRepository["get"]>().toEqualTypeOf<
      (
        accountId: string,
        actualAccountId: string,
      ) => Promise<MoneyResult<readonly string[], RepositoryError>>
    >();
    expectTypeOf<PushedListRepository["save"]>().toEqualTypeOf<
      (
        accountId: string,
        actualAccountId: string,
        ids: readonly string[],
      ) => Promise<MoneyResult<null, RepositoryError>>
    >();
  });

  it("an open store has pushedLists with the functions get and save", async () => {
    const { store } = await freshStore();
    expect(typeof store.pushedLists?.get).toBe("function");
    expect(typeof store.pushedLists?.save).toBe("function");
  });
});

describe("PL2 (amended in T065) migration 2: the table pushed_lists; user_version is now 3", () => {
  it("a new store has user_version 3 and exactly the tables of migrations 1, 2 and 3, with no list", async () => {
    const { path, store } = await freshStore();
    store.close();
    expect(userVersion(path)).toBe(3);
    expect(tableNames(path)).toEqual(ALL_TABLES);
    expect(listRows(path)).toEqual([]);
  });

  it("a version-1 store made by the test opens with ok, is then at version 3 with pushed_lists, and its scenario reads back unchanged", async () => {
    const dir = tempDir();
    const options = optionsFor(dir);
    makeVersion1Store(options.path, options.key, { id: ID, document: docA() });
    expect(userVersion(options.path)).toBe(1);
    const store = await openOk(options);
    expect(userVersion(options.path)).toBe(3);
    expect(tableNames(options.path)).toEqual(ALL_TABLES);
    expect(await store.scenarios.get(ID)).toStrictEqual({
      ok: true,
      value: { id: ID, revision: 1, document: docA() },
    });
    expectList(await listsOf(store).get("acc-001", "act-001"), []);
    okOf(await listsOf(store).save("acc-001", "act-001", ["r1"]));
    expectList(await listsOf(store).get("acc-001", "act-001"), ["r1"]);
  });

  it("a database with user_version 4 gives schema-too-new, found 4, supported 3, and its file bytes are unchanged", async () => {
    const { dir, path, store } = await freshStore();
    store.close();
    withRaw(path, (db) => {
      db.exec("PRAGMA user_version = 4");
    });
    const sha = fileSha(path);
    expectError(await openStore(optionsFor(dir)), {
      kind: "schema-too-new",
      found: 4,
      supported: 3,
    });
    expect(fileSha(path)).toBe(sha);
  });

  it("a version-1 store that already holds a table pushed_lists gives open-failed and stays at user_version 1", async () => {
    const dir = tempDir();
    const options = optionsFor(dir);
    makeVersion1Store(
      options.path,
      options.key,
      { id: ID, document: docA() },
      "CREATE TABLE pushed_lists (x TEXT);",
    );
    expectError(await openStore(options), { kind: "open-failed" });
    expect(userVersion(options.path)).toBe(1);
    expect(tableNames(options.path)).toEqual(["pushed_lists", "scenarios", "store_meta"]);
  });
});

describe("PL6 Synthetic examples › Pushed lists, P1–P9 in order", () => {
  it("get, save, another Actual account, replace, another account, reopen, argument errors, a copied blob", async () => {
    const dir = tempDir();
    const O = optionsFor(dir);
    const P = storePath(dir);
    const store = await openOk(O);
    const p = listsOf(store);
    // P1
    expect(await p.get("acc-001", "act-001")).toStrictEqual({ ok: true, value: [] });
    // P2
    expect(await p.save("acc-001", "act-001", ["r1", "r2"])).toStrictEqual({
      ok: true,
      value: null,
    });
    expectList(await p.get("acc-001", "act-001"), ["r1", "r2"]);
    // P3
    expectList(await p.get("acc-001", "act-009"), []);
    // P4
    okOf(await p.save("acc-001", "act-009", ["r3"]));
    expectList(await p.get("acc-001", "act-009"), ["r3"]);
    expectList(await p.get("acc-001", "act-001"), []);
    // P5
    okOf(await p.save("acc-002", "act-002", []));
    expectList(await p.get("acc-001", "act-009"), ["r3"]);
    // P6
    store.close();
    const again = await openOk(O);
    const q = listsOf(again);
    expectList(await q.get("acc-001", "act-009"), ["r3"]);
    // P7
    const before = rowsText(P);
    await expectRangeError(() => q.save("acc-001", "act-001", ["r2", "r1"]));
    expect(rowsText(P)).toEqual(before);
    // P8
    await expectRangeError(() => q.get("Acc-1", "act-001"));
    // P9
    putListRow(P, "acc-003", listBlob(P, "acc-001"));
    expectError(await q.get("acc-003", "act-009"), { kind: "storage" });
  });
});

describe("PL3 get and save", () => {
  it("get gives [] when no row exists", async () => {
    const { store } = await freshStore();
    expectList(await listsOf(store).get("acc-001", "act-001"), []);
  });

  it("get gives the saved ids for the same pair, and [] for another Actual account id", async () => {
    const { store } = await freshStore();
    const p = listsOf(store);
    okOf(await p.save("acc-001", "act-001", ["a", "b", "c"]));
    expectList(await p.get("acc-001", "act-001"), ["a", "b", "c"]);
    expectList(await p.get("acc-001", "act-002"), []);
  });

  it("save replaces: with other ids, with another Actual account id, and with []", async () => {
    const { path, store } = await freshStore();
    const p = listsOf(store);
    okOf(await p.save("acc-001", "act-001", ["r1"]));
    okOf(await p.save("acc-001", "act-001", ["r2", "r3"]));
    expectList(await p.get("acc-001", "act-001"), ["r2", "r3"]);
    okOf(await p.save("acc-001", "act-009", ["r4"]));
    expectList(await p.get("acc-001", "act-009"), ["r4"]);
    expectList(await p.get("acc-001", "act-001"), []);
    okOf(await p.save("acc-001", "act-009", []));
    expectList(await p.get("acc-001", "act-009"), []);
    expect(listRows(path).map((r) => r.accountId)).toEqual(["acc-001"]);
  });

  it("saving one account leaves another account's list and row unchanged", async () => {
    const { path, store } = await freshStore();
    const p = listsOf(store);
    okOf(await p.save("acc-002", "act-002", ["x1", "x2"]));
    const other = Buffer.from(listBlob(path, "acc-002")).toString("hex");
    okOf(await p.save("acc-001", "act-001", ["r1"]));
    okOf(await p.save("acc-001", "act-009", ["r2"]));
    expectList(await p.get("acc-002", "act-002"), ["x1", "x2"]);
    expect(Buffer.from(listBlob(path, "acc-002")).toString("hex")).toBe(other);
  });

  it("a list is still there after closing and reopening with the same key", async () => {
    const { dir, store } = await freshStore();
    okOf(await listsOf(store).save("acc-001", "act-001", ["r1", "r2"]));
    store.close();
    const again = await openOk(optionsFor(dir));
    expectList(await listsOf(again).get("acc-001", "act-001"), ["r1", "r2"]);
  });

  it("mutating a returned array does not change what is stored, and each get gives a fresh array", async () => {
    const { store } = await freshStore();
    const p = listsOf(store);
    okOf(await p.save("acc-001", "act-001", ["r1", "r2"]));
    const first = okOf(await p.get("acc-001", "act-001")) as string[];
    try {
      first.push("r9");
      first[0] = "r0";
    } catch {
      // a frozen array cannot be changed either
    }
    const second = okOf(await p.get("acc-001", "act-001"));
    expect(second).toEqual(["r1", "r2"]);
    expect(second).not.toBe(first);
  });

  it("mutating the input array after save resolves does not change what is stored", async () => {
    const { store } = await freshStore();
    const p = listsOf(store);
    const ids = ["r1", "r2"];
    okOf(await p.save("acc-001", "act-001", ids));
    ids.push("r3");
    ids[0] = "r0";
    expectList(await p.get("acc-001", "act-001"), ["r1", "r2"]);
  });

  it("ids are compared in code-unit order: upper case before lower case, and ø after z", async () => {
    const { store } = await freshStore();
    const p = listsOf(store);
    okOf(await p.save("acc-001", "act-001", ["B", "a", "z", "ø"]));
    expectList(await p.get("acc-001", "act-001"), ["B", "a", "z", "ø"]);
    await expectRangeError(() => p.save("acc-001", "act-001", ["a", "B"]));
  });
});

describe("PL4 encryption: no plain text on disk, fresh blobs, and blobs that do not fit give storage", () => {
  it("after a save with markers in ids and the Actual account id, no file in the store directory holds a marker or the key bytes", async () => {
    const key = distinctiveKey();
    const { dir, store } = await freshStore({ key });
    const p = listsOf(store);
    const ids = [`${MARK.id}-1`, `${MARK.id}-2`];
    okOf(await p.save("acc-001", MARK.actual, ids));
    expectList(await p.get("acc-001", MARK.actual), ids);
    const check = () => {
      for (const { path, bytes } of allFiles(dir)) {
        for (const m of [MARK.id, MARK.actual])
          expect(bytes.includes(Buffer.from(m, "utf8")), `${m} in ${path}`).toBe(false);
        expect(bytes.includes(Buffer.from(key)), `key bytes in ${path}`).toBe(false);
        for (const s of keySpellings(key))
          expect(bytes.includes(Buffer.from(s, "utf8")), `key text in ${path}`).toBe(false);
      }
    };
    check();
    store.close();
    check();
  });

  it("the stored blob opens with the SPEC's subkey and associated data and holds JSON.stringify({ actualAccountId, ids })", async () => {
    const { path, store, dir } = await freshStore();
    okOf(await listsOf(store).save("acc-001", "act-001", ["r1", "r2"]));
    const key = optionsFor(dir).key;
    const blob = listBlob(path, "acc-001");
    expect(blob[0]).toBe(0x01);
    expect(openList(key, "acc-001", blob)).toBe(
      JSON.stringify({ actualAccountId: "act-001", ids: ["r1", "r2"] }),
    );
    expect(openList(key, "acc-002", blob)).toBeNull();
  });

  it("two saves of the same list store different blobs", async () => {
    const { path, store } = await freshStore();
    const p = listsOf(store);
    okOf(await p.save("acc-001", "act-001", ["r1"]));
    const first = Buffer.from(listBlob(path, "acc-001")).toString("hex");
    okOf(await p.save("acc-001", "act-001", ["r1"]));
    const second = Buffer.from(listBlob(path, "acc-001")).toString("hex");
    expect(second).not.toBe(first);
    expectList(await p.get("acc-001", "act-001"), ["r1"]);
  });

  it("a blob copied by the test to another account id gives storage", async () => {
    const { path, store } = await freshStore();
    const p = listsOf(store);
    okOf(await p.save("acc-001", "act-001", ["r1"]));
    putListRow(path, "acc-002", listBlob(path, "acc-001"));
    expectError(await p.get("acc-002", "act-001"), { kind: "storage" });
    expectList(await p.get("acc-001", "act-001"), ["r1"]);
  });

  it("a blob with one flipped byte gives storage", async () => {
    const { path, store } = await freshStore();
    const p = listsOf(store);
    okOf(await p.save("acc-001", "act-001", ["r1"]));
    const blob = Buffer.from(listBlob(path, "acc-001"));
    blob[20] = (blob[20] ?? 0) ^ 0x01;
    putListRow(path, "acc-001", blob);
    expectError(await p.get("acc-001", "act-001"), { kind: "storage" });
  });

  const badDocuments: readonly [string, string][] = [
    ["an extra key", JSON.stringify({ actualAccountId: "act-001", ids: ["r1"], extra: 1 })],
    ["ids out of order", JSON.stringify({ actualAccountId: "act-001", ids: ["r2", "r1"] })],
    ["a repeated id", JSON.stringify({ actualAccountId: "act-001", ids: ["r1", "r1"] })],
    ["an empty actualAccountId", JSON.stringify({ actualAccountId: "", ids: ["r1"] })],
    ["a missing ids", JSON.stringify({ actualAccountId: "act-001" })],
    ["an id that is a number", JSON.stringify({ actualAccountId: "act-001", ids: [1] })],
    ["a top-level array", JSON.stringify(["act-001", ["r1"]])],
    ["text that is not JSON", "{"],
  ];
  for (const [what, text] of badDocuments) {
    it(`a document sealed by the test with ${what} gives storage`, async () => {
      const { path, store, dir } = await freshStore();
      putListRow(path, "acc-001", sealList(optionsFor(dir).key, "acc-001", text));
      expectError(await listsOf(store).get("acc-001", "act-001"), { kind: "storage" });
    });
  }

  it("a valid document sealed by the test is read back (the control for the cases above)", async () => {
    const { path, store, dir } = await freshStore();
    const text = JSON.stringify({ actualAccountId: "act-001", ids: ["r1", "r2"] });
    putListRow(path, "acc-001", sealList(optionsFor(dir).key, "acc-001", text));
    expectList(await listsOf(store).get("acc-001", "act-001"), ["r1", "r2"]);
    expectList(await listsOf(store).get("acc-001", "act-002"), []);
  });
});

describe("PL5 arguments: RangeError, nothing written, no marker in the message; storage after close", () => {
  const badAccountIds = ["", "Acc-1", "-a", "a b", `acc-${MARK.account}`];
  for (const accountId of badAccountIds) {
    it(`account id ${JSON.stringify(accountId)} is refused by get and save`, async () => {
      const { path, store } = await freshStore();
      const p = listsOf(store);
      okOf(await p.save("acc-001", "act-001", ["r1"]));
      const before = rowsText(path);
      await expectRangeError(() => p.get(accountId, "act-001"), [accountId].filter(Boolean));
      await expectRangeError(
        () => p.save(accountId, "act-001", ["r1"]),
        [accountId].filter(Boolean),
      );
      expect(rowsText(path)).toEqual(before);
    });
  }

  it('an Actual account id "" or a number is refused by get and save', async () => {
    const { path, store } = await freshStore();
    const p = listsOf(store);
    okOf(await p.save("acc-001", "act-001", ["r1"]));
    const before = rowsText(path);
    for (const actual of ["", 42 as unknown as string]) {
      await expectRangeError(() => p.get("acc-001", actual));
      await expectRangeError(() => p.save("acc-001", actual, ["r2"]));
    }
    expect(rowsText(path)).toEqual(before);
    expectList(await p.get("acc-001", "act-001"), ["r1"]);
  });

  const badIds: readonly [string, unknown][] = [
    ["not an array", "r1"],
    ["not an array (an object)", { 0: "r1", length: 1 }],
    ["holding a number", ["r1", 2]],
    ["out of order", ["r2", "r1"]],
    ["with a repeated id", ["r1", "r1"]],
    ["with a marker, out of order", [`${MARK.id}-b`, `${MARK.id}-a`]],
  ];
  for (const [what, ids] of badIds) {
    it(`ids ${what} are refused by save, and nothing is written`, async () => {
      const { path, store } = await freshStore();
      const p = listsOf(store);
      okOf(await p.save("acc-001", "act-001", ["r0"]));
      const before = rowsText(path);
      await expectRangeError(() => p.save("acc-001", "act-001", ids as readonly string[]));
      await expectRangeError(() => p.save("acc-002", "act-002", ids as readonly string[]));
      expect(rowsText(path)).toEqual(before);
    });
  }

  it("the message of a refused Actual account id holds no marker", async () => {
    const { store } = await freshStore();
    const p = listsOf(store);
    await expectRangeError(() => p.save("Acc-1", MARK.actual, [MARK.id]), [MARK.actual]);
    await expectRangeError(() => p.get("Acc-1", MARK.actual), [MARK.actual]);
  });

  it("after close(), get and save give storage", async () => {
    const { store } = await freshStore();
    const p = listsOf(store);
    okOf(await p.save("acc-001", "act-001", ["r1"]));
    store.close();
    expectError(await p.get("acc-001", "act-001"), { kind: "storage" });
    expectError(await p.save("acc-001", "act-001", ["r2"]), { kind: "storage" });
  });
});
