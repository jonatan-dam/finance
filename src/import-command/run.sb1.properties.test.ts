// T186 import command, SB1 route: the property tests of src/import-command/SPEC.md § Invariants of the SB1 route (IB12).
// Deterministic: fast-check with a fixed seed, on a real store. `command` checks after every run that the code is 0, 1 or
// 2, that exit code 1 means no request and no changed row, that each account has one line otherwise, and that a line
// about a new login comes only for an SB1 bank, once, and beside exit code 2. The tests here count what they saw.
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CREDENTIALS,
  damage,
  profileIn,
  putSecret,
  type Reply,
  withoutBankB,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docA } from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  consentDoc,
  CONSENTS,
  DAILY,
  done,
  type Edit,
  factOf,
  isSb1Request,
  N1,
  type Ran,
  saveConsent,
  syncOf,
} from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accessDoc,
  bankOf,
  consentRowOf,
  importedOf,
  OTHER_ACCOUNT,
  OTHER_BANK,
  pairWorld,
  type PairWorld,
  type Place,
  reconfigure,
  removeSecret,
  run,
  runPair,
  sb1World,
  type Sb1World,
  type Sb1WorldOptions,
  withoutSb1Settings,
} from "../../tests/helpers/import-command-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure, reply } from "../../tests/helpers/sb1.js";

afterEach(removeTempDirs);

const LIMIT_MS = 120_000;
const DAY_MINUTES = 24 * 60;
const settings = (seed: number, numRuns: number) => ({ seed, numRuns });
const countIn = <K extends string>(seen: Record<K, number>, kind: K): void => {
  seen[kind] += 1;
};
const zeros = <K extends string>(kinds: readonly K[]): Record<K, number> =>
  Object.fromEntries(kinds.map((k) => [k, 0])) as Record<K, number>;
const expectAllSeen = (seen: Readonly<Record<string, number>>): void => {
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
};

// ---- Problems of a bank ----

type Problem = {
  readonly options?: Sb1WorldOptions;
  readonly after?: (w: Sb1World) => void;
};
/** A profile of `bank-a` alone that needs an overlap of 13 days; the config has 10. */
const longWindow: Edit = (doc) => {
  (doc.profiles as JsonObject)["profile-a"] = {
    consent_days: 20,
    dedup_fields: ["transaction_date", "amount"],
    pending_has_stable_id: false,
    pending_match: { window_days: 13 },
    amount_sign: "debit_negative",
    booking_date_field: "transaction_date",
  };
  bankOf(doc, "bank-a").profile = "profile-a";
};
/** The problems of § One SB1 bank, steps 1 to 4. */
const PROBLEMS_A = {
  settings: { options: { config: [withoutSb1Settings] } },
  "fact of the login": { options: { facts: { login: { "api.login_scope": "unknown" } } } },
  "fact of the reader": { options: { facts: { reader: { "api.row_limit": "0" } } } },
  bank_key: { options: { facts: { login: { "api.bank_parameter": "bankid" } } } },
  "missing secret": {
    after: (w: Sb1World) => {
      removeSecret(w);
    },
  },
  "refused secret": {
    after: (w: Sb1World) => {
      putSecret(w.setup, "bank-a", "only one line");
    },
  },
  document: { options: { document: { ...docA(), extra: 1 } } },
  store: {
    after: (w: Sb1World) => {
      damage(w.setup, "bank-a");
    },
  },
  profile: {
    options: {
      config: [
        (doc) => {
          bankOf(doc, "bank-a").profile = "profile-b"; // that of the aggregator bank
        },
      ],
    },
  },
  overlap: { options: { config: [longWindow] } },
} satisfies Readonly<Record<string, Problem>>;
/** These settings and facts are those of every SB1 bank, so no SB1 bank is without the problem. */
const SHARED: readonly string[] = [
  "settings",
  "fact of the login",
  "fact of the reader",
] satisfies (keyof typeof PROBLEMS_A)[];
/** The problems of § One bank, for the aggregator bank. */
const PROBLEMS_B = {
  profile: (w: Sb1World) => {
    reconfigure(w, (doc) => {
      profileIn(doc).dedup_fields = ["no_such_field"];
    });
  },
  "missing secret": (w: Sb1World) => {
    removeSecret(w, CREDENTIALS);
  },
  "refused secret": (w: Sb1World) => {
    putSecret(w.setup, CREDENTIALS, "only one line");
  },
  document: (w: Sb1World) => {
    const document = consentDoc(CONSENTS["bank-b"]) as JsonObject;
    return saveConsent(w.setup, "bank-b", { ...document, extra: 1 });
  },
  store: (w: Sb1World) => {
    damage(w.setup, "bank-b");
  },
} satisfies Readonly<Record<string, (w: Sb1World) => void | Promise<void>>>;
const kindsOf = <T extends object>(o: T) => Object.keys(o) as (keyof T & string)[];

