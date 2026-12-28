// T093 check command: whole commands on a real store (src/check-command/SPEC.md § Effect on the store, § Output,
// § Exit codes, § Failures; criteria CK6 to CK11). `command` checks after every run the form of every line, the markers,
// the one line per account in config order, the exit code against the lines, the rows and that the store is closed.
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  atBankB,
  command,
  contents,
  type Data,
  type Edit,
  hiddenTexts,
  ioOf,
  isGapLine,
  machine,
  type MachineOptions,
  NO_ACCOUNT,
  NO_CARD_INTEREST,
  PREFIX,
  readBack,
  resultsOf,
  SHOW,
  shownOf,
  UNEXPECTED,
  withoutAmounts,
} from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  MARK,
  profileIn,
  putSecret,
  type Setup,
  withStore,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { openFilesUnder, removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ALL_TABLES, oneOfEach } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bal,
  inputOf,
  rec,
  type StoredAccount,
  storedOf,
  storedUnbooked,
} from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docA, ID, okOf, rawDb, withRaw } from "../../tests/helpers/scenarios.js";
import { type CheckCommandIo, runCheckCommand } from "./index.js";

afterEach(removeTempDirs);

const MAX = Number.MAX_SAFE_INTEGER;
/** Data whose sums leave the safe range. */
const OUT_OF_RANGE = inputOf([bal(1, MAX), bal(2, MAX)], [rec(1, "2026-02-20", -1)]);
/** Makes the balances of an account unreadable, so that reading them gives a storage error. */
const damage = ({ storePath }: Setup, accountId: string): void => {
  withRaw(storePath, (db) => {
    const { changes } = db
      .prepare("UPDATE balances SET document = x'00' WHERE account_id = ?")
      .run(accountId);
    expect(Number(changes)).toBeGreaterThan(0);
  });
};
/** Stored data with a balance that is not one. */
function invalid(accountId: string): StoredAccount {
  const stored = storedOf(accountId, inputOf([bal(1, 100_000), bal(2, 88_000)]));
  const document = { _synthetic: true, note: "SYNTHETIC, not a balance" };
  return { ...stored, balances: [...stored.balances, { day: "2026-03-09", document }] };
}

// ---- CK6 ----

describe("CK6 the store", () => {
  it("no row of a store with import data, a consent, a pushed list, a scenario, a list of sent alerts, an entered loan balance and an investment entry changes", async () => {
    const setup = await machine({ data: { "acc-003": "B3", "acc-004": "B2" } });
    await withStore(setup, async (store) => {
      const { imports, consents, pushedLists, scenarios, sentAlerts } = store;
      okOf(await imports.commit("acc-001", 0, oneOfEach()));
      okOf(await consents.save("bank-b", 0, { _synthetic: true }));
      okOf(await scenarios.create(ID, docA()));
      okOf(await sentAlerts.save(0, ["other:synthetic"]));
      okOf(await store.loanBalances.add("loan-a", { _synthetic: true }));
      okOf(await store.investmentEntries.add([{ _synthetic: true }]));
      if (pushedLists === undefined) throw new Error("the store has no pushed lists");
      okOf(await pushedLists.save("acc-003", "synthetic-actual-1", ["synthetic-1"]));
    });
    const before = contents(setup);
    const tables = Array.isArray(before)
      ? before.map((row: string) => row.slice(0, row.indexOf(":")))
      : [];
    expect([...new Set(tables)].sort()).toEqual(ALL_TABLES);
    for (const args of [[], [SHOW]]) expect((await command(setup, { args })).code).toBe(2);
    expect(contents(setup)).toEqual(before);
  });

  it("without a store file one is made, and each account that can be checked is unknown, too-few-balances", async () => {
    const setup = await machine({
      accounts: [
        { id: "acc-004", bank: "bank-b" },
        { id: "acc-001", bank: "bank-a" },
        { id: "acc-005", bank: "bank-c" },
        { id: "acc-003", bank: "bank-b" },
      ],
    });
    expect(existsSync(setup.storePath)).toBe(false);
    expect(await command(setup)).toEqual({
      code: 0,
      out: [
        "acc-004: unknown, too-few-balances",
        "acc-001: unknown, not-configured",
        "acc-005: unknown, balance-includes-pending",
        "acc-003: unknown, too-few-balances",
        "transfers: not-configured",
        NO_CARD_INTEREST,
      ],
      err: [],
    });
    expect(existsSync(setup.storePath)).toBe(true);
  });

  it("beside an open BEGIN IMMEDIATE with changed rows, the result is that of the data before it", async () => {
    const setup = await machine({ data: { "acc-003": "B3" }, accounts: atBankB("acc-003") });
    const usual = await command(setup, { args: [SHOW] });
    expect(usual.code).toBe(2);
    const db = rawDb(setup.storePath);
    try {
      db.exec("BEGIN IMMEDIATE");
      const { changes } = db
        .prepare("DELETE FROM balances WHERE account_id = 'acc-003' AND day = '2026-03-03'")
        .run();
      expect(Number(changes)).toBe(1);
      const beside = await command(setup, { args: [SHOW], storeOpenInTest: true });
      expect(beside).toEqual(usual);
      expect(db.isTransaction).toBe(true);
      db.exec("COMMIT");
    } finally {
      db.close();
    }
    expect(openFilesUnder(setup.dataDir)).toEqual([]);
    // The change was one that shows once it is committed.
    expect(await command(setup)).toEqual({
      code: 0,
      out: [
        "acc-003: unconfirmed, compared 2, newer not compared 0, gaps 1",
        "transfers: not-configured",
        NO_CARD_INTEREST,
      ],
      err: [],
    });
  });
});

