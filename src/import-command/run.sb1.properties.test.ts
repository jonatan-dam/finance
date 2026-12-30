// T186 import command, SB1 route: the property tests of src/import-command/SPEC.md § Invariants of the SB1 route (IB12).
// Deterministic: fast-check with a fixed seed, on a real store. `command` checks after every run that the code is 0, 1 or
// 2, that exit code 1 means no request and no changed row, that each account has one line otherwise, and that a line
// about a new login comes only for an SB1 bank, once, and beside exit code 2. The tests here count what they saw.
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { CREDENTIALS, damage, type Reply, withoutBankB } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docA } from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  DAILY,
  factOf,
  isSb1Request,
  N1,
  type Ran,
  rows,
  syncOf,
} from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bankOf,
  importedOf,
  reconfigure,
  removeSecret,
  run,
  sb1World,
  type Sb1World,
  type Sb1WorldOptions,
  withoutSb1Settings,
} from "../../tests/helpers/import-command-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure, reply } from "../../tests/helpers/sb1.js";

afterEach(removeTempDirs);

const LIMIT_MS = 120_000;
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
const PROBLEMS_A = {
  settings: { options: { config: [withoutSb1Settings] } },
  "fact of the login": { options: { facts: { login: { "api.login_scope": "unknown" } } } },
  "fact of the reader": { options: { facts: { reader: { "api.row_limit": "0" } } } },
  bank_key: { options: { facts: { login: { "api.bank_parameter": "bankid" } } } },
  secret: { after: removeSecret },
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
} satisfies Readonly<Record<string, Problem>>;
const PROBLEMS_B = {
  secret: (w: Sb1World) => {
    removeSecret(w, CREDENTIALS);
  },
  store: (w: Sb1World) => {
    damage(w.setup, "bank-b");
  },
} as const;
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
    "any problem of an SB1 bank, or any answers of it, leave the lines, requests and stored data of the other bank as they are; with a problem nothing is sent for it and its document stays",
    async () => {
      const clean = await sb1World();
      const reference = await resultOf(clean, await run(clean), "bank-b");
      expect(reference.lines).toEqual(N1);
      const problems = kindsOf(PROBLEMS_A);
      const seen = zeros([...problems, "no problem"]);
      const answered = zeros(kindsOf(ANSWERS));
      await fc.assert(
        fc.asyncProperty(
          fc.option(fc.constantFrom(...problems), { nil: null, freq: 1 }),
          script,
          async (kind, answers) => {
            countIn(seen, kind ?? "no problem");
            const problem: Problem = kind === null ? {} : PROBLEMS_A[kind];
            const w = await sb1World(problem.options);
            problem.after?.(w);
            play(w, answers, answered);
            const before = rows(w.setup).bank_consents;
            const ran = await run(w);
            expect(await resultOf(w, ran, "bank-b")).toEqual(reference);
            expectOwnRequests(ran);
            if (kind === null) return;
            expect(ran.code).toBe(2);
            expect(sentTo(ran, true)).toEqual([]);
            expect(rows(w.setup).bank_consents).toEqual(before);
          },
        ),
        {
          ...settings(1861, 80),
          // Every kind at least once: each answer to the refresh and to the first GET, and each problem.
          examples: [
            ...kindsOf(ANSWERS).flatMap((a): [null, AnswerKind[]][] => [
              [null, [a]],
              [null, ["usual", a]],
            ]),
            ...problems.map((p): [typeof p, AnswerKind[]] => [p, []]),
          ],
        },
      );
      expectAllSeen(seen);
      expectAllSeen(answered);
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
          PROBLEMS_B[kind](w);
          play(w, answers);
          const ran = await run(w);
          expect(await resultOf(w, ran, "bank-a")).toEqual(reference);
          expect(sentTo(ran, false)).toEqual([]);
          expect(ran.code).toBe(2);
        }),
        settings(1862, 20),
      );
      expectAllSeen(seen);
    },
    LIMIT_MS,
  );

  it(
    "for any stop signal, clock and answers over two commands the code is 0, 1 or 2 and the other rules hold",
    async () => {
      const codes = zeros(["0", "1", "2"]);
      const seen = zeros(["stopped", "clock moved"]);
      await fc.assert(
        fc.asyncProperty(
          fc.option(fc.nat({ max: 12 }), { nil: null }),
          fc.array(fc.constantFrom(0, 0, 0, 1, 6, 30 * 24 * 60), { maxLength: 12 }),
          script,
          async (stopAfter, minutes, answers) => {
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
                  now += (minutes[reads] ?? 0) * 60_000;
                  reads += 1;
                  return new Date(now);
                },
              });
              countIn(codes, String(ran.code) as "0" | "1" | "2");
              if (ran.err.some((line) => line.startsWith("stopped by a signal")))
                countIn(seen, "stopped");
              if (now !== start.getTime()) countIn(seen, "clock moved");
              expectOwnRequests(ran);
            }
          },
        ),
        settings(1863, 40),
      );
      expectAllSeen(codes);
      expectAllSeen(seen);
    },
    LIMIT_MS,
  );

  it(
    "an account of an SB1 bank has at most as many attempts per local day as the daily limit, whatever the bank answers",
    async () => {
      let reached = 0;
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 3 }),
          fc.array(answerKind, { maxLength: 12 }),
          async (limit, answers) => {
            const facts = { edit: factOf(DAILY, { value: String(limit) }) };
            const w = await sb1World({ config: [withoutBankB], consents: [], facts });
            play(w, answers);
            const attempts = { "acc-001": 0, "acc-002": 0 };
            // Each command has its own sync time, so an account is due whenever the limit allows it.
            for (const hour of ["06", "09", "12", "15", "18"]) {
              reconfigure(w, withoutBankB, syncOf({ times: [`${hour}:00`] }));
              const ran = await run(w, at(`${hour}:05`));
              for (const id of ["acc-001", "acc-002"] as const)
                if (ran.out.some((line) => line.startsWith(`${id}: fetched`))) attempts[id] += 1;
            }
            for (const count of Object.values(attempts)) {
              expect(count).toBeLessThanOrEqual(limit);
              if (count === limit) reached += 1;
            }
          },
        ),
        settings(1864, 15),
      );
      expect(reached).toBeGreaterThan(0);
    },
    LIMIT_MS,
  );
});
