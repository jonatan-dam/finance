// T107 check command: the lines of the imports in whole commands on a real store (src/check-command/SPEC.md § Output,
// Imports; § Exit codes; § Failures; criteria CP6 to CP10). `command` checks after every run that there is one such line
// per account in config order, directly before that of the transfers and only with --show-imports, that the code is 2
// exactly when a line says so, and that the rows are unchanged (tests/helpers/check-command.ts).
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccountPlan,
  command,
  type Data,
  DEFAULT_ACCOUNTS,
  type Edit,
  hiddenTexts,
  importsOf,
  machine,
  NO_CARD_INTEREST,
  readImports,
  resultsOf,
  SHOW,
  SHOW_IMPORTS,
  SHOW_TRANSFERS,
  shownImportsOf,
} from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_OPTION_LISTS,
  damageState,
  IMPORT_LISTS,
  importedUpTo,
  maxAgeOf,
  NOT_VALID,
  U,
  withState,
} from "../../tests/helpers/check-imports.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { interestOf } from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { matchDays, withNoRecord, withRecords } from "../../tests/helpers/check-transfers.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bankIn, profileIn } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { clone, type JsonObject } from "../../tests/helpers/json.js";

afterEach(removeTempDirs);

/** Every account is equal (K1), and a mismatch and an unconfirmed account, each with a gap (K2). */
const FINE: Data = { "acc-003": "B1", "acc-004": "B4" };
const K2: Data = { "acc-003": "B3", "acc-004": "B2" };
const IMPORTS = { args: [SHOW_IMPORTS] };

// ---- CP6 ----

/** Moves the account to `bank-d`: on the route of `bank-b`, but its profile has no settings for the balance check. */
const atBankWithoutSettings =
  (accountId: string): Edit =>
  (doc) => {
    const profile = Object.entries(clone(profileIn(doc)));
    (doc.profiles as JsonObject)["profile-d"] = Object.fromEntries(
      profile.filter(([name]) => name !== "balance_check"),
    );
    const bank = { ...clone(bankIn(doc)), id: "bank-d", profile: "profile-d" };
    (doc.banks as JsonObject[]).push(bank);
    for (const account of doc.accounts as JsonObject[])
      if (account.id === accountId) account.bank = "bank-d";
  };

describe("CP6 the lines of the imports in a command", () => {
  /** Not in the order of the ids. `bank-a` has the adapter `sb1` and no settings for the balance check. */
  const ACCOUNTS: readonly AccountPlan[] = [
    { id: "acc-006", bank: "bank-b" },
    { id: "acc-001", bank: "bank-a" },
    { id: "acc-004", bank: "bank-b" },
    { id: "acc-002", bank: "bank-a" },
    { id: "acc-003", bank: "bank-b" },
    { id: "acc-005", bank: "bank-b" },
  ];
  const DATA = withState(
    withState(
      withState(withState({ "acc-003": "B3" }, "acc-004", U), "acc-002", U),
      "acc-005",
      importedUpTo("2026-02-27"),
    ),
    "acc-006",
    NOT_VALID,
  );
  const LINES = [
    "import of acc-006: error, stored-invalid",
    "import of acc-001: never tried",
    "import of acc-004: never imported, last tried on 2026-03-10",
    "import of acc-002: never imported, last tried on 2026-03-10",
    "import of acc-003: transactions up to 2026-03-03",
    "import of acc-005: transactions up to 2026-02-27",
  ];

  it("one for each account in config order, after all accounts and gaps and before the transfers, for each kind and with and without balance check settings", async () => {
    const edits = [atBankWithoutSettings("acc-005")];
    const setup = await machine({ accounts: ACCOUNTS, edits, data: DATA });
    expect(await command(setup, { args: [SHOW, SHOW_IMPORTS] })).toEqual({
      code: 2,
      out: [
        "acc-006: error, stored-invalid",
        "acc-001: unknown, not-configured",
        "acc-004: unknown, too-few-balances",
        "acc-002: unknown, not-configured",
        "acc-003: mismatch, compared 3, newer not compared 0, gaps 1, from 2026-03-01 to 2026-03-03, difference -120.00 kr",
        "acc-003: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, confirmed",
        "acc-005: unknown, not-configured",
        ...LINES,
        "transfers: not-configured",
        NO_CARD_INTEREST,
      ],
      err: [],
    });
  });

  it("they say what storedImportProgress gives for the stored data", async () => {
    const setup = await machine({ accounts: ACCOUNTS, data: DATA });
    const { out } = await command(setup, IMPORTS);
    expect(readImports(out)).toEqual(shownImportsOf(await importsOf(setup)));
  });

  it("without a store file, every account is never tried, and the code is 0", async () => {
    const { code, out } = await command(await machine({ accounts: ACCOUNTS }), IMPORTS);
    expect(code).toBe(0);
    expect(out.slice(6, 12)).toEqual(ACCOUNTS.map(({ id }) => `import of ${id}: never tried`));
  });
});

