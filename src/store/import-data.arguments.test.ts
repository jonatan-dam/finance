// T065 import data: arguments, closed stores and errors (src/store/SPEC.md § Import data › Arguments, Errors and
// logs; § Acceptance criteria › Import data IM6). `expectRejects` checks that a message holds none of the
// synthetic markers; "nothing is written" is checked over every table. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore, oneOfEach } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectError,
  expectRejects,
  freshStore,
  installGuards,
  MARKERS,
  okOf,
} from "../../tests/helpers/scenarios.js";
import type { ImportChanges, ImportRepository } from "./index.js";

installGuards();

const A = "acc-001";
const NOTE = MARKERS.document;

/** An open store whose account holds one of each at revision 1, and a check that no row has changed. */
async function filledStore() {
  const { path, store } = await freshStore();
  okOf(await store.imports.commit(A, 0, oneOfEach()));
  const before = dumpStore(path);
  return {
    store,
    m: store.imports,
    expectUnchanged: () => {
      expect(dumpStore(path)).toEqual(before);
    },
  };
}

/** `changes` with fields that the type does not allow. */
const untyped = (changes: unknown): ImportChanges => changes as ImportChanges;

describe("IM6 RangeError: an account id that does not match ^[a-z0-9][a-z0-9-]*$", () => {
  for (const id of ["", "Acc-1", "-a", "a b", "acc_1", "acc-001\n", "åcc", `acc-${MARKERS.id}`]) {
    it(`${JSON.stringify(id)} is refused by every call`, async () => {
      const { m, expectUnchanged } = await filledStore();
      await expectRejects(m.state(id), RangeError);
      await expectRejects(m.records(id), RangeError);
      await expectRejects(m.raw(id, 1), RangeError);
      await expectRejects(m.events(id, 0), RangeError);
      await expectRejects(m.balances(id), RangeError);
      await expectRejects(m.commit(id, 0, { state: { note: NOTE } }), RangeError);
      expectUnchanged();
    });
  }

  it("account ids at the edge of the rule are accepted: one character, a digit first, a hyphen last, 100 characters", async () => {
    const { m } = await filledStore();
    for (const id of ["a", "0-a-", "a".repeat(100)]) {
      expect(okOf(await m.commit(id, 0, { state: { id } }))).toBe(1);
      expect(okOf(await m.state(id))).toStrictEqual({ revision: 1, state: { id } });
    }
  });
});

describe("IM6 RangeError: a revision, after or raw number that is not a safe integer in range", () => {
  const bad: readonly [string, number][] = [
    ["-1", -1],
    ["1.5", 1.5],
    ["NaN", NaN],
    ["Infinity", Infinity],
    ["2^53", 2 ** 53],
    ['the text "1"', "1" as unknown as number],
  ];
  for (const [what, n] of bad) {
    it(`${what}: revision, after, and the raw number of raw, putRaw and deleteRaws`, async () => {
      const { m, expectUnchanged } = await filledStore();
      const state = { note: NOTE };
      await expectRejects(m.commit(A, n, { state }), RangeError);
      await expectRejects(m.events(A, n), RangeError);
      await expectRejects(m.raw(A, n), RangeError);
      await expectRejects(
        m.commit(A, 1, { state, putRaw: { number: n, document: {} } }),
        RangeError,
      );
      await expectRejects(m.commit(A, 1, { state, deleteRaws: [1, n] }), RangeError);
      expectUnchanged();
    });
  }

  it("0 is refused as a raw number, but accepted as revision and after", async () => {
    const { m, expectUnchanged } = await filledStore();
    await expectRejects(m.raw(A, 0), RangeError);
    await expectRejects(
      m.commit(A, 1, { state: {}, putRaw: { number: 0, document: {} } }),
      RangeError,
    );
    await expectRejects(m.commit(A, 1, { state: {}, deleteRaws: [0] }), RangeError);
    expectUnchanged();
    expect(okOf(await m.events(A, 0))).toHaveLength(1);
    expect(okOf(await m.commit("acc-002", 0, { state: {} }))).toBe(1);
  });

  it("the largest safe integer is accepted as a raw number", async () => {
    const { m } = await filledStore();
    const number = Number.MAX_SAFE_INTEGER;
    okOf(await m.commit(A, 1, { state: {}, putRaw: { number, document: { n: 1 } } }));
    expect(okOf(await m.raw(A, number))).toStrictEqual({ n: 1 });
  });
});

