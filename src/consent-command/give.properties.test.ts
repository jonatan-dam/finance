// T074, T075 and T077 consent command: property test over sequences of commands for a bank that starts without a
// consent: `give`, with renewals of a consent that is usable or has expired, `status`, `status --check`, `revoke`
// and `revoke --forget` (src/consent-command/SPEC.md § Invariants, "The command"). Every `give` gets generated accounts, pasted texts and answers, and at most one disturbance:
// saves that fail or conflict for a while, a stop signal, null or an exception from a question, or the end of
// the process around any one question or request. The answers of the aggregator can fail too, also after it has
// opened or ended the session. The
// other four get saves that fail or conflict, a stop signal, an exception from a request, or the end of the process
// around a request. A run after a crash uses the store that the crash left. Deterministic: fast-check with a fixed seed.
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { StoredCurrent } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  allowSaves,
  type Asked,
  BANK,
  CHANGED_END,
  CODE,
  failSaves,
  give,
  OVERVIEW_END,
  QUESTION_END,
  type Ran,
  REDIRECT,
  run as runCommand,
  type Reply,
  reply,
  saveAsOther,
  statusReply,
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

const RUNS = 600;
const SEED = 75_075;
/** Every run opens real files and SQLite databases, so the property has a time limit of its own. */
const LIMIT = 120_000;
const DAY = 24 * 60 * 60 * 1000;

// ---- Generated runs ----

