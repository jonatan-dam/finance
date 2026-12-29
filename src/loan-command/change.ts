// `enter` and `withdraw` (SPEC.md § Enter, § Withdraw): the questions, the summary, and one entry after a `yes`.
import type { LoanConfig } from "../config/index.js";
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import {
  createLoanBalance,
  type LoanBalance,
  type LoanBalanceDocument,
  readLoanBalances,
} from "../loans/index.js";
import type { Store } from "../store/index.js";
import { parseKroner } from "./amount.js";
import { compareAt, readStored, type StoredBalances } from "./balances.js";
import { dayIn } from "./day.js";
import { comparisonLines, withAmounts } from "./lines.js";
import {
  amountLine,
  ASK_AMOUNT,
  ASK_CONFIRMATION,
  ASK_DAY_TO_ENTER,
  ASK_DAY_TO_WITHDRAW,
  type CommandRun,
  dayLine,
  type ExitCode,
  newerLine,
  nothingStoredLine,
  nothingToWithdrawLine,
  notStoredLine,
  refused,
  replacesLine,
  storedLine,
  unreadableLine,
  withdrawsLine,
} from "./output.js";
import { askOnce, askUntilUsable } from "./questions.js";
import type { EnterReady, WithdrawReady } from "./start.js";

export async function enter(run: CommandRun, ready: EnterReady): Promise<ExitCode> {
  const { loan, store } = ready;
  const stored = await readStored(store, loan);
  if (!stored.ok) return refused(run, [unreadableLine(loan.id, stored.error)]);

  const today = dayIn(run.io.now(), ready.timezone);
  const day = await askUntilUsable(run, ASK_DAY_TO_ENTER, (answer) => {
    const document = withdrawalFor(loan, answer === "" ? today : answer, today);
    return document.ok ? { ok: true, value: document.value.day } : document;
  });
  if (day === null) return endedWithoutStoring(run, loan);
  const amount = await askUntilUsable(run, ASK_AMOUNT, (answer): MoneyResult<Money, string> => {
    const value = parseKroner(answer);
    return value === null ? { ok: false, error: amountLine(loan.id) } : { ok: true, value };
  });
  if (amount === null) return endedWithoutStoring(run, loan);

  const document = createLoanBalance(loan, day, amount, today);
  if (!document.ok) throw new Error("a checked day and amount were refused");
  return confirmAndAdd(
    run,
    store,
    loan,
    document.value,
    enterSummary(ready, stored.value, document.value),
  );
}

export async function withdraw(run: CommandRun, ready: WithdrawReady): Promise<ExitCode> {
  const { loan, store } = ready;
  const stored = await readStored(store, loan);
  if (!stored.ok) return refused(run, [unreadableLine(loan.id, stored.error)]);
  const { balances } = stored.value;
  if (balances.length === 0) return refused(run, [nothingToWithdrawLine(loan.id)]);

  const today = dayIn(run.io.now(), ready.timezone);
  type Chosen = { readonly document: LoanBalanceDocument; readonly balance: LoanBalance };
  const chosen = await askUntilUsable(
    run,
    ASK_DAY_TO_WITHDRAW,
    (answer): MoneyResult<Chosen, string> => {
      const document = withdrawalFor(loan, answer, today);
      if (!document.ok) return document;
      const balance = balances.find(({ day }) => day === document.value.day);
      if (balance === undefined) return { ok: false, error: dayLine(loan.id, "none") };
      return { ok: true, value: { document: document.value, balance } };
    },
  );
  if (chosen === null) return endedWithoutStoring(run, loan);
  return confirmAndAdd(run, store, loan, chosen.document, [withdrawsLine(chosen.balance)]);
}

/** The document that withdraws `day`, which is also how a typed day is checked; or the message for the day. */
function withdrawalFor(
  loan: LoanConfig,
  day: IsoDate,
  today: IsoDate,
): MoneyResult<LoanBalanceDocument, string> {
  const document = createLoanBalance(loan, day, null, today);
  if (document.ok) return document;
  const problem = document.error.kind === "day-in-future" ? "future" : "form";
  return { ok: false, error: dayLine(loan.id, problem) };
}

/** The new balance compared as if it were stored, and what it does to the balances that were read at the start. */
function enterSummary(
  { loan, facts }: EnterReady,
  { documents, balances }: StoredBalances,
  document: LoanBalanceDocument,
): readonly string[] {
  const after = readLoanBalances(loan, [...documents, document]);
  if (!after.ok) throw new Error("the new entry makes the stored ones unreadable");
  const index = after.value.findIndex(({ day }) => day === document.day);
  const compared = compareAt(loan, after.value, index, facts);
  const lines = [...withAmounts(comparisonLines(loan.id, compared))];
  const replaced = balances.find(({ day }) => day === document.day);
  if (replaced !== undefined) lines.push(replacesLine(replaced));
  const newest = balances.at(-1);
  // Days in the form YYYY-MM-DD sort as text.
  if (newest !== undefined && newest.day > document.day) lines.push(newerLine(newest));
  return lines;
}

function endedWithoutStoring({ err }: CommandRun, loan: LoanConfig): 2 {
  err(nothingStoredLine(loan.id));
  return 2;
}

/** Writes the summary, and adds the document once after the exact answer `yes`. */
async function confirmAndAdd(
  run: CommandRun,
  store: Store,
  loan: LoanConfig,
  document: LoanBalanceDocument,
  summary: readonly string[],
): Promise<ExitCode> {
  // Not the safe writer: nobody can confirm what was not shown, so an exception ends the command.
  for (const line of summary) run.io.out(line);
  if ((await askOnce(run.io, ASK_CONFIRMATION)) !== "yes") return endedWithoutStoring(run, loan);
  run.adding = true;
  const added = await store.loanBalances.add(loan.id, document);
  if (!added.ok) {
    run.err(notStoredLine(loan.id, added.error.kind));
    return 2;
  }
  run.out(storedLine(loan.id));
  return 0;
}
