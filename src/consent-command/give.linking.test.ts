// T074 consent command: linking the accounts of the new session (src/consent-command/SPEC.md § Linking;
// acceptance criterion CC6). Prompts are compared as whole texts. `give` of the helper checks after every run
// that no name, number end, uid or match key is on a line of `out` or `err`.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  type Answer,
  BANK,
  doing,
  give,
  good,
  NOT_CHANGED,
  NOW,
  PASTE_PROMPT,
  type Ran,
  U1,
  U2,
  world,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";

afterEach(removeTempDirs);

const CARD = "account 1: CARD …1111";
const SAVINGS = "account 2: SAVINGS …2222";
const question = (label: string, ...ids: string[]): string =>
  [label, ...ids.map((id, i) => `  ${String(i + 1)} ${id}`), "a number links, s skips: "].join(
    "\n",
  );
const overview = (...lines: string[]): string => [...lines, "y saves, n starts again: "].join("\n");
const Q1 = question(CARD, "acc-003", "acc-004");

/** A run with these accounts in the answer; the paste is not part of `prompts`. */
async function linking(
  accounts: readonly JsonObject[],
  answers: readonly Answer[],
  end?: string,
): Promise<{ ran: Ran; w: World; prompts: readonly string[] }> {
  const w = await world({
    sessions: [{ id: "S-1", accounts, ...(end === undefined ? {} : { end }) }],
  });
  const ran = await give(w, [good, ...answers]);
  expect(ran.prompts[0]).toBe(PASTE_PROMPT);
  expect(ran.asked.slice(1).every(({ hidden }) => !hidden)).toBe(true);
  return { ran, w, prompts: ran.prompts.slice(1) };
}

const linksOf = (ran: Ran): string[] =>
  (ran.doc.current?.links ?? []).map((l) => `${l.accountId} ${l.uid} ${String(l.matchKey)}`).sort();

/** Nothing was linked: exit 2, the session ended, nothing stored. */
function expectNoLinks({ ran, w }: { ran: Ran; w: World }, reason: string): void {
  expect(ran.code).toBe(2);
  expect(ran.said.slice(-2)).toEqual([`${BANK}: not linked: ${reason}`, NOT_CHANGED]);
  expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
  expect(ran.doc).toEqual(emptyDoc());
  expect(w.agg.open.size).toBe(0);
}

