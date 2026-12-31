// T178 consent command: `give` for an SB1 bank that succeeds (src/consent-command/SPEC.md § The commands for an SB1 bank,
// § Details of give; SL10). The examples W1 to W17 are data in tests/helpers/consent-sb1-give.ts; `runExample` checks the
// lines, the requests, the document and the exit code of each. Those that do not succeed are in sb1-give.failures.test.ts.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Answer,
  CHANGED_END,
  CODE,
  good,
  OVERVIEW_END,
  PASTE_PROMPT,
  QUESTION_END,
  REDIRECT,
  saveAsOther,
  suggestedEnd,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CLAIM_END,
  END,
  ID,
  OPTIONS,
  OTHER_CLAIM,
  PLAIN,
  READER_OPTIONS,
  SB1_BANK,
} from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docIn,
  lasts,
  linked,
  LIST_CALL,
  TOKEN_CALL,
} from "../../tests/helpers/consent-sb1-commands.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addressOf,
  CAN_END,
  docB,
  docK,
  entry,
  exchanged,
  firstWorld,
  giveWorld,
  LINK_BOTH,
  LIST,
  listOf,
  NEW_END,
  NEW_NOTE,
  NEW_SHOWN,
  newId,
  OPENED,
  PLAIN_GIVE,
  renewed,
  runExample,
  runGive,
  said,
  shown,
  sorted,
} from "../../tests/helpers/consent-sb1-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { clientOf } from "../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { createSb1Login } from "../adapters/sb1/index.js";

afterEach(removeTempDirs);

const FIRST = "account 1: Example Current …1111";
const SECOND = "account 2: Example Savings …2222";
const both = "  1 acc-001\n  2 acc-002\n";

describe("SL10 the examples", () => {
  it("W1 a first login is linked and used", async () => {
    const { w, ran } = await runExample("W1");
    expect(ran.prompts).toEqual([
      PASTE_PROMPT,
      `${FIRST}\n${both}${QUESTION_END}`,
      `${SECOND}\n  1 acc-002\n${QUESTION_END}`,
      `${FIRST} -> acc-001\n${SECOND} -> acc-002\n${OVERVIEW_END}`,
    ]);
    expect(ran.asked.map(({ hidden }) => hidden)).toEqual([true, false, false, false]);
    expect(newId(w)).toMatch(/^[0-9a-f]{32}$/);
  });

  it("W2 a renewal replaces the login in use, and says that the earlier one may last", async () => {
    const { w, ran } = await runExample("W2");
    expect(newId(w)).not.toBe(ID);
    // Without match keys there is no suggestion.
    expect(ran.prompts[1]).toBe(`${FIRST}\n${both}${QUESTION_END}`);
  });

  it("W9 with keys that stay the same the earlier links are suggested", async () => {
    const { ran } = await runExample("W9");
    expect(ran.prompts.slice(1, 3)).toEqual([
      `${FIRST}\n${both}${suggestedEnd("acc-001")}`,
      `${SECOND}\n  1 acc-002\n${suggestedEnd("acc-002")}`,
    ]);
  });

  it("W10 a list with errors is said before the first question, and a lost link needs the word yes", async () => {
    const { ran } = await runExample("W10");
    expect(ran.prompts.at(-1)).toBe(
      `${FIRST} -> acc-001\nnot linked: acc-002\nchanged: acc-002 is not linked any more\n${CHANGED_END}`,
    );
    const at = (text: string) => ran.timeline.findIndex((line) => line.includes(text));
    expect(at("the bank reported errors")).toBeLessThan(at(FIRST));
  });

  it("W12 accounts that are left out are counted, in this order, before the first question", async () => {
    const { ran } = await runExample("W12");
    const at = (text: string) => ran.timeline.findIndex((line) => line.includes(text));
    expect(at("cannot import")).toBeLessThan(at(FIRST));
  });

  it("W15 a refresh by another process during the linking gives no conflict", async () => {
    const { w } = await runExample("W15");
    expect(w.agg.calls).toEqual([TOKEN_CALL, LIST_CALL, TOKEN_CALL]);
    const [, , refresh] = w.agg.requests;
    expect(new URLSearchParams(refresh?.body ?? "").get("grant_type")).toBe("refresh_token");
  });
});

