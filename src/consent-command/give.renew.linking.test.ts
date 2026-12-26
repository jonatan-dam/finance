// T075 and T077 consent command: linking at a renewal (src/consent-command/SPEC.md § Linking, "Details of a renewal"
// and "Details of a changed link"; acceptance criteria CC7 for the suggestions and CC8 for a link that changes). Prompts are compared as whole
// texts. In most tests the consent of G1 is stored before the run: acc-003 has the match key m1, acc-004 has m2.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyDoc, type StoredLink } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  type Answer,
  BANK,
  CHANGED_END,
  currentOf,
  doing,
  failSaves,
  give,
  good,
  NOT_CHANGED,
  OVERVIEW_END,
  QUESTION_END,
  type Ran,
  renewalWorld,
  suggestedEnd,
  U3,
  U4,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";

afterEach(removeTempDirs);

const link = (accountId: string, uid: string, matchKey: string | null): StoredLink => ({
  accountId,
  uid,
  matchKey,
});
const CARD = "account 1: CARD …1111";
const SAVINGS = "account 2: SAVINGS …2222";

/** A question with these configured accounts left, and its suggestion or null. */
const question = (label: string, ids: readonly string[], suggestion: string | null): string =>
  [
    label,
    ...ids.map((id, i) => `  ${String(i + 1)} ${id}`),
    suggestion === null ? QUESTION_END : suggestedEnd(suggestion),
  ].join("\n");
const overview = (...lines: string[]): string => [...lines, OVERVIEW_END].join("\n");
const changedOverview = (...lines: string[]): string => [...lines, CHANGED_END].join("\n");
const BOTH = ["acc-003", "acc-004"];

type Setting = {
  readonly accounts: readonly JsonObject[];
  /** The links of the earlier consent; those of G1 by default. */
  readonly links?: readonly StoredLink[];
  readonly config?: (doc: JsonObject) => void;
};

/** A renewal with these accounts in the answer. The paste is not part of `prompts`. */
async function renewal(
  { accounts, ...setting }: Setting,
  answers: readonly Answer[],
): Promise<{ readonly ran: Ran; readonly prompts: readonly string[] }> {
  const w = await renewalWorld({ ...setting, sessions: [{ id: "S-2", accounts }] });
  const ran = await give(w, [good, ...answers]);
  expect(ran.asked.slice(1).every(({ hidden }) => !hidden)).toBe(true);
  return { ran, prompts: ran.prompts.slice(1) };
}

const linksOf = (ran: Ran): string[] =>
  (ran.doc.current?.links ?? []).map((l) => `${l.accountId} ${l.uid} ${String(l.matchKey)}`).sort();

/** The new consent is saved with these links, and everything is done. */
function expectSaved(ran: Ran, ...links: string[]): void {
  expect(ran.code).toBe(0);
  expect(ran.doc.current?.sessionId).toBe("S-2");
  expect(linksOf(ran)).toEqual(links);
}

/** The accounts of session 2 in the order of session 1: CARD (m1), then SAVINGS (m2). */
const IN_ORDER = [U4, U3];

/** A config with acc-009 as the first account of the bank. */
const withFirst = (doc: JsonObject): void => {
  const accounts = doc.accounts as JsonObject[];
  accounts.unshift({ ...accounts.at(-1), id: "acc-009" });
};

