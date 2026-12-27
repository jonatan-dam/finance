// T102 check command: the line of the tax card in a command (src/check-command/SPEC.md § Output, Tax card, § Exit codes;
// criteria CG4, CG5 and CG7 to CG9). A real store and a directory `data` with synthetic files. `command` checks after
// every run that the last line, and no other, is that of the tax card, that it has the amounts or the source only with
// --show-amounts, and that the code is 2 exactly when a line says so (tests/helpers/check-command.ts).
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccountPlan,
  command,
  type Data,
  DATA_NOT_LOADED,
  type Edit,
  machine,
  NO_ACCOUNT,
  readTaxCard,
  SHOW,
  SHOW_TRANSFERS,
  shownTaxCardOf,
  taxCardOf,
} from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  GAP_CASES,
  interestOf,
  missingDataDir,
  putData,
  type TaxCardCase,
  UNKNOWN_CASES,
} from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  matchDays,
  OPTION_LISTS,
  withNoRecord,
  withRecords,
} from "../../tests/helpers/check-transfers.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Setup } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { UNKNOWN } from "../../tests/helpers/tax-card-gap.js";

afterEach(removeTempDirs);

/** Every account is equal (K1), and a mismatch and an unconfirmed account, each with a gap (K2). */
const FINE: Data = { "acc-003": "B1", "acc-004": "B4" };
const K2: Data = { "acc-003": "B3", "acc-004": "B2" };
/** The records of K19: one pair and one ambiguous group. They change no result of the balance check. */
const withPairAndGroup = (data: Data): Data =>
  withRecords(data, {
    "acc-001": [["2026-03-10", 20_000]],
    "acc-003": [
      ["2026-03-02", -50_000],
      ["2026-03-10", -20_000],
    ],
    "acc-004": [
      ["2026-03-03", 50_000],
      ["2026-03-10", 20_000],
    ],
  });
const TRANSFERS = "transfers: matched, pairs 1, ambiguous groups 1";
const SHOWN_TRANSFERS = [
  "transfer from acc-003 on 2026-03-02 to acc-004 on 2026-03-03, 500.00 kr",
  "ambiguous group 1: acc-001 on 2026-03-10, 200.00 kr",
  "ambiguous group 1: acc-003 on 2026-03-10, -200.00 kr",
  "ambiguous group 1: acc-004 on 2026-03-10, 200.00 kr",
];
const PLAIN_K2 = [
  "acc-001: unknown, not-configured",
  "acc-003: mismatch, compared 3, newer not compared 0, gaps 1",
  "acc-004: unconfirmed, compared 2, newer not compared 0, gaps 1",
];
const AMOUNTS_K2 = [
  "acc-001: unknown, not-configured",
  "acc-003: mismatch, compared 3, newer not compared 0, gaps 1, from 2026-03-01 to 2026-03-03, difference -120.00 kr",
  "acc-003: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, confirmed",
  "acc-004: unconfirmed, compared 2, newer not compared 0, gaps 1, from 2026-03-01 to 2026-03-02, difference -120.00 kr",
  "acc-004: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, not confirmed",
];

const CASES = [...GAP_CASES, ...UNKNOWN_CASES];
/** A machine with the config and the files of `data` of this case. */
async function setupOf(
  c: Pick<TaxCardCase, "edits" | "change">,
  o: {
    readonly data?: Data;
    readonly accounts?: readonly AccountPlan[];
    readonly edits?: readonly Edit[];
  } = {},
): Promise<Setup> {
  const setup = await machine({ ...o, edits: [...(o.edits ?? []), ...c.edits] });
  putData(setup, c.change ?? {});
  return setup;
}
const has = (args: readonly string[], option: string): boolean => args.includes(option);

// ---- CG4 ----

describe("CG4 the line of the tax card in a command", () => {
  it.each(CASES)(
    "$name: once, as the last line, after pairs and groups, with every combination of the options",
    async (c) => {
      const setup = await setupOf(c, { edits: [matchDays(3)], data: withPairAndGroup(K2) });
      for (const args of OPTION_LISTS) {
        const { out } = await command(setup, { args });
        expect(out, args.join(" ")).toEqual([
          ...(has(args, SHOW) ? AMOUNTS_K2 : PLAIN_K2),
          TRANSFERS,
          ...(has(args, SHOW_TRANSFERS) ? SHOWN_TRANSFERS : []),
          has(args, SHOW) ? c.shown : c.plain,
        ]);
      }
    },
  );

  it.each(CASES)("$name: it says what taxCardGap gives for the data and the config", async (c) => {
    const setup = await setupOf(c, { data: FINE });
    const { out } = await command(setup, { args: [SHOW] });
    expect(readTaxCard(out.at(-1))).toEqual(shownTaxCardOf(taxCardOf(setup)));
  });
});

