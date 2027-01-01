// T192 alert command: what holds for the output and the store after every command (src/alert-command/SPEC.md § Output,
// § Failures, § Effect on the store; criteria AC11 and AC12). That every line has a form of the SPEC and holds no marker,
// that the store is closed and that no other row changes is checked by `command` after every run of every test file
// (tests/helpers/alert-command.ts): the setup has markers in every place that AC11 names.
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AlertMachine,
  alertMachine,
  command,
  damageList,
  E,
  E_DUE,
  LINE,
  listOf,
  LOGIN_REFUSED,
  NO_LIST,
  noBanks,
  NOISE,
  OUT,
  type Over,
  PASSWORD,
  rowsOf,
  S,
  saveListAsOther,
  withoutMailServer,
} from "../../tests/helpers/alert-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { TEXT } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { interestOf, missingDataDir } from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { putSecret, type Setup, withStore } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { oneOfEach } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { withRaw } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { TAX_TEXT } from "../../tests/helpers/tax-card-alerts.js";

afterEach(removeTempDirs);

const DUE = { ...E_DUE, list: [S] } satisfies AlertMachine;
const fails = (): never => {
  throw new Error(NOISE);
};

/** A command with each result, its lines, and what it does to the list. */
type Result = {
  readonly name: string;
  readonly machine?: AlertMachine;
  readonly after?: (setup: Setup) => void;
  readonly over?: (setup: Setup) => Over;
  readonly code: 0 | 1 | 2;
  readonly out: readonly string[];
  readonly err: readonly string[];
};
const RESULTS: readonly Result[] = [
  { name: "none new", code: 0, out: [OUT.none], err: [] },
  { name: "sent", machine: DUE, code: 0, out: [OUT.sent], err: [] },
  {
    name: "not sent",
    machine: DUE,
    over: () => ({ answers: LOGIN_REFUSED }),
    code: 2,
    out: [OUT.notSent],
    err: [LINE.notSent("login-refused")],
  },
  {
    name: "a password that the sending refuses",
    machine: DUE,
    after: (setup) => {
      putSecret(setup, "mail-password", `${PASSWORD}\n${NOISE}`);
    },
    code: 2,
    out: [OUT.notSent],
    err: [LINE.notSent("invalid-input")],
  },
  {
    name: "parts that cannot be read",
    machine: { ...E_DUE, consents: { ...E_DUE.consents, "bank-b": "invalid" }, list: [S] },
    over: (setup) => ({ dataDir: missingDataDir(setup) }),
    code: 2,
    out: [OUT.sent],
    err: [LINE.consent("bank-b", "stored-invalid"), LINE.data],
  },
  {
    name: "a list that was not saved",
    machine: DUE,
    over: (setup) => ({
      onConnect: () => {
        saveListAsOther(setup, 2);
      },
    }),
    code: 2,
    out: [OUT.sent],
    err: [LINE.notSaved("revision-conflict")],
  },
  {
    name: "a list that cannot be read",
    machine: E_DUE,
    after: damageList,
    code: 2,
    out: [],
    err: [LINE.list],
  },
  {
    name: "a wrong clock",
    machine: DUE,
    over: () => ({ now: fails }),
    code: 1,
    out: [],
    err: [LINE.clock],
  },
  {
    name: "a refusal",
    machine: { ...DUE, edits: [withoutMailServer] },
    code: 1,
    out: [],
    err: [LINE.noMailServer],
  },
];

const run = async ({ machine, after, over }: Result, extra: Over = {}) => {
  const setup = await alertMachine(machine);
  after?.(setup);
  const { ran } = await command(setup, { ...over?.(setup), ...extra });
  const list = (await listOf(setup).catch(() => "not readable")) as unknown;
  return { ran, list };
};

