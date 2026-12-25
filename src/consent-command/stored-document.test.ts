// T073 consent command: the check of the stored document on read (src/consent-command/SPEC.md § Stored document,
// "Check on read" and "Details of the check"; acceptance criteria CC13 and CC23). Each document is saved through
// the real store and read by readBankConsent. A broken document is a whole valid one with one change. Synthetic
// documents have no "_synthetic" key, because a stored document may have no other key. Console is spied in every
// test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyDoc, fullDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deleteAt, type Json, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
import { readBankConsent } from "./index.js";

installGuards();

const BANK = "bank-b";

/** A reader that saves each document in one store as the next revision, and reads it back. */
async function reader() {
  const { store } = await freshStore();
  let revision = 0;
  return async (document: unknown, accountIds: readonly string[]) => {
    revision = okOf(await store.consents.save(BANK, revision, document));
    return readBankConsent(store.consents, BANK, accountIds);
  };
}

const full = (): Json => fullDoc();
/** The full document with the value at `path` replaced. */
const set = (path: string, value: Json): Json => setAt(full(), path, value);
/** The full document without the key at `path`. */
const without = (path: string): Json => deleteAt(full(), path);

type Case = readonly [string, Json];

/** Every document gives `stored-invalid`, also when no account is asked for. */
async function expectInvalid(cases: readonly Case[]): Promise<void> {
  expect(cases.length).toBeGreaterThan(0);
  const read = await reader();
  // The document without a change is valid, so each case fails because of its change.
  expect((await read(full(), ["acc-003"])).ok).toBe(true);
  for (const [what, document] of cases)
    for (const accountIds of [["acc-003"], []])
      expect(await read(document, accountIds), what).toStrictEqual({
        ok: false,
        error: { kind: "stored-invalid" },
      });
}

/** `wrong` at each path. */
const each = (paths: readonly string[], wrong: readonly Json[]): Case[] =>
  paths.flatMap((path) =>
    wrong.map((value): Case => [`${path} is ${JSON.stringify(value)}`, set(path, value)]),
  );

describe("CC13 exactly these keys", () => {
  /** Each object of the form, "" for the document, with its keys. */
  const objects: readonly [string, readonly string[]][] = [
    ["", ["current", "toEnd", "mayBeOpen"]],
    ["current", ["id", "sessionId", "validUntil", "links"]],
    ["current.links[1]", ["accountId", "uid", "matchKey"]],
    ["toEnd[0]", ["sessionId", "validUntil"]],
  ];
  const at = (path: string, key: string) => (path === "" ? key : `${path}.${key}`);

  for (const [path, keys] of objects) {
    const name = path === "" ? "the document" : path;
    it(`${name}: each missing key`, async () => {
      await expectInvalid(
        keys.map((key): Case => [`without ${at(path, key)}`, without(at(path, key))]),
      );
    });

    it(`${name}: one more key, also with the value null`, async () => {
      await expectInvalid(
        ["_synthetic", "extra", "Id"].flatMap((key) =>
          [true, null].map(
            (value): Case => [`${at(path, key)}: ${String(value)}`, set(at(path, key), value)],
          ),
        ),
      );
    });
  }

  it("a key named __proto__ is one more key", async () => {
    const text = JSON.stringify(full());
    await expectInvalid([
      ["in the document", JSON.parse(text.replace("{", '{"__proto__":null,')) as Json],
      ["in current", JSON.parse(text.replace('"current":{', '"current":{"__proto__":{},')) as Json],
    ]);
  });
});