// ---- CP7 and CP8: errors ----

const FAULTS: readonly {
  readonly name: string;
  readonly code: "stored-invalid" | "storage";
}[] = [
  { name: "a state that is not valid", code: "stored-invalid" },
  { name: "a state whose stored bytes are damaged", code: "storage" },
];
/** A machine on which reading the import state of `accountId` gives this error. */
async function faulty(
  code: (typeof FAULTS)[number]["code"],
  accountId: string,
  o: { readonly data: Data; readonly accounts?: readonly AccountPlan[] },
) {
  const state = code === "stored-invalid" ? NOT_VALID : U;
  const setup = await machine({ ...o, data: withState(o.data, accountId, state) });
  if (code === "storage") damageState(setup, accountId);
  return setup;
}

describe("CP7 an import state that cannot be read, in a command", () => {
  it.each(FAULTS.flatMap((f) => DEFAULT_ACCOUNTS.map(({ id }) => ({ ...f, id }))))(
    "$name of $id: `error, $code` in its import line, and those of the others are as without the fault",
    async ({ code, id }) => {
      const usual = await command(await machine({ data: FINE }), IMPORTS);
      const usualLines = [
        "import of acc-001: never tried",
        "import of acc-003: transactions up to 2026-03-02",
        "import of acc-004: transactions up to 2026-03-03",
      ];
      expect(usual).toMatchObject({ code: 0, err: [] });
      expect(usual.out.slice(3, 6)).toEqual(usualLines);
      const ran = await command(await faulty(code, id, { data: FINE }), IMPORTS);
      expect(ran.code).toBe(2);
      expect(ran.out.slice(3, 6)).toEqual(
        usualLines.map((line) =>
          line.startsWith(`import of ${id}: `) ? `import of ${id}: error, ${code}` : line,
        ),
      );
    },
  );
});

describe("CP8 the exit code", () => {
  const [first, ...others] = DEFAULT_ACCOUNTS;
  if (first === undefined) throw new Error("no first account");
  const PLACES = [
    { place: "first", accounts: [first, ...others] },
    { place: "in the middle", accounts: [...others.slice(0, 1), first, ...others.slice(1)] },
    { place: "last", accounts: [...others, first] },
  ];
  it.each(FAULTS.flatMap((f) => PLACES.map((p) => ({ ...f, ...p }))))(
    "$name of an account that is not checked and is $place: 2 with --show-imports although nothing else needs attention, and 0 without",
    async ({ code, accounts }) => {
      const setup = await faulty(code, "acc-001", { data: FINE, accounts });
      for (const args of IMPORT_LISTS)
        expect((await command(setup, { args })).code, args.join(" ")).toBe(2);
      expect((await command(setup)).code).toBe(0);
    },
  );

  const PROGRESS = [
    { name: "never tried", state: undefined, says: "never tried" },
    { name: "never imported", state: U, says: "never imported, last tried on 2026-03-10" },
    ...["2000-01-01", "2026-03-10", "2099-12-31"].map((day) => ({
      name: `imported up to ${day}`,
      state: importedUpTo(day),
      says: `transactions up to ${day}`,
    })),
  ];
  const BASES = [
    { base: "nothing needs attention", data: FINE, edits: [], code: 0 },
    { base: "an account is mismatch", data: K2, edits: [], code: 2 },
    // The document that is no record belongs to acc-003, which gives that account an error too.
    {
      base: "the transfers are error",
      data: withNoRecord(FINE, "acc-003"),
      edits: [matchDays(3)],
      code: 2,
    },
  ];
  it.each(PROGRESS.flatMap((p) => BASES.map((b) => ({ ...p, ...b }))))(
    "$name, and $base: $code",
    async ({ state, says, data, edits, code }) => {
      const setup = await machine({
        edits: [...edits, maxAgeOf(1)],
        data: state === undefined ? data : withState(data, "acc-001", state),
      });
      const ran = await command(setup, IMPORTS);
      expect(ran.code).toBe(code);
      expect(ran.out).toContain(`import of acc-001: ${says}`);
      expect((await command(setup)).code).toBe(code);
    },
  );

  it.each([
    { section: "without the section reconcile", edits: [] },
    { section: "with the section reconcile", edits: [matchDays(3)] },
  ])(
    "$section, a state that is not valid of an account without balance check settings changes neither a line nor the code without --show-imports",
    async ({ edits }) => {
      const valid = await machine({ edits, data: withState(FINE, "acc-001", U) });
      const notValid = await machine({ edits, data: withState(FINE, "acc-001", NOT_VALID) });
      for (const args of ALL_OPTION_LISTS.filter((list) => !list.includes(SHOW_IMPORTS))) {
        const usual = await command(valid, { args });
        expect(usual.code).toBe(0);
        expect(await command(notValid, { args }), args.join(" ")).toEqual(usual);
      }
    },
  );
});