describe("IM6 RangeError: record ids", () => {
  const badIds: readonly [string, string][] = [
    ["an empty id", ""],
    ["an id that is a number", 42 as unknown as string],
    ["a high surrogate alone", `${MARKERS.id}\ud800`],
    ["a low surrogate alone", `\udc00${MARKERS.id}`],
    ["two surrogates in the wrong order", "\udc00\ud800"],
  ];
  for (const [what, id] of badIds) {
    it(`${what} is refused in insertRecords and updateRecords, also after a valid one`, async () => {
      const { m, expectUnchanged } = await filledStore();
      const insertRecords = [
        { id: "r2", document: {} },
        { id, document: { note: NOTE } },
      ];
      const updateRecords = [
        { id: "r1", document: {} },
        { id, document: { note: NOTE } },
      ];
      await expectRejects(m.commit(A, 1, { state: {}, insertRecords }), RangeError);
      await expectRejects(m.commit(A, 1, { state: {}, updateRecords }), RangeError);
      expectUnchanged();
    });
  }

  it("an id that occurs twice is refused: in inserts, in updates, and in one of each", async () => {
    const { m, expectUnchanged } = await filledStore();
    const twice = [
      { id: MARKERS.id, document: { n: 1 } },
      { id: MARKERS.id, document: { n: 2 } },
    ];
    await expectRejects(m.commit(A, 1, { state: {}, insertRecords: twice }), RangeError);
    await expectRejects(m.commit(A, 1, { state: {}, updateRecords: twice }), RangeError);
    await expectRejects(
      m.commit(A, 1, {
        state: {},
        insertRecords: twice.slice(0, 1),
        updateRecords: twice.slice(1),
      }),
      RangeError,
    );
    expectUnchanged();
  });

  it("a surrogate pair is accepted, and ids that differ only in case or in Unicode form are different", async () => {
    const { m } = await filledStore();
    const ids = ["R1", "\u{1F600}", "\u00e9", "e\u0301"];
    const insertRecords = ids.map((id) => ({ id, document: { id } }));
    okOf(await m.commit(A, 1, { state: {}, insertRecords }));
    const got = okOf(await m.records(A)).records.map((r) => r.id);
    expect(got).toEqual([...ids, "r1"].sort());
  });
});

describe("IM6 RangeError: the day of a balance", () => {
  const badDays = [
    "",
    "2026-02-30",
    "2026-02-29",
    "2100-02-29",
    "2026-04-31",
    "2026-13-01",
    "2026-00-10",
    "2026-01-00",
    "2026-1-2",
    "20260310",
    "10.03.2026",
    "2026-03-10T00:00:00Z",
    " 2026-03-10",
    "2026-03-10\n",
    "+002026-03-10",
    MARKERS.id,
  ];
  for (const day of badDays) {
    it(`${JSON.stringify(day)} is refused`, async () => {
      const { m, expectUnchanged } = await filledStore();
      const putBalance = { day, document: { note: NOTE } };
      const error = await expectRejects(m.commit(A, 1, { state: {}, putBalance }), RangeError);
      if (day !== "") expect(error.message).not.toContain(day);
      expectUnchanged();
    });
  }

  it("the leap days 2024-02-29 and 2000-02-29 are accepted", async () => {
    const { m } = await filledStore();
    okOf(await m.commit(A, 1, { state: {}, putBalance: { day: "2024-02-29", document: 1 } }));
    okOf(await m.commit(A, 2, { state: {}, putBalance: { day: "2000-02-29", document: 2 } }));
    expect(okOf(await m.balances(A)).map((b) => b.day)).toEqual([
      "2000-02-29",
      "2024-02-29",
      "2026-03-10",
    ]);
  });
});