describe("CC13 exactly these types", () => {
  it("the document is an object, and null is not valid once it was saved", async () => {
    await expectInvalid(
      [null, [], [full()], {}, "text", "", 0, 1, true, false].map(
        (document): Case => [JSON.stringify(document), document],
      ),
    );
  });

  it("current is an object or null", async () => {
    await expectInvalid(each(["current"], [[], {}, "S-1", "", 0, false, true]));
  });

  it("links, toEnd and mayBeOpen are lists", async () => {
    await expectInvalid(
      each(
        ["current.links", "toEnd", "mayBeOpen"],
        [null, {}, { length: 0 }, "", "text", 0, false],
      ),
    );
  });

  it("each entry of links and toEnd is an object", async () => {
    await expectInvalid(
      each(
        ["current.links[1]", "toEnd[0]"],
        [null, [], {}, "S-0", 0, true, [["sessionId", "S-0"]]],
      ),
    );
  });

  it("each id, session id, uid and instant is a text", async () => {
    await expectInvalid(
      each(
        [
          "current.id",
          "current.sessionId",
          "current.validUntil",
          "current.links[1].accountId",
          "current.links[1].uid",
          "toEnd[0].sessionId",
          "toEnd[0].validUntil",
          "mayBeOpen[0]",
        ],
        [null, 1, 1_780_000_000_000, true, {}, ["S-9"], ["2026-04-01T00:00:00.000Z"]],
      ),
    );
  });

  it("a match key is a text or null", async () => {
    await expectInvalid(
      each(["current.links[0].matchKey", "current.links[1].matchKey"], [0, 1, false, {}, ["m1"]]),
    );
  });
});

describe("CC13 ids, session ids, uids and links", () => {
  it("an id, session id or uid that is empty", async () => {
    await expectInvalid(
      each(
        [
          "current.id",
          "current.sessionId",
          "current.links[1].accountId",
          "current.links[1].uid",
          "toEnd[0].sessionId",
        ],
        [""],
      ),
    );
  });

  it("current.id is not exactly 32 lower-case hex digits", async () => {
    const id = "0123456789abcdef0123456789abcdef";
    await expectInvalid(
      each(
        ["current.id"],
        [
          id.slice(1),
          `${id}0`,
          id.toUpperCase(),
          `g${id.slice(1)}`,
          ` ${id.slice(1)}`,
          `${id}\n`,
          `\n${id}`,
          "01234567-89ab-cdef-0123-456789abcdef",
        ],
      ),
    );
  });

  it("links is empty", async () => {
    await expectInvalid([["no links", set("current.links", [])]]);
  });

  it("an account id or a uid occurs twice in links", async () => {
    const third = (accountId: string, uid: string) =>
      set("current.links[2]", { accountId, uid, matchKey: null });
    await expectInvalid([
      ["the second account id is the first", set("current.links[1].accountId", "acc-003")],
      ["the second uid is the first", set("current.links[1].uid", "u1")],
      ["the third account id is the first", third("acc-003", "u3")],
      ["the third uid is the first", third("acc-005", "u1")],
      ["the third link is the second", third("acc-004", "u2")],
    ]);
  });

  it("a session id occurs twice in the document", async () => {
    const validUntil = "2026-04-05T00:00:00.000Z";
    await expectInvalid([
      ["in current and first in toEnd", set("toEnd[0].sessionId", "S-1")],
      ["in current and last in toEnd", set("toEnd[1]", { sessionId: "S-1", validUntil })],
      ["twice in toEnd", set("toEnd[1]", { sessionId: "S-0", validUntil })],
      [
        "twice in toEnd, with current null",
        setAt(set("toEnd[1]", { sessionId: "S-0", validUntil }), "current", null),
      ],
    ]);
  });
});

describe("CC23 every instant equals the toISOString() of the date it names", () => {
  const wrong = [
    "",
    "text",
    "2026-04-01",
    "2026-04-01T00:00Z",
    "2026-04-01T00:00:00Z",
    "2026-04-01T00:00:00.0Z",
    "2026-04-01T00:00:00.000000Z",
    "2026-04-01T00:00:00.000",
    "2026-04-01T00:00:00.000+00:00",
    "2026-04-01T02:00:00.000+02:00",
    "2026-04-01 00:00:00.000Z",
    "2026-04-01t00:00:00.000z",
    " 2026-04-01T00:00:00.000Z",
    "2026-04-01T00:00:00.000Z\n",
    "+002026-04-01T00:00:00.000Z",
    "2026-04-31T00:00:00.000Z",
    "2026-02-29T00:00:00.000Z",
    "2026-13-01T00:00:00.000Z",
    "2026-04-01T24:00:00.000Z",
    "2026-04-01T00:60:00.000Z",
    "+275760-09-13T00:00:00.001Z",
    "Wed, 01 Apr 2026 00:00:00 GMT",
    "1775001600000",
  ];
  for (const path of ["current.validUntil", "toEnd[0].validUntil", "mayBeOpen[0]", "mayBeOpen[1]"])
    it(`${path}: every other text is not valid`, async () => {
      await expectInvalid(each([path], wrong));
    });
});

