// T095 check command: the transfers in whole commands on a real store (src/check-command/SPEC.md § Output, Transfers;
// § Exit codes; § Failures; criteria CT7 to CT10). `command` checks after every run the form and the place of every line,
// the numbers in the line of the transfers, the exit code against the lines, the markers, the rows and that the store is
// closed (tests/helpers/check-command.ts).
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccountPlan,
  command,
  type Data,
  hiddenTexts,
  machine,
  type MachineOptions,
  NO_CARD_INTEREST,
  readTransfers,
  resultsOf,
  SHOW,
  SHOW_TRANSFERS,
  shownTransfersOf,
  transfersOf,
} from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  damageRecords,
  matchDays,
  OPTION_LISTS,
  type Records,
  withDocuments,
  withNoRecord,
  withRecords,
} from "../../tests/helpers/check-transfers.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MARK, type Setup } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, inputOf } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { storedTransfer, tr, unbooked } from "../../tests/helpers/transfers.js";

afterEach(removeTempDirs);

/** The records of a pair, and those of an ambiguous group (K19). They change no result of the balance check. */
const PAIR: Records = {
  "acc-003": [["2026-03-02", -50_000]],
  "acc-004": [["2026-03-03", 50_000]],
};
const GROUP: Records = {
  "acc-001": [["2026-03-10", 20_000]],
  "acc-003": [["2026-03-10", -20_000]],
  "acc-004": [["2026-03-10", 20_000]],
};
const PAIR_AND_GROUP: Records = {
  "acc-001": [["2026-03-10", 20_000]],
  "acc-003": [
    ["2026-03-02", -50_000],
    ["2026-03-10", -20_000],
  ],
  "acc-004": [
    ["2026-03-03", 50_000],
    ["2026-03-10", 20_000],
  ],
};
/** No account needs attention; and the data of K2, where one does. */
const FINE: Data = { "acc-003": "B1", "acc-004": "B4" };
const K2: Data = { "acc-003": "B3", "acc-004": "B2" };
const SECTION = [matchDays(3)];

// ---- CT7 ----

describe("CT7 the line of the transfers in a command", () => {
  /** What the store and the config are like, and the one line of the transfers. */
  const CASES: readonly {
    readonly name: string;
    readonly options: MachineOptions;
    readonly damaged?: string;
    readonly line: string;
  }[] = [
    {
      name: "with the section, a pair and a group",
      options: { edits: SECTION, data: withRecords(K2, PAIR_AND_GROUP) },
      line: "transfers: matched, pairs 1, ambiguous groups 1",
    },
    {
      name: "with the section and no transfer",
      options: { edits: SECTION, data: K2 },
      line: "transfers: matched, pairs 0, ambiguous groups 0",
    },
    {
      name: "with the section, for sides that are one day too far apart",
      options: { edits: [matchDays(0)], data: withRecords(K2, PAIR) },
      line: "transfers: matched, pairs 0, ambiguous groups 0",
    },
    {
      name: "without the section",
      options: { data: withRecords(K2, PAIR_AND_GROUP) },
      line: "transfers: not-configured",
    },
    {
      name: "with an account whose records the store cannot read",
      options: { edits: SECTION, data: withRecords(K2, PAIR_AND_GROUP) },
      damaged: "acc-001",
      line: "transfers: error, acc-001, storage",
    },
    {
      name: "with an account that has a document that is no record",
      options: { edits: SECTION, data: withNoRecord(withRecords(K2, PAIR_AND_GROUP), "acc-001") },
      line: "transfers: error, acc-001, stored-invalid",
    },
    {
      name: "without the section, with records that cannot be read",
      options: { data: withNoRecord(K2, "acc-001") },
      line: "transfers: not-configured",
    },
  ];
  const ACCOUNTS = [
    "acc-001: unknown, not-configured",
    "acc-003: mismatch, compared 3, newer not compared 0, gaps 1",
    "acc-004: unconfirmed, compared 2, newer not compared 0, gaps 1",
  ];
  const setupOf = async ({ options, damaged }: (typeof CASES)[number]): Promise<Setup> => {
    const setup = await machine(options);
    if (damaged !== undefined) damageRecords(setup, damaged);
    return setup;
  };

  it.each(CASES)(
    "$name: once, after the lines of all accounts, the same with and without a terminal",
    async (c) => {
      const setup = await setupOf(c);
      for (const stdoutIsTerminal of [true, false])
        expect(await command(setup, { stdoutIsTerminal })).toEqual({
          code: 2,
          out: [...ACCOUNTS, c.line, NO_CARD_INTEREST],
          err: [],
        });
    },
  );

  it.each(CASES)("$name: the lines say what findTransfers gives", async (c) => {
    const setup = await setupOf(c);
    const { out } = await command(setup, { args: [SHOW_TRANSFERS] });
    expect(readTransfers(out)).toEqual(shownTransfersOf(await transfersOf(setup)));
  });

  it("an account of which neither the balance check nor the search can read the records has both errors, and the others their lines", async () => {
    const setup = await machine({ edits: SECTION, data: withRecords(FINE, PAIR_AND_GROUP) });
    damageRecords(setup, "acc-003");
    expect((await command(setup)).out).toEqual([
      "acc-001: unknown, not-configured",
      "acc-003: error, storage",
      "acc-004: equal, compared 3, newer not compared 0, gaps 0",
      "transfers: error, acc-003, storage",
      NO_CARD_INTEREST,
    ]);
  });
});