describe("CC7 a suggestion", () => {
  it("is the account whose earlier link has the same match key, in either order of the answer", async () => {
    const same = await renewal({ accounts: IN_ORDER }, ["", "", "y"]);
    expect(same.prompts).toEqual([
      question(CARD, BOTH, "acc-003"),
      question(SAVINGS, ["acc-004"], "acc-004"),
      overview(`${CARD} -> acc-003`, `${SAVINGS} -> acc-004`),
    ]);
    expectSaved(same.ran, "acc-003 u4 m1", "acc-004 u3 m2");

    const other = await renewal({ accounts: [U3, U4] }, ["", "", "y"]);
    expect(other.prompts.slice(0, 2)).toEqual([
      question("account 1: SAVINGS …2222", BOTH, "acc-004"),
      question("account 2: CARD …1111", ["acc-003"], "acc-003"),
    ]);
    expectSaved(other.ran, "acc-003 u4 m1", "acc-004 u3 m2");
  });

  it("does not follow the name or the number end", async () => {
    const accounts = [account("u4", "SAVINGS", "2222", "m1")];
    const { prompts } = await renewal({ accounts }, ["", "yes"]);
    expect(prompts[0]).toBe(question("account 1: SAVINGS …2222", BOTH, "acc-003"));
  });

  it("is taken by an answer of white space only", async () => {
    const { ran } = await renewal({ accounts: IN_ORDER }, [" \t", "\r", "y"]);
    expectSaved(ran, "acc-003 u4 m1", "acc-004 u3 m2");
  });

  it("is not taken when the answer is a number or s, and a wrong answer asks again with it", async () => {
    const { ran, prompts } = await renewal({ accounts: IN_ORDER }, [
      "acc-003",
      "0",
      "2",
      "s",
      "yes",
    ]);
    expect(prompts.slice(0, 4)).toEqual([
      ...Array<string>(3).fill(question(CARD, BOTH, "acc-003")),
      question(SAVINGS, ["acc-003"], null),
    ]);
    expectSaved(ran, "acc-004 u4 m1");
  });

  it("comes back after n at the overview, whatever was answered before", async () => {
    const answers = ["2", "1", "n", "", "", "y"];
    const { ran, prompts } = await renewal({ accounts: IN_ORDER }, answers);
    expect(prompts.slice(3)).toEqual([
      question(CARD, BOTH, "acc-003"),
      question(SAVINGS, ["acc-004"], "acc-004"),
      overview(`${CARD} -> acc-003`, `${SAVINGS} -> acc-004`),
    ]);
    expectSaved(ran, "acc-003 u4 m1", "acc-004 u3 m2");
  });

  it("is given for an account that is delivered twice with one uid, which counts once", async () => {
    const twice = [U4, U4, U3];
    const { ran, prompts } = await renewal({ accounts: twice }, ["", "", "y"]);
    expect(prompts.slice(0, 2)).toEqual([
      question(CARD, BOTH, "acc-003"),
      question("account 3: SAVINGS …2222", ["acc-004"], "acc-004"),
    ]);
    expect(ran.said).toEqual([`${BANK}: 1 accounts without an id`]);
  });
});

describe("CC7 no suggestion, and an empty answer asks again", () => {
  const one = [U4];
  const cases: readonly (readonly [string, Setting])[] = [
    ["the account has no match key", { accounts: [account("u4", "CARD", "1111", null)] }],
    [
      "the account and an earlier link both have no match key",
      {
        accounts: [account("u4", "CARD", "1111", null)],
        links: [link("acc-003", "u1", null), link("acc-004", "u2", "m2")],
      },
    ],
    ["no earlier link has the match key", { accounts: [account("u4", "CARD", "1111", "m9")] }],
    [
      "two earlier links have the match key",
      {
        accounts: one,
        links: [link("acc-003", "u1", "m1"), link("acc-004", "u2", "m1")],
      },
    ],
    [
      "two accounts of the answer have the match key",
      { accounts: [U4, account("u5", "OTHER", "5555", "m1")] },
    ],
    [
      "an account in another currency has the match key too",
      { accounts: [U4, account("u5", "EURO", "5555", "m1", "EUR")] },
    ],
    [
      "the earlier link is of an account that is not in the config any more",
      { accounts: one, links: [link("acc-009", "u1", "m1"), link("acc-004", "u2", "m2")] },
    ],
    [
      "the earlier link is of an account that now belongs to another bank",
      { accounts: one, links: [link("acc-001", "u1", "m1"), link("acc-004", "u2", "m2")] },
    ],
  ];
  for (const [name, setting] of cases)
    it(name, async () => {
      const { ran, prompts } = await renewal(setting, ["", " ", null]);
      expect(prompts).toEqual(Array<string>(3).fill(question(CARD, BOTH, null)));
      expect(ran.doc.current?.sessionId).toBe("S-1");
    });

  it("the configured account is linked already", async () => {
    const { prompts } = await renewal({ accounts: IN_ORDER }, ["2", "", null]);
    expect(prompts).toEqual([
      question(CARD, BOTH, "acc-003"),
      question(SAVINGS, ["acc-003"], null),
      question(SAVINGS, ["acc-003"], null),
    ]);
  });
});

