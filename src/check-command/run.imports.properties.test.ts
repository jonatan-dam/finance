// T107 check command: the property tests of src/check-command/SPEC.md § Invariants that name the imports. Generated configs,
// with and without the section `reconcile` and the interest amounts, and stored data with any import state, on a real
// store. Deterministic: fast-check with fixed seeds. `command` checks after every run that the code is 0, 1 or 2 and is 2
// exactly when a line says so, that every account has its line of an import, in config order and directly before that of
// the transfers, only with --show-imports, and that the rows are unchanged; the tests here count what they saw.
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccountPlan,
  command,
  configure,
  type Data,
  importsOf,
  machine,
  NEEDS_TERMINAL,
  type Ran,
  readImports,
  SHOW,
  SHOW_IMPORTS,
  SHOW_TRANSFERS,
  shownImportsOf,
  USAGE,
  withoutAmounts,
  withoutImports,
  withoutTransfers,
} from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_OPTION_LISTS,
  damageState,
  importedUpTo,
  IMPORTS_NEED_TERMINAL,
  maxAgeOf,
  NOT_VALID,
  U,
  withState,
} from "../../tests/helpers/check-imports.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { interestOf } from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  matchDays,
  TRANSFERS_NEED_TERMINAL,
  withRecords,
} from "../../tests/helpers/check-transfers.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, inputOf } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { EMPTY_STATE, lastAt } from "../../tests/helpers/schedule.js";
import { configPathFromEnv, formatConfigIssues } from "../config/index.js";

afterEach(removeTempDirs);

const add = (seen: Map<string, number>, key: string): void => {
  seen.set(key, (seen.get(key) ?? 0) + 1);
};
function expectSeen(seen: ReadonlyMap<string, number>, keys: readonly string[]): void {
  for (const key of keys) expect(seen.get(key) ?? 0, `cases of: ${key}`).toBeGreaterThan(0);
}

// ---- Generated setups ----

const dayArb = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom("0000-01-01", "2028-02-29", "9999-12-31") },
  {
    weight: 4,
    arbitrary: fc
      .date({
        min: new Date("2026-02-20T00:00:00Z"),
        max: new Date("2026-03-20T00:00:00Z"),
        noInvalidDate: true,
      })
      .map((date) => date.toISOString().slice(0, 10)),
  },
);
/** What is stored about the import of an account; "nothing" leaves out everything else of the account too. */
const importArb = fc.oneof(
  { weight: 4, arbitrary: dayArb.map((day) => ({ kind: "state", state: importedUpTo(day) })) },
  {
    weight: 3,
    arbitrary: fc
      .tuple(dayArb, fc.integer({ min: 1, max: 4 }), fc.nat({ max: 3 }))
      .map(([day, count, before]) => ({
        kind: "state",
        state: lastAt(day, "06:05", count, { attempts: count + before }),
      })),
  },
  { weight: 1, arbitrary: fc.constant({ kind: "state", state: EMPTY_STATE }) },
  { weight: 2, arbitrary: fc.constant({ kind: "nothing", state: null }) },
  { weight: 1, arbitrary: fc.constantFrom({ kind: "state", state: NOT_VALID }) },
  { weight: 1, arbitrary: fc.constantFrom({ kind: "damaged", state: U }) },
);
const accountArb = (id: string) =>
  fc.record({
    id: fc.constant(id),
    bank: fc.constantFrom<AccountPlan["bank"]>("bank-b", "bank-b", "bank-a", "bank-c"),
    balances: fc.array(fc.constantFrom(100_000, 88_000), { maxLength: 3 }),
    records: fc.array(
      fc.tuple(
        fc.constantFrom("2026-03-01", "2026-03-02", "2026-03-04"),
        fc.constantFrom(-12_000, 12_000),
      ),
      { maxLength: 3 },
    ),
    progress: importArb,
  });