describe("CC6 the questions and the overview", () => {
  it("two accounts: one question each with the accounts that are left, then the overview", async () => {
    const { ran, prompts } = await linking([U1, U2], ["2", "1", "y"]);
    expect(ran.code).toBe(0);
    expect(prompts).toEqual([
      Q1,
      question(SAVINGS, "acc-003"),
      overview(`${CARD} -> acc-004`, `${SAVINGS} -> acc-003`),
    ]);
    expect(linksOf(ran)).toEqual(["acc-003 u2 m2", "acc-004 u1 m1"]);
  });

  it("a skipped account keeps its configured accounts in the list, and the overview names what is not linked", async () => {
    const { ran, prompts } = await linking([U1, U2], ["s", "2", "y"]);
    expect(ran.code).toBe(0);
    expect(prompts).toEqual([
      Q1,
      question(SAVINGS, "acc-003", "acc-004"),
      overview(`${SAVINGS} -> acc-004`, "not linked: acc-003"),
    ]);
    expect(linksOf(ran)).toEqual(["acc-004 u2 m2"]);
    expect(ran.out.slice(-2)).toEqual([`${BANK}: acc-003 not linked`, `${BANK}: acc-004 linked`]);
  });

  it("several configured accounts that are not linked are named on one line, in config order", async () => {
    const w = await world({
      sessions: [{ id: "S-1", accounts: [U1] }],
      config: (doc) => {
        const accounts = doc.accounts as JsonObject[];
        accounts.unshift({ ...accounts.at(-1), id: "acc-009" });
      },
    });
    const ran = await give(w, [good, "2", "y"]);
    expect(ran.prompts.slice(1)).toEqual([
      question(CARD, "acc-009", "acc-003", "acc-004"),
      overview(`${CARD} -> acc-003`, "not linked: acc-009, acc-004"),
    ]);
  });

  it("no question for an account once every configured account is linked", async () => {
    const third = account("u3", "THIRD", "3333", "m3");
    const { ran, prompts } = await linking([U1, U2, third], ["1", "1", "y"]);
    expect(ran.code).toBe(0);
    expect(prompts).toEqual([
      Q1,
      question(SAVINGS, "acc-004"),
      overview(`${CARD} -> acc-003`, `${SAVINGS} -> acc-004`),
    ]);
  });

  it("an account without a name, a number or both shows no name and no number", async () => {
    const accounts = [
      account("u1", null, "1111", null),
      account("u2", "SAVINGS", null, "m2"),
      account("u3", null, null, null),
    ];
    const { ran, prompts } = await linking(accounts, ["1", "s", "1", "y"]);
    expect(prompts).toEqual([
      question("account 1: no name …1111", "acc-003", "acc-004"),
      question("account 2: SAVINGS no number", "acc-004"),
      question("account 3: no name no number", "acc-004"),
      overview("account 1: no name …1111 -> acc-003", "account 3: no name no number -> acc-004"),
    ]);
    expect(linksOf(ran)).toEqual(["acc-003 u1 null", "acc-004 u3 null"]);
  });

  it("two accounts with the same match key get no suggestion: an empty answer asks again", async () => {
    const same = account("u2", "SAVINGS", "2222", "m1");
    const { ran, prompts } = await linking([U1, same], ["", "1", "", "1", "y"]);
    expect(ran.code).toBe(0);
    expect(prompts.slice(0, 4)).toEqual([
      Q1,
      Q1,
      question(SAVINGS, "acc-004"),
      question(SAVINGS, "acc-004"),
    ]);
  });
});

describe("CC6 answers", () => {
  it("anything but a number of the list or s asks the same question again", async () => {
    const wrong = [
      "",
      " ",
      "0",
      "3",
      "01",
      "1.0",
      "+1",
      "-1",
      "1 2",
      "S",
      "y",
      "n",
      "acc-003",
      "１",
    ];
    const { ran, prompts } = await linking([U1], [...wrong, "2", "y"]);
    expect(prompts.slice(0, -1)).toEqual(Array<string>(wrong.length + 1).fill(Q1));
    expect(linksOf(ran)).toEqual(["acc-004 u1 m1"]);
  });

  it("the number of an account that is linked already is not in the list any more", async () => {
    const { ran, prompts } = await linking([U1, U2], ["1", "2", "1", "y"]);
    expect(prompts.slice(1, 3)).toEqual(Array(2).fill(question(SAVINGS, "acc-004")));
    expect(linksOf(ran)).toEqual(["acc-003 u1 m1", "acc-004 u2 m2"]);
  });

  it("anything but y or n at the overview shows it again", async () => {
    const wrong = ["", "Y", "yes", "N", "no", "s", "1", "j"];
    const { ran, prompts } = await linking([U1], ["1", ...wrong, "y"]);
    const shown = overview(`${CARD} -> acc-003`, "not linked: acc-004");
    expect(prompts.slice(1)).toEqual(Array<string>(wrong.length + 1).fill(shown));
    expect(ran.code).toBe(0);
  });

  it("white space around an answer is ignored", async () => {
    const { ran } = await linking([U1, U2], [" 2\t", "\ts ", " y\r"]);
    expect(ran.code).toBe(0);
    expect(linksOf(ran)).toEqual(["acc-004 u1 m1"]);
  });

  it("n starts the questions again, with every configured account in the list and no earlier link", async () => {
    const { ran, prompts } = await linking([U1, U2], ["1", "1", "n", "s", "1", "y"]);
    expect(prompts.slice(3)).toEqual([
      Q1,
      question(SAVINGS, "acc-003", "acc-004"),
      overview(`${SAVINGS} -> acc-003`, "not linked: acc-004"),
    ]);
    expect(linksOf(ran)).toEqual(["acc-003 u2 m2"]);
  });

  it("zero links, also after n, give not-linked without an overview", async () => {
    const first = await linking([U1, U2], ["s", "s"]);
    expectNoLinks(first, "not-linked");
    expect(first.prompts).toHaveLength(2);
    expectNoLinks(await linking([U1], ["1", "n", "s"]), "not-linked");
  });
});

