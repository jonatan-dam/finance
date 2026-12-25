// T015 scenarios: argument checks of openStore, createBaselineSource and the repository methods
// (src/store/SPEC.md § Acceptance criteria › Scenarios, Schema and Encryption (T015) › Arguments
// S4–S8; § Scenarios › Rules › Arguments 1–4 and the order inside a call). Every thrown message is
// checked for the synthetic markers (S8) by expectRejects; console is spied in every test (S38).
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docA,
  expectRejects,
  freshStore,
  ID,
  installGuards,
  keyK,
  MARKERS,
  okOf,
  optionsFor,
  rawRows,
  snapshot,
  storePath,
  tempDir,
} from "../../tests/helpers/scenarios.js";
import { createBaselineSource, openStore } from "./index.js";

installGuards();

const BAD_IDS: readonly [string, string][] = [
  ["empty", ""],
  ["upper-case letter", "Scn-1"],
  ["leading hyphen", "-a"],
  ["slash", "a/b"],
  ["space", "a b"],
  ["65 characters", "a".repeat(65)],
  ["marker (upper case)", MARKERS.id],
];

const BAD_REVISIONS: readonly [string, number][] = [
  ["0", 0],
  ["-1", -1],
  ["1.5", 1.5],
  ["NaN", Number.NaN],
  ["2^53", 2 ** 53],
];

/** A relative path below the working directory; removed again if an implementation created it. */
function relativeMarkerPath(name: string): string {
  return join(`${MARKERS.path}-relative`, name);
}

function cleanupRelative(): void {
  rmSync(`${MARKERS.path}-relative`, { recursive: true, force: true });
}

describe("S4 openStore rejects with RangeError and creates no file or directory", () => {
  const cases: [string, (dir: string) => Parameters<typeof openStore>[0]][] = [
    ["a relative path", (d) => optionsFor(d, { path: relativeMarkerPath("app.db") })],
    [
      "a path with a .. segment",
      // A template string, not path.join, which would remove the segment.
      (d) => optionsFor(d, { path: `${d}/store/../store/app.db` }),
    ],
    ["a key of 31 bytes", (d) => optionsFor(d, { key: new Uint8Array(31).fill(7) })],
    ["a key of 33 bytes", (d) => optionsFor(d, { key: new Uint8Array(33).fill(7) })],
    [
      "a key that is a plain array, not a Uint8Array",
      (d) => optionsFor(d, { key: new Array<number>(32).fill(7) as unknown as Uint8Array }),
    ],
    [
      "a key that is an ArrayBuffer, not a Uint8Array",
      (d) => optionsFor(d, { key: new ArrayBuffer(32) as unknown as Uint8Array }),
    ],
    ["busyTimeoutMs -1", (d) => optionsFor(d, { busyTimeoutMs: -1 })],
    ["busyTimeoutMs 1.5", (d) => optionsFor(d, { busyTimeoutMs: 1.5 })],
    ["busyTimeoutMs 2^53", (d) => optionsFor(d, { busyTimeoutMs: 2 ** 53 })],
    [
      "busyTimeoutMs 2147483648, one more than SQLite takes",
      (d) => optionsFor(d, { busyTimeoutMs: 2_147_483_648 }),
    ],
    [
      "busyTimeoutMs 2^53 - 1, the largest safe integer",
      (d) => optionsFor(d, { busyTimeoutMs: Number.MAX_SAFE_INTEGER }),
    ],
    ["maxScenarioBytes 0", (d) => optionsFor(d, { maxScenarioBytes: 0 })],
    ["maxScenarioBytes -1", (d) => optionsFor(d, { maxScenarioBytes: -1 })],
    ["maxScenarioBytes 1.5", (d) => optionsFor(d, { maxScenarioBytes: 1.5 })],
  ];

  for (const [name, make] of cases) {
    it(`${name}: rejects with RangeError; the directory stays empty`, async () => {
      const dir = tempDir();
      const options = make(dir);
      try {
        const error = await expectRejects(openStore(options), RangeError);
        if (options.key instanceof Uint8Array)
          expect(error.message).not.toContain(Buffer.from(options.key).toString("hex"));
        expect(snapshot(dir).entries).toEqual([]);
        expect(existsSync(`${MARKERS.path}-relative`)).toBe(false);
      } finally {
        cleanupRelative();
      }
    });
  }

  it("valid boundary values are accepted: busyTimeoutMs 0, maxScenarioBytes 1", async () => {
    const dir = tempDir();
    const r = await openStore(optionsFor(dir, { busyTimeoutMs: 0, maxScenarioBytes: 1 }));
    expect(r.ok).toBe(true);
    if (r.ok) r.value.close();
  });

  it("the largest busyTimeoutMs that SQLite takes, 2147483647, is accepted", async () => {
    const r = await openStore(optionsFor(tempDir(), { busyTimeoutMs: 2_147_483_647 }));
    expect(r.ok).toBe(true);
    if (r.ok) r.value.close();
  });
});

