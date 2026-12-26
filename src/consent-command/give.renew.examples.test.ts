// T075 consent command: a renewal with `give` (src/consent-command/SPEC.md § Give and renew, "Details (T075)",
// § Synthetic examples › The command; acceptance criteria CC21 for G2 to G4, G7 and G13 to G15, CC7 for what
// imports read during a renewal, and CC27). Each example runs after a real G1. `give` of the helper also checks
// after every run that no session was open that the store did not cover, and that every line has a form of the
// SPEC and no secret.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyDoc, type StoredCurrent } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  ADDRESS,
  type Answer,
  BANK,
  CAN_END,
  CHANGED_END,
  currentOf,
  doing,
  END,
  END_2,
  END_2_SHOWN,
  END_SHOWN,
  give,
  good,
  NOT_ACTIVE,
  NOT_CHANGED,
  OPEN_THIS,
  OVERVIEW_END,
  QUESTION_END,
  refused,
  RENEWAL_DAY,
  renewalWorld,
  reply,
  SESSION_1,
  SESSION_2,
  SESSION_3,
  type SessionPlan,
  statusReply,
  suggestedEnd,
  U1,
  U4,
  withStore,
  world,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
import { type BankConsent, readBankConsent } from "./index.js";

afterEach(removeTempDirs);

const S1 = { sessionId: "S-1", validUntil: END };
const RENEWED = ["POST /auth", "POST /sessions", "DELETE S-1", "GET S-2"];
const LINKED = [`${BANK}: acc-003 linked`, `${BANK}: acc-004 linked`];
const lines = (...parts: string[]): string => parts.join("\n");

/** A world after a real G1, on the day of the renewal; the next exchanges open `next`. */
async function afterG1(
  ...next: SessionPlan[]
): Promise<{ readonly w: World; readonly first: StoredCurrent }> {
  const w = await world({ sessions: [SESSION_1, ...next] });
  const { code, doc } = await give(w, [good, "1", "1", "y"]);
  if (code !== 0 || doc.current === null) throw new Error("G1 did not give a consent");
  w.clock.at = RENEWAL_DAY;
  return { w, first: doc.current };
}

/** What imports read now. */
async function imports(w: World): Promise<BankConsent> {
  const read = await withStore(w.setup, (store) =>
    readBankConsent(store.consents, BANK, ["acc-003", "acc-004"]),
  );
  if (!read.ok) throw new Error(`readBankConsent gave ${read.error.kind}`);
  return read.value;
}

const linksOf = (current: StoredCurrent | null): string[] =>
  (current?.links ?? []).map((l) => `${l.accountId} ${l.uid} ${String(l.matchKey)}`).sort();
const G2_LINKS = ["acc-003 u4 m1", "acc-004 u3 m2"];