// ---- CT8 ----

describe("CT8 the two options with a gap, a pair and an ambiguous group", () => {
  const TRANSFERS = "transfers: matched, pairs 1, ambiguous groups 1";
  const SHOWN = [
    "transfer from acc-003 on 2026-03-02 to acc-004 on 2026-03-03, 500.00 kr",
    "ambiguous group 1: acc-001 on 2026-03-10, 200.00 kr",
    "ambiguous group 1: acc-003 on 2026-03-10, -200.00 kr",
    "ambiguous group 1: acc-004 on 2026-03-10, 200.00 kr",
  ];
  const CASES = [
    {
      code: 2,
      data: K2,
      plain: [
        "acc-001: unknown, not-configured",
        "acc-003: mismatch, compared 3, newer not compared 0, gaps 1",
        "acc-004: unconfirmed, compared 2, newer not compared 0, gaps 1",
      ],
      amounts: [
        "acc-001: unknown, not-configured",
        "acc-003: mismatch, compared 3, newer not compared 0, gaps 1, from 2026-03-01 to 2026-03-03, difference -120.00 kr",
        "acc-003: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, confirmed",
        "acc-004: unconfirmed, compared 2, newer not compared 0, gaps 1, from 2026-03-01 to 2026-03-02, difference -120.00 kr",
        "acc-004: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, not confirmed",
      ],
    },
    {
      code: 0,
      data: { "acc-003": "B1", "acc-004": "B2" },
      plain: [
        "acc-001: unknown, not-configured",
        "acc-003: equal, compared 2, newer not compared 0, gaps 0",
        "acc-004: unconfirmed, compared 2, newer not compared 0, gaps 1",
      ],
      amounts: [
        "acc-001: unknown, not-configured",
        "acc-003: equal, compared 2, newer not compared 0, gaps 0, from 2026-03-01 to 2026-03-02, difference 0.00 kr",
        "acc-004: unconfirmed, compared 2, newer not compared 0, gaps 1, from 2026-03-01 to 2026-03-02, difference -120.00 kr",
        "acc-004: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, not confirmed",
      ],
    },
  ] as const;

  it.each(CASES)(
    "all combinations give code $code; --show-amounts changes only the lines of the accounts, and --show-transfers only adds lines after that of the transfers",
    async ({ code, data, plain, amounts }) => {
      const setup = await machine({ edits: SECTION, data: withRecords(data, PAIR_AND_GROUP) });
      for (const args of OPTION_LISTS)
        expect(await command(setup, { args }), args.join(" ")).toEqual({
          code,
          out: [
            ...(args.includes(SHOW) ? amounts : plain),
            TRANSFERS,
            ...(args.includes(SHOW_TRANSFERS) ? SHOWN : []),
            NO_CARD_INTEREST,
          ],
          err: [],
        });
    },
  );

  it("outputs that throw on every line change neither the code nor the lines that are tried", async () => {
    const setup = await machine({ edits: SECTION, data: withRecords(K2, PAIR_AND_GROUP) });
    const args = [SHOW_TRANSFERS, SHOW];
    const usual = await command(setup, { args });
    expect(usual.out).toHaveLength(11);
    expect(await command(setup, { args, deaf: true })).toEqual(usual);
  });
});

