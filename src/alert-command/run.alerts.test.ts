// T192 alert command: what is read and which alerts are sent (src/alert-command/SPEC.md § Order of a command, § What still
// counts; criteria AC4, AC5 and AC6). A real store with data in the forms of src/ingest and src/consent-command. Faults
// that stored data cannot bring about (a call that rejects) go through the internal `runAlerts`.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AlertMachine,
  alertMachine,
  alertsOf,
  command,
  CONSENT_A,
  CONSENT_B,
  DEFAULT_DATA,
  E,
  END,
  importedTo,
  LINE,
  listOf,
  NO_LIST,
  OUT,
  rejecting,
  replaced,
  type Run,
  runWith,
  S,
  SOON,
  WITHOUT_ACC_001,
  type WithOver,
} from "../../tests/helpers/alert-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failedKey, SUBJECT, TEXT } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { atBankB, type Edit, storedFor } from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { damageState, NOT_VALID, withState } from "../../tests/helpers/check-imports.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BROKEN_DATA,
  DATA_MARK,
  dataDirOf,
  interestOf,
  putData,
  UNKNOWN_CASES,
} from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { damage, type Setup } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { STOPPED_TEXT, stoppedKey } from "../../tests/helpers/import-alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { TAX_TEXT } from "../../tests/helpers/tax-card-alerts.js";

afterEach(removeTempDirs);

const TAX_KEY = "tax-card-gap:2030:10000000:15000000";
const GAP_KEY = "balance-gap:2026-03-02:acc-003";
/** With the invented rate of 20 %, a gap of 1_000_000 øre. */
const INTEREST = interestOf(10_000_000, 15_000_000);
/** More than `import_max_age_days` before `NOW`. */
const OLD = importedTo("2026-02-20");
const linesOf = ({ mails }: Run): readonly string[] => mails.flatMap(({ lines }) => lines);

// ---- AC4 ----

/** A document among the records of `acc-004` that is no record: its check fails, its import works. */
const CHECK_FAILS = (() => {
  const usual = storedFor("acc-004", "B4");
  return {
    ...usual,
    records: [...usual.records, { id: "not-a-record", document: { _synthetic: true } }],
  };
})();
const ALL: AlertMachine = {
  consents: { "bank-a": { end: SOON } },
  data: { "acc-003": "B3", "acc-004": CHECK_FAILS },
  edits: [INTEREST],
};
const ALL_LINES = [
  ...[TEXT.ending(14), TEXT.gap, TEXT.failed, TAX_TEXT["too much"], STOPPED_TEXT],
] as const;

describe("AC4 the alerts of all rules in one message", () => {
  it("one message with the fixed subject and the texts in the order consents, balances, tax card, imports", async () => {
    const setup = await alertMachine(ALL);
    const { ran, mails, calls } = await command(setup);
    expect(ran).toEqual({ code: 0, out: [OUT.sent], err: [] });
    expect(mails.map(({ subject, lines }) => ({ subject, lines }))).toEqual([
      { subject: SUBJECT, lines: ALL_LINES },
    ]);
    expect(calls).toMatchObject({ now: 1, connect: 1 });
    expect(await listOf(setup)).toEqual({
      revision: 1,
      keys: [GAP_KEY, failedKey("acc-004"), E, S, TAX_KEY].sort(),
    });
  });

  it("the steps come in the order of the SPEC, each call of the store once and before the clock", async () => {
    const { order } = await runWith(await alertMachine(ALL));
    expect(order.slice(0, 6)).toEqual([
      ...["sentAlerts.get", "consents.get bank-a", "consents.get bank-b"],
      ...["imports.state acc-001", "imports.state acc-003", "imports.state acc-004"],
    ]);
    expect(order.slice(-4)).toEqual(["now", "send", "send settled", "sentAlerts.save"]);
    const balances = order.slice(6, -4);
    expect(balances.length).toBeGreaterThan(0);
    for (const call of balances) expect(call).toMatch(/^imports\./);
  });
});

