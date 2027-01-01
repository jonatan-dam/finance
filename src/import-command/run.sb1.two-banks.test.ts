// T186 import command, SB1 route: two SB1 banks in one run (src/import-command/SPEC.md § One SB1 bank; criteria IB3, IB4,
// IB5 and IB9). `bank-a` is that of the examples, and `bank-d` has its own client, tokens and account. `runPair` answers a
// request only when it has the client or the token of one bank. `command` checks the general rules after each run.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { damage, putSecret } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docA } from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { at, CALLS, done, isSb1Request, N1, skipped } from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accessDoc,
  bankOf,
  CLIENT_ID,
  CLIENT_SECRET,
  consentRowOf,
  forgetLine,
  formOf,
  giveLine,
  headerOf,
  importedOf,
  opsOf,
  OTHER_ACCOUNT,
  OTHER_BANK,
  OTHER_CLIENT,
  otherDoc,
  pairWorld,
  type PairWorld,
  type Place,
  PROBLEMS,
  LONGER_CALL,
  REFRESH_CALL,
  removeSecret,
  runPair,
  SB1_CALLS,
  SB1_PAIR,
  type Sb1Bank,
  type Sb1WorldOptions,
} from "../../tests/helpers/import-command-sb1.js";

afterEach(removeTempDirs);

const N1_CALLS = [...CALLS, ...CALLS];
const PLACES: readonly Place[] = ["first", "last"];
const OTHER_DONE = done(OTHER_ACCOUNT, 1);
const OTHER_CALLS = [REFRESH_CALL, ...SB1_PAIR, LONGER_CALL];
const INVALID_DOC = { ...docA(), extra: 1 };
/** The lines of `bank-d` before or after those of the other banks, as in the config. */
const inOrder = (
  place: Place,
  other: readonly string[],
  rest: readonly string[],
): readonly string[] => (place === "first" ? [...other, ...rest] : [...rest, ...other]);

/** The client and the refresh token of each refresh that this bank got. */
const refreshesOf = (bank: Sb1Bank) =>
  bank.requests
    .filter(({ method }) => method === "POST")
    .map((req) => {
      const form = formOf(req);
      return [form.get("client_id"), form.get("client_secret"), form.get("refresh_token")];
    });
/** The authorization of each `GET` that this bank got. */
const bearersOf = (bank: Sb1Bank) =>
  bank.requests
    .filter(({ method }) => method === "GET")
    .map((req) => headerOf(req, "authorization"));

/** `bank-d` was imported as usual: its four requests, its record and balance, and its next refresh token. */
async function expectOtherImported(w: PairWorld): Promise<void> {
  expect(refreshesOf(w.other)).toEqual([[OTHER_CLIENT.id, OTHER_CLIENT.secret, "RT-901"]]);
  expect(bearersOf(w.other)).toEqual(Array(3).fill("Bearer AT-902"));
  expect(opsOf(w.other.requests)).toEqual([
    ...["refresh-tokens", "transactions", "balance", "transactions"],
  ]);
  const { records, balances } = await importedOf(w, OTHER_ACCOUNT);
  expect(records.map(({ amount }) => amount)).toEqual([-6000]);
  expect(balances.map(({ document }) => document)).toMatchObject([{ amount: 60000 }]);
  expect(accessDoc(w, OTHER_BANK)).toEqual(otherDoc({ refreshToken: "RT-902" }));
}

describe("IB3 two SB1 banks that work", () => {
  it.each(PLACES)(
    "each refresh has the client id, the secret and the refresh token of its own bank, and each GET the token of its own refresh; bank-d is %s",
    async (place) => {
      const w = await pairWorld(place);
      const ran = await runPair(w);
      expect(ran).toMatchObject({
        code: 0,
        out: inOrder(place, [OTHER_DONE], [done("acc-001", 1), done("acc-002"), ...N1]),
        err: inOrder(place, OTHER_CALLS, [...SB1_CALLS, ...N1_CALLS]),
      });
      await expectOtherImported(w);
      expect(refreshesOf(w.bank)).toEqual([[CLIENT_ID, CLIENT_SECRET, "RT-1"]]);
      expect(bearersOf(w.bank)).toEqual(Array(5).fill("Bearer AT-2"));
      expect((await importedOf(w, "acc-001")).records.map(({ amount }) => amount)).toEqual([-4500]);
      expect(accessDoc(w)).toEqual(docA({ refreshToken: "RT-2" }));
      expect(ran.requests.filter(isSb1Request)).toHaveLength(10);
    },
  );
});