describe("CC23 the check covers the whole document", () => {
  it("a wrong toEnd or mayBeOpen is not valid when current is null, too", async () => {
    await expectInvalid([
      ["toEnd", setAt(set("current", null), "toEnd[0].sessionId", "")],
      ["mayBeOpen", setAt(set("current", null), "mayBeOpen[0]", "2026-04-02")],
      ["one more key", setAt(set("current", null), "links", [])],
    ]);
  });
});

describe("CC23 what the check accepts", () => {
  const consent = (validUntil = "2026-05-30T10:00:00.000Z") => ({
    id: "0123456789abcdef0123456789abcdef",
    validUntil: new Date(validUntil),
  });
  const links = [
    { accountId: "acc-003", uid: "u1" },
    { accountId: "acc-004", uid: "u2" },
  ];

  /** Every document gives the consent and both links of D. */
  async function expectValid(cases: readonly Case[]): Promise<void> {
    expect(cases.length).toBeGreaterThan(0);
    const read = await reader();
    for (const [what, document] of cases)
      expect(await read(document, ["acc-003", "acc-004"]), what).toStrictEqual({
        ok: true,
        value: { consent: consent(), links },
      });
  }

  it("a match key of null, an empty one and one that occurs twice", async () => {
    await expectValid([
      ["both null", set("current.links[0].matchKey", null)],
      ["empty", set("current.links[1].matchKey", "")],
      ["twice", set("current.links[1].matchKey", "m1")],
    ]);
  });

  it("an instant that occurs twice in mayBeOpen, and instants that have passed or are the same everywhere", async () => {
    const past = "2001-01-01T00:00:00.000Z";
    await expectValid([
      ["twice", set("mayBeOpen", [past, "2026-04-02T00:00:00.000Z", past])],
      ["passed in toEnd", set("toEnd[0].validUntil", past)],
      ["that of current", setAt(set("mayBeOpen[0]", past), "toEnd[0].validUntil", past)],
    ]);
  });

  it("the keys in another order, and the same text as session id and uid", async () => {
    const { current, toEnd, mayBeOpen } = fullDoc();
    await expectValid([
      [
        "another order",
        {
          mayBeOpen,
          toEnd: toEnd.map(({ sessionId, validUntil }) => ({ validUntil, sessionId })),
          current: Object.fromEntries(Object.entries(current).reverse()) as Json,
        },
      ],
      ["the same text", set("current.sessionId", "u1")],
    ]);
  });

  it("the first and the last instant that a date can have", async () => {
    const read = await reader();
    for (const instant of ["-271821-04-20T00:00:00.000Z", "+275760-09-13T00:00:00.000Z"])
      expect(await read(set("current.validUntil", instant), []), instant).toStrictEqual({
        ok: true,
        value: { consent: consent(instant), links: [] },
      });
  });

  it("the empty document, and one with current null and other entries", async () => {
    const read = await reader();
    for (const document of [emptyDoc(), { ...fullDoc(), current: null }])
      expect(await read(document, ["acc-003"])).toStrictEqual({
        ok: true,
        value: { consent: null, links: [] },
      });
  });

  it("a large document: there is no size limit", async () => {
    const { store } = await freshStore({ maxScenarioBytes: 100 });
    const count = 3_000;
    const many = Array.from({ length: count }, (_, i) => ({
      accountId: `acc-${String(i)}`,
      uid: `uid-${String(i)}`,
      matchKey: `match-${String(i)}`.padEnd(100, "x"),
    }));
    okOf(await store.consents.save(BANK, 0, set("current.links", many)));
    const last = `acc-${String(count - 1)}`;
    expect(await readBankConsent(store.consents, BANK, [last])).toStrictEqual({
      ok: true,
      value: {
        consent: consent(),
        links: [{ accountId: last, uid: `uid-${String(count - 1)}` }],
      },
    });
  });
});
