// T075 and T077 consent command: two `give` runs for one bank at the same time, each with its own open store
// (src/consent-command/SPEC.md § Give and renew step 8; acceptance criterion CC12). `takeTurns` of the helper
// lets them take turns at questions. `give` of the helper checks around every question and request of both runs
// that the store covers every session that is open at the fake aggregator.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  type Answer,
  BANK,
  currentOf,
  doing,
  give,
  good,
  NOT_CHANGED,
  refused,
  RENEWAL_DAY,
  renewalWorld,
  saveAsOther,
  type SessionPlan,
  stored,
  takeTurns,
  world,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";

afterEach(removeTempDirs);

type Name = "a" | "b";
const CONFLICT = `${BANK}: not saved: conflict`;
/** The sessions in the order of the exchanges. Each has one account, with the match key of the earlier link. */
const PLANS: readonly SessionPlan[] = ["S-8", "S-9"].map((id) => ({
  id,
  accounts: [account(`uid-of-${id}`, "CARD", "1111", "m1")],
}));
const EARLIER = currentOf([{ accountId: "acc-003", uid: "u1", matchKey: "m1" }]);
/** The paste, the question and the overview. */
const ANSWERS: readonly Answer[] = [good, "1", "y"];

/** Every order in which `a` and `b` can answer this many questions each. */
function orders(a: number, b: number): Name[][] {
  if (a === 0 && b === 0) return [[]];
  const first = a > 0 ? orders(a - 1, b).map((rest): Name[] => ["a", ...rest]) : [];
  const second = b > 0 ? orders(a, b - 1).map((rest): Name[] => ["b", ...rest]) : [];
  return [...first, ...second];
}
const places = (order: readonly Name[], name: Name): number[] =>
  order.flatMap((n, i) => (n === name ? [i] : []));

/** The bank before the two runs. */
const STARTS: readonly (readonly [string, () => Promise<World>])[] = [
  ["a first consent", () => world({ sessions: PLANS })],
  ["a renewal", () => renewalWorld({ sessions: PLANS, doc: { current: EARLIER } })],
  [
    "a renewal of an expired consent",
    () =>
      renewalWorld({
        sessions: PLANS,
        doc: { current: { ...EARLIER, validUntil: RENEWAL_DAY } },
        open: {},
      }),
  ],
];

describe("CC12 two runs that both get a session", () => {
  for (const [name, start] of STARTS)
    it(`${name}: in every order the first to confirm becomes current, the other gives conflict, and no other session is open`, async () => {
      const all = orders(ANSWERS.length, ANSWERS.length);
      expect(all).toHaveLength(20);
      /** Which run ended the session of the one that lost. */
      const endedBy = { winner: 0, loser: 0 };
      for (const order of all) {
        const w = await start();
        const ran = await takeTurns(w, { a: { answers: ANSWERS }, b: { answers: ANSWERS } }, order);
        // The last answer of the whole order is the overview of the run that comes too late.
        const lost = order.at(-1) ?? "a";
        const won = lost === "a" ? "b" : "a";
        const label = `${order.join("")}: ${won} wins`;
        // The first paste opens S-8, the other one S-9.
        const [ours, other] =
          (places(order, won)[0] ?? 0) < (places(order, lost)[0] ?? 0)
            ? ["S-8", "S-9"]
            : ["S-9", "S-8"];

        expect(ran[won].code, label).toBe(0);
        expect(ran[won].said, label).toEqual([]);
        expect(ran[lost].code, label).toBe(2);
        expect(ran[lost].said, label).toEqual([CONFLICT, NOT_CHANGED]);
        const { current, ...rest } = stored(w.setup).doc;
        expect(rest, label).toEqual({ toEnd: [], mayBeOpen: [] });
        expect(current?.sessionId, label).toBe(ours);
        expect(current?.links, label).toEqual([
          { accountId: "acc-003", uid: `uid-of-${ours}`, matchKey: "m1" },
        ]);
        expect([...w.agg.open.keys()], label).toEqual([ours]);

        const ending = `DELETE ${other}`;
        expect(
          w.agg.calls.filter((call) => call === ending),
          label,
        ).toHaveLength(1);
        endedBy[ran[won].calls.includes(ending) ? "winner" : "loser"] += 1;
        removeTempDirs();
      }
      expect(endedBy.winner).toBeGreaterThan(0);
      expect(endedBy.loser).toBeGreaterThan(0);
    }, 60_000);
});

describe("CC25 another process has revoked the consent in use, but has not ended its session", () => {
  it("at the last answer of a renewal: conflict, both sessions are ended, no GET, and there is no consent", async () => {
    const w = await renewalWorld({ sessions: PLANS, doc: { current: EARLIER } });
    const last = doing(() => {
      const { sessionId, validUntil } = EARLIER;
      saveAsOther(w.setup, (doc) => ({
        ...doc,
        current: null,
        toEnd: [...doc.toEnd, { sessionId, validUntil }],
      }));
    }, "y");
    const ran = await give(w, [good, "1", last]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-8", "DELETE S-1"]);
    expect(ran.said).toEqual([CONFLICT, NOT_CHANGED]);
    expect(ran.doc).toEqual(emptyDoc());
    expect([...w.agg.open.keys()]).toEqual([]);
  });
});

describe("CC12 another command has ended the new session and removed it from toEnd during the linking", () => {
  for (const [name, start, before] of [
    ["a first consent", () => world({ sessions: PLANS }), null],
    ["a renewal", () => renewalWorld({ sessions: PLANS, doc: { current: EARLIER } }), EARLIER],
  ] as const)
    it(`${name}: conflict, nothing is ended twice, and what was in use stays`, async () => {
      // `b` is refused at the bank, and its step 9 ends the session that `a` is linking.
      for (const order of [
        ["a", "b", "a", "a"],
        ["a", "a", "b", "a"],
      ] as const) {
        const w = await start();
        const ran = await takeTurns(
          w,
          { a: { answers: ANSWERS }, b: { answers: [refused] } },
          order,
        );
        expect(ran.b.calls).toEqual(["POST /auth", "DELETE S-8"]);
        expect(ran.a.code).toBe(2);
        expect(ran.a.calls).toEqual(["POST /auth", "POST /sessions"]);
        expect(ran.a.said).toEqual([CONFLICT, NOT_CHANGED]);
        expect(stored(w.setup).doc).toEqual({ ...emptyDoc(), current: before });
        expect([...w.agg.open.keys()]).toEqual(before === null ? [] : ["S-1"]);
      }
    });
});
