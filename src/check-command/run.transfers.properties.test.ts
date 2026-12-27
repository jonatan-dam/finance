// T095 check command: the property tests of src/check-command/SPEC.md § Invariants that name `--show-transfers` or the
// transfers. Generated configs, with and without the section `reconcile`, and stored data, with every combination of the
// two options, on a real store. Deterministic: fast-check with fixed seeds. `command` checks after every run that the
// code is 0, 1 or 2 and is 2 exactly when a line says so, that code 1 has nothing on stdout and the others nothing on
// stderr, that every account has its one line in config order and after them comes the one line of the transfers, that
// the numbers in it are those of the pairs and groups shown, and that the rows are unchanged; the tests here count what
// they saw, so none of it is empty.
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccountPlan,
  command,
  type Data,
  machine,
  NEEDS_TERMINAL,
  partsOf,
  type Ran,
  readBack,
  readTransfers,
  resultsOf,
  SHOW,
  SHOW_TRANSFERS,
  shownOf,
  shownTransfersOf,
  transfersOf,
  USAGE,
  withoutAmounts,
} from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  damageRecords,
  matchDays,
  OPTION_LISTS,
  TRANSFERS_NEED_TERMINAL,
  withDocuments,
  withNoRecord,
  withRecords,
} from "../../tests/helpers/check-transfers.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, inputOf, storedUnbooked } from "../../tests/helpers/reconcile.js";
import { configPathFromEnv, formatConfigIssues } from "../config/index.js";

afterEach(removeTempDirs);

/** The largest amount an import stores (src/ingest/SPEC.md § Amounts); a stored record above it is `stored-invalid`. */
const MAX = Math.floor(Number.MAX_SAFE_INTEGER / 2);
const often = <T>(usual: T, ...others: readonly T[]): fc.Arbitrary<T> =>
  fc.oneof(
    { weight: 5, arbitrary: fc.constant(usual) },
    { weight: 1, arbitrary: fc.constantFrom(...others) },
  );
const add = (seen: Map<string, number>, key: string): void => {
  seen.set(key, (seen.get(key) ?? 0) + 1);
};
function expectSeen(seen: ReadonlyMap<string, number>, keys: readonly string[]): void {
  for (const key of keys) expect(seen.get(key) ?? 0, `cases of: ${key}`).toBeGreaterThan(0);
}

// ---- Generated setups ----

/** Few amounts and days, so that opposite sides near each other are usual; now and then any that can be stored. */
const recordArb = fc.tuple(
  fc.constantFrom("2026-02-27", "2026-03-01", "2026-03-02", "2026-03-04", "2026-03-20"),
  fc.oneof(
    { weight: 10, arbitrary: fc.constantFrom(-12_000, 12_000, -5, 5) },
    { weight: 1, arbitrary: fc.constantFrom(0, MAX, -MAX) },
    { weight: 1, arbitrary: fc.integer({ min: -MAX, max: MAX }) },
  ),
);
type Fault = "none" | "no record" | "damaged";
const accountArb = (id: string) =>
  fc.record({
    id: fc.constant(id),
    bank: often<AccountPlan["bank"]>("bank-b", "bank-a", "bank-c"),
    balances: fc.array(fc.constantFrom(100_000, 88_000), { maxLength: 3 }),
    records: fc.array(recordArb, { maxLength: 8 }),
    pending: fc.boolean(),
    fault: fc.oneof(
      { weight: 14, arbitrary: fc.constant<Fault>("none") },
      { weight: 1, arbitrary: fc.constantFrom<Fault>("no record", "damaged") },
    ),
  });
const IDS = ["acc-001", "acc-002", "acc-003", "acc-004"];
const setupArb = fc.record({
  /** Any of the ids, in any order; mostly two or more, because a transfer needs two accounts. */
  accounts: fc
    .oneof(
      { weight: 1, arbitrary: fc.shuffledSubarray(IDS) },
      { weight: 3, arbitrary: fc.shuffledSubarray(IDS, { minLength: 2 }) },
    )
    .chain((ids) => fc.tuple(...ids.map(accountArb))),
  /** The number of days in the section `reconcile`; null without the section. */
  days: fc.oneof(
    { weight: 1, arbitrary: fc.constant(null) },
    { weight: 5, arbitrary: fc.constantFrom(0, 1, 3, 31) },
  ),
  storeFile: often(true, false),
  terminal: fc.boolean(),
});