// ---- CT9 ----

describe("CT9 the exit code, with every combination of the options", () => {
  const TRANSFERS: readonly {
    readonly name: string;
    readonly options: (data: Data) => MachineOptions;
    readonly damaged?: string;
    readonly line: string;
    readonly error?: true;
  }[] = [
    {
      name: "error, storage",
      options: (data) => ({ edits: SECTION, data: withRecords(data, GROUP) }),
      damaged: "acc-001",
      line: "transfers: error, acc-001, storage",
      error: true,
    },
    {
      name: "error, stored-invalid",
      options: (data) => ({ edits: SECTION, data: withNoRecord(data, "acc-001") }),
      line: "transfers: error, acc-001, stored-invalid",
      error: true,
    },
    {
      name: "not-configured",
      options: (data) => ({ data: withRecords(data, PAIR_AND_GROUP) }),
      line: "transfers: not-configured",
    },
    {
      name: "matched with a pair",
      options: (data) => ({ edits: SECTION, data: withRecords(data, PAIR) }),
      line: "transfers: matched, pairs 1, ambiguous groups 0",
    },
    {
      name: "matched with an ambiguous group",
      options: (data) => ({ edits: SECTION, data: withRecords(data, GROUP) }),
      line: "transfers: matched, pairs 0, ambiguous groups 1",
    },
  ];
  const CASES = TRANSFERS.flatMap((transfers) => [
    {
      ...transfers,
      accounts: "no account is mismatch or error",
      data: FINE,
      code: transfers.error ? 2 : 0,
    },
    { ...transfers, accounts: "an account is mismatch", data: K2, code: 2 },
  ]);

  it.each(CASES)("$name, and $accounts: $code", async ({ options, data, damaged, line, code }) => {
    const setup = await machine(options(data));
    if (damaged !== undefined) damageRecords(setup, damaged);
    for (const args of OPTION_LISTS) {
      const ran = await command(setup, { args });
      expect(ran.code, args.join(" ")).toBe(code);
      expect(ran.out).toContain(line);
    }
  });
});

// ---- CT10 ----