// ---- CP9 and CP10 ----

/** One pair and one ambiguous group. They change no result of the balance check. */
const withPairAndGroup = (data: Data): Data =>
  withRecords(data, {
    "acc-001": [["2026-04-10", 2_000_000]],
    "acc-003": [
      ["2026-04-02", -5_000_000],
      ["2026-04-10", -2_000_000],
    ],
    "acc-004": [
      ["2026-04-03", 5_000_000],
      ["2026-04-10", 2_000_000],
    ],
  });
const ACCOUNTS: readonly AccountPlan[] = [...DEFAULT_ACCOUNTS, { id: "acc-005", bank: "bank-b" }];
const EDITS = [matchDays(3), interestOf(10_000_000, 15_000_000)];
const TRANSFERS = "transfers: matched, pairs 1, ambiguous groups 1";
const SHOWN_TRANSFERS = [
  "transfer from acc-003 on 2026-04-02 to acc-004 on 2026-04-03, 50000.00 kr",
  "ambiguous group 1: acc-001 on 2026-04-10, 20000.00 kr",
  "ambiguous group 1: acc-003 on 2026-04-10, -20000.00 kr",
  "ambiguous group 1: acc-004 on 2026-04-10, 20000.00 kr",
];
const TAX_CARD = "tax card: gap computed";
const TAX_CARD_AMOUNTS =
  "tax card: gap computed, income year 2030, interest on the card 100000.00 kr, expected interest 150000.00 kr, gap 10000.00 kr in yearly tax, too much is withheld";
const UNCONFIRMED = "acc-004: unconfirmed, compared 2, newer not compared 0, gaps 1";
const UNCONFIRMED_AMOUNTS = [
  `${UNCONFIRMED}, from 2026-03-01 to 2026-03-02, difference -120.00 kr`,
  "acc-004: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, not confirmed",
];

