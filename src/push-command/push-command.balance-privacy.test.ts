// T114 push command, the balance in Actual: what the lines never hold (src/push-command/SPEC.md § Output, § Balance in
// Actual, "Lines"; acceptance criterion BA12). A marked setup: markers in the ids, secrets, paths, records and stored
// balances, and distinctive amounts. No line holds one; --show-amounts adds only a day and a difference.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { booked, bookedRecord, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  balanceLines,
  balanceOf,
  first,
  hasOutForm,
  NO_USABLE,
  notValid,
  second,
  setUpBalances,
  storedWith,
  U2,
  withAmounts,
  withoutAmounts,
} from "../../tests/helpers/push-balance.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_MARKS,
  ERR_FORMS,
  MARK,
  MARK_AMOUNT,
  type Ran,
  runCommand,
} from "../../tests/helpers/push-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { importRowsOf } from "../../tests/helpers/push-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, rawRef, type StoredAccount } from "../../tests/helpers/reconcile.js";
import type { IngestRecord } from "../ingest/index.js";

afterEach(removeTempDirs);

/** A booked record of acc-001 with markers and a distinctive amount. */
const marked = (ref: string): IngestRecord => {
  const record = bookedRecord(
    booked(mar(6), MARK_AMOUNT, MARK.description, {
      rawRef: ref,
      fields: { entry_reference: `ref-${MARK.record}`, amount: String(MARK_AMOUNT) },
    }),
  );
  return { ...record, id: `${record.id}-${MARK.record}` };
};
/** What Actual then holds cleared: the starting balance and the record. */
const HELD = 1_000_000 + MARK_AMOUNT;
/** The bank's balance is 43.21 kr higher. */
const BANK = HELD + 4_321;

/** Texts of the balances on both sides, in øre and in kroner. */
const BALANCE_TEXTS = [HELD, BANK].flatMap((amount) => {
  const digits = String(Math.abs(amount));
  return [digits, `${digits.slice(0, -2)}.${digits.slice(-2)}`];
});

type Case = {
  readonly what: string;
  readonly stored: StoredAccount;
  readonly says: string;
  readonly adds?: string;
  readonly code: 0 | 2;
};
const RECORD = marked(rawRef("acc-001", 1));
const CASES: readonly Case[] = [
  {
    what: "mismatch, beside a balance with a marker as its type",
    stored: storedWith(
      [first(BANK), second(BANK), bal(3, MARK_AMOUNT, { day: mar(12), balanceType: MARK.record })],
      [RECORD],
    ),
    says: "mismatch",
    adds: withAmounts(mar(11), "43.21"),
    code: 2,
  },
  {
    what: "unconfirmed",
    stored: storedWith([first(BANK)], [RECORD]),
    says: "unconfirmed",
    adds: withAmounts(mar(10), "43.21"),
    code: 0,
  },
  {
    what: "equal",
    stored: storedWith([first(HELD)], [RECORD]),
    says: "equal",
    adds: withAmounts(mar(10), "0.00"),
    code: 0,
  },
  {
    what: "only a balance with a marker as its type",
    stored: storedWith([first(BANK, { balanceType: MARK.record })], [RECORD]),
    says: NO_USABLE,
    code: 0,
  },
  {
    what: "a balance with a marker in an extra key",
    stored: { ...storedWith([first()], [RECORD]), balances: [notValid(first(BANK), MARK.record)] },
    says: "error, stored-invalid",
    code: 2,
  },
  {
    what: "a booked record with a marker as its rawRef",
    stored: storedWith([first(BANK)], [marked(`raw-${MARK.record}`)]),
    says: "error, stored-invalid",
    code: 2,
  },
];

/** No line holds a marker or a balance, and every line has a form of the SPEC once the day and the difference are off. */
function expectClean({ out, err }: Ran): void {
  for (const line of [...out, ...err])
    for (const text of [...ALL_MARKS, ...BALANCE_TEXTS]) expect(line).not.toContain(text);
  for (const line of out) expect(hasOutForm(withoutAmounts(line)), line).toBe(true);
  for (const line of err)
    expect(
      ERR_FORMS.some((form) => form.test(line)),
      line,
    ).toBe(true);
}

describe("BA12 markers in the stored balances and records", () => {
  for (const { what, stored, says, adds = "", code } of CASES)
    it(`${what}: no line holds one, and --show-amounts adds ${adds === "" ? "nothing" : "only the day and the difference"}`, async () => {
      const setup = await setUpBalances({ "acc-001": stored }, { marked: true });
      const before = await importRowsOf(setup);
      const ran = await runCommand(setup, { args: [], stdoutIsTerminal: true });
      expect(balanceLines(ran)).toEqual([balanceOf("acc-001", says), U2]);
      expectClean(ran);
      expect(ran.code).toBe(code);
      expect(await importRowsOf(setup)).toEqual(before);

      const other = await setUpBalances({ "acc-001": stored }, { marked: true });
      const shown = await runCommand(other, { args: ["--show-amounts"], stdoutIsTerminal: true });
      expect(balanceLines(shown)).toEqual([balanceOf("acc-001", says + adds), U2]);
      expectClean(shown);
      expect(shown.out.map(withoutAmounts)).toEqual(ran.out);
      expect(shown.err).toEqual(ran.err);
    });
});