// ---- Answers of the SB1 bank ----

const ANSWERS = {
  usual: () => undefined,
  refused: () => reply(400, { error: "invalid_grant" }),
  unauthorized: () => reply(401),
  limited: () => reply(429),
  down: () => reply(503),
  "no JSON": () => reply(200, "{"),
  network: () => failure("network"),
  thrown: () => {
    throw new Error("synthetic failure");
  },
} satisfies Readonly<Record<string, () => Reply | undefined>>;
type AnswerKind = keyof typeof ANSWERS;
const answerKind: fc.Arbitrary<AnswerKind> = fc.oneof(
  { weight: 5, arbitrary: fc.constant<AnswerKind>("usual") },
  { weight: 6, arbitrary: fc.constantFrom(...kindsOf(ANSWERS)) },
);
/** The answers in the order of the requests; the usual one after the last. */
const script = fc.array(answerKind, { maxLength: 6 });
function play(w: Sb1World, answers: readonly AnswerKind[], seen?: Record<AnswerKind, number>) {
  w.bank.on = (_op, _key, n) => {
    const kind = answers[n - 1] ?? "usual";
    if (seen !== undefined) countIn(seen, kind);
    return ANSWERS[kind]();
  };
}

// ---- What belongs to one bank ----

const linesOf = (ran: Ran, ...ids: readonly string[]): string[] =>
  ran.out.filter((line) => ids.some((id) => line.startsWith(`${id}: `)));
const sentTo = (ran: Ran, isSb1: boolean): string[] =>
  ran.requests
    .filter((req) => isSb1Request(req) === isSb1)
    .map(({ method, url }) => `${method} ${url}`);
async function resultOf(w: Sb1World, ran: Ran, bank: "bank-a" | "bank-b") {
  const ids =
    bank === "bank-a" ? (["acc-001", "acc-002"] as const) : (["acc-003", "acc-004"] as const);
  return {
    lines: linesOf(ran, ...ids),
    requests: sentTo(ran, bank === "bank-a"),
    stored: [await importedOf(w, ids[0]), await importedOf(w, ids[1])],
  };
}
/** The same for `bank-d`: whole requests, with the client and the tokens in them, and also the stored access. */
const resultOfOther = async (w: PairWorld, ran: Ran) => ({
  lines: linesOf(ran, OTHER_ACCOUNT),
  requests: w.other.requests,
  stored: await importedOf(w, OTHER_ACCOUNT),
  access: accessDoc(w, OTHER_BANK),
});

/** The addresses that an SB1 bank may get, and no token of one route in a request of the other. */
function expectOwnRequests(ran: Ran): void {
  for (const req of ran.requests) {
    const whole = JSON.stringify(req);
    if (isSb1Request(req)) {
      expect(`${req.method} ${req.url}`).toMatch(
        /^(?:POST https:\/\/login\.example\/token$|GET https:\/\/api\.example\/)/,
      );
      expect(whole, "a token of the aggregator").not.toMatch(/Bearer ey/);
    } else expect(whole, "a token of the SB1 bank").not.toMatch(/\b[AR]T-\d/);
  }
}