describe("SL10 the start of the login", () => {
  it("the address is the one of loginUrl with a state of 32 random bytes and the configured redirect_url", async () => {
    const w = await giveWorld();
    const ran = await runGive(w);
    const state = Buffer.from(w.random[0] ?? []).toString("base64url");
    expect(w.random.map(({ length }) => length)).toEqual([32, 16]);
    const login = createSb1Login(
      {
        http: () => Promise.reject(new Error("test: no request")),
        client: clientOf(PLAIN.clientId, PLAIN.clientSecret),
        now: () => new Date(w.clock.at),
      },
      OPTIONS,
    );
    expect(addressOf(ran)).toBe(login.loginUrl({ redirectUrl: REDIRECT, state }));
  });

  it("the consent that can end is named only while the earlier access is usable", async () => {
    const cases: readonly (readonly [string, boolean])[] = [
      ["2026-03-21T09:59:59.999Z", true],
      [END, false],
    ];
    for (const [at, told] of cases) {
      const w = await giveWorld({ at });
      expect(
        shown(await runGive(w))
          .slice(0, 3)
          .includes(CAN_END),
        at,
      ).toBe(told);
    }
  });

  it("the exchange has the code of the paste and the configured redirect_url", async () => {
    const w = await firstWorld();
    await runGive(w);
    const [request] = w.agg.requests;
    expect(request?.url).toBe(OPTIONS.tokenUrl);
    const form = new URLSearchParams(request?.body ?? "");
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code")).toBe(CODE);
    expect(form.get("redirect_uri")).toBe(REDIRECT);
  });

  it("the list is asked for with the access token, the address and the accept header of the facts", async () => {
    const w = await firstWorld();
    await runGive(w);
    const request = w.agg.requests[1];
    expect(request?.url).toBe(READER_OPTIONS.baseUrl + READER_OPTIONS.accountsRequest);
    expect(request?.headers.accept).toBe(READER_OPTIONS.accept);
    expect(request?.headers.authorization).toBe(`Bearer ${PLAIN_GIVE.issuedAccess}`);
  });

  it("a bank key is sent with the login when the facts name its parameter", async () => {
    const w = await giveWorld({
      facts: { "api.bank_parameter": "syn_bank" },
      config: (doc) => {
        const [bank] = doc.banks as Record<string, unknown>[];
        if (bank !== undefined) bank.bank_key = "bank-x";
      },
    });
    const ran = await runGive(w);
    expect(new URL(addressOf(ran)).searchParams.get("syn_bank")).toBe("bank-x");
    expect(ran.code).toBe(0);
  });
});

describe("SL10 the paste", () => {
  const wrong: readonly (readonly [string, Answer])[] = [
    ["wrong-address", ({ state }) => `https://other.example/x?state=${state}&code=${CODE}`],
    ["other-attempt", `${REDIRECT}?state=another&code=${CODE}`],
    ["no-code", ({ state }) => `${REDIRECT}?state=${state}`],
  ];

  it("each rule that failed is named, and the third paste can still be right", async () => {
    let cases = 0;
    for (const [rule, bad] of wrong)
      for (const [other, second] of wrong) {
        const w = await giveWorld();
        const ran = await runGive(w, [bad, second, ...LINK_BOTH]);
        expect(ran.said).toEqual([
          `the pasted text is not usable: ${rule}`,
          `the pasted text is not usable: ${other}`,
        ]);
        expect(ran.code).toBe(0);
        cases += 1;
      }
    expect(cases).toBe(9);
  });

  it("surrounding white space and the order of the parameters do not matter", async () => {
    const w = await giveWorld();
    const paste: Answer = ({ state }) => `  ${REDIRECT}?code=${CODE}&x=1&state=${state}#f \n`;
    expect((await runGive(w, [paste, "1", "1", "y"])).code).toBe(0);
  });
});

describe("SL10 the questions", () => {
  it("other answers ask again, s skips, and n starts the questions again", async () => {
    const w = await firstWorld();
    const answers = [good, "0", "3", "", "x", " 2 ", "s", "yes", "n", "s", "2", "y"];
    const ran = await runGive(w, answers);
    expect(ran.code).toBe(0);
    expect(docIn(w)).toMatchObject({
      current: { links: [{ accountId: "acc-002", accountKey: "K-2", matchKey: null }] },
    });
  });

  it("the number in a prompt is the place in the accounts that the adapter gives", async () => {
    // The card is only counted, so it leaves no gap; the account in another currency does.
    const w = await firstWorld({
      list: () =>
        listOf([
          { key: "K-3", currencyCode: "NOK" },
          entry(0, PLAIN_GIVE, { currencyCode: "EUR" }),
          entry(1),
        ]),
    });
    const ran = await runGive(w, [good, "2", "y"]);
    expect(ran.prompts[1]).toBe(`${SECOND}\n${both}${QUESTION_END}`);
  });

  it("an account without a known currency counts as one in another currency", async () => {
    const w = await firstWorld({
      list: () => listOf([entry(0, PLAIN_GIVE, { currencyCode: null }), entry(1)]),
    });
    const ran = await runGive(w, [good, "1", "y"]);
    expect(ran.said).toEqual([said("1 accounts in another currency")]);
    expect(ran.code).toBe(0);
  });

  it("an account that is missing from a list without errors is named too, and only yes saves", async () => {
    const w = await giveWorld({ list: () => listOf([entry(0)]) });
    const ran = await runGive(w, [good, "1", "y", "yes"]);
    expect(ran.prompts.at(-1)).toContain("changed: acc-002 is not linked any more\n");
    expect(ran.said).toEqual([]);
    expect(ran.code).toBe(0);
  });

  it("with keys that stay the same, an account key that is linked to another account needs yes", async () => {
    const w = await giveWorld({ doc: docK(), readerFacts: { "api.account_id_stable": "yes" } });
    const ran = await runGive(w, [good, "2", "1", "y", "yes"]);
    expect(ran.prompts.at(-1)).toContain("changed: acc-001 is linked to another account than");
    expect(docIn(w)).toMatchObject({
      current: {
        links: expect.arrayContaining([
          { accountId: "acc-001", accountKey: "K-2", matchKey: "K-2" },
          { accountId: "acc-002", accountKey: "K-1", matchKey: "K-1" },
        ]) as unknown,
      },
    });
  });
});

