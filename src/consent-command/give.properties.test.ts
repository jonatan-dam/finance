// T074 consent command: property test over sequences of `give` for a bank that starts without a consent
// (src/consent-command/SPEC.md § Invariants, "The command"). Every run gets generated accounts, pasted texts
// and answers, and at most one disturbance: saves that fail or conflict for a while, a stop signal, null or an
// exception from a question, or the end of the process around any one question or request. The answers of the
// aggregator can fail too, also after it has opened or ended the session. A run after a crash uses the store
// that the crash left. Deterministic: fast-check with a fixed seed.
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  allowSaves,
  type Asked,
  BANK,
  CODE,
  failSaves,
  give,
  OVERVIEW_END,
  QUESTION_END,
  type Ran,
  REDIRECT,
  type Reply,
  reply,
  saveAsOther,
  stored,
  TIMEOUT,
  withStore,
  world,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
import { readBankConsent } from "./index.js";

afterEach(removeTempDirs);

const RUNS = 150;
const SEED = 74_074;
/** Every run opens real files and SQLite databases, so the property has a time limit of its own. */
const LIMIT = 120_000;
const DAY = 24 * 60 * 60 * 1000;

// ---- Generated runs ----

const accountArb = fc.record({
  uid: fc.constantFrom("a", "b", "c", null),
  currency: fc.constantFrom("NOK", "NOK", "NOK", "EUR"),
  name: fc.constantFrom("NAME-ONE", "NAME-TWO", null),
  numberEnd: fc.constantFrom("Q111", "Q222", null),
  matchKey: fc.constantFrom("match-1", "match-2", null),
});

const disturbanceArb = fc.oneof(
  fc.constant({ kind: "none" as const, at: 0, when: "before" as const, length: 0 }),
  fc.record({
    kind: fc.constantFrom("storage", "conflict", "stop", "crash", "crash", "null", "throw"),
    /** The question or request around which it happens, counted from 0 (POST /auth). */
    at: fc.integer({ min: 0, max: 7 }),
    when: fc.constantFrom("before", "after"),
    /** For failing saves: over how many questions and requests it lasts. */
    length: fc.integer({ min: 1, max: 3 }),
  }),
);

const often = <const T extends string | number>(usual: T, ...others: T[]) =>
  fc.oneof({ weight: 6, arbitrary: fc.constant(usual) }, fc.constantFrom(...others));

const runArb = fc.record({
  days: fc.constantFrom(0, 0, 1, 40, 100),
  auth: often("ok", "500", "wrong address"),
  wrongTexts: often(0, 1, 2, 3),
  paste: often("good", "refused"),
  exchange: often("ok", "400", "gone", "500", "opened, 500", "opened, time-out", "opened, no JSON"),
  /** The session's length in days, at most what was asked for. */
  length: often(90, 1, 30),
  accounts: fc.array(accountArb, { maxLength: 4 }),
  questions: fc.array(fc.constantFrom("1", "1", "2", "s", "x", ""), { maxLength: 6 }),
  overviews: fc.array(fc.constantFrom("n", "?", "y"), { maxLength: 2 }),
  ending: often("ok", "500", "ended, time-out"),
  disturbance: disturbanceArb,
});
type Run = typeof runArb extends fc.Arbitrary<infer T> ? T : never;

// ---- One run ----

type State = {
  readonly w: World;
  /** Every consent id that was `current`. */
  readonly ids: Set<string>;
  /** Sessions that are only covered by `mayBeOpen`, because the app never learned or stored their id. */
  readonly lost: Set<string>;
  count: number;
};

const SAME = (doc: unknown): unknown => doc;