describe("the invariants of the SB1 route", () => {
  it(
    "any problem of an SB1 bank, or any answers of it, leave the lines, requests and stored data of an aggregator bank and of another SB1 bank as they are; with a problem nothing is sent for it and its document stays",
    async () => {
      const referenceOf = async (place: Place) => {
        const clean = await pairWorld(place);
        const ran = await runPair(clean);
        expect(ran.code).toBe(0);
        return { b: await resultOf(clean, ran, "bank-b"), d: await resultOfOther(clean, ran) };
      };
      const references = { first: await referenceOf("first"), last: await referenceOf("last") };
      for (const { b, d } of Object.values(references)) {
        expect(b.lines).toEqual(N1);
        expect(d.lines).toEqual([done(OTHER_ACCOUNT, 1)]);
        expect(d.requests).toHaveLength(3);
      }
      const problems = kindsOf(PROBLEMS_A);
      const seen = zeros([...problems, "no problem"]);
      const answered = zeros(kindsOf(ANSWERS));
      const compared = zeros(["first", "last"]);
      await fc.assert(
        fc.asyncProperty(
          fc.option(fc.constantFrom(...problems), { nil: null, freq: 1 }),
          script,
          fc.constantFrom<Place>("first", "last"),
          async (kind, answers, place) => {
            countIn(seen, kind ?? "no problem");
            const problem: Problem = kind === null ? {} : PROBLEMS_A[kind];
            const w = await pairWorld(place, problem.options);
            problem.after?.(w);
            play(w, answers, answered);
            const before = consentRowOf(w);
            const ran = await runPair(w);
            expect(await resultOf(w, ran, "bank-b")).toEqual(references[place].b);
            if (kind !== null && SHARED.includes(kind)) expect(w.other.requests).toEqual([]);
            else {
              expect(await resultOfOther(w, ran)).toEqual(references[place].d);
              countIn(compared, place);
            }
            expectOwnRequests(ran);
            if (kind === null) return;
            expect(ran.code).toBe(2);
            expect(ran.requests.filter(isSb1Request)).toEqual(w.other.requests);
            expect(consentRowOf(w)).toEqual(before);
          },
        ),
        {
          ...settings(1861, 80),
          // Every kind at least once: each answer to the refresh and to the first GET, and each problem.
          examples: [
            ...kindsOf(ANSWERS).flatMap((a): [null, AnswerKind[], Place][] => [
              [null, [a], "first"],
              [null, ["usual", a], "last"],
            ]),
            ...problems.flatMap((p): [typeof p, AnswerKind[], Place][] => [
              [p, [], "first"],
              [p, [], "last"],
            ]),
          ],
        },
      );
      expectAllSeen(seen);
      expectAllSeen(answered);
      expectAllSeen(compared);
    },
    LIMIT_MS,
  );

  it(
    "a problem of an aggregator bank leaves the lines, requests and stored data of the SB1 bank as they are, whatever that bank answers",
    async () => {
      const problems = kindsOf(PROBLEMS_B);
      const seen = zeros(problems);
      await fc.assert(
        fc.asyncProperty(fc.constantFrom(...problems), script, async (kind, answers) => {
          countIn(seen, kind);
          const clean = await sb1World();
          play(clean, answers);
          const reference = await resultOf(clean, await run(clean), "bank-a");
          const w = await sb1World();
          await PROBLEMS_B[kind](w);
          play(w, answers);
          const ran = await run(w);
          expect(await resultOf(w, ran, "bank-a")).toEqual(reference);
          expect(sentTo(ran, false)).toEqual([]);
          expect(ran.code).toBe(2);
        }),
        {
          ...settings(1862, 25),
          examples: problems.map((p): [typeof p, AnswerKind[]] => [p, []]),
        },
      );
      expectAllSeen(seen);
    },
    LIMIT_MS,
  );

  it(
    "for any stop signal, clock and answers over two commands the code is 0, 1 or 2 and the other rules hold",
    async () => {
      const codes = zeros(["0", "1", "2"]);
      const seen = zeros(["stopped", "clock forward", "clock back", "invalid clock"]);
      // How many minutes the clock moves before a reading; null for one reading that is no valid date.
      const move = fc.constantFrom(
        ...[0, 0, 0, 1, 6, 30 * DAY_MINUTES, -1, -6, -30 * DAY_MINUTES],
        null,
      );
      await fc.assert(
        fc.asyncProperty(
          fc.option(fc.nat({ max: 12 }), { nil: null }),
          fc.array(move, { maxLength: 12 }),
          script,
          async (stopAfter, moves, answers) => {
            const w = await sb1World();
            play(w, answers);
            for (const start of [at("06:05"), at("16:05")]) {
              let asked = 0;
              let reads = 0;
              let now = start.getTime();
              const ran = await run(w, start, {
                stopped: () => {
                  asked += 1;
                  return stopAfter !== null && asked > stopAfter;
                },
                now: () => {
                  const minutes = reads < moves.length ? moves[reads] : 0;
                  reads += 1;
                  if (minutes === null || minutes === undefined) {
                    countIn(seen, "invalid clock");
                    return new Date(Number.NaN);
                  }
                  if (minutes > 0) countIn(seen, "clock forward");
                  if (minutes < 0) countIn(seen, "clock back");
                  now += minutes * 60_000;
                  return new Date(now);
                },
              });
              countIn(codes, String(ran.code) as "0" | "1" | "2");
              if (ran.err.some((line) => line.startsWith("stopped by a signal")))
                countIn(seen, "stopped");
              expectOwnRequests(ran);
            }
          },
        ),
        settings(1863, 60),
      );
      expectAllSeen(codes);
      expectAllSeen(seen);
    },
    LIMIT_MS,
  );

  it(
    "an account of an SB1 bank has at most as many attempts per local day as the daily limit, whatever the bank answers",
    async () => {
      const ids = ["acc-001", "acc-002"] as const;
      const limits = [1, 2, 3] as const;
      const reached = zeros(limits.flatMap((n) => ids.map((id) => `${id} at ${String(n)}`)));
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(...limits),
          fc.array(answerKind, { maxLength: 12 }),
          async (limit, answers) => {
            const facts = { edit: factOf(DAILY, { value: String(limit) }) };
            const w = await sb1World({ config: [withoutBankB], consents: [], facts });
            play(w, answers);
            const attempts = { "acc-001": 0, "acc-002": 0 };
            // Each command has its own sync time, so an account is due whenever the limit allows it.
            for (const hour of ["06", "09", "12", "15", "18"]) {
              const sync = { times: [`${hour}:00`], max_fetches_per_day: limit };
              reconfigure(w, withoutBankB, syncOf(sync));
              const ran = await run(w, at(`${hour}:05`));
              expect(ran.code, "a refusal would never make an attempt").not.toBe(1);
              for (const id of ids)
                if (ran.out.some((line) => line.startsWith(`${id}: fetched`))) attempts[id] += 1;
            }
            for (const id of ids) {
              expect(attempts[id], id).toBeLessThanOrEqual(limit);
              if (attempts[id] === limit) countIn(reached, `${id} at ${String(limit)}`);
            }
          },
        ),
        {
          ...settings(1864, 18),
          // With the usual answers both accounts reach each limit.
          examples: limits.map((limit): [typeof limit, AnswerKind[]] => [limit, []]),
        },
      );
      expect(Object.keys(reached)).toHaveLength(6);
      expectAllSeen(reached);
    },
    LIMIT_MS,
  );
});