const setupArb = fc.record({
  accounts: fc
    .shuffledSubarray(["acc-001", "acc-002", "acc-003", "acc-004"])
    .chain((ids) => fc.tuple(...ids.map(accountArb))),
  days: fc.constantFrom(null, 0, 3),
  interests: fc.constantFrom(null, [10_000_000, 15_000_000] as const),
  ages: fc.tuple(fc.integer({ min: 1, max: 3650 }), fc.constantFrom(1, 3650)),
  storeFile: fc.oneof(
    { weight: 6, arbitrary: fc.constant(true) },
    { weight: 1, arbitrary: fc.constant(false) },
  ),
  /** The place of --show-imports among the other options. */
  place: fc.nat({ max: 2 }),
});

describe("invariants of the imports in commands on any config and stored data", () => {
  it("the lines are what storedImportProgress gives, --show-imports only adds them, and the age of the alert changes nothing", async () => {
    const seen = new Map<string, number>();
    await fc.assert(
      fc.asyncProperty(setupArb, async ({ accounts, days, interests, ages, storeFile, place }) => {
        let data: Data = {};
        for (const { id, balances, records, progress } of accounts) {
          if (progress.kind === "nothing") continue;
          const input = inputOf(balances.map((amount, i) => bal(i + 1, amount)));
          data = withRecords({ ...data, [id]: input }, { [id]: records });
          data = withState(data, id, progress.state);
        }
        const plans = accounts.map(({ id, bank }) => ({ id, bank }));
        const editsWith = (age: number) => [
          ...(days === null ? [] : [matchDays(days)]),
          ...(interests === null ? [] : [interestOf(...interests)]),
          maxAgeOf(age),
        ];
        const setup = await machine({
          accounts: plans,
          edits: editsWith(ages[0]),
          ...(storeFile ? { data } : {}),
        });
        if (storeFile)
          for (const { id, progress } of accounts)
            if (progress.kind === "damaged") damageState(setup, id);

        const ran: { readonly without: Ran; readonly shown: Ran }[] = [];
        for (const others of [[], [SHOW], [SHOW_TRANSFERS], [SHOW, SHOW_TRANSFERS]]) {
          const args = others.toSpliced(place, 0, SHOW_IMPORTS);
          const without = await command(setup, { args: others });
          const shown = await command(setup, { args });
          // Without --show-imports: the output with it, without its lines; the code too, unless one says `error`.
          expect(withoutImports(shown.out), args.join(" ")).toEqual(without.out);
          const failed = readImports(shown.out).some(({ result }) => result.kind === "error");
          expect(shown.code, args.join(" ")).toBe(failed ? 2 : without.code);
          ran.push({ without, shown });
        }
        const [plain, amounts, transfers, both] = ran;
        if (!plain || !amounts || !transfers || !both) throw new Error("four pairs of runs");
        // The two other options still add only their own, and change no code.
        if (accounts.length > 0) {
          expect(withoutAmounts(both.shown.out)).toEqual(transfers.shown.out);
          expect(withoutTransfers(both.shown.out)).toEqual(amounts.shown.out);
          expect(withoutTransfers(transfers.shown.out)).toEqual(plain.shown.out);
        }
        for (const { shown } of ran) expect(shown.code).toBe(plain.shown.code);

        // Another alerts.import_max_age_days: the same output and code.
        configure(setup, plans, ...editsWith(ages[1]));
        expect(await command(setup)).toEqual(plain.without);
        expect(await command(setup, { args: [SHOW_IMPORTS] })).toEqual(plain.shown);

        // Read back, the lines are the results without triedOnOtherDay.
        if (accounts.length === 0) {
          add(seen, "no account");
          return;
        }
        const checks = await importsOf(setup);
        expect(readImports(plain.shown.out)).toEqual(shownImportsOf(checks));
        for (const { result } of checks)
          add(seen, result.kind === "error" ? `error, ${result.code}` : result.kind);
        add(seen, `code ${String(plain.without.code)}, then ${String(plain.shown.code)}`);
        add(seen, storeFile ? "a store file" : "no store file");
        add(seen, days === null ? "without reconcile" : "with reconcile");
        add(seen, interests === null ? "without interests" : "with interests");
      }),
      { seed: 107_001, numRuns: 150 },
    );
    expectSeen(seen, [
      ...["no account", "imported", "never-imported", "never-tried"],
      ...["error, storage", "error, stored-invalid", "a store file", "no store file"],
      ...["code 0, then 0", "code 0, then 2", "code 2, then 2"],
      ...["without reconcile", "with reconcile", "without interests", "with interests"],
    ]);
  }, 120_000);
});

