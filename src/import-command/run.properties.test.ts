// T080 import command: the property tests of src/import-command/SPEC.md § Invariants. Generated configs, stored
// consents, credentials, answers, clocks, stop signals and arguments, on a real store. Deterministic: fast-check with a
// fixed seed. `command` checks after every run that the code is 0, 1 or 2, that exit code 1 means no request and no
// changed row, that each configured account has one line otherwise, that every line has a form of the SPEC, that no line
// holds a marker and that the store is closed; the tests here count what they saw, so none of it is empty.
import { rmSync } from "node:fs";
import { join } from "node:path";
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bankIn,
  CREDENTIALS,
  CREDENTIALS_C,
  credentialsText,
  NETWORK,
  profileIn,
  putSecret,
  type Reply,
  reply,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  askedFor,
  at,
  BASE,
  COFFEE,
  command,
  configure,
  consentDoc,
  type Edit,
  type Over,
  type Ran,
  saveConsent,
  syncOf,
  UNEXPECTED,
  type World,
  world,
} from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { clone, type Json, type JsonObject } from "../../tests/helpers/json.js";

afterEach(removeTempDirs);

const TEXT = "TEXTMARK-P9X";
const ARGUMENT = "argmark-p9x";
const MARKERS = [
  ...["uidmark-p9x", "sessmark-p9x", "beefcafe", TEXT, ARGUMENT],
  ...["credmark-p9x", "8765432"],
];
const uidOf = (accountId: string): string => `uidmark-p9x-${accountId}`;

// ---- Generated setups ----

const BANKS = { "bank-b": CREDENTIALS, "bank-c": CREDENTIALS_C } as const;
type RouteBankId = keyof typeof BANKS;
const ACCOUNTS: Readonly<Record<RouteBankId, readonly string[]>> = {
  "bank-b": ["acc-003", "acc-004"],
  "bank-c": ["acc-005", "acc-006"],
};

type BankPlan = {
  /** How many of the two accounts are in the config. */
  readonly accounts: number;
  readonly profile: "ok" | "refused";
  readonly credentials: "ok" | "missing" | "no-key";
  /** `one`: only the first account is linked. */
  readonly consent: "both" | "one" | "none" | "ended" | "invalid";
};
const HEALTHY: BankPlan = { accounts: 2, profile: "ok", credentials: "ok", consent: "both" };
const often = <T>(usual: T, ...others: readonly T[]): fc.Arbitrary<T> =>
  fc.oneof(
    { weight: 4, arbitrary: fc.constant(usual) },
    { weight: 1, arbitrary: fc.constantFrom(...others) },
  );
const bankArb: fc.Arbitrary<BankPlan> = fc.record({
  accounts: often(2, 0, 1),
  profile: often<BankPlan["profile"]>("ok", "refused"),
  credentials: often<BankPlan["credentials"]>("ok", "missing", "no-key"),
  consent: often<BankPlan["consent"]>("both", "one", "none", "ended", "invalid"),
});
const setupArb = fc.record({
  banks: fc.record({ "bank-b": bankArb, "bank-c": bankArb }),
  otherAccounts: fc.nat({ max: 2 }),
  reversed: fc.boolean(),
  times: fc.constantFrom(["06:00"], ["06:00", "16:00"], ["00:00", "08:00", "12:00", "23:59"]),
  max: fc.constantFrom(null, null, 1, 2, 4, 5),
});
type SetupPlan = typeof setupArb extends fc.Arbitrary<infer T> ? T : never;

/** The accounts that a bank's consent links. */
const linkedOf = (bankId: RouteBankId, { consent }: BankPlan): readonly string[] =>
  consent === "none" || consent === "invalid"
    ? []
    : ACCOUNTS[bankId].slice(0, consent === "one" ? 1 : 2);

const configOf =
  (plan: SetupPlan): Edit =>
  (doc) => {
    const profiles = doc.profiles as JsonObject;
    const refusedProfile = { ...profileIn(doc), dedup_fields: ["no_such_field"] };
    const bank = clone(bankIn(doc));
    const account = clone((doc.accounts as JsonObject[])[0] as JsonObject);
    const accounts: JsonObject[] = [];
    const add = (id: string, bankId: string): void => {
      accounts.push({ ...account, id, nickname: `nick-${id}`, bank: bankId });
    };
    const banks: JsonObject[] = [
      { ...clone(bank), id: "bank-a", adapter: "sb1", profile: null, credentials_ref: "secret:a" },
    ];
    delete banks[0]?.aspsp;
    for (const id of Object.keys(BANKS) as RouteBankId[]) {
      const { profile, accounts: count } = plan.banks[id];
      const name = `profile-${id}`;
      profiles[name] = profile === "ok" ? clone(profileIn(doc)) : clone(refusedProfile);
      banks.push({ ...bank, id, profile: name, credentials_ref: `secret:${BANKS[id]}` });
      for (const accountId of ACCOUNTS[id].slice(0, count)) add(accountId, id);
    }
    for (const id of ["acc-001", "acc-002"].slice(0, plan.otherAccounts)) add(id, "bank-a");
    doc.banks = plan.reversed ? banks.reverse() : banks;
    doc.accounts = plan.reversed ? accounts.reverse() : accounts;
    syncOf({
      times: [...plan.times],
      ...(plan.max === null ? {} : { max_fetches_per_day: plan.max }),
    })(doc);
  };