describe("CT10 what is never in a line", () => {
  const TEXTS = ["IDMARK", "DESCMARK", "FIELDMARK", "REFMARK", "KEYMARK", "STABLEMARK", "SEENMARK"];
  /** The number in the `rawRef` of the records of bank-b: there the balance check reads it. */
  const REF_NUMBER = "7654321";
  const ACCOUNTS: readonly AccountPlan[] = [
    { id: "acc-001", bank: "bank-a" },
    { id: "acc-003", bank: "bank-b" },
    { id: "acc-004", bank: "bank-b" },
  ];

  type Kind = "in a pair" | "in a group" | "without a partner" | "pending";
  /** Every record has a day of its own, and each kind amounts of its own. */
  const RECORDS: readonly {
    readonly kind: Kind;
    readonly accountId: string;
    readonly day: string;
    readonly amount: number;
  }[] = [
    { kind: "in a pair", accountId: "acc-003", day: "2026-04-11", amount: -3_141_592 },
    { kind: "in a pair", accountId: "acc-001", day: "2026-04-12", amount: 3_141_592 },
    { kind: "in a group", accountId: "acc-001", day: "2026-05-20", amount: 2_718_281 },
    { kind: "in a group", accountId: "acc-003", day: "2026-05-21", amount: -2_718_281 },
    { kind: "in a group", accountId: "acc-004", day: "2026-05-22", amount: 2_718_281 },
    { kind: "without a partner", accountId: "acc-004", day: "2026-06-17", amount: 1_618_033 },
    { kind: "without a partner", accountId: "acc-001", day: "2026-06-18", amount: -1_414_213 },
    { kind: "pending", accountId: "acc-004", day: "2026-07-18", amount: -5_772_156 },
  ];
  const textsOf = (kinds: readonly Kind[]): string[] =>
    RECORDS.filter(({ kind }) => kinds.includes(kind)).flatMap(({ day, amount }) => {
      const ore = String(Math.abs(amount));
      return [day, ore, `${ore.slice(0, -2)}.${ore.slice(-2)}`];
    });

  const documentOf = ({ kind, accountId, day, amount }: (typeof RECORDS)[number], i: number) => {
    const number = String(i);
    return storedTransfer(tr(accountId, `IDMARK-${number}`, day, amount), {
      ...(kind === "pending" ? unbooked("pending") : { bookedKey: `KEYMARK-${number}` }),
      description: `DESCMARK ${number}`,
      fields: { entry_reference: `FIELDMARK ${number}`, [`FIELDMARK name ${number}`]: null },
      rawRef: accountId === "acc-001" ? `REFMARK-${number}` : `raw:${accountId}:${REF_NUMBER}`,
      stableId: `STABLEMARK-${number}`,
      lastSeen: `SEENMARK-${number}`,
    });
  };
  /** A confirmed gap of -12345 øre between 2026-03-01 and 2026-03-02, which none of the records explains. */
  const BALANCES = inputOf([bal(1, 987_654_321), bal(2, 987_641_976), bal(3, 987_641_976)]);

  async function marked(): Promise<Setup> {
    const data = RECORDS.reduce<Data>(
      (all, record, i) => withDocuments(all, record.accountId, [documentOf(record, i)]),
      { "acc-003": BALANCES },
    );
    return machine({ marked: true, accounts: ACCOUNTS, edits: SECTION, data });
  }
  const MARKERS = [...TEXTS, REF_NUMBER, "987654321", "987641976", "NICKMARK", MARK.path];

  const PLAIN = [
    "acc-001: unknown, not-configured",
    "acc-003: mismatch, compared 3, newer not compared 0, gaps 1",
    "acc-004: unknown, too-few-balances",
  ];
  const AMOUNTS = [
    "acc-001: unknown, not-configured",
    "acc-003: mismatch, compared 3, newer not compared 0, gaps 1, from 2026-03-01 to 2026-03-03, difference -123.45 kr",
    "acc-003: gap from 2026-03-01 to 2026-03-02, difference -123.45 kr, confirmed",
    "acc-004: unknown, too-few-balances",
  ];
  const TRANSFERS = "transfers: matched, pairs 1, ambiguous groups 1";
  const SHOWN = [
    "transfer from acc-003 on 2026-04-11 to acc-001 on 2026-04-12, 31415.92 kr",
    "ambiguous group 1: acc-001 on 2026-05-20, 27182.81 kr",
    "ambiguous group 1: acc-003 on 2026-05-21, -27182.81 kr",
    "ambiguous group 1: acc-004 on 2026-05-22, 27182.81 kr",
  ];

  it.each([[[]], [[SHOW]]])(
    "with the options %j: no marker, and no booking date and no amount of any record",
    async (args: readonly string[]) => {
      const setup = await marked();
      const { code, out } = await command(setup, { args, markers: MARKERS });
      expect(code).toBe(2);
      const accounts = args.includes(SHOW) ? AMOUNTS : PLAIN;
      expect(out).toEqual([...accounts, TRANSFERS, NO_CARD_INTEREST]);
      const hidden = textsOf(["in a pair", "in a group", "without a partner", "pending"]);
      expect(hidden).toHaveLength(24);
      // None of them is a day or a difference of the balance check, which --show-amounts may show.
      const results = hiddenTexts(await resultsOf(setup));
      expect(results).toEqual(expect.arrayContaining(["2026-03-01", "2026-03-03", "123.45"]));
      expect(hidden.filter((text) => results.includes(text))).toEqual([]);
      for (const line of out) for (const text of hidden) expect(line).not.toContain(text);
    },
  );

  it.each([[[SHOW_TRANSFERS]], [[SHOW, SHOW_TRANSFERS]], [[SHOW_TRANSFERS, SHOW]]])(
    "with the options %j: no marker, and no booking date and no amount of a record in no pair and no group",
    async (args: readonly string[]) => {
      const { code, out } = await command(await marked(), { args, markers: MARKERS });
      expect(code).toBe(2);
      const accounts = args.includes(SHOW) ? AMOUNTS : PLAIN;
      expect(out).toEqual([...accounts, TRANSFERS, ...SHOWN, NO_CARD_INTEREST]);
      const hidden = textsOf(["without a partner", "pending"]);
      expect(hidden).toHaveLength(9);
      for (const line of out) for (const text of hidden) expect(line).not.toContain(text);
    },
  );
});