async function runOnce(s: State, run: Run): Promise<Ran> {
  const { w } = s;
  const n = (s.count += 1);
  w.clock.at = new Date(Date.parse(w.clock.at) + run.days * DAY).toISOString();
  const { agg, setup } = w;
  agg.address = run.auth === "wrong address" ? "http://bank.example/" : "https://bank.example/";
  const id = `session-${String(n)}`;
  agg.planInstead({
    id,
    accounts: run.accounts.map((a) =>
      account(
        a.uid === null ? null : `uid-${String(n)}-${a.uid}`,
        a.name,
        a.numberEnd,
        a.matchKey,
        a.currency,
      ),
    ),
    end: new Date(Date.parse(w.clock.at) + run.length * DAY).toISOString(),
  });
  const notNoted: string[] = [];
  const opened = (answer: Reply) => (): Reply => {
    agg.openNext();
    return answer;
  };
  const exchange: Record<Run["exchange"], () => Reply | undefined> = {
    ok: () => undefined,
    "400": () => reply(400),
    gone: () => reply(400, { error: "GONE_A" }),
    "500": () => reply(500),
    "opened, 500": opened(reply(500)),
    "opened, time-out": opened(TIMEOUT),
    "opened, no JSON": opened(reply(200, "no JSON")),
  };
  agg.on = {
    auth: () => (run.auth === "500" ? reply(500) : undefined),
    exchange: () => {
      const end = agg.attempts.at(-1)?.end ?? "";
      if (!stored(setup).doc.mayBeOpen.includes(end)) notNoted.push(end);
      return exchange[run.exchange]();
    },
    end: (sessionId) => {
      if (run.ending === "500") return reply(500);
      if (run.ending === "ok") return undefined;
      agg.open.delete(sessionId);
      return TIMEOUT;
    },
  };

  const d = run.disturbance;
  const questions = [...run.questions];
  const overviews = [...run.overviews];
  let pasted = 0;
  let moment = 0;
  const answer = ({ prompt, hidden, state }: Asked): string | null => {
    if (moment === d.at && d.kind === "null") return null;
    if (moment === d.at && d.kind === "throw") throw new Error("synthetic exception");
    if (hidden) {
      pasted += 1;
      if (pasted <= run.wrongTexts) return "wrong";
      return `${REDIRECT}?state=${state}&${run.paste === "good" ? `code=${CODE}` : "error=x"}`;
    }
    // When the prepared answers are used up, these end the questions.
    if (prompt.endsWith(QUESTION_END)) return questions.shift() ?? "s";
    if (prompt.endsWith(OVERVIEW_END)) return overviews.shift() ?? "y";
    throw new Error("a prompt that the SPEC does not have");
  };

  const before = stored(setup);
  const ran = await give(w, [], {
    answer,
    moment: (m) => {
      moment = m.n;
      if (m.when === d.when && m.n === d.at) {
        if (d.kind === "crash") return "crash";
        if (d.kind === "stop") w.signal.stopped = true;
        if (d.kind === "storage") failSaves(setup);
        if (d.kind === "conflict")
          w.beforeNow = () => {
            saveAsOther(setup, SAME);
          };
      }
      if (m.when === d.when && m.n === d.at + d.length) {
        if (d.kind === "storage") allowSaves(setup);
        if (d.kind === "conflict") w.beforeNow = null;
      }
      return undefined;
    },
  });
  w.signal.stopped = false;
  w.beforeNow = null;
  allowSaves(setup);
  expect(notNoted, "POST /sessions before mayBeOpen was saved").toEqual([]);
  await checkInvariants(s, run, ran, before, id);
  return ran;
}