describe("CC6 accounts that are left out", () => {
  const EURO = account("u5", "EURO", "5555", "m5", "EUR");
  const NO_ID = account(null, "NO ID", "6666", "m6");

  it("another currency, no uid and the uid of an earlier one are counted before the first question", async () => {
    // The adapter leaves out an account without a uid, so it takes no number.
    const accounts = [EURO, NO_ID, U1, { ...U2, uid: "u1" }, { ...EURO, uid: "u6" }, NO_ID, U2];
    const { ran, prompts } = await linking(accounts, ["1", "1", "y"]);
    expect(ran.code).toBe(0);
    expect(ran.said).toEqual([
      `${BANK}: 2 accounts in another currency`,
      `${BANK}: 3 accounts without an id`,
    ]);
    const place = (text: string): number => ran.timeline.findIndex((line) => line.startsWith(text));
    expect(place(`err ${BANK}: 2 accounts in another currency`)).toBeGreaterThan(-1);
    expect(place(`err ${BANK}: 2 accounts in another currency`)).toBeLessThan(place("ask account"));
    expect(place(`err ${BANK}: 3 accounts without an id`)).toBeLessThan(place("ask account"));
    expect(prompts.slice(0, 2)).toEqual([
      question("account 2: CARD …1111", "acc-003", "acc-004"),
      question("account 5: SAVINGS …2222", "acc-004"),
    ]);
    // Of two accounts with one uid, the first is used.
    expect(linksOf(ran)).toEqual(["acc-003 u1 m1", "acc-004 u2 m2"]);
  });

  it("no account in NOK: nothing-to-link after the counts, without a question", async () => {
    for (const [accounts, counts] of [
      [[EURO], [`${BANK}: 1 accounts in another currency`]],
      [[NO_ID], [`${BANK}: 1 accounts without an id`]],
      [[], []],
    ] as const) {
      const run = await linking(accounts, []);
      expectNoLinks(run, "nothing-to-link");
      expect(run.ran.said.slice(0, -2)).toEqual(counts);
    }
  });

  it("a session whose end has passed, or is now: nothing-to-link, and it is dropped without a request", async () => {
    for (const end of ["2026-02-28T10:00:00.000Z", NOW]) {
      const { ran, prompts } = await linking([EURO, U1], [], end);
      expect(ran.code).toBe(2);
      expect(prompts).toEqual([]);
      expect(ran.said).toEqual([
        `${BANK}: 1 accounts in another currency`,
        `${BANK}: not linked: nothing-to-link`,
        NOT_CHANGED,
      ]);
      expect(ran.calls).toEqual(["POST /auth", "POST /sessions"]);
      expect(ran.doc).toEqual(emptyDoc());
    }
  });

  it("a session that ends one millisecond after now can be linked", async () => {
    const { ran } = await linking([U1], ["1", "y"], "2026-03-01T10:00:00.001Z");
    expect(ran.code).toBe(0);
    expect(linksOf(ran)).toEqual(["acc-003 u1 m1"]);
  });

  it("a session whose end passes during the linking gives conflict, and is dropped without a request", async () => {
    const w = await world({
      sessions: [{ id: "S-1", accounts: [U1], end: "2026-03-01T10:05:00.000Z" }],
    });
    const late = doing(() => {
      w.clock.at = "2026-03-01T10:05:00.000Z";
    }, "y");
    const ran = await give(w, [good, "1", late]);
    expect(ran.code).toBe(2);
    expect(ran.said).toEqual([`${BANK}: not saved: conflict`, NOT_CHANGED]);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions"]);
    expect(ran.doc).toEqual(emptyDoc());
  });
});