// ---- CG5 ----

describe("CG5 no account in the config", () => {
  /** Every combination of the options, each with FINANCE_SECRETS_DIR set and unset. */
  const startsOf = ({ env }: Setup) =>
    OPTION_LISTS.flatMap((args) => [
      { args, env },
      { args, env: { ...env, FINANCE_SECRETS_DIR: undefined } },
    ]);

  it.each(CASES)(
    "$name: only `no account is configured` and the line of the tax card, 0, and no store file",
    async (c) => {
      const setup = await setupOf(c, { accounts: [] });
      for (const start of startsOf(setup))
        expect(await command(setup, start), start.args.join(" ")).toEqual({
          code: 0,
          out: [NO_ACCOUNT, has(start.args, SHOW) ? c.shown : c.plain],
          err: [],
        });
      expect(existsSync(setup.storePath)).toBe(false);
    },
  );

  it("data/ that cannot be loaded: the same two lines with its error, 2, and no store file", async () => {
    const setup = await machine({ accounts: [] });
    const dataDir = missingDataDir(setup);
    for (const start of startsOf(setup))
      expect(await command(setup, { ...start, dataDir }), start.args.join(" ")).toEqual({
        code: 2,
        out: [NO_ACCOUNT, DATA_NOT_LOADED],
        err: [],
      });
    expect(existsSync(setup.storePath)).toBe(false);
  });
});

// ---- CG7 ----

const thresholdOf =
  (ore: number): Edit =>
  (doc) => {
    (doc.alerts as JsonObject).tax_card_gap_ore = ore;
  };

describe("CG7 the exit code", () => {
  const BASES = [
    { base: "nothing needs attention", data: FINE, edits: [], code: 0 },
    { base: "an account is mismatch", data: K2, edits: [], code: 2 },
    {
      base: "the transfers are error",
      data: withNoRecord(FINE, "acc-001"),
      edits: [matchDays(3)],
      code: 2,
    },
  ];
  // The gaps of the cases are 750000 øre and more, or 0. So each is above the first threshold or below the second.
  const THRESHOLDS = [1, 100_000_000];

  it.each(BASES.flatMap((b) => CASES.map((c) => ({ ...b, case: c.name, c }))))(
    "$case, and $base: $code, whatever the threshold of the alert is",
    async ({ c, data, edits, code }) => {
      for (const threshold of THRESHOLDS) {
        const setup = await setupOf(c, { data, edits: [...edits, thresholdOf(threshold)] });
        for (const args of [[], [SHOW, SHOW_TRANSFERS]]) {
          const ran = await command(setup, { args });
          expect(ran.code, args.join(" ")).toBe(code);
          expect(ran.out.at(-1)).toBe(args.length > 0 ? c.shown : c.plain);
        }
      }
    },
  );

  it.each(BASES)("the tax card is error, and $base: 2", async ({ data, edits }) => {
    const setup = await machine({ data, edits });
    for (const args of OPTION_LISTS) {
      const ran = await command(setup, { args, dataDir: missingDataDir(setup) });
      expect(ran.code, args.join(" ")).toBe(2);
      expect(ran.out.at(-1)).toBe(DATA_NOT_LOADED);
    }
  });
});

// ---- CG8 ----