describe("AC4 each setting is the one that counts: changing it alone adds or removes that alert", () => {
  const syncOf =
    (timezone: string): Edit =>
    (doc) => {
      (doc.sync as JsonObject).timezone = timezone;
    };
  /** Half an hour before midnight in UTC; in Oslo it is the next day. */
  const LATE = (): Date => new Date("2026-03-03T23:30:00.000Z");
  const ENDS: AlertMachine = { consents: { "bank-a": { end: SOON } } };
  const GAP: AlertMachine = { data: { ...DEFAULT_DATA, "acc-003": "B3" } };
  const FOUR_DAYS: AlertMachine = {
    data: { ...DEFAULT_DATA, "acc-001": importedTo("2026-02-27") },
  };

  it.each<[string, AlertMachine, Edit, Edit, string, (() => Date)?]>([
    [
      "alerts.consent_warn_days",
      ENDS,
      alertsOf({ consent_warn_days: [7] }),
      alertsOf({ consent_warn_days: [6] }),
      TEXT.ending(7),
    ],
    [
      "alerts.balance_mismatch_tolerance_ore",
      GAP,
      alertsOf({ balance_mismatch_tolerance_ore: 0 }),
      alertsOf({ balance_mismatch_tolerance_ore: 20_000 }),
      TEXT.gap,
    ],
    [
      "alerts.tax_card_gap_ore",
      { edits: [INTEREST] },
      alertsOf({ tax_card_gap_ore: 999_999 }),
      alertsOf({ tax_card_gap_ore: 1_000_000 }),
      TAX_TEXT["too much"],
    ],
    [
      "alerts.import_max_age_days",
      FOUR_DAYS,
      alertsOf({ import_max_age_days: 3 }),
      alertsOf({ import_max_age_days: 4 }),
      STOPPED_TEXT,
    ],
    [
      "sync.timezone for the consents",
      {
        consents: { "bank-a": { end: "2026-03-10T23:30:00.000Z" } },
        edits: [alertsOf({ consent_warn_days: [7] })],
      },
      syncOf("UTC"),
      syncOf("Europe/Oslo"),
      TEXT.ending(7),
    ],
    [
      "sync.timezone for the imports",
      {
        data: {
          "acc-001": importedTo("2026-02-28"),
          "acc-003": importedTo("2026-03-03"),
          "acc-004": importedTo("2026-03-03"),
        },
      },
      syncOf("Europe/Oslo"),
      syncOf("UTC"),
      STOPPED_TEXT,
      LATE,
    ],
  ])("%s", async (_name, machine, withAlert, withoutAlert, text, now) => {
    const run = async (edit: Edit): Promise<Run> => {
      const setup = await alertMachine({ ...machine, edits: [...(machine.edits ?? []), edit] });
      return command(setup, now === undefined ? {} : { now });
    };
    const due = await run(withAlert);
    expect(due.ran).toEqual({ code: 0, out: [OUT.sent], err: [] });
    expect(linesOf(due)).toEqual([text]);
    const none = await run(withoutAlert);
    expect(none.ran).toEqual({ code: 0, out: [OUT.none], err: [] });
    expect(none.mails).toEqual([]);
  });
});

describe("AC4 banks and their accounts", () => {
  it("the consent of a bank without an account counts too", async () => {
    const setup = await alertMachine({
      accounts: atBankB("acc-003", "acc-004"),
      data: WITHOUT_ACC_001,
      consents: { "bank-a": { end: SOON } },
    });
    const run = await command(setup);
    expect(run.ran).toEqual({ code: 0, out: [OUT.sent], err: [] });
    expect(linesOf(run)).toEqual([TEXT.ending(14)]);
  });

  /** Nothing is stored for any account, so the import of each one has stopped while its bank has a consent. */
  it.each([
    ["bank-a has ended", { end: "2026-03-01T12:00:00.000Z" }, { end: END }, ["acc-003", "acc-004"]],
    ["bank-b has ended", { end: END }, { end: "2026-03-01T12:00:00.000Z" }, ["acc-001"]],
    ["bank-a has none", "none", { end: END }, ["acc-003", "acc-004"]],
    ["bank-b has none", { end: END }, "none", ["acc-001"]],
  ] as const)(
    "each account gets the end of its own bank's consent: that of %s",
    async (_name, a, b, stopped) => {
      const setup = await alertMachine({ data: {}, consents: { "bank-a": a, "bank-b": b } });
      const run = await command(setup);
      expect(run.ran).toEqual({ code: 0, out: [OUT.sent], err: [] });
      const { keys } = await listOf(setup);
      expect(keys.filter((key) => key.startsWith("import-stopped:"))).toEqual(
        stopped.map(stoppedKey),
      );
      expect(linesOf(run).filter((line) => line === STOPPED_TEXT)).toHaveLength(1);
    },
  );
});

