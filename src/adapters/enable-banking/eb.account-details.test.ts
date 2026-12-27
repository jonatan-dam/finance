// T070 amendment, built by T072: the name, number end and match key of each account of a new session
// (SPEC.md § Consent › Account details; acceptance criteria A42 and A43; synthetic examples X41 to X45).
// Every answer is invented and goes through the fake HTTP client; nothing touches the network.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  harness,
  ok,
  reply,
  type Harness,
  type Reply,
} from "../../../tests/helpers/enable-banking.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../../tests/helpers/type-check.js";
import type { ConsentSession, SessionAccount } from "./index.js";

const COMPLETE = { code: "code-syn-1", state: "s-1", expectedState: "s-1" };
const VALID_UNTIL = { valid_until: "2026-05-30T10:00:00Z" };
const ACCOUNT = { uid: "uid-synth-1", currency: "NOK" };
/** `BBAN-1` of the SPEC's examples. */
const BBAN_1 = { identification: "SYNTH0005678", scheme_name: "BBAN" };

type Source = Record<string, unknown>;

async function session(accounts: readonly unknown[]): Promise<ConsentSession> {
  const h = harness();
  h.http.on(
    "POST /sessions",
    reply(200, { session_id: "sess-syn-1", access: VALID_UNTIL, accounts }),
  );
  return ok(await h.adapter.completeAuthorization(COMPLETE));
}

/** The one returned account for an answer's account with these source fields. */
async function detailsOf(source: Source): Promise<SessionAccount> {
  const { accounts } = await session([{ ...source, ...ACCOUNT }]);
  expect(accounts).toHaveLength(1);
  const [account] = accounts;
  if (account === undefined) throw new Error("no account");
  return account;
}

const nameOf = async (source: Source) => (await detailsOf(source)).name;
const numberEndOf = async (source: Source) => (await detailsOf(source)).numberEnd;
const matchKeyOf = async (source: Source) => (await detailsOf(source)).matchKey;

describe("A42 SessionAccount is the SPEC's type", () => {
  it("name, numberEnd and matchKey are required, readonly and string or null", () => {
    const errorsOf = (check: string) =>
      typeErrors(
        "src/adapters/enable-banking/a42-type-check.virtual.ts",
        `import type { ConsentSession, SessionAccount } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Spec = {
  readonly uid: string;
  readonly currency: string;
  readonly name: string | null;
  readonly numberEnd: string | null;
  readonly matchKey: string | null;
};
${check}
export {};`,
      );
    // Self-test of the harness: a false assertion must give an error.
    expect(errorsOf("const x: Equal<Spec, string> = true;")).not.toEqual([]);
    expect(errorsOf("const a: Equal<SessionAccount, Spec> = true;")).toEqual([]);
    expect(
      errorsOf("const b: Equal<ConsentSession['accounts'], readonly SessionAccount[]> = true;"),
    ).toEqual([]);
  }, 60_000);
});

describe("A42 the details of each account", () => {
  it("X41: name from details, numberEnd from the IBAN, matchKey from identification_hash", async () => {
    expect(
      await detailsOf({
        details: " Example  Account ",
        product: "Example Product",
        name: "HOLDER-SYNTH",
        account_id: { iban: "SYNTH 0000 1234", other: BBAN_1 },
        identification_hash: "match-synth-1",
      }),
    ).toEqual({
      uid: "uid-synth-1",
      currency: "NOK",
      name: "Example  Account",
      numberEnd: "1234",
      matchKey: "match-synth-1",
    });
  });

  it("an account without any source has null for all three, and the key is present", async () => {
    expect(await detailsOf({})).toStrictEqual({
      uid: "uid-synth-1",
      currency: "NOK",
      name: null,
      numberEnd: null,
      matchKey: null,
    });
  });

  it("each account gets its own details, in the answer's order; one without a uid is only counted", async () => {
    const value = await session([
      { uid: "uid-synth-1", currency: "NOK", details: "First", identification_hash: "match-1" },
      { currency: "NOK", details: "Left out", identification_hash: "match-2" },
      { uid: "uid-synth-3", currency: "NOK", account_id: { other: BBAN_1 } },
    ]);
    expect(value.accounts).toEqual([
      {
        uid: "uid-synth-1",
        currency: "NOK",
        name: "First",
        numberEnd: null,
        matchKey: "match-1",
      },
      { uid: "uid-synth-3", currency: "NOK", name: null, numberEnd: "5678", matchKey: null },
    ]);
    expect(value.accountsWithoutUid).toBe(1);
  });
});