const CONSENT_DIGIT: Readonly<Record<RouteBankId, string>> = { "bank-b": "b", "bank-c": "c" };

async function build(plan: SetupPlan): Promise<World> {
  const w = await world({ consents: [] });
  configure(w.setup, configOf(plan));
  for (const id of Object.keys(BANKS) as RouteBankId[]) {
    const { credentials, consent } = plan.banks[id];
    if (credentials === "missing") rmSync(join(w.setup.secretsDir, BANKS[id]), { force: true });
    else
      putSecret(
        w.setup,
        BANKS[id],
        credentials === "ok" ? credentialsText(`credmark-p9x-${id}`) : "credmark-p9x",
      );
    if (consent === "none") continue;
    const current = {
      id: `beefcafe${CONSENT_DIGIT[id].repeat(24)}`,
      sessionId: `sessmark-p9x-${id}`,
      validUntil: consent === "ended" ? "2026-03-01T00:00:00.000Z" : "2026-12-31T00:00:00.000Z",
      links: linkedOf(id, plan.banks[id]).map((accountId) => ({
        accountId,
        uid: uidOf(accountId),
        matchKey: null,
      })),
    };
    await saveConsent(
      w.setup,
      id,
      consent === "invalid" ? { x: "sessmark-p9x" } : consentDoc(current),
    );
  }
  w.markers.push(...MARKERS);
  return w;
}

// ---- Generated commands ----

const ANSWERS = ["ok", "limited", "server", "network", "expired", "html", "throws"] as const;
type Answer = (typeof ANSWERS)[number];
const ERROR = { error: TEXT, message: TEXT };
function answerOf(kind: Answer): Reply | undefined {
  switch (kind) {
    case "ok":
      return undefined;
    case "limited":
      return reply(429, ERROR);
    case "server":
      return reply(500, ERROR);
    case "network":
      return NETWORK;
    case "expired":
      return reply(401, { ...ERROR, error: "EXPIRED_SESSION" });
    case "html":
      return reply(200, `<html>${TEXT}`);
    case "throws":
      throw new Error(TEXT);
  }
}
const itemsArb: fc.Arbitrary<Json[]> = fc
  .uniqueArray(fc.nat({ max: 5 }), { maxLength: 4 })
  .map((refs) =>
    refs.map((ref) => ({
      ...COFFEE,
      entry_reference: `${TEXT}-${String(ref)}`,
      transaction_amount: {
        currency: ref === 5 ? "EUR" : "NOK",
        amount: `8765432.0${String(ref)}`,
      },
      remittance_information: [TEXT],
    })),
  );
const commandArb = fc.record({
  /** Minutes since the command before. */
  wait: fc.oneof(fc.nat({ max: 90 }), fc.nat({ max: 900 })),
  /** The answers of the requests in turn; `ok` after the last one. */
  answers: fc.array(often<Answer>("ok", ...ANSWERS.slice(1)), { maxLength: 8 }),
  items: itemsArb,
  /** The call of `stopped` from which it is true. */
  stopAt: often<number | null>(null, 1, 2, 3, 4),
  deaf: often(false, true),
  argument: fc.oneof({ weight: 9, arbitrary: fc.constant(false) }, fc.constant(true)),
});
type CommandPlan = typeof commandArb extends fc.Arbitrary<infer T> ? T : never;

function runPlanned(w: World, plan: CommandPlan, now: Date): Promise<Ran> {
  let asked = 0;
  let request = 0;
  for (const id of Object.values(ACCOUNTS).flat()) {
    w.agg.items[uidOf(id)] = plan.items;
    w.agg.balance[uidOf(id)] = "8765432.10";
  }
  w.agg.on = () => answerOf(plan.answers[request++] ?? "ok");
  const over: Over = {
    args: plan.argument ? [ARGUMENT] : [],
    deaf: plan.deaf,
    stopped: () => plan.stopAt !== null && ++asked >= plan.stopAt,
  };
  return command(w, now, over);
}

const START = at("05:30").getTime();
const MINUTE = 60_000;
/** The local day in Europe/Oslo, in winter time. */
const dayOf = (now: Date): string =>
  new Date(now.getTime() + 60 * MINUTE).toISOString().slice(0, 10);
const uidsOf = (ran: Ran): (string | undefined)[] => ran.requests.map((r) => askedFor(r)?.uid);
const add = (seen: Map<string, number>, key: string): void => {
  seen.set(key, (seen.get(key) ?? 0) + 1);
};

