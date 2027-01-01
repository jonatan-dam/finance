// T192 alert command: property tests for the invariants (src/alert-command/SPEC.md § Invariants), with generated stored
// data, lists of sent keys, settings, faults and results of `send`, through the internal `runAlerts` on a real store.
// `runWith` checks after every run: the code is 0, 1 or 2; code 1 means nothing on `out`, sent or saved; code 0 nothing on
// `err` and one line on `out`; code 2 a line on `err`; one call of `send` and `save` at most; every line has a form of
// the SPEC and holds no key, text of an alert or mail setting; and no row changes but that of the sent keys.
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  alertMachine,
  alertsOf,
  CONSENT_A,
  CONSENT_B,
  type ConsentPlan,
  importedTo,
  LINE,
  listOf,
  MAIL_FAILURES,
  NOW,
  OUT,
  rejecting,
  replaced,
  type RunWith,
  runWith,
  type WithOver,
} from "../../tests/helpers/alert-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tally } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Data } from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { NOT_VALID, withState } from "../../tests/helpers/check-imports.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { interestOf, missingDataDir } from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Setup } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dayOfNumber, numberOfDay } from "../../tests/helpers/import-alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failedWith } from "../../tests/helpers/mail.js";
import type { MailResult } from "../alerts/index.js";

afterEach(removeTempDirs);

const RUNS = 60;
/** Each run makes a store; slow machines need more than the usual limit. */
const LIMIT_MS = 60_000;

// ---- Worlds ----

const ACCOUNTS = ["acc-001", "acc-003", "acc-004"] as const;
const BANKS = ["bank-a", "bank-b"] as const;
const TODAY = numberOfDay(NOW.slice(0, 10));
const DAY_MS = 86_400_000;

const consentPlan: fc.Arbitrary<ConsentPlan> = fc.oneof(
  fc
    .integer({ min: -30, max: 30 })
    .map((days) => ({ end: new Date(Date.parse(NOW) + days * DAY_MS).toISOString() })),
  fc.constantFrom<ConsentPlan>("none", "invalid"),
);
const accountData = fc.oneof(
  fc.constantFrom("nothing", "B1", "B2", "B3", "B4", "not valid"),
  fc.integer({ min: -10, max: 10 }).map((days) => importedTo(dayOfNumber(TODAY + days))),
);
/** Keys of alerts that can be due or over here, and keys that no rule knows. */
const KEYS = [
  ...ACCOUNTS.flatMap((id) => [`import-stopped:${id}`, `check-failed:${id}`]),
  ...[CONSENT_A, CONSENT_B].flatMap((id) => [`consent-ending:14:${id}`, `consent-ended:${id}`]),
  ...["balance-gap:2026-03-02:acc-003", "tax-card-gap:2030:10000000:15000000", "other:x"],
];
const world = fc.record({
  consents: fc.tuple(consentPlan, consentPlan),
  data: fc.tuple(accountData, accountData, accountData),
  list: fc.option(fc.subarray(KEYS)),
  interest: fc.constantFrom<readonly [number | null, number | null]>(
    ...([
      [null, null],
      [10_000_000, 15_000_000],
      [15_000_000, 10_000_000],
      [10_000_000, 10_000_001],
    ] as const),
  ),
  settings: fc.record({
    consent_warn_days: fc.uniqueArray(fc.integer({ min: 1, max: 40 }), {
      minLength: 1,
      maxLength: 3,
    }),
    balance_mismatch_tolerance_ore: fc.constantFrom(0, 11_999, 12_000, 50_000),
    tax_card_gap_ore: fc.constantFrom(0, 200_000, 1_000_000),
    import_max_age_days: fc.integer({ min: 1, max: 12 }),
  }),
});
type World = typeof world extends fc.Arbitrary<infer T> ? T : never;

const stored = (data: World["data"]): Data =>
  ACCOUNTS.reduce<Data>((all, id, i) => {
    const plan = data[i] ?? "nothing";
    if (plan === "nothing") return all;
    return plan === "not valid" ? withState(all, id, NOT_VALID) : { ...all, [id]: plan };
  }, {});

