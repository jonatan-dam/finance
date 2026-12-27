// T093 check command: the property tests of src/check-command/SPEC.md § Invariants. Generated configs, stored data,
// arguments and variables, on a real store. Deterministic: fast-check with fixed seeds. `command` checks after every
// run that the code is 0, 1 or 2, that code 1 has nothing on stdout and the others nothing on stderr, that every
// account has its one line in config order, that the code is 2 exactly when a line says mismatch or error, that the
// rows are unchanged and that the store is closed; the tests here count what they saw, so none of it is empty.
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccountPlan,
  command,
  type Data,
  type Edit,
  machine,
  NEEDS_TERMINAL,
  readBack,
  resultsOf,
  SHOW,
  shownOf,
  storedFor,
  toleranceOf,
  USAGE,
  withoutAmounts,
} from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { profileIn } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, inputOf, rec, TYPE } from "../../tests/helpers/reconcile.js";
import { configPathFromEnv, formatConfigIssues } from "../config/index.js";

afterEach(removeTempDirs);

const MAX = Number.MAX_SAFE_INTEGER;
const often = <T>(usual: T, ...others: readonly T[]): fc.Arbitrary<T> =>
  fc.oneof(
    { weight: 5, arbitrary: fc.constant(usual) },
    { weight: 1, arbitrary: fc.constantFrom(...others) },
  );

// ---- Generated setups ----

/** Amounts near each other, so that steps are often 0 or within the tolerance; now and then any amount. */
const amountArb = fc.oneof(
  { weight: 12, arbitrary: fc.constantFrom(100_000, 99_950, 88_000, 87_999) },
  { weight: 1, arbitrary: fc.constantFrom(0, 5, -5, MAX, -MAX) },
  { weight: 1, arbitrary: fc.integer({ min: -MAX, max: MAX }) },
);
const inputArb = fc
  .record({
    balances: fc.array(fc.record({ amount: amountArb, type: often(TYPE, "CLBD") }), {
      maxLength: 6,
    }),
    records: fc.array(
      fc.record({
        number: fc.integer({ min: 1, max: 7 }),
        day: fc.constantFrom("2026-02-20", mar(1), mar(2), mar(5)),
        amount: fc.oneof(
          { weight: 8, arbitrary: fc.constantFrom(-12_000, 12_000, -50, 1) },
          { weight: 1, arbitrary: amountArb },
        ),
      }),
      { maxLength: 4 },
    ),
    importedTo: often<string | null>(mar(28), null, mar(2), mar(4)),
  })
  .map(({ balances, records, importedTo }) =>
    inputOf(
      balances.map(({ amount, type }, i) => bal(i + 1, amount, { balanceType: type })),
      records.map(({ number, day, amount }) => rec(number, day, amount)),
      { importedTo },
    ),
  );

type Stored = {
  readonly input: ReturnType<typeof inputOf>;
  readonly fault: "none" | "balance" | "nothing stored";
};
const storedArb: fc.Arbitrary<Stored> = fc.record({
  input: inputArb,
  fault: often<Stored["fault"]>("none", "balance", "nothing stored"),
});
const IDS = ["acc-001", "acc-002", "acc-003", "acc-004", "acc-005"];
const setupArb = fc.record({
  /** Any of the ids, in any order. */
  accounts: fc.shuffledSubarray(IDS).chain((ids) =>
    fc.tuple(
      ...ids.map((id) =>
        fc.record({
          id: fc.constant(id),
          bank: often<AccountPlan["bank"]>("bank-b", "bank-a", "bank-c"),
          stored: storedArb,
        }),
      ),
    ),
  ),
  tolerance: fc.constantFrom(0, 50, 12_000, MAX),
  owedPositive: fc.boolean(),
  storeFile: often(true, false),
  terminal: fc.boolean(),
});

function dataFor(id: string, { input, fault }: Stored): Data {
  if (fault === "nothing stored") return {};
  if (fault === "none") return { [id]: input };
  const usual = storedFor(id, input);
  const extra = { day: mar(27), document: { _synthetic: true, note: "SYNTHETIC" } };
  return { [id]: { ...usual, balances: [...usual.balances, extra] } };
}

const add = (seen: Map<string, number>, key: string): void => {
  seen.set(key, (seen.get(key) ?? 0) + 1);
};