// ---- AC5 ----

/** A consent that cannot be read. `fault` changes the stored row; `store` changes what the function gets. */
type ConsentFault = {
  readonly name: string;
  readonly code: "storage" | "stored-invalid";
  readonly fault?: (setup: Setup, bank: string) => void;
  readonly get?: () => Promise<never>;
};
const CONSENT_FAULTS: readonly ConsentFault[] = [
  { name: "storage", code: "storage", fault: damage },
  { name: "stored-invalid", code: "stored-invalid" },
  { name: "a call that rejects", code: "storage", get: rejecting },
];

describe("AC5 a consent that cannot be read", () => {
  const BANKS = [
    { bank: "bank-a", account: "acc-001", otherKey: `consent-ending:14:${CONSENT_B}` },
    { bank: "bank-b", account: "acc-003", otherKey: `consent-ending:14:${CONSENT_A}` },
  ] as const;

  it.each(BANKS.flatMap((b) => CONSENT_FAULTS.map((f) => [b.bank, f.name, b, f] as const)))(
    "%s, %s: its line, code 2 and no consent alert for it; its import is still judged, and the rest is sent and saved",
    async (_bank, _name, { bank, account, otherKey }, { code, fault, get }) => {
      const consents = {
        "bank-a": { end: SOON },
        "bank-b": { end: SOON },
        ...(code === "stored-invalid" ? { [bank]: "invalid" } : {}),
      } as const;
      const setup = await alertMachine({
        consents,
        data: {
          "acc-001": importedTo("2026-03-03"),
          "acc-003": importedTo("2026-03-03"),
          "acc-004": importedTo("2026-03-03"),
          [account]: OLD,
        },
      });
      fault?.(setup, bank);
      const over: WithOver =
        get === undefined
          ? {}
          : {
              store: ({ consents: real, ...rest }) => ({
                ...rest,
                consents: replaced(real, {
                  get: (id) => (id === bank ? get() : real.get(id)),
                }),
              }),
            };
      const { ran, sent } = await runWith(setup, over);
      expect(ran).toEqual({ code: 2, out: [OUT.sent], err: [LINE.consent(bank, code)] });
      expect(sent.map(([{ message }]) => message.lines)).toEqual([[TEXT.ending(14), STOPPED_TEXT]]);
      expect(await listOf(setup)).toEqual({ revision: 1, keys: [otherKey, stoppedKey(account)] });
    },
  );

  it("the same through the command, with a line for each bank in config order", async () => {
    const setup = await alertMachine({ consents: { "bank-b": "invalid" }, data: DEFAULT_DATA });
    damage(setup, "bank-a");
    const { ran } = await command(setup);
    expect(ran).toEqual({
      code: 2,
      out: [OUT.none],
      err: [LINE.consent("bank-a", "storage"), LINE.consent("bank-b", "stored-invalid")],
    });
  });
});