const machineOf = ({ consents, data, list, interest, settings }: World): Promise<Setup> =>
  alertMachine({
    consents: { "bank-a": consents[0], "bank-b": consents[1] },
    data: stored(data),
    ...(list === null ? {} : { list: [...list].sort() }),
    edits: [interestOf(...interest), alertsOf(settings)],
  });

/** What `send` gives; null: the call rejects. */
const sendResult = fc.oneof(
  { weight: 2, arbitrary: fc.constant<MailResult | null>({ kind: "sent" }) },
  {
    weight: 1,
    arbitrary: fc.constantFrom<MailResult | null>(...MAIL_FAILURES.map(failedWith), null),
  },
);
const sending = (result: MailResult | null): NonNullable<WithOver["send"]> =>
  result === null ? rejecting : () => Promise.resolve(result);

/** What cannot be read, besides the stored data that is not valid. */
const faults = fc.record({
  banks: fc.subarray([...BANKS]),
  accounts: fc.subarray([...ACCOUNTS]),
  rejects: fc.boolean(),
  noData: fc.boolean(),
});
type Faults = typeof faults extends fc.Arbitrary<infer T> ? T : never;
const faulty =
  ({ banks, accounts, rejects }: Faults): NonNullable<WithOver["store"]> =>
  ({ consents, imports, sentAlerts }) => {
    const fail = () =>
      rejects ? rejecting() : Promise.resolve({ ok: false, error: { kind: "storage" } } as const);
    return {
      consents: replaced(consents, {
        get: (id) => (banks.some((bank) => bank === id) ? fail() : consents.get(id)),
      }),
      imports: replaced(imports, {
        state: (id) => (accounts.some((account) => account === id) ? fail() : imports.state(id)),
      }),
      sentAlerts,
    };
  };

const messages = ({ sent }: RunWith) => sent.map(([{ message }]) => message);

// ---- Invariants ----