describe("S5 createBaselineSource throws RangeError synchronously and touches no disk", () => {
  const cases: [string, (dir: string) => Parameters<typeof createBaselineSource>[0]][] = [
    ["a relative path", () => ({ path: relativeMarkerPath("baseline.json"), maxBytes: 1_024 })],
    ["the SPEC example relative path", () => ({ path: "baseline.json", maxBytes: 1_024 })],
    ["a .. segment", (d) => ({ path: `${d}/sub/../baseline.json`, maxBytes: 1_024 })],
    ["maxBytes 0", (d) => ({ path: `${d}/baseline.json`, maxBytes: 0 })],
    ["maxBytes -1", (d) => ({ path: `${d}/baseline.json`, maxBytes: -1 })],
    ["maxBytes 1.5", (d) => ({ path: `${d}/baseline.json`, maxBytes: 1.5 })],
    ["maxBytes 2^53", (d) => ({ path: `${d}/baseline.json`, maxBytes: 2 ** 53 })],
  ];

  for (const [name, make] of cases) {
    it(`${name}: throws RangeError at once; nothing is created`, () => {
      const dir = tempDir();
      const before = snapshot(dir);
      let caught: unknown;
      try {
        createBaselineSource(make(dir));
      } catch (e) {
        caught = e;
      } finally {
        cleanupRelative();
      }
      expect(caught).toBeInstanceOf(RangeError);
      const message = (caught as Error).message;
      for (const marker of Object.values(MARKERS)) expect(message).not.toContain(marker);
      expect(snapshot(dir)).toEqual(before);
    });
  }
});

describe("S6 repository methods reject invalid ids and revisions with RangeError", () => {
  for (const [name, id] of BAD_IDS) {
    it(`id ${name}: get, create, update and remove reject; the rows are unchanged`, async () => {
      const { path, store } = await freshStore();
      okOf(await store.scenarios.create(ID, docA()));
      const before = rawRows(path);
      await expectRejects(store.scenarios.get(id), RangeError);
      await expectRejects(store.scenarios.create(id, docA()), RangeError);
      await expectRejects(store.scenarios.update(id, 1, docA()), RangeError);
      await expectRejects(store.scenarios.remove(id, 1), RangeError);
      expect(rawRows(path)).toEqual(before);
    });
  }

  for (const [name, revision] of BAD_REVISIONS) {
    it(`revision ${name}: update and remove reject; the rows are unchanged`, async () => {
      const { path, store } = await freshStore();
      okOf(await store.scenarios.create(ID, docA()));
      const before = rawRows(path);
      await expectRejects(store.scenarios.update(ID, revision, docA()), RangeError);
      await expectRejects(store.scenarios.remove(ID, revision), RangeError);
      expect(rawRows(path)).toEqual(before);
    });
  }

  it("boundary ids are accepted: one character, 64 characters, digits and hyphens", async () => {
    const { store } = await freshStore();
    for (const id of ["a", "0", "a".repeat(64), "0-a-", "scn-0123456789abcdef"])
      expect(okOf(await store.scenarios.create(id, docA())).id).toBe(id);
  });
});

