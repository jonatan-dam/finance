// T155 consent command: the check of the stored document of an SB1 bank (src/consent-command/SPEC.md § Stored
// document of an SB1 bank, "Check on read", and § Details of the stored access, "Document"; acceptance criterion
// SL1). Each document is saved through the real store and read by both functions. A broken document is a whole valid
// one with one change. Synthetic documents have no "_synthetic" key, because a stored document may have no other key.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docA, END, fullAccess, ID, SB1_BANK } from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deleteAt, type Json, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
import { readBankConsent, readSb1Consent } from "./index.js";

installGuards();

type Case = readonly [string, Json];

/** Saves each document as the next revision, and gives what both functions read. */
async function reader() {
  const { store } = await freshStore();
  let revision = 0;
  return async (document: unknown, accountIds: readonly string[]) => {
    revision = okOf(await store.consents.save(SB1_BANK, revision, document));
    return {
      sb1: await readSb1Consent(store.consents, SB1_BANK, accountIds),
      any: await readBankConsent(store.consents, SB1_BANK, accountIds),
    };
  };
}

const invalid = { ok: false, error: { kind: "stored-invalid" } };
const LINKS = [
  { accountId: "acc-001", accountKey: "K-1" },
  { accountId: "acc-002", accountKey: "K-2" },
];
const consent = (validUntil = END) => ({ id: ID, validUntil: new Date(validUntil) });

const full = (): Json => fullAccess();
/** The full document with the value at `path` replaced. */
const set = (path: string, value: Json): Json => setAt(full(), path, value);
/** `wrong` at each path. */
const each = (paths: readonly string[], wrong: readonly Json[]): Case[] =>
  paths.flatMap((path) =>
    wrong.map((value): Case => [`${path} is ${JSON.stringify(value)}`, set(path, value)]),
  );

/** Every document gives `stored-invalid` from both functions, also when no account is asked for. */
async function expectInvalid(cases: readonly Case[]): Promise<void> {
  expect(cases.length).toBeGreaterThan(0);
  const read = await reader();
  // The document without a change is valid, so each case fails because of its change.
  expect((await read(full(), [])).sb1.ok).toBe(true);
  for (const [what, document] of cases)
    for (const accountIds of [["acc-001"], []])
      expect(await read(document, accountIds), what).toStrictEqual({ sb1: invalid, any: invalid });
}

/** Every document gives the consent of `A` from both functions, and its links from `readSb1Consent` only. */
async function expectValid(cases: readonly Case[], links: readonly object[] = LINKS) {
  expect(cases.length).toBeGreaterThan(0);
  const read = await reader();
  for (const [what, document] of cases)
    expect(await read(document, ["acc-001", "acc-002"]), what).toStrictEqual({
      sb1: { ok: true, value: { consent: consent(), links } },
      any: { ok: true, value: { consent: consent(), links: [] } },
    });
}

describe("SL1 exactly these keys", () => {
  const objects: readonly [string, readonly string[]][] = [
    ["", ["route", "current", "refreshing", "unlinked", "mayBeOpen"]],
    ["current", ["id", "refreshToken", "validUntil", "links"]],
    ["current.links[1]", ["accountId", "accountKey", "matchKey"]],
    ["refreshing", ["claim", "until"]],
    ["unlinked", ["refreshToken", "validUntil"]],
  ];
  const at = (path: string, key: string) => (path === "" ? key : `${path}.${key}`);
  for (const [path, keys] of objects) {
    const name = path === "" ? "the document" : path;
    it(`${name}: each missing key`, async () => {
      await expectInvalid(
        keys.map((key): Case => [`without ${at(path, key)}`, deleteAt(full(), at(path, key))]),
      );
    });

    it(`${name}: one more key, also with the value null`, async () => {
      await expectInvalid(
        ["_synthetic", "sessionId", "toEnd"].flatMap((key) =>
          [true, null].map(
            (value): Case => [`${at(path, key)}: ${String(value)}`, set(at(path, key), value)],
          ),
        ),
      );
    });
  }
});

describe("SL1 the route decides which check a document gets", () => {
  it('any own key route whose value is not "sb1" is not valid', async () => {
    await expectInvalid(each(["route"], ["SB1", "", "sb1 ", "enable-banking", null, 1, true, {}]));
  });

  it("a document of an aggregator bank with a key route as well is not valid", async () => {
    const aggregator = { current: null, toEnd: [], mayBeOpen: [] };
    await expectInvalid([
      ["the route sb1", { route: "sb1", ...aggregator }],
      ["the route null", { route: null, ...aggregator }],
    ]);
  });

  it("only a route, and a saved null, are not valid", async () => {
    await expectInvalid([
      ["only a route", { route: "sb1" }],
      ["null", null],
    ]);
  });
});