describe("A42 name: details, then product; cleaned, trimmed, at most 40 code points", () => {
  it("X42: control and direction characters are removed, and the rest is kept", async () => {
    expect(await nameOf({ details: "A\u001b[2JB\u202eC" })).toBe("A[2JBC");
  });

  it.each([
    ["Cc, a line feed", "\n"],
    ["Cc, a tab", "\t"],
    ["Cc, NEL", "\u0085"],
    ["Cf, a zero width space", "\u200b"],
    ["Cf, a right-to-left isolate", "\u2067"],
    ["Cs, a lone surrogate", "\ud800"],
    ["Co, private use", "\ue000"],
    ["Cn, unassigned", "\u0378"],
    ["Zl, a line separator", "\u2028"],
    ["Zp, a paragraph separator", "\u2029"],
  ])("a character of category %s is removed", async (_category, character) => {
    expect(await nameOf({ details: `Ex${character}ample` })).toBe("Example");
  });

  it("letters outside ASCII are kept", async () => {
    expect(await nameOf({ details: "Blåbær Ø 1" })).toBe("Blåbær Ø 1");
  });

  it("white space that a removed character hid is trimmed", async () => {
    expect(await nameOf({ details: "\u0007 Example \u0007" })).toBe("Example");
  });

  it("X42: 50 characters are cut to 40, and exactly 40 are kept", async () => {
    expect(await nameOf({ details: "x".repeat(50) })).toBe("x".repeat(40));
    expect(await nameOf({ details: `${"x".repeat(39)}y` })).toBe(`${"x".repeat(39)}y`);
  });

  it("the cut counts code points and splits none", async () => {
    expect(await nameOf({ details: "\u{1f600}".repeat(41) })).toBe("\u{1f600}".repeat(40));
  });

  it("the text is cleaned and trimmed before it is cut", async () => {
    expect(await nameOf({ details: `${" \u0007".repeat(30)}${"x".repeat(40)}` })).toBe(
      "x".repeat(40),
    );
  });

  it("X42: a text with nothing left gives null", async () => {
    expect(await nameOf({ details: "\u0007 " })).toBeNull();
  });

  it("X44: product is used when details is empty after cleaning, not a string, or absent", async () => {
    expect(await nameOf({ details: "\u0007 ", product: " Example Product " })).toBe(
      "Example Product",
    );
    expect(await nameOf({ details: 7, product: "Example Product" })).toBe("Example Product");
    expect(await nameOf({ product: "Example Product" })).toBe("Example Product");
  });

  it("product is cleaned and cut by the same rules", async () => {
    expect(await nameOf({ product: `\u202e${"p".repeat(41)}` })).toBe("p".repeat(40));
  });

  it("X44: the entry's own name, the account holder's, is never used", async () => {
    expect(await nameOf({ name: "HOLDER-SYNTH" })).toBeNull();
  });

  it("property: for any details text the name is a clean, trimmed part of it, or null when nothing is left", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ unit: "binary", maxLength: 80 }), async (details) => {
        const name = await nameOf({ details });
        const visible = details.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "");
        if (visible.trim() === "") {
          expect(name).toBeNull();
          return;
        }
        expect(typeof name).toBe("string");
        const text = name ?? "";
        expect(text).not.toBe("");
        expect(visible).toContain(text);
        expect(text).not.toMatch(/[\p{C}\p{Zl}\p{Zp}]/u);
        expect(text).toBe(text.trimStart());
        expect(Array.from(text).length).toBeLessThanOrEqual(40);
      }),
    );
  });
});

