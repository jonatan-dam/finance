// T102 check command: the property tests of src/check-command/SPEC.md § Invariants that name the tax card. Generated
// configs, with and without the section `reconcile` and the two interest amounts, stored data and synthetic files of
// `data`, with every combination of the two options. Deterministic: fast-check with a fixed seed. `command` checks after
// every run that the last line, and no other, is that of the tax card, that the code is 2 exactly when a line says so,
// and that the rows of the store and the files of `data` are unchanged; the test here counts what it saw.
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  atBankB,
  command,
  configure,
  type Data,
  type Edit,
  machine,
  type Ran,
  readTaxCard,
  SHOW_TRANSFERS,
  shownTaxCardOf,
  taxCardOf,
  withoutAmounts,
  withoutTransfers,
} from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BROKEN_DATA,
  DATA_MARK,
  dataDirOf,
  type DataChange,
  incomeYearOf,
  interestOf,
  putData,
  zoneOf,
} from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { matchDays, OPTION_LISTS, withRecords } from "../../tests/helpers/check-transfers.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  interestArb,
  interestPairArb,
  percentArb,
  UNKNOWN,
  YEAR,
} from "../../tests/helpers/tax-card-gap.js";

afterEach(removeTempDirs);

const usually = <T>(usual: fc.Arbitrary<T>, other: fc.Arbitrary<T>): fc.Arbitrary<T> =>
  fc.oneof({ weight: 6, arbitrary: usual }, { weight: 1, arbitrary: other });
const rateArb = usually(percentArb, fc.constant(UNKNOWN));

const setupArb = fc.record({
  /** What is stored for each configured account; none of them at all now and then. */
  stored: fc.oneof(
    { weight: 1, arbitrary: fc.constant<Data>({}) },
    {
      weight: 4,
      arbitrary: fc.constantFrom<Data>(
        { "acc-003": "B1" },
        { "acc-003": "B3" },
        { "acc-004": "B2", "acc-003": "B1" },
      ),
    },
  ),
  transfer: fc.boolean(),
  days: fc.constantFrom(null, 0, 3),
  interests: interestPairArb,
  /** Which of the two interest amounts are null. */
  noCard: usually(fc.constant(false), fc.constant(true)),
  noExpected: usually(fc.constant(false), fc.constant(true)),
  /** Two other amounts, for a second config. */
  others: fc.tuple(interestArb, interestArb),
  zone: fc.boolean(),
  year: usually(fc.constant(YEAR), fc.constant(YEAR + 1)),
  change: fc.record({
    rate: rateArb,
    zone_rate: rateArb,
    status: usually(fc.constant("adopted" as const), fc.constant("proposal" as const)),
    scope: usually(
      fc.constantFrom("V" as const, "L" as const, "U" as const),
      fc.constantFrom("?" as const, "absent" as const),
    ),
  }) satisfies fc.Arbitrary<DataChange>,
  broken: usually(fc.constant(null), fc.constantFrom(...BROKEN_DATA)),
});

describe("invariants of the tax card in commands on any config, stored data and files of data/", () => {
  it("the last line is what taxCardGap gives, each option only adds its own, and other amounts change nothing without --show-amounts", async () => {
    const seen = new Map<string, number>();
    const add = (key: string): void => {
      seen.set(key, (seen.get(key) ?? 0) + 1);
    };
    await fc.assert(
      fc.asyncProperty(setupArb, async (plan) => {
        const accounts = atBankB(...Object.keys(plan.stored));
        const [card, expected] = plan.interests;
        const editsWith = (one: number, two: number): readonly Edit[] => [
          ...(plan.days === null ? [] : [matchDays(plan.days)]),
          interestOf(plan.noCard ? null : one, plan.noExpected ? null : two),
          zoneOf(plan.zone),
          incomeYearOf(plan.year),
        ];
        const pair = {
          "acc-003": [["2026-03-02", -50_000]],
          "acc-004": [["2026-03-03", 50_000]],
        } as const;
        const both = plan.transfer && accounts.length === 2;
        const setup = await machine({
          accounts,
          edits: editsWith(card, expected),
          data: both ? withRecords(plan.stored, pair) : plan.stored,
        });
        putData(setup, plan.change);
        const dataDir = dataDirOf(setup);
        plan.broken?.apply(dataDir);
        const over = { dataDir, markers: [DATA_MARK] };

        const ran: Ran[] = [];
        for (const args of OPTION_LISTS) ran.push(await command(setup, { ...over, args }));
        const [plain, amounts, transfers, all, turned] = ran;
        if (!plain || !amounts || !transfers || !all || !turned) throw new Error("five runs");
        // The same stored data, config and files give the same output, and the options change no code.
        expect(await command(setup, over)).toEqual(plain);
        expect(turned).toEqual(all);
        for (const { code } of ran) expect(code).toBe(plain.code);
        // Without an option: the output with it, without what it adds.
        expect(withoutAmounts(amounts.out)).toEqual(plain.out);
        expect(withoutAmounts(all.out)).toEqual(transfers.out);
        expect(withoutTransfers(transfers.out)).toEqual(plain.out);
        expect(withoutTransfers(all.out)).toEqual(amounts.out);
        // Read back, with each amount through parseMoney, the line is the result: an unknown gap is never shown as a gap.
        const check = taxCardOf(setup, dataDir);
        expect(readTaxCard(amounts.out.at(-1))).toEqual(shownTaxCardOf(check));
        expect(readTaxCard(all.out.at(-1))).toEqual(shownTaxCardOf(check));

        // Other interest amounts, null where they were null: the same output without --show-amounts.
        configure(setup, accounts, ...editsWith(...plan.others));
        expect(await command(setup, over)).toEqual(plain);
        expect(await command(setup, { ...over, args: [SHOW_TRANSFERS] })).toEqual(transfers);

        add(`code ${String(plain.code)}`);
        add(accounts.length === 0 ? "no account" : "accounts");
        add(plan.days === null ? "without reconcile" : "with reconcile");
        if (transfers.out.length > plain.out.length) add("a pair");
        if (check.kind === "gap")
          add(check.gap === 0 ? "gap 0" : check.gap > 0 ? "gap above 0" : "gap below 0");
        else add(check.kind === "error" ? `error, code ${String(plain.code)}` : check.reason.kind);
      }),
      { seed: 102_001, numRuns: 200 },
    );
    for (const key of [
      ...["code 0", "code 2", "no account", "accounts", "without reconcile", "with reconcile"],
      ...["a pair", "gap 0", "gap above 0", "gap below 0", "error, code 2"],
      ...["no-card-interest", "no-expected-interest", "missing-year", "proposal-year"],
      "unknown-value",
    ])
      expect(seen.get(key) ?? 0, `cases of: ${key}`).toBeGreaterThan(0);
  }, 120_000);
});