describe("AC11 the output", () => {
  it.each(RESULTS.map((result) => [result.name, result] as const))(
    "%s: the same code and list when every line throws, and the command goes on with the next line",
    async (_name, result) => {
      const usual = await run(result);
      expect(usual.ran).toEqual({ code: result.code, out: result.out, err: result.err });
      expect(await run(result, { onLine: fails })).toEqual(usual);
    },
  );

  it("connect that throws is a message that was not sent, and no text of the exception is in a line", async () => {
    const { ran } = await command(await alertMachine(E_DUE), { onConnect: fails });
    expect(ran).toMatchObject({ code: 2, out: [OUT.notSent] });
    expect(ran.err).toHaveLength(1);
    expect(ran.err[0]).toMatch(/^the message was not sent: [a-z-]+$/);
  });

  it.each(["args", "env", "dataDir"] as const)(
    "reading io.%s throws: 1 and unexpected error, nothing is sent or saved, and the store is closed",
    async (unreadable) => {
      const setup = await alertMachine(DUE);
      const { ran, calls } = await command(setup, { unreadable });
      expect(ran).toEqual({ code: 1, out: [], err: [LINE.unexpected] });
      expect(calls.connect).toBe(0);
      expect(await listOf(setup)).toEqual({ revision: 1, keys: [S] });
    },
  );
});

describe("AC12 the store", () => {
  const ok = (result: { readonly ok: boolean }): void => {
    expect(result.ok).toBe(true);
  };
  /** Something in every table, for ids that the config does not name. */
  async function fillEveryTable(setup: Setup): Promise<void> {
    await withStore(setup, async (store) => {
      const document = { _synthetic: true };
      ok(await store.scenarios.create("synthetic", document));
      if (store.pushedLists === undefined) throw new Error("the store has no pushed lists");
      ok(await store.pushedLists.save("acc-900", "synthetic-actual", ["synthetic-id"]));
      ok(await store.imports.commit("acc-900", 0, oneOfEach()));
      ok(await store.consents.save("bank-z", 0, document));
      ok(await store.loanBalances.add("loan-900", document));
      ok(await store.investmentEntries.add([document]));
    });
  }

  it("with data in every table, only the row of the sent keys changes", async () => {
    const setup = await alertMachine(DUE);
    await fillEveryTable(setup);
    const before = rowsOf(setup);
    const tables = withRaw(
      setup.storePath,
      (db) =>
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
          )
          .all()
          .map(({ name }) => String(name)),
      true,
    );
    const filled = before.map((row) => row.split(": ")[0]);
    expect(tables.length).toBeGreaterThan(8);
    expect(tables.filter((table) => !filled.includes(table))).toEqual([]);

    const { ran } = await command(setup);
    expect(ran).toEqual({ code: 0, out: [OUT.sent], err: [] });
    const after = rowsOf(setup);
    expect(after).toHaveLength(before.length);
    const changed = after.filter((row) => !before.includes(row));
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatch(/^sent_alerts: /);
    expect(await listOf(setup)).toEqual({ revision: 2, keys: [E] });
  });

  it("without a store file one is made, and the result is that of a store without data", async () => {
    const none = { "bank-a": "none", "bank-b": "none" } as const;
    const setup = await alertMachine({ store: false });
    const { ran, mails } = await command(setup);
    expect(existsSync(setup.storePath)).toBe(true);
    expect(await listOf(setup)).toEqual(NO_LIST);
    const empty = await command(await alertMachine({ data: {}, consents: none }));
    expect({ ran, mails }).toEqual({ ran: empty.ran, mails: empty.mails });
    expect(ran).toEqual({ code: 0, out: [OUT.none], err: [] });
  });

  it("without a bank and an account an alert for the tax card is sent and saved, and the next command has none new", async () => {
    const setup = await alertMachine({
      accounts: [],
      edits: [noBanks, interestOf(15_000_000, 10_000_000)],
      store: false,
    });
    const first = await command(setup);
    expect(first.ran).toEqual({ code: 0, out: [OUT.sent], err: [] });
    expect(first.mails.map(({ lines }) => lines)).toEqual([[TAX_TEXT["too little"]]]);
    const list = { revision: 1, keys: ["tax-card-gap:2030:15000000:10000000"] };
    expect(await listOf(setup)).toEqual(list);
    const second = await command(setup);
    expect(second.ran).toEqual({ code: 0, out: [OUT.none], err: [] });
    expect(await listOf(setup)).toEqual(list);
  });

  it("a message with a text that was sent for another bank before is still sent", async () => {
    const setup = await alertMachine({
      consents: { "bank-a": E_DUE.consents["bank-a"], "bank-b": E_DUE.consents["bank-a"] },
      list: [E],
    });
    const { ran, mails } = await command(setup);
    expect(ran).toEqual({ code: 0, out: [OUT.sent], err: [] });
    expect(mails.map(({ lines }) => lines)).toEqual([[TEXT.ending(14)]]);
  });
});