async function checkInvariants(
  s: State,
  run: Run,
  ran: Ran,
  before: ReturnType<typeof stored>,
  newSession: string,
): Promise<void> {
  const { w } = s;
  const now = Date.parse(w.clock.at);
  const after = stored(w.setup);
  const { current, toEnd } = after.doc;

  // Exit codes: 1 means no request and no change; 0 that everything is done.
  if (ran.code === null) expect(run.disturbance.kind).toBe("crash");
  else expect([0, 1, 2]).toContain(ran.code);
  if (ran.code === 1) {
    expect(ran.calls).toEqual([]);
    expect(after).toEqual(before);
  } else if (ran.code !== null) {
    const left = toEnd.filter(({ validUntil }) => Date.parse(validUntil) > now);
    expect(ran.code === 0).toBe(current !== null && left.length === 0);
  }
  expect(ran.calls.filter((call) => call === "POST /sessions").length).toBeLessThanOrEqual(1);

  // current changes only in step 8: after `y`, to the new session, with an id that was never used.
  if (before.doc.current !== null) expect(after.doc).toEqual(before.doc);
  else if (current !== null) {
    expect(ran.prompts.at(-1)?.endsWith(OVERVIEW_END)).toBe(true);
    expect(current.sessionId).toBe(newSession);
    expect(s.ids.has(current.id)).toBe(false);
    s.ids.add(current.id);
  }

  // What imports read is never a session that is to be ended, and has no account or uid twice.
  expect(toEnd.map(({ sessionId }) => sessionId)).not.toContain(current?.sessionId);
  const read = await withStore(w.setup, (store) =>
    readBankConsent(store.consents, BANK, ["acc-003", "acc-004"]),
  );
  if (!read.ok) throw new Error(`readBankConsent gave ${read.error.kind}`);
  expect(read.value.consent?.id).toBe(current?.id);
  const { links } = read.value;
  expect(links.length > 0).toBe(current !== null);
  expect(new Set(links.map(({ accountId }) => accountId)).size).toBe(links.length);
  expect(new Set(links.map(({ uid }) => uid)).size).toBe(links.length);

  // No unknown session: `give` of the helper has checked that the store covers every open one.
  const open = [...w.agg.open].filter(([, end]) => Date.parse(end) > now).map(([id]) => id);
  const known = new Set([current?.sessionId, ...toEnd.map(({ sessionId }) => sessionId)]);
  const clean =
    run.disturbance.kind === "none" &&
    run.auth !== "500" &&
    (run.exchange === "ok" || run.exchange === "400" || run.exchange === "gone") &&
    run.ending === "ok";
  if (clean && ran.code !== 1)
    expect(open.filter((id) => !s.lost.has(id))).toEqual(
      current === null || Date.parse(current.validUntil) <= now ? [] : [current.sessionId],
    );
  for (const id of open) if (!known.has(id)) s.lost.add(id);
}

describe("Invariants: sequences of give", () => {
  it(
    "no unknown session, no change of current outside step 8, exit codes, one exchange after its note, and no secret on a line",
    async () => {
      const seen = new Map<string, number>();
      const count = (what: string): void => {
        seen.set(what, (seen.get(what) ?? 0) + 1);
      };
      await fc.assert(
        fc.asyncProperty(fc.array(runArb, { minLength: 1, maxLength: 4 }), async (runs) => {
          const w = await world({ sessions: [] });
          const s: State = { w, ids: new Set(), lost: new Set(), count: 0 };
          for (const run of runs) {
            const ran = await runOnce(s, run);
            count(`exit ${String(ran.code)}`);
            count(run.disturbance.kind);
            if (ran.calls.some((call) => call.startsWith("DELETE"))) count("ended a session");
            if (ran.said.some((line) => line.includes("not saved: conflict")))
              count("gave conflict");
            if (ran.said.some((line) => line.includes("not saved: storage"))) count("gave storage");
            if (s.lost.size > 0) count("a session that the app cannot end");
            if (ran.code === 0 && s.count > 1) count("a consent after an earlier try");
          }
          removeTempDirs();
        }),
        { seed: SEED, numRuns: RUNS },
      );
      // Each kind has happened, so no part of the property is empty.
      for (const what of [
        "exit 0",
        "exit 1",
        "exit 2",
        "exit null",
        "none",
        "storage",
        "conflict",
        "stop",
        "crash",
        "null",
        "throw",
        "ended a session",
        "gave conflict",
        "gave storage",
        "a session that the app cannot end",
        "a consent after an earlier try",
      ])
        expect(seen.get(what) ?? 0, what).toBeGreaterThan(0);
    },
    LIMIT,
  );
});