describe("CC8 a link that changes is saved only after yes", () => {
  it("a dropped link: every other answer than yes and n shows the same overview again", async () => {
    const wrong = ["y", "", "Yes", "YES", "ye", "yess", "yes yes", "Y", "s", "1"];
    const { ran, prompts } = await renewal({ accounts: [U4] }, ["", ...wrong, "yes"]);
    const shown = changedOverview(
      `${CARD} -> acc-003`,
      "not linked: acc-004",
      "changed: acc-004 is not linked any more",
    );
    expect(prompts.slice(1)).toEqual(Array<string>(wrong.length + 1).fill(shown));
    expectSaved(ran, "acc-003 u4 m1");
  });

  it("white space around yes is ignored", async () => {
    const { ran } = await renewal({ accounts: [U4] }, ["", " yes\t"]);
    expectSaved(ran, "acc-003 u4 m1");
  });

  it("an account that is skipped, and a link to an account with another match key", async () => {
    const accounts = [account("u8", "NEW", "8888", "m8"), U3];
    const { ran, prompts } = await renewal({ accounts }, ["1", "s", "y", "yes"]);
    const shown = changedOverview(
      "account 1: NEW …8888 -> acc-003",
      "not linked: acc-004",
      "changed: acc-003 is linked to another account than before",
      "changed: acc-004 is not linked any more",
    );
    expect(prompts.slice(2)).toEqual([shown, shown]);
    expectSaved(ran, "acc-003 u8 m8");
  });

  it("the changed lines come in config order, not in that of the answer or of the earlier links", async () => {
    const setting: Setting = {
      accounts: IN_ORDER,
      links: [
        link("acc-004", "u2", "m2"),
        link("acc-009", "u9", "m9"),
        link("acc-003", "u1", "m1"),
      ],
      config: withFirst,
    };
    const { ran, prompts } = await renewal(setting, ["3", "2", "yes"]);
    expect(prompts[2]).toBe(
      changedOverview(
        `${CARD} -> acc-004`,
        `${SAVINGS} -> acc-003`,
        "not linked: acc-009",
        "changed: acc-009 is not linked any more",
        "changed: acc-003 is linked to another account than before",
        "changed: acc-004 is linked to another account than before",
      ),
    );
    expectSaved(ran, "acc-003 u3 m2", "acc-004 u4 m1");
  });

  it("an earlier link without a match key that is dropped still needs yes", async () => {
    const links = [link("acc-003", "u1", "m1"), link("acc-004", "u2", null)];
    const { prompts } = await renewal({ accounts: [U4], links }, ["", "y", "yes"]);
    expect(prompts[1]).toBe(
      changedOverview(
        `${CARD} -> acc-003`,
        "not linked: acc-004",
        "changed: acc-004 is not linked any more",
      ),
    );
  });

  it("n starts the questions again, and an overview without a change then asks for y", async () => {
    const { ran, prompts } = await renewal({ accounts: IN_ORDER }, ["", "s", "n", "", "", "y"]);
    expect(prompts[2]?.endsWith(`\n${CHANGED_END}`)).toBe(true);
    expect(prompts[5]).toBe(overview(`${CARD} -> acc-003`, `${SAVINGS} -> acc-004`));
    expectSaved(ran, "acc-003 u4 m1", "acc-004 u3 m2");
  });

  it("an expired earlier consent needs yes too", async () => {
    const validUntil = "2026-04-01T00:00:00.000Z";
    const w = await renewalWorld({
      sessions: [{ id: "S-2", accounts: [U4] }],
      doc: { current: { ...currentOf(), validUntil } },
      open: {},
    });
    const ran = await give(w, [good, "", "y", "yes"]);
    expect(ran.prompts.at(-1)).toContain("changed: acc-004 is not linked any more");
    expectSaved(ran, "acc-003 u4 m1");
  });
});