// ---- CK7 and CK8 ----

/** One account for every kind, reason and code that stored data can give, not in the order of their ids. */
const EVERY_RESULT: MachineOptions & { readonly data: Data } = {
  accounts: [
    ...atBankB("acc-009", "acc-002"),
    { id: "acc-007", bank: "bank-c" },
    ...atBankB("acc-003", "acc-008"),
    { id: "acc-001", bank: "bank-a" },
    ...atBankB("acc-006", "acc-005", "acc-004"),
  ],
  data: {
    "acc-002": "B6",
    "acc-003": "B12",
    "acc-004": "B2",
    "acc-005": invalid("acc-005"),
    "acc-006": OUT_OF_RANGE,
    "acc-007": "B3",
    "acc-008": "B1",
    "acc-009": "B13",
  },
};
async function everyResult(marked = false): Promise<Setup> {
  const setup = await machine({ ...EVERY_RESULT, marked });
  damage(setup, "acc-008");
  return setup;
}

describe("CK7 the lines of a command without the option", () => {
  it("one for each configured account, in config order, for every kind, reason and code", async () => {
    expect(await command(await everyResult())).toEqual({
      code: 2,
      out: [
        "acc-009: unknown, too-few-balances",
        "acc-002: mismatch, compared 5, newer not compared 0, gaps 2",
        "acc-007: unknown, balance-includes-pending",
        "acc-003: equal, compared 2, newer not compared 1, gaps 0",
        "acc-008: error, storage",
        "acc-001: unknown, not-configured",
        "acc-006: error, amount-out-of-range",
        "acc-005: error, stored-invalid",
        "acc-004: unconfirmed, compared 2, newer not compared 0, gaps 1",
        "transfers: not-configured",
        NO_CARD_INTEREST,
      ],
      err: [],
    });
  });
});

describe("CK8 the lines of a command with the option", () => {
  it("the days, the difference and the gaps of each account come before the next account", async () => {
    expect((await command(await everyResult(), { args: [SHOW] })).out).toEqual([
      "acc-009: unknown, too-few-balances",
      "acc-002: mismatch, compared 5, newer not compared 0, gaps 2, from 2026-03-01 to 2026-03-05, difference -150.00 kr",
      "acc-002: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, confirmed",
      "acc-002: gap from 2026-03-03 to 2026-03-04, difference -30.00 kr, confirmed",
      "acc-007: unknown, balance-includes-pending",
      "acc-003: equal, compared 2, newer not compared 1, gaps 0, from 2026-03-01 to 2026-03-02, difference 0.00 kr",
      "acc-008: error, storage",
      "acc-001: unknown, not-configured",
      "acc-006: error, amount-out-of-range",
      "acc-005: error, stored-invalid",
      "acc-004: unconfirmed, compared 2, newer not compared 0, gaps 1, from 2026-03-01 to 2026-03-02, difference -120.00 kr",
      "acc-004: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, not confirmed",
      "transfers: not-configured",
      NO_CARD_INTEREST,
    ]);
  });

  it("the lines say exactly what checkBalances gives for the stored data", async () => {
    const setup = await everyResult();
    const { out } = await command(setup, { args: [SHOW] });
    expect(readBack(out)).toEqual(shownOf(await resultsOf(setup)));
  });
});