describe("SL10 the saves", () => {
  it("the note is stored at the exchange, and the login with its end when the list is asked for", async () => {
    const seen: unknown[] = [];
    const w = await giveWorld({
      exchange: (world) => {
        seen.push(docIn(world));
        return exchanged();
      },
      list: (world) => {
        seen.push(docIn(world));
        return LIST();
      },
    });
    expect((await runGive(w)).code).toBe(0);
    expect(seen).toEqual([
      docB(PLAIN, {}, { mayBeOpen: [NEW_NOTE] }),
      docB(
        PLAIN,
        {},
        { unlinked: { refreshToken: "RT-9", validUntil: NEW_END }, mayBeOpen: [NEW_END] },
      ),
    ]);
  });

  it("each try of the change of the note adds the instant that was read before it", async () => {
    let atExchange: unknown = null;
    const w = await giveWorld({
      exchange: (world) => {
        atExchange = docIn(world);
        return exchanged();
      },
    });
    let readings = -1;
    const paste: Answer = (asked) => {
      readings = 0;
      return typeof good === "function" ? good(asked) : good;
    };
    w.beforeNow = () => {
      if (readings < 0) return;
      readings += 1;
      // The first reading is for the note, the second one is in the first try of its change.
      if (readings !== 2) return;
      saveAsOther(w.setup, (doc) => doc, SB1_BANK);
      w.clock.at = "2026-03-11T11:00:00.000Z";
    };
    expect((await runGive(w, [paste, "1", "1", "y"])).code).toBe(0);
    expect(atExchange).toEqual(docB(PLAIN, {}, { mayBeOpen: [NEW_NOTE] }));
  });

  it("a claim and a login that are left over do not stop give, and are replaced", async () => {
    const left = { refreshToken: "RT-8", validUntil: "2026-03-30T10:00:00.000Z" };
    const rest = { unlinked: left, mayBeOpen: [left.validUntil] };
    const refreshing = { claim: OTHER_CLAIM, until: CLAIM_END };
    const w = await giveWorld({ doc: docB(PLAIN, {}, { ...rest, refreshing }) });
    expect((await runGive(w)).code).toBe(0);
    // The end of the login that was left over stays until it has passed.
    expect(sorted(docIn(w))).toEqual({
      ...renewed(newId(w)),
      mayBeOpen: [END, left.validUntil],
    });
  });

  it("the end of the earlier access is kept only when it has a refresh token and is not over", async () => {
    const cases = [
      { doc: docB(PLAIN, { refreshToken: null }), at: "2026-03-11T10:00:00.000Z" },
      { doc: docB(), at: END },
    ];
    for (const { doc, at } of cases) {
      const w = await giveWorld({ doc, at });
      const ran = await runGive(w);
      expect(docIn(w)).toMatchObject({ current: { refreshToken: "RT-9" }, mayBeOpen: [] });
      expect(ran.out.filter((line) => line.includes("may last"))).toEqual([]);
      expect(ran.code).toBe(0);
    }
  });

  it("an empty document of the other route counts as empty", async () => {
    const w = await firstWorld({ doc: { current: null, toEnd: [], mayBeOpen: [] } });
    expect((await runGive(w)).code).toBe(0);
    expect(docIn(w)).toMatchObject({ route: "sb1", current: { refreshToken: "RT-9" } });
  });

  it("a second renewal takes the first one out of use and gives another id", async () => {
    const w = await giveWorld();
    await runGive(w);
    const first = newId(w);
    w.clock.at = "2026-03-12T10:00:00.000Z";
    const ran = await runGive(w);
    expect(newId(w)).not.toBe(first);
    expect(shown(ran)).toEqual([
      CAN_END,
      ...OPENED,
      said("usable until 2026-04-01 12:00"),
      ...linked(),
      lasts(SB1_BANK, NEW_SHOWN),
    ]);
    expect(ran.code).toBe(0);
  });
});