describe("CC8 no link changes: y saves", () => {
  it("yes asks again, and the overview has no changed line", async () => {
    const { ran, prompts } = await renewal({ accounts: IN_ORDER }, ["", "", "yes", "", "y"]);
    const shown = overview(`${CARD} -> acc-003`, `${SAVINGS} -> acc-004`);
    expect(prompts.slice(2)).toEqual([shown, shown, shown]);
    expectSaved(ran, "acc-003 u4 m1", "acc-004 u3 m2");
  });

  it("an account that had no link before gets one, or stays without one", async () => {
    const links = [link("acc-003", "u1", "m1")];
    const linked = await renewal({ accounts: IN_ORDER, links }, ["", "1", "y"]);
    expect(linked.prompts[2]).toBe(overview(`${CARD} -> acc-003`, `${SAVINGS} -> acc-004`));
    expectSaved(linked.ran, "acc-003 u4 m1", "acc-004 u3 m2");
    const without = await renewal({ accounts: IN_ORDER, links }, ["", "s", "y"]);
    expect(without.prompts[2]).toBe(overview(`${CARD} -> acc-003`, "not linked: acc-004"));
    expectSaved(without.ran, "acc-003 u4 m1");
  });

  it("an earlier link of an account that is no longer configured for the bank", async () => {
    for (const gone of ["acc-009", "acc-001"]) {
      const links = [link("acc-003", "u1", "m1"), link(gone, "u2", "m2")];
      const { ran, prompts } = await renewal({ accounts: [U4], links }, ["", "y"]);
      expect(prompts[1]).toBe(overview(`${CARD} -> acc-003`, "not linked: acc-004"));
      expectSaved(ran, "acc-003 u4 m1");
    }
  });

  it("one of the two match keys is null, or both are: the overview shows the link, without a changed line", async () => {
    const noKey = account("u4", "CARD", "1111", null);
    for (const [before, delivered] of [
      ["m1", noKey],
      [null, U4],
      [null, noKey],
    ] as const) {
      const links = [link("acc-003", "u1", before)];
      const { ran, prompts } = await renewal({ accounts: [delivered], links }, ["1", "y"]);
      expect(prompts[1]).toBe(overview(`${CARD} -> acc-003`, "not linked: acc-004"));
      expectSaved(ran, `acc-003 u4 ${delivered === noKey ? "null" : "m1"}`);
    }
  });
});

describe("CC8 a known match key tells that an account without one is another account", () => {
  const changed = (id: string): string => `changed: ${id} is linked to another account than before`;
  /** An account of the answer without a match key. */
  const NO_KEY = account("u8", "NEW", "8888", null);
  const NEW = "account 1: NEW …8888";
  const SECOND = "account 2: CARD …1111";
  const ONE = [link("acc-003", "u1", "m1")];

  /** After `answers` the overview has these lines, `y` shows it again, and `yes` saves. */
  async function needsYes(
    setting: Setting,
    answers: readonly Answer[],
    ...shown: string[]
  ): Promise<Ran> {
    const { ran, prompts } = await renewal(setting, [...answers, "y", "yes"]);
    const text = changedOverview(...shown);
    expect(prompts.slice(-2)).toEqual([text, text]);
    expect(ran.code).toBe(0);
    expect(ran.doc.current?.sessionId).toBe("S-2");
    return ran;
  }

  it("rule 2: the earlier key is that of an account that is linked to another configured account", async () => {
    // acc-004 had no link, so it has no line of its own.
    await needsYes(
      { accounts: [NO_KEY, U4], links: ONE },
      ["1", "1"],
      `${NEW} -> acc-003`,
      `${SECOND} -> acc-004`,
      changed("acc-003"),
    );
  });

  it("rule 2: the earlier key is that of an account that is skipped, after or before the linked one", async () => {
    await needsYes(
      { accounts: [NO_KEY, U4], links: ONE },
      ["1", "s"],
      `${NEW} -> acc-003`,
      "not linked: acc-004",
      changed("acc-003"),
    );
    await needsYes(
      { accounts: [U4, NO_KEY], links: ONE },
      ["s", "1"],
      "account 2: NEW …8888 -> acc-003",
      "not linked: acc-004",
      changed("acc-003"),
    );
  });

  it("rule 2: the earlier key is that of an account that is not asked about, because no configured account is left", async () => {
    const accounts = [NO_KEY, account("u9", "OTHER", "9999", "m9"), U4];
    const ran = await needsYes(
      { accounts, links: ONE },
      ["1", "1"],
      `${NEW} -> acc-003`,
      "account 2: OTHER …9999 -> acc-004",
      changed("acc-003"),
    );
    // The paste, two questions and the overview twice.
    expect(ran.asked).toHaveLength(5);
  });

  it("rule 2: the earlier key is that of an account in another currency", async () => {
    await needsYes(
      { accounts: [NO_KEY, account("u5", "EURO", "5555", "m1", "EUR")], links: ONE },
      ["1"],
      `${NEW} -> acc-003`,
      "not linked: acc-004",
      changed("acc-003"),
    );
  });

  it("rule 2: an account with a repeated uid does not count, so y saves", async () => {
    const accounts = [NO_KEY, account("u8", "CARD", "1111", "m1")];
    const { ran, prompts } = await renewal({ accounts, links: ONE }, ["1", "y"]);
    expect(prompts[1]).toBe(overview(`${NEW} -> acc-003`, "not linked: acc-004"));
    expectSaved(ran, "acc-003 u8 null");
  });

  it("rule 3: the key was that of another configured account, which now has another one or no link", async () => {
    const links = [link("acc-003", "u1", "m1"), link("acc-004", "u2", null)];
    // acc-003 gets m9 (rule 1), and acc-004 gets m1 (rule 3).
    await needsYes(
      { accounts: [account("u9", "OTHER", "9999", "m9"), U4], links },
      ["1", "1"],
      "account 1: OTHER …9999 -> acc-003",
      `${SECOND} -> acc-004`,
      changed("acc-003"),
      changed("acc-004"),
    );
    await needsYes(
      { accounts: [U4], links },
      ["2"],
      `${CARD} -> acc-004`,
      "not linked: acc-003",
      "changed: acc-003 is not linked any more",
      changed("acc-004"),
    );
  });

  it("rule 3: a key that only an account outside the config had gives no line, and y saves", async () => {
    for (const gone of ["acc-009", "acc-001"]) {
      const links = [link(gone, "u1", "m1"), link("acc-004", "u2", null)];
      const { ran, prompts } = await renewal({ accounts: [U4], links }, ["2", "y"]);
      expect(prompts[1]).toBe(overview(`${CARD} -> acc-004`, "not linked: acc-003"));
      expectSaved(ran, "acc-004 u4 m1");
    }
  });

  it("rules 2 and 3 hold as written when two accounts have the same key", async () => {
    // Two earlier links had m1: acc-003 keeps the key, and acc-004 has none now.
    await needsYes(
      {
        accounts: [NO_KEY, U4],
        links: [link("acc-003", "u1", "m1"), link("acc-004", "u2", "m1")],
      },
      ["2", "1"],
      `${NEW} -> acc-004`,
      `${SECOND} -> acc-003`,
      changed("acc-004"),
    );
    // Two accounts of the answer have m1: acc-003 keeps the key, and acc-004 had none before.
    await needsYes(
      {
        accounts: [U4, account("u5", "TWIN", "5555", "m1")],
        links: [link("acc-003", "u1", "m1"), link("acc-004", "u2", null)],
      },
      ["1", "1"],
      `${CARD} -> acc-003`,
      "account 2: TWIN …5555 -> acc-004",
      changed("acc-004"),
    );
  });

  it("a null key and no known key at another account: no line, also when other keys are there", async () => {
    // Before: m1 and none. Now: none and m9, and m1 is nowhere in the answer.
    const links = [link("acc-003", "u1", "m1"), link("acc-004", "u2", null)];
    const accounts = [NO_KEY, account("u9", "OTHER", "9999", "m9")];
    const { ran, prompts } = await renewal({ accounts, links }, ["1", "1", "y"]);
    expect(prompts[2]).toBe(overview(`${NEW} -> acc-003`, "account 2: OTHER …9999 -> acc-004"));
    expectSaved(ran, "acc-003 u8 null", "acc-004 u9 m9");
  });
});