describe("CP9 the three options with a gap, a pair, a group, a tax-card gap and three kinds of import", () => {
  const LINES = [
    "import of acc-001: never imported, last tried on 2026-03-10",
    "import of acc-003: transactions up to 2026-03-03",
    "import of acc-004: transactions up to 2026-03-02",
    "import of acc-005: never tried",
  ];
  const EQUAL = "acc-003: equal, compared 2, newer not compared 0, gaps 0";
  const MISMATCH = "acc-003: mismatch, compared 3, newer not compared 0, gaps 1";
  it.each([
    {
      code: 0,
      data: { "acc-003": "B1", "acc-004": "B2" },
      plain: [EQUAL],
      amounts: [`${EQUAL}, from 2026-03-01 to 2026-03-02, difference 0.00 kr`],
      lines: LINES.with(1, "import of acc-003: transactions up to 2026-03-02"),
    },
    {
      code: 2,
      data: K2,
      plain: [MISMATCH],
      amounts: [
        `${MISMATCH}, from 2026-03-01 to 2026-03-03, difference -120.00 kr`,
        "acc-003: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, confirmed",
      ],
      lines: LINES,
    },
  ])(
    "every combination gives code $code, and each option only adds or changes its own lines",
    async ({ code, data, plain, amounts, lines }) => {
      const setup = await machine({
        accounts: ACCOUNTS,
        edits: EDITS,
        data: withState(withPairAndGroup(data), "acc-001", {
          ...U,
          pendingTransactions: 2,
        }),
      });
      for (const args of ALL_OPTION_LISTS) {
        const show = args.includes(SHOW);
        expect(await command(setup, { args }), args.join(" ")).toEqual({
          code,
          out: [
            "acc-001: unknown, not-configured",
            ...(show ? [...amounts, ...UNCONFIRMED_AMOUNTS] : [...plain, UNCONFIRMED]),
            "acc-005: unknown, too-few-balances",
            ...(args.includes(SHOW_IMPORTS) ? lines : []),
            TRANSFERS,
            ...(args.includes(SHOW_TRANSFERS) ? SHOWN_TRANSFERS : []),
            show ? TAX_CARD_AMOUNTS : TAX_CARD,
          ],
          err: [],
        });
      }
    },
  );
});

describe("CP10 what is never in a line", () => {
  /** The consent, the pause, the time of the last attempt, the days of the raw responses and the two counts. */
  const NEVER = [
    ...["CONSENTMARK", "2031-07-08", "09:10:11", "23:47", "2033-04-05", "987654", "876543"],
    // The day of the last attempt of the account that is imported.
    "2027-02-13",
  ];
  const IMPORTED_TO = "2027-01-12";
  const LAST_TRIED = "2027-03-14";
  const marked = (day: string, importedTo: string | null) => ({
    attempts: 987_654,
    lastAttempt: { at: { day, time: "23:47" }, countThatDay: 876_543 },
    pausedUntil: "2031-07-08T09:10:11.123Z",
    expiredConsent: "CONSENTMARK",
    importedTo,
    raws: [{ number: 2, day: "2033-04-05" }],
    pendingTransactions: null,
    pendingBalance: 2,
  });

  it.each(ALL_OPTION_LISTS.map((args) => [args.join(" ") || "no option", args] as const))(
    "%s: no marker of the import states, and only what the options ask for",
    async (_name, args) => {
      let data = withPairAndGroup(K2);
      data = withState(data, "acc-001", marked(LAST_TRIED, null));
      data = withState(data, "acc-003", marked("2027-02-13", IMPORTED_TO));
      // Not the day of B2, which is also a day of the balance check.
      data = withState(data, "acc-004", importedUpTo(IMPORTED_TO));
      const setup = await machine({ accounts: ACCOUNTS, edits: EDITS, data });
      const importDays = [IMPORTED_TO, LAST_TRIED];
      const amounts = [
        ...hiddenTexts(await resultsOf(setup)),
        ...["100000.00", "150000.00", "2030", "too much"],
      ];
      // With the comma, because the expected interest ends with the same digits.
      const transfers = ["2026-04-02", "2026-04-03", "2026-04-10", ", 50000.00", "20000.00"];
      // The days of the imports are no other day that a line can show.
      expect(amounts).toEqual(expect.arrayContaining(["2026-03-01", "2026-03-03", "120.00"]));
      expect(importDays.filter((day) => [...amounts, ...transfers].includes(day))).toEqual([]);

      const shownWith = [
        { option: SHOW_IMPORTS, texts: importDays },
        { option: SHOW, texts: amounts },
        { option: SHOW_TRANSFERS, texts: transfers },
      ];
      const hidden = shownWith.flatMap(({ option, texts }) => (args.includes(option) ? [] : texts));
      const { code, out } = await command(setup, { args, markers: [...NEVER, ...hidden] });
      expect(code).toBe(2);
      for (const { option, texts } of shownWith)
        if (args.includes(option))
          // An amount in øre is never shown, only in kroner.
          for (const text of texts.filter((shown) => shown !== "12000"))
            expect(out.join("\n"), option).toContain(text);
    },
  );
});