describe("invariants of the transfers in commands on any config and stored data", () => {
  it("the lines are what checkBalances and findTransfers give, each option only adds its own, and nothing else depends on them", async () => {
    const seen = new Map<string, number>();
    await fc.assert(
      fc.asyncProperty(setupArb, async ({ accounts, days, storeFile, terminal }) => {
        let data: Data = {};
        for (const { id, balances, records, pending, fault } of accounts) {
          data = withRecords(
            { ...data, [id]: inputOf(balances.map((amount, i) => bal(i + 1, amount))) },
            { [id]: records },
          );
          // Its amount is that of many others, but it is in no pair and no group.
          if (pending)
            data = withDocuments(data, id, [storedUnbooked(id, "pending", 12_000, "raw:PENDING")]);
          if (fault === "no record") data = withNoRecord(data, id);
        }
        const setup = await machine({
          accounts: accounts.map(({ id, bank }) => ({ id, bank })),
          edits: days === null ? [] : [matchDays(days)],
          ...(storeFile ? { data } : {}),
        });
        if (storeFile)
          for (const { id, records, fault } of accounts)
            if (fault === "damaged" && records.length > 0) damageRecords(setup, id);

        const ran: Ran[] = [];
        for (const args of OPTION_LISTS) ran.push(await command(setup, { args }));
        const [plain, amounts, transfers, both, turned] = ran;
        if (!plain || !amounts || !transfers || !both || !turned) throw new Error("five runs");
        // The same stored data and config give the same output, on a terminal or not.
        expect(await command(setup, { stdoutIsTerminal: terminal })).toEqual(plain);
        expect(turned).toEqual(both);
        for (const { code } of ran) expect(code).toBe(plain.code);
        add(seen, `code ${String(plain.code)}`);

        if (accounts.length === 0) {
          for (const { out } of ran) expect(out).toEqual(plain.out);
          add(seen, "no account");
          return;
        }
        // Without --show-amounts: that with it, without the gaps and from `, from ` on in the lines of the accounts.
        expect(withoutAmounts(amounts.out)).toEqual(plain.out);
        expect(withoutAmounts(both.out)).toEqual(transfers.out);
        // Without --show-transfers: that with it, without the lines after that of the transfers.
        const cut = (out: readonly string[]) =>
          out.slice(0, out.length - partsOf(out).shown.length);
        expect(cut(transfers.out)).toEqual(plain.out);
        expect(cut(both.out)).toEqual(amounts.out);
        // Read back, with each amount through parseMoney, the lines are the results without the record ids.
        const check = await transfersOf(setup);
        expect(readTransfers(both.out)).toEqual(shownTransfersOf(check));
        expect(readBack(both.out)).toEqual(shownOf(await resultsOf(setup)));

        add(seen, check.kind === "error" ? `error, ${check.code}` : check.kind);
        if (check.kind !== "matched") return;
        const { pairs, ambiguous } = check.matches;
        if (pairs.length + ambiguous.length === 0) add(seen, "matched, nothing found");
        if (pairs.length > 1) add(seen, "two pairs or more");
        if (ambiguous.length > 1) add(seen, "two groups or more");
        if (pairs.length > 0 && ambiguous.length > 0) add(seen, "a pair and a group");
        if (pairs.length > 0) add(seen, `a pair, code ${String(plain.code)}`);
        if (ambiguous.length > 0) add(seen, `a group, code ${String(plain.code)}`);
      }),
      { seed: 95_001, numRuns: 250 },
    );
    expectSeen(seen, [
      ...["code 0", "code 2", "no account", "not-configured", "matched"],
      ...["error, storage", "error, stored-invalid", "matched, nothing found"],
      ...["two pairs or more", "two groups or more", "a pair and a group"],
      ...["a pair, code 0", "a pair, code 2", "a group, code 0", "a group, code 2"],
    ]);
  }, 120_000);
});

describe("invariants of commands with any arguments and variables, --show-transfers included", () => {
  it("a refusal gives the first cause and nothing on stdout; anything else gives the lines of its options", async () => {
    const records = {
      "acc-001": [["2026-03-10", 20_000]],
      "acc-003": [["2026-03-10", -20_000]],
    } as const;
    const setup = await machine({
      edits: [matchDays(3)],
      data: withRecords({ "acc-003": "B3", "acc-004": "B2" }, records),
    });
    const path = configPathFromEnv({});
    const configUnset = path.ok ? [] : formatConfigIssues(path.error).split("\n");
    const SECRETS_UNSET = "secrets directory: FINANCE_SECRETS_DIR is not set";
    /** What each accepted list of arguments gives without a refusal. */
    const usual = new Map<string, Ran>();
    for (const args of OPTION_LISTS)
      usual.set(JSON.stringify(args), await command(setup, { args }));
    expect([...usual.values()].map(({ out }) => out.length)).toEqual([4, 6, 5, 7, 7]);

    const argumentArb = fc.oneof(
      { weight: 3, arbitrary: fc.constantFrom(SHOW, SHOW_TRANSFERS) },
      {
        weight: 1,
        arbitrary: fc.constantFrom("", "--", "--show-transfer", ` ${SHOW_TRANSFERS}`, "--show"),
      },
      { weight: 1, arbitrary: fc.string() },
    );
    const seen = new Map<string, number>();
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          { weight: 3, arbitrary: fc.constantFrom(...OPTION_LISTS) },
          { weight: 2, arbitrary: fc.array(argumentArb, { maxLength: 4 }) },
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
          const accepted = usual.get(JSON.stringify(args));
          const refusal =
            accepted === undefined
              ? [USAGE]
              : args.length > 0 && !stdoutIsTerminal
                ? [args[0] === SHOW ? NEEDS_TERMINAL : TRANSFERS_NEED_TERMINAL]
                : !configSet
                  ? configUnset
                  : !secretsSet
                    ? [SECRETS_UNSET]
                    : null;
          const ran = await command(setup, { args, stdoutIsTerminal, env, deaf });
          if (refusal === null) expect(ran).toEqual(accepted);
          else expect(ran).toEqual({ code: 1, out: [], err: refusal });
          add(seen, refusal === null ? `lines, ${args.join(" ")}` : (refusal[0] ?? ""));
        },
      ),
      { seed: 95_002, numRuns: 300 },
    );
    expectSeen(seen, [
      ...OPTION_LISTS.map((args) => `lines, ${args.join(" ")}`),
      ...[USAGE, NEEDS_TERMINAL, TRANSFERS_NEED_TERMINAL, configUnset[0] ?? "", SECRETS_UNSET],
    ]);
  }, 60_000);
});