describe("SL1 exactly these types", () => {
  it("current, refreshing and unlinked are objects or null", async () => {
    await expectInvalid(
      each(["current", "refreshing", "unlinked"], [[], {}, "text", "", 0, false, true]),
    );
  });

  it("links and mayBeOpen are lists, and each link is an object", async () => {
    await expectInvalid([
      ...each(["current.links", "mayBeOpen"], [null, {}, { length: 0 }, "", 0, false]),
      ...each(["current.links[1]"], [null, [], {}, "K-2", 0]),
    ]);
  });

  it("each id, key, claim and instant is a text, and a token is a text", async () => {
    await expectInvalid([
      ...each(
        [
          "current.id",
          "current.validUntil",
          "current.links[1].accountId",
          "current.links[1].accountKey",
          "refreshing.claim",
          "refreshing.until",
          "unlinked.refreshToken",
          "unlinked.validUntil",
          "mayBeOpen[0]",
        ],
        [null, 1, true, {}, ["RT-1"]],
      ),
      ...each(["current.refreshToken"], [1, true, {}, ["RT-1"]]),
    ]);
  });

  it("a match key is a text or null", async () => {
    await expectInvalid(each(["current.links[0].matchKey"], [0, false, {}, ["m1"]]));
  });
});

describe("SL1 ids, claims, tokens and links", () => {
  it("current.id and refreshing.claim: other than exactly 32 lower-case hex digits", async () => {
    await expectInvalid(
      each(
        ["current.id", "refreshing.claim"],
        [
          "",
          "a".repeat(31),
          "a".repeat(33),
          "A".repeat(32),
          "g".repeat(32),
          ` ${"a".repeat(31)}`,
          `${"a".repeat(32)}\n`,
        ],
      ),
    );
  });

  const tokens = ["current.refreshToken", "unlinked.refreshToken"];
  for (const path of tokens) {
    it(`${path}: empty, with a space or another character outside ! to ~, and one of 8193 characters`, async () => {
      await expectInvalid(
        each([path], ["", " ", "RT 1", " RT-1", "RT-1\n", "RT\u007f", "RT-ø", "x".repeat(8193)]),
      );
    });

    it(`${path}: one character, the characters ! and ~, and 8192 characters are valid`, async () => {
      await expectValid(each([path], ["x", "!~", "~!", "x".repeat(8192)]));
    });
  }

  it("a current.refreshToken of null is valid, because the bank has refused it", async () => {
    await expectValid(each(["current.refreshToken"], [null]));
  });

  it("no links, an account id or account key that is empty, and one that occurs twice", async () => {
    const third = (accountId: string, accountKey: string) =>
      set("current.links[2]", { accountId, accountKey, matchKey: null });
    await expectInvalid([
      ["no links", set("current.links", [])],
      ...each(["current.links[1].accountId", "current.links[1].accountKey"], [""]),
      ["the second account id is the first", set("current.links[1].accountId", "acc-001")],
      ["the second account key is the first", set("current.links[1].accountKey", "K-1")],
      ["the third account id is the first", third("acc-001", "K-3")],
      ["the third account key is the first", third("acc-003", "K-1")],
    ]);
  });

  it("a match key that is empty or occurs twice is valid", async () => {
    await expectValid([
      ["empty", set("current.links[1].matchKey", "")],
      ["twice", set("current.links[1].matchKey", "m1")],
    ]);
  });
});

describe("SL1 instants", () => {
  for (const path of [
    "current.validUntil",
    "refreshing.until",
    "unlinked.validUntil",
    "mayBeOpen[0]",
  ])
    it(`${path}: a text that does not equal the toISOString() of its date`, async () => {
      await expectInvalid(
        each(
          [path],
          [
            "",
            "text",
            "2026-03-21",
            "2026-03-21T10:00:00Z",
            "2026-03-21T10:00:00.000",
            "2026-03-21T11:00:00.000+01:00",
            "2026-02-29T00:00:00.000Z",
            "2026-03-21T10:00:00.000Z\n",
          ],
        ),
      );
    });

  it("an instant that has passed is valid everywhere, and one that occurs twice in mayBeOpen", async () => {
    const past = "2001-01-01T00:00:00.000Z";
    await expectValid([
      ...each(["refreshing.until", "unlinked.validUntil", "mayBeOpen[0]"], [past]),
      ["twice", set("mayBeOpen", [past, END, past])],
    ]);
    const read = await reader();
    const { sb1, any } = await read(set("current.validUntil", past), []);
    expect(okOf(sb1).consent).toStrictEqual(consent(past));
    expect(okOf(any).consent).toStrictEqual(consent(past));
  });
});

describe("SL1 rules between the parts", () => {
  it("refreshing with current null is not valid", async () => {
    await expectInvalid([["refreshing", set("current", null)]]);
  });

  it("the parts that no function returns are checked when current is null, too", async () => {
    const without = () => setAt(set("current", null), "refreshing", null);
    await expectInvalid([
      ["unlinked", setAt(without(), "unlinked.refreshToken", "")],
      ["mayBeOpen", setAt(without(), "mayBeOpen[0]", "2026-04-02")],
      ["one more key", setAt(without(), "links", [])],
    ]);
  });

  it("the document A, the full one, and the keys in another order are valid", async () => {
    const { current, ...rest } = fullAccess();
    await expectValid([
      ["A", docA()],
      ["full", full()],
      [
        "another order",
        {
          ...Object.fromEntries(Object.entries(rest).reverse()),
          current: Object.fromEntries(Object.entries(current).reverse()) as Json,
        },
      ],
    ]);
  });
});