describe("IM6 RangeError: changes that are not an object, or a list that is not an array", () => {
  for (const [what, changes] of [
    ["undefined", undefined],
    ["null", null],
    ["a text", NOTE],
    ["a number", 42],
  ] as const) {
    it(`changes that are ${what}`, async () => {
      const { m, expectUnchanged } = await filledStore();
      await expectRejects(m.commit(A, 1, untyped(changes)), RangeError);
      expectUnchanged();
    });
  }

  for (const field of ["deleteRaws", "insertRecords", "updateRecords", "appendEvents"] as const) {
    it(`${field} that is null, a text, or an object with a length`, async () => {
      const { m, expectUnchanged } = await filledStore();
      for (const value of [null, NOTE, { length: 0 }])
        await expectRejects(m.commit(A, 1, untyped({ state: {}, [field]: value })), RangeError);
      expectUnchanged();
    });
  }
});

describe("IM6 RangeError: a putRaw, a putBalance or an element of a record list that is not an object", () => {
  const notObjects: readonly [string, unknown][] = [
    ["null", null],
    ["a text", NOTE],
    ["a number", 42],
    ["true", true],
    // An object to JavaScript, but one without a `number`, `day` or `id`.
    ["an array", [NOTE]],
  ];

  // `undefined` is not here: it means that the field is absent.
  for (const field of ["putRaw", "putBalance"] as const) {
    for (const [what, value] of notObjects) {
      it(`${field} that is ${what}`, async () => {
        const { m, expectUnchanged } = await filledStore();
        const changes = untyped({ state: { note: NOTE }, [field]: value });
        await expectRejects(m.commit(A, 1, changes), RangeError);
        expectUnchanged();
      });
    }
  }

  for (const [field, id] of [
    ["insertRecords", "r2"],
    ["updateRecords", "r1"],
  ] as const) {
    for (const [what, value] of [...notObjects, ["undefined", undefined] as const]) {
      it(`an element of ${field} that is ${what}: alone, and after a valid one`, async () => {
        const { m, expectUnchanged } = await filledStore();
        const valid = { id, document: { note: NOTE } };
        for (const list of [[value], [valid, value]]) {
          const changes = untyped({ state: { note: NOTE }, [field]: list });
          await expectRejects(m.commit(A, 1, changes), RangeError);
          expectUnchanged();
        }
        // The valid element alone is accepted, so the refusal is about the other one.
        expect(okOf(await m.commit(A, 1, { state: {}, [field]: [valid] }))).toBe(2);
      });
    }
  }
});

/** Every place in `changes` that holds a document. */
const PLACES: readonly [string, (document: unknown) => ImportChanges][] = [
  ["state", (document) => ({ state: document })],
  ["putRaw", (document) => ({ state: {}, putRaw: { number: 2, document } })],
  [
    "insertRecords",
    (document) => ({
      state: {},
      insertRecords: [
        { id: "r2", document: {} },
        { id: "r3", document },
      ],
    }),
  ],
  ["updateRecords", (document) => ({ state: {}, updateRecords: [{ id: "r1", document }] })],
  ["appendEvents", (document) => ({ state: {}, appendEvents: [{}, document] })],
  ["putBalance", (document) => ({ state: {}, putBalance: { day: "2026-03-10", document } })],
];

/** Documents that `JSON.stringify` cannot write; those with a message of their own carry a marker. */
const UNWRITABLE: readonly [string, () => unknown][] = [
  ["undefined", () => undefined],
  ["a function", () => () => NOTE],
  ["a symbol", () => Symbol(NOTE)],
  ["a bigint", () => ({ [NOTE]: 1n })],
  [
    "a cycle through a marker key",
    () => {
      const doc: Record<string, unknown> = {};
      doc[NOTE] = { back: doc };
      return doc;
    },
  ],
  [
    "a toJSON that throws",
    () => ({
      toJSON: () => {
        throw new Error(NOTE);
      },
    }),
  ],
];

describe("IM6 TypeError: a document that JSON.stringify cannot write", () => {
  for (const [place, make] of PLACES) {
    it(`in ${place}: undefined, a function, a symbol, a bigint, a cycle and a toJSON that throws`, async () => {
      const { m, expectUnchanged } = await filledStore();
      for (const [, document] of UNWRITABLE)
        await expectRejects(m.commit(A, 1, make(document())), TypeError);
      expectUnchanged();
    });
  }
});