describe("A42 numberEnd: the IBAN, then a BBAN; the last 4 of 8 to 64 letters and digits", () => {
  it("white space of any kind is removed before the last 4 are taken", async () => {
    expect(await numberEndOf({ account_id: { iban: " SYNTH000 1 2\t3 4 " } })).toBe("1234");
  });

  it("letters in either case count, and are returned as delivered", async () => {
    expect(await numberEndOf({ account_id: { iban: "synth0001aBc" } })).toBe("1aBc");
  });

  it("8 and 64 characters are usable; 7 and 65 are not", async () => {
    const ofLength = (n: number) => ({ account_id: { iban: `${"S".repeat(n - 4)}1234` } });
    expect(await numberEndOf(ofLength(8))).toBe("1234");
    expect(await numberEndOf(ofLength(64))).toBe("1234");
    expect(await numberEndOf(ofLength(7))).toBeNull();
    expect(await numberEndOf(ofLength(65))).toBeNull();
  });

  it("the length is counted without white space", async () => {
    expect(await numberEndOf({ account_id: { iban: "S Y N 1 2 3 4" } })).toBeNull();
  });

  it.each([
    ["X43: 7 characters", "SYN1234"],
    ["X43: with a hyphen", "SYNTH-0001234"],
    ["X43: a number", 12345678],
    ["a letter outside ASCII", "SYNTHØ0001234"],
    ["empty text", ""],
  ])("an IBAN that is not usable gives null: %s", async (_what, iban) => {
    expect(await numberEndOf({ account_id: { iban } })).toBeNull();
  });

  it("X45: a BBAN is used when the IBAN is absent or not usable", async () => {
    expect(await numberEndOf({ account_id: { other: BBAN_1 } })).toBe("5678");
    expect(await numberEndOf({ account_id: { iban: "SYN1234", other: BBAN_1 } })).toBe("5678");
    expect(await numberEndOf({ account_id: { iban: 7, other: BBAN_1 } })).toBe("5678");
  });

  it("a BBAN follows the same rules as an IBAN", async () => {
    const bban = (identification: unknown) => ({
      account_id: { other: { identification, scheme_name: "BBAN" } },
    });
    expect(await numberEndOf(bban("0000 00 01234"))).toBe("1234");
    for (const identification of ["SYN1234", "SYNTH.0001234", "S".repeat(65), 12345678, null])
      expect(await numberEndOf(bban(identification)), String(identification)).toBeNull();
  });

  it.each([
    ["X45: another scheme", { identification: "SYNTH0005678", scheme_name: "SYN_OTHER" }],
    ["X45: no scheme", { identification: "SYNTH0005678" }],
    ["lower case", { identification: "SYNTH0005678", scheme_name: "bban" }],
    ["with a space", { identification: "SYNTH0005678", scheme_name: "BBAN " }],
    ["a list", { identification: "SYNTH0005678", scheme_name: ["BBAN"] }],
  ])("other is not used unless its scheme is exactly BBAN: %s", async (_what, other) => {
    expect(await numberEndOf({ account_id: { other } })).toBeNull();
  });

  it("X45: other or account_id that is not an object gives null", async () => {
    expect(await numberEndOf({ account_id: { other: "SYNTH0005678" } })).toBeNull();
    expect(await numberEndOf({ account_id: { other: [BBAN_1] } })).toBeNull();
    expect(await numberEndOf({ account_id: "SYNTH0005678" })).toBeNull();
  });

  it("X45: all_account_ids is never used", async () => {
    expect(await numberEndOf({ account_id: null, all_account_ids: [BBAN_1] })).toBeNull();
  });

  it("property: any 8 to 64 letters and digits, with spaces anywhere, give their last 4", async () => {
    const character = fc.constantFrom(...Array.from("ABCXYZabcxyz0123456789"));
    const spaced = fc.array(fc.tuple(character, fc.constantFrom("", "", " ")), {
      minLength: 8,
      maxLength: 64,
    });
    await fc.assert(
      fc.asyncProperty(spaced, async (parts) => {
        const iban = parts.map(([c, space]) => c + space).join("");
        const last4 = parts
          .slice(-4)
          .map(([c]) => c)
          .join("");
        expect(await numberEndOf({ account_id: { iban } })).toBe(last4);
      }),
    );
  });
});