describe("CC21 a renewal", () => {
  it("G2: the suggestions follow the match key, the old session is ended, and the new one is checked", async () => {
    const { w, first } = await afterG1(SESSION_2);
    const ran = await give(w, [good, "", "", "y"]);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(RENEWED);
    expect(ran.out).toEqual([
      CAN_END,
      OPEN_THIS,
      ADDRESS,
      `${BANK}: usable until ${END_2_SHOWN}`,
      ...LINKED,
    ]);
    expect(ran.said).toEqual([]);
    expect(ran.prompts.slice(1)).toEqual([
      lines("account 1: SAVINGS …2222", "  1 acc-003", "  2 acc-004", suggestedEnd("acc-004")),
      lines("account 2: CARD …1111", "  1 acc-003", suggestedEnd("acc-003")),
      lines(
        "account 1: SAVINGS …2222 -> acc-004",
        "account 2: CARD …1111 -> acc-003",
        OVERVIEW_END,
      ),
    ]);
    const { current, ...rest } = ran.doc;
    expect(rest).toEqual({ toEnd: [], mayBeOpen: [] });
    expect(current).toMatchObject({ sessionId: "S-2", validUntil: END_2 });
    expect(current?.id).toMatch(/^[0-9a-f]{32}$/);
    expect(current?.id).not.toBe(first.id);
    expect(linksOf(current)).toEqual(G2_LINKS);
    expect([...w.agg.open.keys()]).toEqual(["S-2"]);
  });

  it("G3: null while linking ends the new session, and the earlier consent stays", async () => {
    const { w, first } = await afterG1(SESSION_2);
    const ran = await give(w, [good, null]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-2"]);
    expect(ran.said).toEqual([`${BANK}: not linked: stopped`, NOT_CHANGED]);
    expect(ran.out.slice(3)).toEqual([`${BANK}: usable until ${END_SHOWN}`, ...LINKED]);
    expect(ran.doc).toEqual({ ...emptyDoc(), current: first });
    expect([...w.agg.open.keys()]).toEqual(["S-1"]);
  });

  it("G4: the old session cannot be ended; the next give ends it and the one after it", async () => {
    const { w } = await afterG1(SESSION_2, SESSION_3);
    w.agg.on.end = () => reply(500);
    const second = await give(w, [good, "", "", "y"]);
    expect(second.code).toBe(2);
    expect(second.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
    expect(second.said).toEqual([`${BANK}: ending a session failed: server-error 500`]);
    expect(second.out.slice(3)).toEqual([
      `${BANK}: usable until ${END_2_SHOWN}`,
      ...LINKED,
      `${BANK}: sessions still to be ended: 1`,
    ]);
    expect(second.doc.current?.sessionId).toBe("S-2");
    expect(linksOf(second.doc.current)).toEqual(G2_LINKS);
    expect(second.doc.toEnd).toEqual([S1]);

    w.agg.on = {};
    w.clock.at = "2026-05-21T10:00:00.000Z";
    const third = await give(w, [good, "", "", "y"]);
    expect(third.code).toBe(0);
    expect(third.calls).toEqual([
      "POST /auth",
      "POST /sessions",
      "DELETE S-1",
      "DELETE S-2",
      "GET S-3",
    ]);
    expect(third.said).toEqual([]);
    expect(third.doc.current?.sessionId).toBe("S-3");
    expect(linksOf(third.doc.current)).toEqual(["acc-003 u6 m1", "acc-004 u7 m2"]);
    expect(third.doc.toEnd).toEqual([]);
    expect([...w.agg.open.keys()]).toEqual(["S-3"]);
  });

  it("G7: a link that is dropped is saved after yes, not after y", async () => {
    const { w } = await afterG1({ id: "S-2", accounts: [U4] });
    const ran = await give(w, [good, "", "y", "yes"]);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(RENEWED);
    const overview = lines(
      "account 1: CARD …1111 -> acc-003",
      "not linked: acc-004",
      "changed: acc-004 is not linked any more",
      CHANGED_END,
    );
    expect(ran.prompts.slice(2)).toEqual([overview, overview]);
    expect(ran.out.slice(-2)).toEqual([`${BANK}: acc-003 linked`, `${BANK}: acc-004 not linked`]);
    expect(linksOf(ran.doc.current)).toEqual(["acc-003 u4 m1"]);
  });

  it("G13: two links that are swapped are both named, and saved after yes", async () => {
    const { w } = await afterG1(SESSION_2);
    const ran = await give(w, [good, "1", "", "1", "y", "yes"]);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(RENEWED);
    const second = lines("account 2: CARD …1111", "  1 acc-004", QUESTION_END);
    const overview = lines(
      "account 1: SAVINGS …2222 -> acc-003",
      "account 2: CARD …1111 -> acc-004",
      "changed: acc-003 is linked to another account than before",
      "changed: acc-004 is linked to another account than before",
      CHANGED_END,
    );
    expect(ran.prompts.slice(2)).toEqual([second, second, overview, overview]);
    expect(linksOf(ran.doc.current)).toEqual(["acc-003 u3 m2", "acc-004 u4 m1"]);
  });

  it("G14: an expired consent gives the same suggestions, and its session is dropped without a request", async () => {
    const { w, first } = await afterG1(SESSION_2);
    w.clock.at = "2026-06-01T10:00:00.000Z";
    const ran = await give(w, [good, "", "", "y"]);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions"]);
    expect(ran.out).toEqual([
      OPEN_THIS,
      ADDRESS,
      `${BANK}: usable until 2026-08-30 12:00`,
      ...LINKED,
    ]);
    expect(ran.said).toEqual([]);
    expect(ran.doc.current?.id).not.toBe(first.id);
    expect(linksOf(ran.doc.current)).toEqual(G2_LINKS);
    expect(ran.doc.toEnd).toEqual([]);
  });

  it("G15: the new session is not active after the old one was ended: reported, exit 2, and it stays in use", async () => {
    const { w } = await afterG1(SESSION_2);
    w.agg.on.check = () => statusReply("REVOKED", END_2);
    const ran = await give(w, [good, "", "", "y"]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(RENEWED);
    expect(ran.said).toEqual([NOT_ACTIVE]);
    expect(ran.out.slice(3)).toEqual([`${BANK}: usable until ${END_2_SHOWN}`, ...LINKED]);
    expect(ran.doc.current?.sessionId).toBe("S-2");
    expect(linksOf(ran.doc.current)).toEqual(G2_LINKS);
    expect(ran.doc.toEnd).toEqual([]);
  });
});

describe("CC21 a match key that moves to another configured account (T077)", () => {
  const other = (id: string): string => `changed: ${id} is linked to another account than before`;
  /** Session 2, whose first account has no match key. */
  const NEXT: SessionPlan = { id: "S-2", accounts: [account("u3", "SAVINGS", "2222", null), U4] };

  it("G16: the key of acc-003 goes to acc-004: both are named, by rule 2 and by rule 3", async () => {
    const first: SessionPlan = {
      id: "S-1",
      accounts: [U1, account("u2", "SAVINGS", "2222", null)],
    };
    const w = await world({ sessions: [first, NEXT] });
    expect((await give(w, [good, "1", "1", "y"])).code).toBe(0);
    w.clock.at = RENEWAL_DAY;
    const ran = await give(w, [good, "1", "1", "y", "yes"]);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(RENEWED);
    expect(ran.prompts.some((prompt) => prompt.includes("empty links"))).toBe(false);
    const shown = lines(
      "account 1: SAVINGS …2222 -> acc-003",
      "account 2: CARD …1111 -> acc-004",
      other("acc-003"),
      other("acc-004"),
      CHANGED_END,
    );
    expect(ran.prompts.slice(3)).toEqual([shown, shown]);
    expect(linksOf(ran.doc.current)).toEqual(["acc-003 u3 null", "acc-004 u4 m1"]);
  });

  it("G17: the account with the key of acc-003 is skipped: acc-003 is named, by rule 2", async () => {
    const w = await world({ sessions: [SESSION_1, NEXT] });
    const first = await give(w, [good, "1", "s", "y"]);
    expect(linksOf(first.doc.current)).toEqual(["acc-003 u1 m1"]);
    w.clock.at = RENEWAL_DAY;
    const ran = await give(w, [good, "1", "s", "y", "yes"]);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(RENEWED);
    expect(ran.prompts.some((prompt) => prompt.includes("empty links"))).toBe(false);
    const shown = lines(
      "account 1: SAVINGS …2222 -> acc-003",
      "not linked: acc-004",
      other("acc-003"),
      CHANGED_END,
    );
    expect(ran.prompts.slice(3)).toEqual([shown, shown]);
    expect(linksOf(ran.doc.current)).toEqual(["acc-003 u3 null"]);
  });
});

describe("CC7 what imports read during a renewal", () => {
  it("the earlier consent until the last answer, then the new id and uids for the same accounts", async () => {
    const { w, first } = await afterG1(SESSION_2);
    const seen: Record<string, BankConsent> = {};
    const reading =
      (name: string, answer: Answer): Answer =>
      async (asked) => {
        seen[name] = await imports(w);
        return typeof answer === "function" ? answer(asked) : answer;
      };
    w.agg.on.exchange = async () => {
      seen.exchange = await imports(w);
      return w.agg.openNext();
    };
    w.agg.on.end = async () => {
      seen.ending = await imports(w);
      w.agg.open.delete("S-1");
      return reply(200);
    };
    const ran = await give(w, [
      reading("paste", good),
      reading("first question", ""),
      reading("second question", ""),
      reading("overview", "y"),
    ]);
    expect(ran.code).toBe(0);
    const earlier = {
      consent: { id: first.id, validUntil: new Date(END) },
      links: [
        { accountId: "acc-003", uid: "u1" },
        { accountId: "acc-004", uid: "u2" },
      ],
    };
    const renewed = {
      consent: { id: ran.doc.current?.id, validUntil: new Date(END_2) },
      links: [
        { accountId: "acc-003", uid: "u4" },
        { accountId: "acc-004", uid: "u3" },
      ],
    };
    expect(seen).toEqual({
      paste: earlier,
      exchange: earlier,
      "first question": earlier,
      "second question": earlier,
      overview: earlier,
      ending: renewed,
    });
    expect(await imports(w)).toEqual(renewed);
    expect(renewed.consent.id).not.toBe(earlier.consent.id);
  });
});

/** How often the line is on `out`, and the line after it. */
function told(out: readonly string[]): {
  readonly times: number;
  readonly next: string | undefined;
} {
  const times = out.filter((line) => line === CAN_END).length;
  return { times, next: times === 0 ? undefined : out[out.indexOf(CAN_END) + 1] };
}
const ONCE = { times: 1, next: OPEN_THIS };
const NEVER = { times: 0, next: undefined };

describe("CC27 telling the user that an approval can end the consent in use", () => {
  it("a consent that ends one millisecond after now: once, directly before the address", async () => {
    const validUntil = "2026-05-20T10:00:00.001Z";
    const w = await renewalWorld({ doc: { current: { ...currentOf(), validUntil } } });
    expect(told((await give(w, [refused])).out)).toEqual(ONCE);
  });

  it("a consent that ends now, or has ended before: not written", async () => {
    for (const validUntil of [
      RENEWAL_DAY,
      "2026-05-20T09:59:59.999Z",
      "2020-01-01T00:00:00.000Z",
    ]) {
      const w = await renewalWorld({ doc: { current: { ...currentOf(), validUntil } }, open: {} });
      const ran = await give(w, [refused]);
      expect(ran.out[0]).toBe(OPEN_THIS);
      expect(told(ran.out)).toEqual(NEVER);
    }
  });

  it("the time at the start of the command counts, also when the consent ends during POST /auth", async () => {
    const w = await renewalWorld();
    w.agg.on.auth = () => {
      w.clock.at = END;
      return undefined;
    };
    expect(told((await give(w, [refused])).out)).toEqual(ONCE);
  });

  it("once per run, also after three unusable texts and after n at the overview", async () => {
    expect(told((await give(await renewalWorld(), ["x", "x", "x"])).out)).toEqual(ONCE);
    const again = await give(await renewalWorld(), [good, "", "", "n", "", "", "y"]);
    expect(told(again.out)).toEqual(ONCE);
  });

  it("a first give does not write it, also with a session left over", async () => {
    const toEnd = [{ sessionId: "S-0", validUntil: END }];
    for (const doc of [emptyDoc(), { ...emptyDoc(), toEnd, mayBeOpen: [END] }]) {
      const ran = await give(await world({ doc }), [refused]);
      expect(ran.out[0]).toBe(OPEN_THIS);
      expect(told(ran.out)).toEqual(NEVER);
    }
  });

  it("a renewal whose POST /auth fails, or gives an address that is not printed, does not write it", async () => {
    for (const break_ of [
      (w: World) => (w.agg.on.auth = () => reply(500)),
      (w: World) => (w.agg.on.auth = () => reply(200, {})),
      (w: World) => (w.agg.address = "http://bank.example/approve"),
      (w: World) => (w.agg.address = "https://user@bank.example/approve"),
    ]) {
      const w = await renewalWorld();
      break_(w);
      const ran = await give(w, []);
      expect(ran.code).toBe(2);
      expect(ran.calls).toEqual(["POST /auth"]);
      expect(ran.said[0]).toMatch(/^bank-b: start failed: /);
      expect(ran.out).toEqual([`${BANK}: usable until ${END_SHOWN}`, ...LINKED]);
      expect(ran.doc).toEqual({ ...emptyDoc(), current: currentOf() });
    }
  });

  it("the line about imports that were not changed is still the last one on stderr when a renewal ends early", async () => {
    const stop = (w: World) =>
      doing(() => {
        w.signal.stopped = true;
      }, good);
    for (const answer of [() => refused, stop]) {
      const w = await renewalWorld();
      const ran = await give(w, [answer(w)]);
      expect(ran.code).toBe(2);
      expect(told(ran.out)).toEqual(ONCE);
      expect(ran.said.at(-1)).toBe(NOT_CHANGED);
      expect(ran.doc).toEqual({ ...emptyDoc(), current: currentOf() });
    }
  });
});