describe("invariants of a sequence of commands", () => {
  it("codes, lines, requests and the daily limit hold for every config, consent, answer, clock and stop signal", async () => {
    const seen = new Map<string, number>();
    await fc.assert(
      fc.asyncProperty(
        setupArb,
        fc.array(commandArb, { minLength: 1, maxLength: 6 }),
        async (plan, commands) => {
          const w = await build(plan);
          const linked = new Set(
            (Object.keys(BANKS) as RouteBankId[]).flatMap((id) => linkedOf(id, plan.banks[id])),
          );
          const attempts = new Map<string, number>();
          let time = START;
          for (const planned of commands) {
            time += planned.wait * MINUTE;
            const now = new Date(time);
            const ran = await runPlanned(w, planned, now);
            add(seen, `code ${String(ran.code)}`);
            expect(ran.err).not.toContain(UNEXPECTED);

            // Every request is a GET under the base URL, for an account that is linked in its bank's consent.
            for (const req of ran.requests) {
              expect(req.method).toBe("GET");
              expect(req.url.startsWith(`${BASE}/`)).toBe(true);
            }
            const allowed = [...linked].map(uidOf);
            for (const uid of uidsOf(ran)) expect(allowed).toContain(uid);

            for (const line of ran.out) {
              const id = line.slice(0, line.indexOf(":"));
              add(seen, /^[^:]+: ([a-z]+(?:, [a-z-]+(?=$|;))?)/.exec(line)?.[1] ?? line);
              // No request for an account that was skipped, and at least one for an attempt.
              if (line.includes(": skipped")) expect(uidsOf(ran)).not.toContain(uidOf(id));
              if (!line.includes(": fetched")) continue;
              expect(uidsOf(ran)).toContain(uidOf(id));
              const key = `${id} ${dayOf(now)}`;
              add(attempts, key);
              // Without sync.max_fetches_per_day, the limit is the 4 of the synthetic fact.
              expect(attempts.get(key)).toBeLessThanOrEqual(plan.max ?? 4);
              if (attempts.get(key) === 2) add(seen, "two attempts on one day");
            }
          }
        },
      ),
      { seed: 80_001, numRuns: 250 },
    );
    for (const key of [
      ...["code 0", "code 1", "code 2", "fetched", "two attempts on one day"],
      ...["stopped", "bank-problem", "no-route", "no-consent", "not-linked"].map(
        (reason) => `skipped, ${reason}`,
      ),
      ...["consent-expired", "paused", "not-due"].map((reason) => `skipped, ${reason}`),
      "no account is configured",
    ])
      expect(seen.get(key) ?? 0, `cases of: ${key}`).toBeGreaterThan(0);
  }, 120_000);
});

describe("invariant: a problem of one bank changes no line of another bank's accounts", () => {
  it("for every problem of one bank, over a sequence of commands", async () => {
    const problemArb = bankArb.filter(
      (b) => b.profile !== "ok" || b.credentials !== "ok" || b.consent !== "both",
    );
    let imported = 0;
    let problems = 0;
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<RouteBankId>("bank-b", "bank-c"),
        problemArb,
        fc.boolean(),
        fc.array(
          fc.record({
            wait: fc.nat({ max: 900 }),
            items: itemsArb,
            // By account and not by request, so that both worlds get the same answers.
            answers: fc.record({
              transactions: often<Answer>("ok", ...ANSWERS.slice(1)),
              balances: often<Answer>("ok", ...ANSWERS.slice(1)),
            }),
          }),
          { minLength: 1, maxLength: 4 },
        ),
        async (troubled, problem, reversed, commands) => {
          const healthy: SetupPlan = {
            banks: { "bank-b": HEALTHY, "bank-c": HEALTHY },
            otherAccounts: 0,
            reversed,
            times: ["06:00", "16:00"],
            max: null,
          };
          const other = troubled === "bank-b" ? "bank-c" : "bank-b";
          const linesOf = async (plan: SetupPlan): Promise<string[][]> => {
            const w = await build(plan);
            const lines: string[][] = [];
            let time = START;
            for (const { wait, items, answers } of commands) {
              time += wait * MINUTE;
              for (const id of ACCOUNTS[other]) w.agg.items[uidOf(id)] = items;
              w.agg.on = (uid, part) =>
                ACCOUNTS[other].map(uidOf).includes(uid) ? answerOf(answers[part]) : undefined;
              const ran = await command(w, new Date(time));
              if (ran.out.some((line) => line.includes("bank-problem"))) problems += 1;
              lines.push(ran.out.filter((l) => ACCOUNTS[other].includes(l.slice(0, 7))));
            }
            return lines;
          };
          const usual = await linesOf(healthy);
          const beside = await linesOf({
            ...healthy,
            banks: { ...healthy.banks, [troubled]: problem },
          });
          expect(beside).toEqual(usual);
          if (usual.flat().some((line) => line.includes("; import: "))) imported += 1;
        },
      ),
      { seed: 80_002, numRuns: 80 },
    );
    expect(imported).toBeGreaterThan(0);
    expect(problems).toBeGreaterThan(0);
  }, 120_000);
});