describe("A42 matchKey: identification_hash, 1 to 512 characters, unchanged", () => {
  it("is returned as delivered, white space and case included", async () => {
    expect(await matchKeyOf({ identification_hash: " Match+/= Synth " })).toBe(" Match+/= Synth ");
  });

  it("1 and 512 characters are usable; X43: none and 513 are not", async () => {
    expect(await matchKeyOf({ identification_hash: "h" })).toBe("h");
    expect(await matchKeyOf({ identification_hash: "h".repeat(512) })).toBe("h".repeat(512));
    expect(await matchKeyOf({ identification_hash: "" })).toBeNull();
    expect(await matchKeyOf({ identification_hash: "h".repeat(513) })).toBeNull();
  });

  it("X43: identification_hashes is never used", async () => {
    expect(await matchKeyOf({ identification_hashes: ["match-synth-2"] })).toBeNull();
    expect(
      await matchKeyOf({ identification_hash: 7, identification_hashes: ["match-synth-2"] }),
    ).toBeNull();
  });
});

describe("A42 whatever the sources hold, the answer stays ok", () => {
  const NONE = { name: null, numberEnd: null, matchKey: null };

  it.each([
    ["null", null],
    ["a number", 12345678],
    ["a boolean", true],
    ["an array", ["SYNTH0001234"]],
    ["an object", { text: "SYNTH0001234" }],
  ])("every source is %s: all three are null", async (_what, value) => {
    expect(
      await detailsOf({
        details: value,
        product: value,
        account_id: { iban: value, other: { identification: value, scheme_name: "BBAN" } },
        identification_hash: value,
      }),
    ).toEqual({ ...ACCOUNT, ...NONE });
    expect(await detailsOf({ account_id: value })).toEqual({ ...ACCOUNT, ...NONE });
    expect(await detailsOf({ account_id: { other: value } })).toEqual({ ...ACCOUNT, ...NONE });
  });

  it("texts that are far too long: a cut name, no number and no match key", async () => {
    const long = "9".repeat(100_000);
    expect(
      await detailsOf({ details: long, account_id: { iban: long }, identification_hash: long }),
    ).toEqual({ ...ACCOUNT, name: "9".repeat(40), numberEnd: null, matchKey: null });
  });

  it("property: any JSON in the sources gives ok, with each detail null or in its own form", async () => {
    const json = fc.jsonValue({ maxDepth: 2 });
    const id = fc.oneof(json, fc.record({ iban: json, other: json }));
    await fc.assert(
      fc.asyncProperty(json, json, id, json, async (details, product, account_id, hash) => {
        const { uid, currency, name, numberEnd, matchKey } = await detailsOf({
          details,
          product,
          account_id,
          identification_hash: hash,
        });
        expect({ uid, currency }).toEqual(ACCOUNT);
        if (typeof name === "string") {
          expect(name).toMatch(/^[^\p{C}\p{Zl}\p{Zp}]+$/u);
          expect(Array.from(name).length).toBeLessThanOrEqual(40);
        } else expect(name).toBeNull();
        if (numberEnd !== null) expect(numberEnd).toMatch(/^[A-Za-z0-9]{4}$/);
        const usable = typeof hash === "string" && hash.length >= 1 && hash.length <= 512;
        expect(matchKey).toBe(usable ? hash : null);
      }),
    );
  });
});

// ---- A43: no personal detail in a log entry or an error ----

/** One marker per source field, so that a leak names its field. */
const MARKED_ACCOUNT = {
  ...ACCOUNT,
  details: "DETAILS-MARK",
  product: "PRODUCT-MARK",
  name: "HOLDER-MARK",
  account_id: {
    iban: "IBANMARK00001234",
    other: { identification: "OTHERMARK00005678", scheme_name: "BBAN", issuer: "ISSUER-MARK" },
  },
  all_account_ids: [{ identification: "ALLIDSMARK0009999", scheme_name: "BBAN" }],
  identification_hash: "HASH-MARK",
  identification_hashes: ["HASHES-MARK"],
};
const MARKERS = [
  "DETAILS-MARK",
  "PRODUCT-MARK",
  "HOLDER-MARK",
  "IBANMARK",
  "1234",
  "OTHERMARK",
  "5678",
  "ISSUER-MARK",
  "ALLIDSMARK",
  "9999",
  "HASH-MARK",
  "HASHES-MARK",
];
const MARKED_ANSWER = {
  session_id: "sess-syn-1",
  access: VALID_UNTIL,
  accounts: [MARKED_ACCOUNT],
};