describe("§ Invariants of one command", () => {
  it(
    "the code and the lines fit what was sent, saved and read; save never comes before send has settled",
    async () => {
      const seen = tally("code 0", "code 1", "code 2", "sent", "not sent", "none new", "saved");
      const clock = fc.constantFrom(NOW, NOW, NOW, "not a time");
      await fc.assert(
        fc.asyncProperty(world, faults, sendResult, clock, async (w, f, result, now) => {
          const setup = await machineOf(w);
          const run = await runWith(setup, {
            store: faulty(f),
            send: sending(result),
            now: () => new Date(now),
            ...(f.noData ? { dataDir: missingDataDir(setup) } : {}),
          });
          const { ran, sent, saved, order } = run;
          seen.count(`code ${String(ran.code)}` as "code 0");
          if (now !== NOW) {
            expect(ran.code).toBe(1);
            expect(ran.err.at(-1)).toBe(LINE.clock);
            return;
          }
          // Every part that cannot be read has its line, in the order of the steps.
          const lines = [
            ...BANKS.flatMap((bank, i) =>
              f.banks.includes(bank)
                ? [LINE.consent(bank, "storage")]
                : w.consents[i] === "invalid"
                  ? [LINE.consent(bank, "stored-invalid")]
                  : [],
            ),
            ...f.accounts.map(LINE.progress),
            ...(f.noData ? [LINE.data] : []),
          ];
          const failed = sent.length === 1 && result?.kind !== "sent";
          if (failed) lines.push(LINE.notSent(result?.reason ?? "unexpected"));
          expect(ran.err).toEqual(lines);
          expect(ran.code).toBe(lines.length === 0 ? 0 : 2);
          const outcome = sent.length === 0 ? OUT.none : failed ? OUT.notSent : OUT.sent;
          expect(ran.out).toEqual([outcome]);
          seen.count(
            outcome === OUT.none ? "none new" : outcome === OUT.sent ? "sent" : "not sent",
          );
          if (saved.length === 1) {
            seen.count("saved");
            expect(order.at(-1)).toBe("sentAlerts.save");
            if (sent.length === 1)
              expect(order.indexOf("send settled")).toBeLessThan(order.length - 1);
          }
        }),
        { numRuns: 100, seed: 192 },
      );
      seen.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "a new key is in the list only when send gave sent, and the revision goes up by one exactly when the list changed",
    async () => {
      const seen = tally("new keys", "no new key after a failure", "not changed");
      await fc.assert(
        fc.asyncProperty(world, sendResult, async (w, result) => {
          const setup = await machineOf(w);
          const before = await listOf(setup);
          const { sent } = await runWith(setup, { send: sending(result) });
          const after = await listOf(setup);
          const fresh = after.keys.filter((key) => !before.keys.includes(key));
          const delivered = sent.length === 1 && result?.kind === "sent";
          if (delivered) seen.count("new keys");
          else if (sent.length === 1) seen.count("no new key after a failure");
          expect(fresh.length > 0).toBe(delivered);
          const same = JSON.stringify(after.keys) === JSON.stringify(before.keys);
          if (same) seen.count("not changed");
          expect(after.revision).toBe(before.revision + (same ? 0 : 1));
        }),
        { numRuns: RUNS, seed: 192 },
      );
      seen.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "what cannot be read never removes a key from the list",
    async () => {
      const seen = tally("consent", "import", "tax card");
      await fc.assert(
        fc.asyncProperty(world, faults, sendResult, async (w, f, result) => {
          const setup = await machineOf({ ...w, list: KEYS });
          await runWith(setup, {
            store: faulty(f),
            send: sending(result),
            ...(f.noData ? { dataDir: missingDataDir(setup) } : {}),
          });
          const { keys } = await listOf(setup);
          const kept = [
            ...f.banks.flatMap((bank) => {
              seen.count("consent");
              const id = bank === "bank-a" ? CONSENT_A : CONSENT_B;
              return [`consent-ending:14:${id}`, `consent-ended:${id}`];
            }),
            ...f.accounts.flatMap((id) => {
              seen.count("import");
              return [`import-stopped:${id}`];
            }),
          ];
          if (f.noData) {
            seen.count("tax card");
            kept.push("tax-card-gap:2030:10000000:15000000");
          }
          expect(keys).toEqual(expect.arrayContaining(kept));
        }),
        { numRuns: RUNS, seed: 192 },
      );
      seen.expectEach();
    },
    LIMIT_MS,
  );
});

describe("§ Invariants of two commands right after each other on the same data", () => {
  it(
    "when the first one gives 0, the second one gives 0 with none new and saves nothing",
    async () => {
      const seen = tally("sent first", "none new first");
      await fc.assert(
        fc.asyncProperty(world, async (w) => {
          const setup = await machineOf(w);
          const first = await runWith(setup);
          if (first.ran.code !== 0) return;
          seen.count(first.sent.length === 1 ? "sent first" : "none new first");
          const second = await runWith(setup);
          expect(second.ran).toEqual({ code: 0, out: [OUT.none], err: [] });
          expect(second.sent).toEqual([]);
          expect(second.saved).toEqual([]);
        }),
        { numRuns: RUNS, seed: 192 },
      );
      seen.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "when the first one could not send, the second one gets the same message",
    async () => {
      const seen = tally("not sent first");
      const failure = sendResult.filter((result) => result?.kind !== "sent");
      await fc.assert(
        fc.asyncProperty(world, failure, async (w, result) => {
          const setup = await machineOf(w);
          const first = await runWith(setup, { send: sending(result) });
          if (first.sent.length === 0) return;
          seen.count("not sent first");
          expect(messages(await runWith(setup))).toEqual(messages(first));
        }),
        { numRuns: RUNS, seed: 192 },
      );
      seen.expectEach();
    },
    LIMIT_MS,
  );
});