// ---- CK9 ----

describe("CK9 what is never in a line", () => {
  const TYPES = ["TYPEMARK", "OTHERMARK"] as const;
  const [balanceType, otherType] = TYPES;
  const markedType: Edit = (doc) => {
    profileIn(doc).balance_type = balanceType;
  };
  /** Differences of -12345 and 23456 øre, between balances and records with amounts of their own. */
  const input = inputOf(
    [
      bal(1, 987_654_321, { balanceType }),
      bal(2, 987_641_976, { balanceType }),
      bal(3, 444_555_666, { balanceType: otherType }),
      bal(4, 987_665_432, { balanceType }),
    ],
    [rec(1, "2026-02-20", -554_433_221), rec(1, "2026-02-21", 667_788_991)],
  );
  const AMOUNT_MARKS = [
    ...["987654321", "987641976", "444555666", "987665432", "554433221", "667788991"],
    ...["9876543.21", "9876419.76", "4445556.66", "9876654.32", "5544332.21", "6677889.91"],
  ];

  async function marked(): Promise<{ setup: Setup; markers: string[] }> {
    const usual = storedOf("acc-003", input);
    const pending = storedUnbooked("acc-003", "pending", -776_655_443, "raw:PENDMARK");
    const stored = { ...usual, records: [...usual.records, pending] };
    const setup = await machine({
      marked: true,
      edits: [markedType],
      data: { "acc-003": stored, "acc-004": invalid("acc-004") },
    });
    const ids = stored.records.map(({ id }) => id);
    expect(ids).toHaveLength(3);
    const markers = [...TYPES, ...AMOUNT_MARKS, ...ids, "776655443", "PENDMARK", MARK.path];
    return { setup, markers };
  }

  it("without the option: no marker, and no day and no difference of a result", async () => {
    const { setup, markers } = await marked();
    const { code, out } = await command(setup, { markers });
    expect(code).toBe(2);
    expect(out[1]).toBe("acc-003: mismatch, compared 3, newer not compared 0, gaps 2");
    const hidden = hiddenTexts(await resultsOf(setup));
    for (const text of ["2026-03-01", "12345", "123.45", "23456", "234.56"])
      expect(hidden).toContain(text);
    for (const line of out) for (const text of hidden) expect(line).not.toContain(text);
  });

  it("with the option: no marker, only days and differences", async () => {
    const { setup, markers } = await marked();
    expect((await command(setup, { args: [SHOW], markers })).out).toEqual([
      "acc-001: unknown, not-configured",
      "acc-003: mismatch, compared 3, newer not compared 0, gaps 2, from 2026-03-01 to 2026-03-04, difference 111.11 kr",
      "acc-003: gap from 2026-03-01 to 2026-03-02, difference -123.45 kr, confirmed",
      "acc-003: gap from 2026-03-02 to 2026-03-04, difference 234.56 kr, not confirmed",
      "acc-004: error, stored-invalid",
      "transfers: not-configured",
      NO_CARD_INTEREST,
    ]);
  });

  it("no refusal repeats a secret that it cannot use", async () => {
    const SECRET = "secretmark-ck9x";
    const refusals = [
      ["store-path", SECRET, 'secret "store-path": must be one absolute path with no .. segment'],
      ["store-key", SECRET, 'secret "store-key": must be a key of the right length in hex digits'],
    ] as const;
    for (const [name, content, message] of refusals) {
      const { setup, markers } = await marked();
      putSecret(setup, name, content);
      const ran = await command(setup, { markers: [...markers, SECRET] });
      expect(ran).toEqual({ code: 1, out: [], err: [message] });
    }
  });
});

// ---- CK10 ----