async function completeWith(answer: Reply): Promise<{ h: Harness; error: unknown }> {
  const h = harness();
  h.http.on("POST /sessions", answer);
  const result = await h.adapter.completeAuthorization(COMPLETE);
  return { h, error: result.ok ? null : result.error };
}

describe("A43 no log entry and no error holds an account detail", () => {
  it.each<[string, Reply, string | null]>([
    ["success", reply(200, MARKED_ANSWER), null],
    [
      "a later account without a currency",
      reply(200, { ...MARKED_ANSWER, accounts: [MARKED_ACCOUNT, { uid: "uid-synth-2" }] }),
      "invalid-response",
    ],
    ["no session_id", reply(200, { ...MARKED_ANSWER, session_id: null }), "invalid-response"],
    ["not JSON", reply(200, `${JSON.stringify(MARKED_ANSWER)}<`), "invalid-response"],
    ["a 400", reply(400, { ...MARKED_ANSWER, error: "SYN_OTHER" }), "client-error"],
    ["a 401", reply(401, { ...MARKED_ANSWER, error: "SYN_EXPIRED" }), "consent-expired"],
    ["a 429", reply(429, MARKED_ANSWER), "rate-limited"],
    ["a 500", reply(500, MARKED_ANSWER), "server-error"],
  ])("%s", async (_what, answer, kind) => {
    const { h, error } = await completeWith(answer);
    if (kind === null) expect(error).toBeNull();
    else expect(error).toMatchObject({ kind });
    expect(h.logs).toHaveLength(1);
    const text = JSON.stringify([h.logs, error]);
    for (const marker of MARKERS) expect(text).not.toContain(marker);
  });
});

describe("A43 the session holds only what the SPEC allows", () => {
  it("with an IBAN: only its last 4 characters, and nothing of the other sources", async () => {
    const text = JSON.stringify(await session([MARKED_ACCOUNT]));
    expect(text).toContain('"1234"');
    for (const kept of ["DETAILS-MARK", "HASH-MARK"]) expect(text).toContain(kept);
    for (const marker of MARKERS.filter((m) => !["DETAILS-MARK", "1234", "HASH-MARK"].includes(m)))
      expect(text).not.toContain(marker);
    expect(text).not.toContain("01234");
  });

  it("with a BBAN: only its last 4 characters", async () => {
    const { other } = MARKED_ACCOUNT.account_id;
    const text = JSON.stringify(await session([{ ...MARKED_ACCOUNT, account_id: { other } }]));
    expect(text).toContain('"5678"');
    for (const marker of ["OTHERMARK", "05678", "ISSUER-MARK", "ALLIDSMARK", "9999"])
      expect(text).not.toContain(marker);
  });

  it("with an other of another scheme: nothing of it, and nothing of all_account_ids", async () => {
    const other = { ...MARKED_ACCOUNT.account_id.other, scheme_name: "SCHEME-MARK" };
    const text = JSON.stringify(await session([{ ...MARKED_ACCOUNT, account_id: { other } }]));
    expect(text).toContain('"numberEnd":null');
    for (const marker of ["OTHERMARK", "5678", "SCHEME-MARK", "ALLIDSMARK", "9999"])
      expect(text).not.toContain(marker);
  });

  it("without other sources: nothing of name, all_account_ids or identification_hashes", async () => {
    const { name, all_account_ids, identification_hashes } = MARKED_ACCOUNT;
    const value = await session([{ ...ACCOUNT, name, all_account_ids, identification_hashes }]);
    expect(value.accounts).toStrictEqual([
      { ...ACCOUNT, name: null, numberEnd: null, matchKey: null },
    ]);
  });
});