describe("IM6 order of the checks", () => {
  const good = { state: { note: NOTE } };
  const wrong: readonly [string, (m: ImportRepository, state: unknown) => Promise<unknown>][] = [
    ["an account id", (m, state) => m.commit("Acc-1", 1, { state })],
    ["a revision", (m, state) => m.commit(A, -1, { state })],
    ["a number to delete", (m, state) => m.commit(A, 1, { state, deleteRaws: [0] })],
    ["a raw number", (m, state) => m.commit(A, 1, { state, putRaw: { number: 0, document: {} } })],
    [
      "a record id",
      (m, state) => m.commit(A, 1, { state, insertRecords: [{ id: "", document: {} }] }),
    ],
    [
      "a repeated record id",
      (m, state) =>
        m.commit(A, 1, {
          state,
          insertRecords: [{ id: "r1", document: {} }],
          updateRecords: [{ id: "r1", document: {} }],
        }),
    ],
    [
      "a day",
      (m, state) => m.commit(A, 1, { state, putBalance: { day: "2026-02-30", document: {} } }),
    ],
    [
      "a list that is not an array",
      (m, state) => m.commit(A, 1, untyped({ state, appendEvents: "x" })),
    ],
    ["a putRaw that is null", (m, state) => m.commit(A, 1, untyped({ state, putRaw: null }))],
    [
      "a putBalance that is null",
      (m, state) => m.commit(A, 1, untyped({ state, putBalance: null })),
    ],
    [
      "an element of insertRecords that is null",
      (m, state) => m.commit(A, 1, untyped({ state, insertRecords: [null] })),
    ],
    [
      "an element of updateRecords that is null",
      (m, state) => m.commit(A, 1, untyped({ state, updateRecords: [null] })),
    ],
  ];

  for (const [what, call] of wrong) {
    it(`${what} is wrong and the state cannot be written: RangeError, and no document is serialised`, async () => {
      const { m, expectUnchanged } = await filledStore();
      await expectRejects(call(m, undefined), RangeError);
      let serialised = 0;
      const counting = {
        toJSON: () => {
          serialised += 1;
          return {};
        },
      };
      await expectRejects(call(m, counting), RangeError);
      expect(serialised).toBe(0);
      expectUnchanged();
    });
  }

  it("a document that cannot be written is reported before a revision conflict and before already-exists", async () => {
    const { m, expectUnchanged } = await filledStore();
    await expectRejects(m.commit(A, 0, { ...good, appendEvents: [1n] }), TypeError);
    await expectRejects(
      m.commit(A, 1, { ...good, insertRecords: [{ id: "r1", document: undefined }] }),
      TypeError,
    );
    expectUnchanged();
  });
});

describe("IM6 after close()", () => {
  it("every call with valid arguments gives storage", async () => {
    const { store, m, expectUnchanged } = await filledStore();
    store.close();
    expectError(await m.state(A), { kind: "storage" });
    expectError(await m.records(A), { kind: "storage" });
    expectError(await m.raw(A, 1), { kind: "storage" });
    expectError(await m.events(A, 0), { kind: "storage" });
    expectError(await m.balances(A), { kind: "storage" });
    expectError(await m.commit(A, 1, { state: {} }), { kind: "storage" });
    expectUnchanged();
  });

  it("wrong arguments still reject", async () => {
    const { store, m } = await filledStore();
    store.close();
    await expectRejects(m.state("Acc-1"), RangeError);
    await expectRejects(m.commit(A, 1, { state: undefined }), TypeError);
  });
});

describe("IM6 returned errors hold only their kind", () => {
  it("revision-conflict, already-exists and not-found carry no id, number, day or document", async () => {
    const { m } = await filledStore();
    const document = { note: NOTE };
    okOf(await m.commit(A, 1, { state: {}, insertRecords: [{ id: MARKERS.id, document }] }));
    expectError(await m.commit(A, 1, { state: document }), { kind: "revision-conflict" });
    expectError(
      await m.commit(A, 2, { state: document, insertRecords: [{ id: MARKERS.id, document }] }),
      { kind: "already-exists" },
    );
    expectError(
      await m.commit(A, 2, {
        state: document,
        updateRecords: [{ id: `${MARKERS.id}-x`, document }],
      }),
      { kind: "not-found" },
    );
    expectError(await m.raw(A, 77), { kind: "not-found" });
  });
});