describe("invariants of commands on any config and stored data", () => {
  it("the lines are what checkBalances gives, the option only adds to them, and nothing else depends on it", async () => {
    const seen = new Map<string, number>();
    await fc.assert(
      fc.asyncProperty(setupArb, async (plan) => {
        const signs: Edit = (doc) => {
          if (plan.owedPositive)
            (profileIn(doc).balance_check as JsonObject).sign = "owed_positive";
        };
        const data = Object.assign(
          {},
          ...plan.accounts.map(({ id, stored }) => dataFor(id, stored)),
        ) as Data;
        const setup = await machine({
          accounts: plan.accounts.map(({ id, bank }) => ({ id, bank })),
          edits: [toleranceOf(plan.tolerance), signs],
          ...(plan.storeFile ? { data } : {}),
        });
        const plain = await command(setup, { stdoutIsTerminal: plan.terminal });
        const shown = await command(setup, { args: [SHOW] });
        expect(shown.code).toBe(plain.code);
        expect(withoutAmounts(shown.out)).toEqual(plain.out);
        // The same stored data and config give the same output.
        expect(await command(setup, { stdoutIsTerminal: plan.terminal })).toEqual(plain);
        expect(await command(setup, { args: [SHOW] })).toEqual(shown);

        add(seen, `code ${String(plain.code)}`);
        if (plan.accounts.length === 0) {
          add(seen, "no account");
          return;
        }
        // Every kind, count, day, difference and gap; each amount is read back with parseMoney.
        const results = await resultsOf(setup);
        expect(readBack(shown.out)).toEqual(shownOf(results));
        for (const [i, { bank, stored }] of plan.accounts.entries()) {
          const nothingCompared =
            bank !== "bank-b" ||
            !plan.storeFile ||
            stored.fault !== "none" ||
            stored.input.balances.length < 2;
          if (nothingCompared) {
            expect(plain.out[i]).toMatch(/: (?:unknown|error), /);
            add(seen, "nothing compared");
          }
        }
        for (const { result } of results) {
          if (result.kind === "unknown") add(seen, `unknown, ${result.reason}`);
          else if (result.kind === "error") add(seen, `error, ${result.code}`);
          else {
            add(seen, result.kind);
            if (result.gaps.length > 1) add(seen, "two gaps or more");
            if (result.difference > 0) add(seen, "a positive difference");
            if (result.difference < 0) add(seen, "a negative difference");
          }
        }
      }),
      { seed: 93_001, numRuns: 300 },
    );
    for (const key of [
      ...["code 0", "code 2", "no account", "nothing compared"],
      ...["equal", "mismatch", "unconfirmed", "two gaps or more"],
      ...["a positive difference", "a negative difference"],
      ...["not-configured", "balance-includes-pending", "too-few-balances"].map(
        (reason) => `unknown, ${reason}`,
      ),
      ...["error, stored-invalid", "error, amount-out-of-range"],
    ])
      expect(seen.get(key) ?? 0, `cases of: ${key}`).toBeGreaterThan(0);
  }, 120_000);
});

describe("invariants of commands with any arguments and variables", () => {
  it("a refusal gives the first cause and nothing on stdout; anything else gives the lines", async () => {
    const setup = await machine({ data: { "acc-003": "B3", "acc-004": "B2" } });
    const path = configPathFromEnv({});
    const configUnset = path.ok ? [] : formatConfigIssues(path.error).split("\n");
    const usual = { plain: await command(setup), shown: await command(setup, { args: [SHOW] }) };
    expect(usual.plain.code).toBe(2);

    const argumentArb = fc.oneof(
      { weight: 3, arbitrary: fc.constant(SHOW) },
      { weight: 1, arbitrary: fc.constantFrom("", "--", "--show-amount", ` ${SHOW}`, "--help") },
      { weight: 1, arbitrary: fc.string() },
    );
    const seen = new Map<string, number>();
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          { weight: 2, arbitrary: fc.constant<string[]>([]) },
          { weight: 3, arbitrary: fc.constant([SHOW]) },
          { weight: 2, arbitrary: fc.array(argumentArb, { maxLength: 3 }) },
        ),
        often(true, false),
        often(true, false),
        often(true, false),
        fc.boolean(),
        async (args, stdoutIsTerminal, configSet, secretsSet, deaf) => {
          const env = {
            ...(configSet ? { FINANCE_CONFIG: setup.env.FINANCE_CONFIG } : {}),
            ...(secretsSet ? { FINANCE_SECRETS_DIR: setup.env.FINANCE_SECRETS_DIR } : {}),
          };
          const show = args.length === 1 && args[0] === SHOW;
          const refusal =
            args.length > 0 && !show
              ? [USAGE]
              : show && !stdoutIsTerminal
                ? [NEEDS_TERMINAL]
                : !configSet
                  ? configUnset
                  : !secretsSet
                    ? ["secrets directory: FINANCE_SECRETS_DIR is not set"]
                    : null;
          const ran = await command(setup, { args, stdoutIsTerminal, env, deaf });
          if (refusal === null) expect(ran).toEqual(show ? usual.shown : usual.plain);
          else expect(ran).toEqual({ code: 1, out: [], err: refusal });
          add(seen, refusal === null ? `lines, option ${String(show)}` : (refusal[0] ?? ""));
        },
      ),
      { seed: 93_002, numRuns: 300 },
    );
    for (const key of [
      ...["lines, option true", "lines, option false", USAGE, NEEDS_TERMINAL],
      ...[configUnset[0] ?? "", "secrets directory: FINANCE_SECRETS_DIR is not set"],
    ])
      expect(seen.get(key) ?? 0, `cases of: ${key}`).toBeGreaterThan(0);
  }, 60_000);
});