describe("S7 create and update reject non-JSON documents with TypeError; nothing is written", () => {
  const cyclic = (): unknown => {
    const doc: Record<string, unknown> = { _synthetic: true };
    doc.self = doc;
    return doc;
  };
  const cases: [string, () => unknown][] = [
    ["undefined", () => undefined],
    ["a function", () => () => 1],
    ["a cyclic object", cyclic],
    ["1n", () => 1n],
    ["a symbol", () => Symbol("synthetic")],
  ];

  for (const [name, make] of cases) {
    it(`${name}: create (new id) and update (existing row) reject; the rows are unchanged`, async () => {
      const { path, store } = await freshStore();
      okOf(await store.scenarios.create(ID, docA()));
      const before = rawRows(path);
      await expectRejects(store.scenarios.create("scn-new", make()), TypeError);
      await expectRejects(store.scenarios.update(ID, 1, make()), TypeError);
      expect(rawRows(path)).toEqual(before);
      expect(okOf(await store.scenarios.get(ID))).toEqual({
        id: ID,
        revision: 1,
        document: docA(),
      });
    });
  }

  it("{ a: undefined, b: 1 } is stored and read back as { b: 1 }", async () => {
    const { store } = await freshStore();
    const created = okOf(await store.scenarios.create(ID, { a: undefined, b: 1 }));
    expect(created.document).toStrictEqual({ b: 1 });
    expect(okOf(await store.scenarios.get(ID)).document).toStrictEqual({ b: 1 });
    const updated = okOf(await store.scenarios.update(ID, 1, { a: undefined, b: 2 }));
    expect(updated.document).toStrictEqual({ b: 2 });
  });

  it("order: an invalid id is reported before an invalid document (RangeError, not TypeError)", async () => {
    const { store } = await freshStore();
    await expectRejects(store.scenarios.create("Bad", undefined), RangeError);
    await expectRejects(store.scenarios.update("Bad", 1, undefined), RangeError);
    await expectRejects(store.scenarios.update(ID, 0, undefined), RangeError);
  });

  it("order: an invalid document is reported before the size check (TypeError, not storage)", async () => {
    const { store } = await freshStore({ maxScenarioBytes: 1 });
    await expectRejects(store.scenarios.create(ID, 1n), TypeError);
  });
});

describe("S8 no thrown message contains the bad value", () => {
  it("an id with a marker: the RangeError message does not contain it", async () => {
    const { store } = await freshStore();
    const error = await expectRejects(store.scenarios.get(`${MARKERS.id}-x`), RangeError);
    expect(error.message).not.toContain(MARKERS.id);
  });

  it("a relative path with a marker: the RangeError message does not contain it", async () => {
    try {
      const error = await expectRejects(
        openStore({ ...optionsFor(tempDir()), path: relativeMarkerPath("app.db") }),
        RangeError,
      );
      expect(error.message).not.toContain(MARKERS.path);
    } finally {
      cleanupRelative();
    }
  });

  it("an absolute path with a .. segment and a marker: the message does not contain it", async () => {
    const dir = tempDir();
    const error = await expectRejects(
      openStore(optionsFor(dir, { path: `${dir}/../${MARKERS.path}-x/app.db` })),
      RangeError,
    );
    expect(error.message).not.toContain(MARKERS.path);
  });

  it("a cyclic document whose cycle passes through a marker key: the message does not contain it", async () => {
    const { store } = await freshStore();
    const inner: Record<string, unknown> = { note: MARKERS.document };
    const doc: Record<string, unknown> = { _synthetic: true, [MARKERS.document]: inner };
    inner.back = doc;
    const error = await expectRejects(store.scenarios.create(ID, doc), TypeError);
    expect(error.message).not.toContain(MARKERS.document);
  });

  it("a document holding a bigint next to a marker: the message does not contain it", async () => {
    const { store } = await freshStore();
    const doc = { _synthetic: true, note: MARKERS.document, [MARKERS.document]: 1n };
    const error = await expectRejects(store.scenarios.update(ID, 1, doc), TypeError);
    expect(error.message).not.toContain(MARKERS.document);
  });

  it("a key of the wrong length: the message does not contain its bytes", async () => {
    const dir = tempDir();
    const key = keyK().subarray(0, 31);
    const error = await expectRejects(openStore(optionsFor(dir, { key })), RangeError);
    expect(error.message).not.toContain(Buffer.from(key).toString("hex"));
    expect(existsSync(storePath(dir))).toBe(false);
  });
});