const accountArb = fc.record({
  uid: fc.constantFrom("a", "b", "c", null),
  currency: fc.constantFrom("NOK", "NOK", "NOK", "EUR"),
  name: fc.constantFrom("NAME-ONE", "NAME-TWO", null),
  numberEnd: fc.constantFrom("Q111", "Q222", null),
  matchKey: fc.constantFrom("match-1", "match-1", "match-2", "match-3", null, null),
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
  fc.oneof({ weight: 10, arbitrary: fc.constant(usual) }, fc.constantFrom(...others));

const runArb = fc.record({
  days: fc.constantFrom(0, 0, 1, 40, 100),
  /** A stop signal that has come before the start is the one cause of exit code 1 here. */
  start: often("ok", "stopped"),
  auth: often("ok", "500", "wrong address"),
  wrongTexts: often(0, 1, 2, 3),
  paste: often("good", "refused"),
  exchange: often("ok", "400", "gone", "500", "opened, 500", "opened, time-out", "opened, no JSON"),
  /** The session's length in days, at most what was asked for. 0 and -1: it has ended when the linking starts. */
  length: often(90, 1, 30, 0, -1),
  accounts: fc.array(accountArb, { maxLength: 4 }),
  questions: fc.array(fc.constantFrom("1", "1", "2", "s", "x", "", ""), { maxLength: 6 }),
  /** The answer to every later question; without it few consents would be renewed. */
  otherQuestions: fc.constantFrom("1", "1", "1", "s"),
  overviews: fc.array(fc.constantFrom("n", "?", "y", "yes"), { maxLength: 2 }),
  ending: often("ok", "500", "ended, time-out"),
  check: fc.constantFrom("ok", "ok", "ok", "REVOKED", "gone", "500", "no JSON"),
  disturbance: disturbanceArb,
});
type Run = typeof runArb extends fc.Arbitrary<infer T> ? T : never;

const COMMANDS = {
  status: ["status"],
  "status --check": ["status", "--check"],
  revoke: ["revoke", BANK],
  "revoke --forget": ["revoke", "--forget", BANK],
} as const;

/** One of the four commands that ask nothing. */
const otherArb = fc.record({
  command: fc.constantFrom(...(Object.keys(COMMANDS) as (keyof typeof COMMANDS)[])),
  days: fc.constantFrom(0, 0, 1, 40, 100),
  start: often("ok", "stopped"),
  ending: often("ok", "500", "ended, time-out"),
  check: fc.constantFrom("ok", "ok", "ok", "REVOKED", "gone", "500", "no JSON"),
  disturbance: fc.oneof(
    fc.constant({ kind: "none" as const, at: 0, when: "before" as const, length: 0 }),
    fc.record({
      kind: fc.constantFrom("storage", "conflict", "stop", "crash", "throw"),
      /** The request around which it happens. -1: failing saves begin before the command. */
      at: fc.integer({ min: -1, max: 2 }),
      when: fc.constantFrom("before", "after"),
      /** How many saves another process makes, for "conflict"; 3 use up the tries of a change. */
      length: fc.integer({ min: 1, max: 4 }),
    }),
  ),
});
type Other = typeof otherArb extends fc.Arbitrary<infer T> ? T : never;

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
/** The last line of a question with a suggestion. */
const SUGGESTED = /\na number links, s skips, empty links acc-00[34]: $/;

/** The aggregator's answers to `DELETE` and `GET`. */
function endAndCheck(
  w: World,
  { ending, check }: Pick<Run, "ending" | "check">,
): World["agg"]["on"] {
  const checks: Record<Run["check"], () => Reply | undefined> = {
    ok: () => undefined,
    REVOKED: () => statusReply("REVOKED", w.clock.at),
    gone: () => reply(400, { error: "GONE_A" }),
    "500": () => reply(500),
    "no JSON": () => reply(200, "no JSON"),
  };
  return {
    end: (sessionId) => {
      if (ending === "500") return reply(500);
      if (ending === "ok") return undefined;
      w.agg.open.delete(sessionId);
      return TIMEOUT;
    },
    check: () => checks[check](),
  };
}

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
    ...endAndCheck(w, run),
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
    if (prompt.endsWith(QUESTION_END) || SUGGESTED.test(prompt))
      return questions.shift() ?? run.otherQuestions;
    if (prompt.endsWith(CHANGED_END)) return overviews.shift() ?? "yes";
    if (prompt.endsWith(OVERVIEW_END)) return overviews.shift() ?? "y";
    throw new Error("a prompt that the SPEC does not have");
  };

  const before = stored(setup);
  let last: string | null = null;
  w.signal.stopped = run.start === "stopped";
  const ran = await give(w, [], {
    answer: (asked) => (last = answer(asked)),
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
  await checkInvariants(s, run, ran, before, id, last);
  return ran;
}

/** The accounts of the answer that count: with a uid, and without those that repeat one. */
const deliveredIn = (run: Run): Run["accounts"] =>
  run.accounts.filter(
    ({ uid }, i) => uid !== null && run.accounts.findIndex((a) => a.uid === uid) === i,
  );

/** Why an earlier link needs `yes`: it is dropped, or one of the three rules of "Details of a changed link". */
function linkChanges(before: StoredCurrent | null, after: StoredCurrent, run: Run): string[] {
  const earlier = before?.links ?? [];
  return earlier.flatMap(({ accountId, matchKey: had }) => {
    const now = after.links.find((link) => link.accountId === accountId);
    if (now === undefined) return ["a link that is dropped"];
    const has = now.matchKey;
    if (had !== null && has !== null) return had === has ? [] : ["rule 1"];
    if (had !== null) {
      // The uid in the store is `uid-<count>-<uid of the generated account>`.
      const others = deliveredIn(run).filter(({ uid }) => !now.uid.endsWith(`-${String(uid)}`));
      return others.some(({ matchKey }) => matchKey === had) ? ["rule 2"] : [];
    }
    const others = earlier.filter((link) => link.accountId !== accountId);
    return has !== null && others.some(({ matchKey }) => matchKey === has) ? ["rule 3"] : [];
  });
}

/** One run of `status`, `status --check`, `revoke` or `revoke --forget`, and its own invariants. */
async function runOther(s: State, o: Other): Promise<Ran> {
  const { w } = s;
  const { agg, setup } = w;
  const d = o.disturbance;
  w.clock.at = new Date(Date.parse(w.clock.at) + o.days * DAY).toISOString();
  agg.on = endAndCheck(w, o);
  const before = stored(setup);
  const disturb = (): void => {
    if (d.kind === "stop") w.signal.stopped = true;
    if (d.kind === "storage") failSaves(setup);
    if (d.kind !== "conflict" || o.command === "status") return;
    let left = d.length;
    w.beforeNow = () => {
      if (left === 0 || stored(setup).revision === 0) return;
      left -= 1;
      saveAsOther(setup, SAME);
    };
  };
  w.signal.stopped = o.start === "stopped";
  if (d.at === -1 && d.kind !== "stop") disturb();
  const ran = await runCommand(w, COMMANDS[o.command], {
    moment: (m) => {
      if (m.when !== d.when || m.n !== d.at) return undefined;
      if (d.kind === "crash") return "crash";
      if (d.kind === "throw") throw new Error("synthetic exception");
      disturb();
      return undefined;
    },
  });
  w.signal.stopped = false;
  w.beforeNow = null;
  allowSaves(setup);

  const after = stored(setup);
  const { current, toEnd } = after.doc;
  const isCheck = o.command === "status --check";
  if (ran.code === null) expect(d.kind).toBe("crash");
  else expect(ran.code === 1).toBe(o.start === "stopped");
  if (ran.code === 1) {
    expect(ran.calls).toEqual([]);
    expect(after).toEqual(before);
  }
  // No command but give opens a session. Plain status and a forget send nothing, and plain status changes no row.
  expect(ran.calls.filter((call) => !/^(DELETE|GET) session-/.test(call))).toEqual([]);
  if (o.command === "status" || o.command === "revoke --forget") expect(ran.calls).toEqual([]);
  if (o.command === "status") expect(after).toEqual(before);
  if (o.command === "revoke") expect(ran.calls.some((call) => call.startsWith("GET"))).toBe(false);

  // current: kept by status, set to null by a revoke or a forget that succeeds, and never anything else.
  if (o.command.startsWith("status")) expect(current).toEqual(before.doc.current);
  else if (ran.code === 0) expect(current).toBeNull();
  else expect([null, before.doc.current]).toContainEqual(current);
  if (o.command === "revoke --forget" && ran.code === 0)
    expect(after.doc).toEqual({ current: null, toEnd: [], mayBeOpen: [] });
  const now = Date.parse(w.clock.at);
  const isLeft = toEnd.some(({ validUntil }) => Date.parse(validUntil) > now);
  if (ran.code === 0 && (isCheck || o.command === "revoke")) expect(isLeft).toBe(false);

  const clean = d.kind === "none" && o.ending === "ok" && ran.code !== 1;
  await checkStore(s, clean && (isCheck || o.command === "revoke"));
  return ran;
}

async function checkInvariants(
  s: State,
  run: Run,
  ran: Ran,
  before: ReturnType<typeof stored>,
  newSession: string,
  lastAnswer: string | null,
): Promise<void> {
  const { w } = s;
  const now = Date.parse(w.clock.at);
  const after = stored(w.setup);
  const { current, toEnd } = after.doc;
  const earlier = before.doc.current;
  /** Step 8 has succeeded. */
  const used = current !== null && current.id !== earlier?.id;
  const asks = ran.calls.filter((call) => call.startsWith("GET"));

  // Exit codes: 1 means no request and no change; 0 that everything is done.
  if (ran.code === null) expect(run.disturbance.kind).toBe("crash");
  else expect([0, 1, 2]).toContain(ran.code);
  if (ran.code !== null) expect(ran.code === 1).toBe(run.start === "stopped");
  if (ran.code === 1) {
    expect(ran.calls).toEqual([]);
    expect(after).toEqual(before);
  } else if (ran.code !== null) {
    // Step 10 comes only after step 8 and an old session that was ended with a request, and is for the new one.
    const ended = ran.calls.some((call) => call.startsWith("DELETE")) && run.ending === "ok";
    expect(asks.length > 0).toBe(used && ended);
    expect(asks.every((call) => call === `GET ${newSession}`)).toBe(true);
    const left = toEnd.filter(({ validUntil }) => Date.parse(validUntil) > now);
    const active = asks.length === 0 || run.check === "ok";
    expect(ran.code === 0).toBe(used && left.length === 0 && active);
  }
  expect(ran.calls.filter((call) => call === "POST /sessions").length).toBeLessThanOrEqual(1);

  // current changes only in step 8: to the new session, with an id that was never used, after `yes` when a link
  // changes and after `y` when none does.
  if (!used) expect(current).toEqual(earlier);
  else {
    const changed = linkChanges(earlier, current, run).length > 0;
    expect(ran.prompts.at(-1)?.endsWith(`\n${changed ? CHANGED_END : OVERVIEW_END}`)).toBe(true);
    expect(lastAnswer).toBe(changed ? "yes" : "y");
    expect(current.sessionId).toBe(newSession);
    expect(s.ids.has(current.id)).toBe(false);
    s.ids.add(current.id);
  }

  const clean =
    run.disturbance.kind === "none" &&
    run.auth !== "500" &&
    (run.exchange === "ok" || run.exchange === "400" || run.exchange === "gone") &&
    run.ending === "ok";
  await checkStore(s, clean && ran.code !== 1);
}

/** What holds after every command. `clean`: it ended what it had to, so only the session of `current` is open. */
async function checkStore(s: State, clean: boolean): Promise<void> {
  const { w } = s;
  const now = Date.parse(w.clock.at);
  const { current, toEnd } = stored(w.setup).doc;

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
  if (clean)
    expect(open.filter((id) => !s.lost.has(id))).toEqual(
      current === null || Date.parse(current.validUntil) <= now ? [] : [current.sessionId],
    );
  for (const id of open) if (!known.has(id)) s.lost.add(id);
}

/** `give` more often than the others, so that there is something to show, end and forget. */
const anyArb = fc.oneof({ weight: 3, arbitrary: runArb }, { weight: 2, arbitrary: otherArb });

describe("Invariants: sequences of every command", () => {
  it(
    "no unknown session, current changes only in step 8, by a revoke and by a forget, exit codes, one exchange after its note, and no secret on a line",
    async () => {
      const seen = new Map<string, number>();
      const count = (what: string): void => {
        seen.set(what, (seen.get(what) ?? 0) + 1);
      };
      await fc.assert(
        fc.asyncProperty(fc.array(anyArb, { minLength: 1, maxLength: 8 }), async (runs) => {
          const w = await world({ sessions: [] });
          const s: State = { w, ids: new Set(), lost: new Set(), count: 0 };
          for (const run of runs) {
            const before = stored(w.setup).doc;
            const earlier = before.current;
            if ("command" in run) {
              const forgotten = w.forgotten.size;
              const { code, calls } = await runOther(s, run);
              count(`${run.command}: exit ${String(code)}`);
              count(`${run.command}: ${run.disturbance.kind}`);
              if (calls.length > 0) count(`${run.command}: a request`);
              if (calls.some((call) => call.startsWith("GET"))) count(`--check ${run.check}`);
              if (run.command === "revoke" && earlier !== null && code === 0) count("revoked");
              if (w.forgotten.size > forgotten) count("forgot an open session");
              continue;
            }
            const ran = await runOnce(s, run);
            const { current } = stored(w.setup).doc;
            if (earlier !== null && current?.id !== earlier.id) {
              const usable = Date.parse(earlier.validUntil) > Date.parse(w.clock.at);
              count(usable ? "renewed a usable consent" : "renewed an expired consent");
              for (const why of current === null ? [] : linkChanges(earlier, current, run))
                count(why);
            }
            if (
              earlier !== null &&
              ran.calls.includes("POST /sessions") &&
              current?.id === earlier.id
            )
              count("a renewal that was not saved");
            if (ran.prompts.some((prompt) => SUGGESTED.test(prompt))) count("a suggestion");
            if (ran.calls.some((call) => call.startsWith("GET"))) count(`check ${run.check}`);
            if (run.length <= 0 && ran.said.some((line) => line.endsWith("nothing-to-link")))
              count("a session that had ended when the linking started");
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
        "renewed a usable consent",
        "renewed an expired consent",
        "a renewal that was not saved",
        "a link that is dropped",
        "rule 1",
        "rule 2",
        "rule 3",
        "a suggestion",
        "a session that had ended when the linking started",
        "check ok",
        "check REVOKED",
        "check gone",
        "check 500",
        "check no JSON",
        ...["ok", "REVOKED", "gone", "500", "no JSON"].map((check) => `--check ${check}`),
        ...["status: exit 0", "status: exit 1"],
        ...["exit 0", "exit 1", "exit 2", "exit null", "a request", "storage", "conflict"].flatMap(
          (what) => [`status --check: ${what}`, `revoke: ${what}`],
        ),
        ...["status --check: stop", "status --check: throw", "revoke: stop", "revoke: throw"],
        ...["exit 0", "exit 1", "exit 2"].map((what) => `revoke --forget: ${what}`),
        "revoked",
        "forgot an open session",
      ])
        expect(seen.get(what) ?? 0, what).toBeGreaterThan(0);
    },
    LIMIT,
  );
});