describe("invariants of commands with any arguments and variables, --show-imports included", () => {
  it("a refusal gives the first cause and nothing on stdout; anything else gives the lines of its options", async () => {
    const setup = await machine({
      edits: [matchDays(3)],
      data: withState({ "acc-003": "B3", "acc-004": "B2" }, "acc-001", U),
    });
    const path = configPathFromEnv({});
    const configUnset = path.ok ? [] : formatConfigIssues(path.error).split("\n");
    const SECRETS_UNSET = "secrets directory: FINANCE_SECRETS_DIR is not set";
    const MESSAGES = new Map([
      [SHOW, NEEDS_TERMINAL],
      [SHOW_TRANSFERS, TRANSFERS_NEED_TERMINAL],
      [SHOW_IMPORTS, IMPORTS_NEED_TERMINAL],
    ]);
    /** What each accepted list of arguments gives without a refusal. */
    const usual = new Map<string, Ran>();
    for (const args of ALL_OPTION_LISTS)
      usual.set(JSON.stringify(args), await command(setup, { args }));

    const argumentArb = fc.oneof(
      { weight: 4, arbitrary: fc.constantFrom(SHOW, SHOW_TRANSFERS, SHOW_IMPORTS) },
      { weight: 1, arbitrary: fc.constantFrom("", "--show-import", ` ${SHOW_IMPORTS}`) },
      { weight: 1, arbitrary: fc.string() },
    );
    const mostly = fc.oneof(
      { weight: 5, arbitrary: fc.constant(true) },
      { weight: 1, arbitrary: fc.constant(false) },
    );
    const seen = new Map<string, number>();
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          { weight: 3, arbitrary: fc.constantFrom(...ALL_OPTION_LISTS) },
          { weight: 1, arbitrary: fc.array(argumentArb, { maxLength: 5 }) },
        ),
        ...([mostly, mostly, mostly, fc.boolean()] as const),
        async (args, stdoutIsTerminal, configSet, secretsSet, deaf) => {
          const env = {
            ...(configSet ? { FINANCE_CONFIG: setup.env.FINANCE_CONFIG } : {}),
            ...(secretsSet ? { FINANCE_SECRETS_DIR: setup.env.FINANCE_SECRETS_DIR } : {}),
          };
          const accepted = usual.get(JSON.stringify(args));
          const [first] = args;
          let refusal: readonly string[] | null = null;
          if (accepted === undefined) refusal = [USAGE];
          else if (first !== undefined && !stdoutIsTerminal) refusal = [MESSAGES.get(first) ?? ""];
          else if (!configSet) refusal = configUnset;
          else if (!secretsSet) refusal = [SECRETS_UNSET];
          const ran = await command(setup, { args, stdoutIsTerminal, env, deaf });
          if (refusal === null) expect(ran).toEqual(accepted);
          else expect(ran).toEqual({ code: 1, out: [], err: refusal });
          add(seen, refusal === null ? `lines, ${args.join(" ")}` : (refusal[0] ?? ""));
        },
      ),
      { seed: 107_002, numRuns: 400 },
    );
    expectSeen(seen, [
      ...ALL_OPTION_LISTS.map((args) => `lines, ${args.join(" ")}`),
      ...[USAGE, ...MESSAGES.values(), configUnset[0] ?? "", SECRETS_UNSET],
    ]);
  }, 60_000);
});