describe("CK10 the exit code of a command", () => {
  const IDS = ["acc-003", "acc-004", "acc-005"] as const;

  it.each([
    ["equal", "B1", 0],
    ["unconfirmed", "B2", 0],
    ["unknown", "B13", 0],
    ["mismatch", "B3", 2],
    ["error, stored-invalid", null, 2],
    ["error, amount-out-of-range", OUT_OF_RANGE, 2],
  ] as const)(
    "%s in the first, the middle or the last place, with and without the option",
    async (shown, data, code) => {
      for (const id of IDS) {
        const usual = Object.fromEntries(IDS.map((other) => [other, "B1"]));
        const setup = await machine({
          accounts: atBankB(...IDS),
          data: { ...usual, [id]: data ?? invalid(id) },
        });
        for (const args of [[], [SHOW]]) {
          const ran = await command(setup, { args });
          expect(ran.code, id).toBe(code);
          expect(ran.out.some((line) => line.startsWith(`${id}: ${shown}`))).toBe(true);
        }
      }
    },
  );

  it("a storage error of one account gives 2, and the other accounts are still checked", async () => {
    const setup = await machine({ data: { "acc-003": "B1", "acc-004": "B1" } });
    damage(setup, "acc-003");
    expect(await command(setup)).toMatchObject({
      code: 2,
      out: [
        "acc-001: unknown, not-configured",
        "acc-003: error, storage",
        "acc-004: equal, compared 2, newer not compared 0, gaps 0",
        "transfers: not-configured",
        NO_CARD_INTEREST,
      ],
    });
  });
});

// ---- CK11 ----

describe("CK11 failures", () => {
  it("outputs that throw on every line change neither the code nor the lines that are tried", async () => {
    const setup = await everyResult();
    const cases = [
      { args: [], code: 2, lines: 11 },
      { args: [SHOW], code: 2, lines: 14 },
      { args: ["x"], code: 1, lines: 1 },
      { args: [], env: { ...setup.env, FINANCE_SECRETS_DIR: undefined }, code: 1, lines: 1 },
    ];
    for (const { code, lines, ...over } of cases) {
      const usual = await command(setup, over);
      expect(usual.code).toBe(code);
      expect([...usual.out, ...usual.err]).toHaveLength(lines);
      expect(await command(setup, { ...over, deaf: true })).toEqual(usual);
    }
  });

  it("the same holds without an account, and for a config with several errors", async () => {
    const none = await machine({ accounts: [] });
    const out = [NO_ACCOUNT, NO_CARD_INTEREST];
    expect(await command(none, { deaf: true })).toEqual({ code: 0, out, err: [] });
    const wrong = await machine({
      edits: [(doc) => Object.assign(doc, { banks: [], version: 0 })],
    });
    const usual = await command(wrong);
    expect(usual.err.length).toBeGreaterThanOrEqual(2);
    expect(await command(wrong, { deaf: true })).toEqual(usual);
  });

  const THROWN = "THROWMARK";
  const fail = (): never => {
    throw new Error(THROWN);
  };
  /** Each replaces a part of `io` by one that throws when it is read. */
  const THROWING: readonly (readonly [string, (io: CheckCommandIo) => CheckCommandIo])[] = [
    ["io.args", (io) => Object.defineProperty({ ...io }, "args", { get: fail })],
    ["io.env", (io) => Object.defineProperty({ ...io }, "env", { get: fail })],
    ["every variable of io.env", (io) => ({ ...io, env: new Proxy({}, { get: fail }) })],
    [
      "FINANCE_SECRETS_DIR in io.env",
      (io) => ({
        ...io,
        env: Object.defineProperty({ ...io.env }, "FINANCE_SECRETS_DIR", { get: fail }),
      }),
    ],
  ];

  it.each(THROWING)(
    "reading %s throws: 1, unexpected error, and nothing else",
    async (_n, broken) => {
      const setup = await machine({ data: { "acc-003": "B1" } });
      for (const deaf of [false, true]) {
        const { io, out, err } = ioOf(setup, { deaf });
        expect(await runCheckCommand(broken(io))).toBe(1);
        expect({ out, err }).toEqual({ out: [], err: [`${PREFIX}${UNEXPECTED}`] });
        expect(openFilesUnder(setup.dataDir)).toEqual([]);
      }
    },
  );
});

describe("CK8 and CK10 the option changes only what is shown", () => {
  it("the lines without the option are those with it, without the gaps and from `, from ` on", async () => {
    const setup = await everyResult();
    const plain = await command(setup);
    const shown = await command(setup, { args: [SHOW] });
    expect(shown.out.filter(isGapLine)).toHaveLength(3);
    expect(withoutAmounts(shown.out)).toEqual(plain.out);
    expect(shown.code).toBe(plain.code);
  });
});