type Case = {
  readonly name: string;
  readonly options?: Sb1WorldOptions;
  readonly after?: (w: PairWorld) => void;
  readonly line: string;
  /** The line after the run. */
  readonly login?: string;
};
const CASES: readonly Case[] = [
  {
    name: "IB4 without the bank_key that the facts ask for",
    options: { facts: { login: { "api.bank_parameter": "bankid" } } },
    line: "bank-a: bank_key is not set",
  },
  {
    name: "IB5 a missing secret",
    after: (w) => {
      removeSecret(w);
    },
    line: "bank-a: the credentials cannot be used: missing",
  },
  {
    name: "IB5 a secret that createClient refuses",
    after: (w) => {
      putSecret(w.setup, "bank-a", "only one line");
    },
    line: "bank-a: the credentials cannot be used: invalid-credentials",
  },
  {
    name: "IB5 a stored document that is not valid",
    options: { document: INVALID_DOC },
    line: "bank-a: the stored consent cannot be read: stored-invalid",
    login: forgetLine(),
  },
  {
    name: "IB5 a stored document that the store cannot open",
    after: (w) => {
      damage(w.setup, "bank-a");
    },
    line: "bank-a: the stored consent cannot be read: storage",
  },
];

describe("IB4 and IB5 a problem of one SB1 bank beside one without it", () => {
  describe.each(PLACES)("the bank without the problem is %s in the config", (place) => {
    it.each(CASES)(
      "$name: the other SB1 bank and the aggregator bank are imported as usual",
      async ({ options, after, line, login }) => {
        const w = await pairWorld(place, options);
        after?.(w);
        const before = consentRowOf(w);
        const ran = await runPair(w);
        expect(ran).toMatchObject({
          code: 2,
          out: inOrder(place, [OTHER_DONE], [...PROBLEMS, ...N1]),
          err: [
            line,
            ...inOrder(place, OTHER_CALLS, N1_CALLS),
            ...(login === undefined ? [] : [login]),
          ],
        });
        await expectOtherImported(w);
        expect(ran.requests.filter(isSb1Request), "nothing is sent for bank-a").toEqual(
          w.other.requests,
        );
        expect(consentRowOf(w)).toEqual(before);
      },
    );
  });

  it("IB5 two SB1 banks with the same missing secret each have their line, in config order", async () => {
    const w = await pairWorld("first", {
      config: [
        (doc) => {
          bankOf(doc, OTHER_BANK).credentials_ref = "secret:bank-a";
        },
      ],
    });
    removeSecret(w);
    const ran = await runPair(w);
    expect(ran).toMatchObject({
      code: 2,
      out: [skipped(OTHER_ACCOUNT, "bank-problem"), ...PROBLEMS, ...N1],
      err: [
        "bank-d: the credentials cannot be used: missing",
        "bank-a: the credentials cannot be used: missing",
        ...N1_CALLS,
      ],
    });
    expect(ran.requests.filter(isSb1Request)).toEqual([]);
  });
});

describe("IB9 the line about a new login with two SB1 banks", () => {
  it.each(PLACES)(
    "each bank that needs one has its own line, in config order; bank-d is %s",
    async (place) => {
      const w = await pairWorld(place, { document: INVALID_DOC, otherDocument: null });
      expect(await runPair(w)).toMatchObject({
        code: 2,
        out: inOrder(place, [skipped(OTHER_ACCOUNT, "no-consent")], [...PROBLEMS, ...N1]),
        err: [
          "bank-a: the stored consent cannot be read: stored-invalid",
          ...N1_CALLS,
          ...inOrder(place, [giveLine(OTHER_BANK)], [forgetLine()]),
        ],
      });
    },
  );

  it.each(PLACES)(
    "an access token for one bank does not hold back the line of another whose access has ended; bank-d is %s",
    async (place) => {
      const document = docA({ validUntil: at("06:04").toISOString() });
      const w = await pairWorld(place, { document });
      expect(await runPair(w)).toMatchObject({
        code: 2,
        out: inOrder(
          place,
          [OTHER_DONE],
          [skipped("acc-001", "consent-expired"), skipped("acc-002", "consent-expired"), ...N1],
        ),
        err: [...inOrder(place, OTHER_CALLS, N1_CALLS), giveLine()],
      });
      await expectOtherImported(w);
    },
  );
});