describe("CG8 what is never in a line", () => {
  /** In øre and in kroner. */
  const textsOf = (ore: number): readonly string[] => {
    const text = String(ore);
    return [text, `${text.slice(0, -2)}.${text.slice(-2)}`];
  };
  const [CARD, EXPECTED, GAP, THRESHOLD] = [31_415_900, 58_000_300, 5_316_880, 76_543_210];
  const settings: Edit = (doc) => {
    thresholdOf(THRESHOLD)(doc);
    Object.assign(doc.tax as JsonObject, { table_number: "TABLEMARK", holiday_pay_rate: "11.73" });
  };
  /** Of the config, and never shown. */
  const NEVER = ["TABLEMARK", "11.73", ...textsOf(THRESHOLD)];
  /** Shown only with --show-amounts. */
  const HIDDEN = [
    ...[CARD, EXPECTED, GAP].flatMap(textsOf),
    ...["2030", "data/tax", "ordinary_income", "tax.interest_deduction", "too much", "too little"],
  ];
  const RESULTS = [
    {
      name: "a gap above 0",
      edits: [interestOf(CARD, EXPECTED)],
      shown: ["314159.00", "580003.00", " 53168.80", "2030", "too much"],
    },
    {
      name: "a gap below 0",
      edits: [interestOf(EXPECTED, CARD)],
      shown: ["314159.00", "580003.00", "-53168.80", "2030", "too little"],
    },
    {
      name: "an unknown rate",
      edits: [interestOf(CARD, EXPECTED)],
      change: { rate: UNKNOWN },
      shown: ["data/tax/2030.json#ordinary_income.rate"],
    },
    {
      name: "an unknown scope",
      edits: [interestOf(CARD, EXPECTED)],
      change: { scope: "?" as const },
      shown: ["tax.interest_deduction.scope"],
    },
  ];
  const setupFor = (c: (typeof RESULTS)[number]): Promise<Setup> =>
    setupOf(c, { edits: [matchDays(3), settings], data: withPairAndGroup(K2) });

  it.each(RESULTS)(
    "$name, without --show-amounts: no amount, year, source or direction, also with --show-transfers",
    async (c) => {
      const setup = await setupFor(c);
      for (const args of [[], [SHOW_TRANSFERS]]) {
        const { out } = await command(setup, { args, markers: [...NEVER, ...HIDDEN] });
        expect(out).toHaveLength(args.length === 0 ? 5 : 9);
      }
    },
  );

  it.each(RESULTS)(
    "$name, with --show-amounts: these are shown, but no table number, holiday pay rate or threshold",
    async (c) => {
      const setup = await setupFor(c);
      for (const args of OPTION_LISTS.filter((list) => has(list, SHOW))) {
        const { out } = await command(setup, { args, markers: NEVER });
        for (const text of c.shown) expect(out.at(-1)).toContain(text);
      }
    },
  );
});

// ---- CG9 ----

describe("CG9 the two options with a gap in an account, a pair, a group and a tax-card gap", () => {
  it.each([
    { name: "an account is mismatch", data: K2, code: 2 },
    { name: "no account needs attention", data: { "acc-003": "B1", "acc-004": "B2" }, code: 0 },
  ])(
    "$name: --show-amounts changes only the accounts and the tax card, --show-transfers only adds lines after that of the transfers, and the code is always $code",
    async ({ data, code }) => {
      const setup = await setupOf(
        { edits: [interestOf(10_000_000, 15_000_000)] },
        { edits: [matchDays(3)], data: withPairAndGroup(data) },
      );
      const run = (...args: readonly string[]) => command(setup, { args });
      const [plain, amounts, transfers] = [await run(), await run(SHOW), await run(SHOW_TRANSFERS)];
      const accountsOf = (out: readonly string[]) => out.slice(0, out.indexOf(TRANSFERS));

      expect(plain.out).toEqual([...accountsOf(plain.out), TRANSFERS, "tax card: gap computed"]);
      expect(plain.out).toHaveLength(5);
      expect(amounts.out).toEqual([
        ...accountsOf(amounts.out),
        TRANSFERS,
        "tax card: gap computed, income year 2030, interest on the card 100000.00 kr, expected interest 150000.00 kr, gap 10000.00 kr in yearly tax, too much is withheld",
      ]);
      expect(accountsOf(amounts.out).filter((line) => line.includes(": gap from "))).toHaveLength(
        code === 2 ? 2 : 1,
      );
      expect(transfers.out).toEqual([
        ...accountsOf(plain.out),
        TRANSFERS,
        ...SHOWN_TRANSFERS,
        "tax card: gap computed",
      ]);
      const both = [
        ...accountsOf(amounts.out),
        TRANSFERS,
        ...SHOWN_TRANSFERS,
        ...amounts.out.slice(-1),
      ];
      expect(await run(SHOW, SHOW_TRANSFERS)).toEqual({ code, out: both, err: [] });
      expect(await run(SHOW_TRANSFERS, SHOW)).toEqual({ code, out: both, err: [] });
      expect([plain.code, amounts.code, transfers.code]).toEqual([code, code, code]);
    },
  );
});