describe("AC5 an import progress that cannot be read", () => {
  /** The alerts of the others: a consent that ends soon, and the import of `acc-004` that has stopped. */
  const OTHERS = {
    consents: { "bank-a": { end: SOON } },
    data: { ...DEFAULT_DATA, "acc-004": OLD },
    list: [S],
  } as const;
  const OTHER_KEYS = [E, stoppedKey("acc-004")];
  const OTHER_LINES = [TEXT.ending(14), STOPPED_TEXT];

  it("without the fault the key of the account is forgotten, because its import works", async () => {
    const setup = await alertMachine(OTHERS);
    const run = await command(setup);
    expect(run.ran).toEqual({ code: 0, out: [OUT.sent], err: [] });
    expect(linesOf(run)).toEqual(OTHER_LINES);
    expect(await listOf(setup)).toEqual({ revision: 2, keys: OTHER_KEYS });
  });

  it("storage: its line and code 2, its key stays, and the rest is sent and saved", async () => {
    const setup = await alertMachine(OTHERS);
    damageState(setup, "acc-001");
    const run = await command(setup);
    expect(run.ran).toEqual({ code: 2, out: [OUT.sent], err: [LINE.progress("acc-001")] });
    expect(linesOf(run)).toEqual(OTHER_LINES);
    expect(await listOf(setup)).toEqual({ revision: 2, keys: [E, S, stoppedKey("acc-004")] });
  });

  it("a call that rejects: the same", async () => {
    const setup = await alertMachine(OTHERS);
    const { ran, sent } = await runWith(setup, {
      store: ({ imports, ...rest }) => ({
        ...rest,
        imports: replaced(imports, {
          state: (id) => (id === "acc-001" ? rejecting() : imports.state(id)),
        }),
      }),
    });
    expect(ran).toEqual({ code: 2, out: [OUT.sent], err: [LINE.progress("acc-001")] });
    expect(sent.map(([{ message }]) => message.lines)).toEqual([OTHER_LINES]);
    expect(await listOf(setup)).toEqual({ revision: 2, keys: [E, S, stoppedKey("acc-004")] });
  });

  it("storage when nothing was sent before: the account gives no import stopped", async () => {
    const setup = await alertMachine({ data: { ...DEFAULT_DATA, "acc-001": OLD } });
    damageState(setup, "acc-001");
    const run = await command(setup);
    expect(run.ran).toEqual({ code: 2, out: [OUT.none], err: [LINE.progress("acc-001")] });
    expect(await listOf(setup)).toEqual(NO_LIST);
  });

  it("stored-invalid: the alert import stopped, no line and code 0", async () => {
    const setup = await alertMachine({ data: withState(DEFAULT_DATA, "acc-001", NOT_VALID) });
    const run = await command(setup);
    expect(run.ran).toEqual({ code: 0, out: [OUT.sent], err: [] });
    expect(linesOf(run)).toEqual([STOPPED_TEXT]);
    expect(await listOf(setup)).toEqual({ revision: 1, keys: [S] });
  });
});

// ---- AC6 ----

describe("AC6 data/ that cannot be loaded", () => {
  it.each(BROKEN_DATA.map((broken) => [broken.name, broken] as const))(
    "%s: its line and code 2, the other alerts are sent and saved, and the key of the tax card stays",
    async (_name, { apply }) => {
      for (const list of [[TAX_KEY], []]) {
        const setup = await alertMachine({
          consents: { "bank-a": { end: SOON } },
          edits: [INTEREST],
          ...(list.length === 0 ? {} : { list }),
        });
        const dataDir = dataDirOf(setup);
        apply(dataDir);
        const run = await command(setup, { dataDir, markers: [DATA_MARK] });
        expect(run.ran).toEqual({ code: 2, out: [OUT.sent], err: [LINE.data] });
        expect(linesOf(run)).toEqual([TEXT.ending(14)]);
        expect((await listOf(setup)).keys).toEqual([E, ...list]);
      }
    },
  );
});

describe("AC6 a gap that is unknown", () => {
  it.each(UNKNOWN_CASES.map((unknown) => [unknown.name, unknown] as const))(
    "%s: no line and no alert, and the code is that of the rest",
    async (_name, { edits, change = {} }) => {
      for (const [consent, code, err] of [
        [{ end: END }, 0, []],
        ["invalid", 2, [LINE.consent("bank-a", "stored-invalid")]],
      ] as const) {
        const setup = await alertMachine({ edits, consents: { "bank-a": consent } });
        putData(setup, change);
        const run = await command(setup);
        expect(run.ran).toEqual({ code, out: [OUT.none], err });
        expect(run.mails).toEqual([]);
        expect(await listOf(setup)).toEqual(NO_LIST);
      }
    },
  );
});