describe("CC10 a renewal that is not saved leaves the earlier consent as it was", () => {
  const unchanged = { ...emptyDoc(), current: currentOf() };

  it("null at each question and at both forms of the overview, and zero links", async () => {
    for (const [answers, reason] of [
      [[null], "stopped"],
      [["", null], "stopped"],
      [["", "", null], "stopped"],
      [["", "s", null], "stopped"],
      [["", "s", "y", null], "stopped"],
      [["s", "s"], "not-linked"],
    ] as const) {
      const { ran } = await renewal({ accounts: IN_ORDER }, answers);
      expect(ran.code).toBe(2);
      expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-2"]);
      expect(ran.said).toEqual([`${BANK}: not linked: ${reason}`, NOT_CHANGED]);
      expect(ran.doc).toEqual(unchanged);
    }
  });

  it("the save of step 8 fails after y and after yes: the earlier session is not ended", async () => {
    for (const answers of [
      ["", "", "y"],
      ["", "s", "yes"],
    ]) {
      const w = await renewalWorld({ sessions: [{ id: "S-2", accounts: IN_ORDER }] });
      const last = doing(() => {
        failSaves(w.setup);
      }, answers.at(-1) ?? null);
      const ran = await give(w, [good, ...answers.slice(0, -1), last]);
      expect(ran.code).toBe(2);
      expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-2"]);
      expect(ran.said[0]).toBe(`${BANK}: not saved: storage`);
      expect(ran.said.at(-1)).toBe(NOT_CHANGED);
      expect(ran.doc.current).toEqual(currentOf());
      expect([...w.agg.open.keys()]).toEqual(["S-1"]);
    }
  });
});
