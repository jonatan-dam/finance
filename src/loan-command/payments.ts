// `payments` (SPEC.md § Payments): the payments that the rules in the config recognise in the stored records. It asks
// nothing, stores nothing, and reads neither the clock nor the stop signal. Finding, dividing, missing days and totals are
// the work of src/loans; this file only counts.
import type { LoanConfig } from "../config/index.js";
import type { FactIndex } from "../facts/index.js";
import {
  divideLoanPayments,
  type LoanBalance,
  type LoanDays,
  type LoanPaymentMatches,
  missingLoanPayments,
  totalLoanPayments,
} from "../loans/index.js";
import { readStored } from "./balances.js";
import type { CommandRun, ExitCode } from "./output.js";
import {
  accountOf,
  type AccountRead,
  type AccountRecords,
  findPayments,
  readAccounts,
} from "./payment-accounts.js";
import {
  linesOfForm,
  paymentLines,
  type PaymentNumbers,
  type PaymentReport,
  type PaymentYear,
} from "./payment-lines.js";
import type { ShowReady } from "./start.js";

export async function payments(
  { out }: CommandRun,
  ready: ShowReady,
  amounts: boolean,
): Promise<ExitCode> {
  const { loans, store } = ready;
  const accounts = await readAccounts(store, loans);
  const matches = findPayments(loans, accounts);
  // All lines are made before the first one is written.
  const lines: string[] = [];
  let failed = false;
  for (const loan of loans) {
    const report = await reportLoan(ready, loan, accountOf(accounts, loan), matches);
    lines.push(...linesOfForm(paymentLines(loan.id, report), amounts));
    if (report.kind !== "numbers" && report.kind !== "not-imported") failed = true;
  }
  for (const line of lines) out(line);
  return failed ? 2 : 0;
}

async function reportLoan(
  { store, facts }: ShowReady,
  loan: LoanConfig,
  account: AccountRead,
  matches: LoanPaymentMatches,
): Promise<PaymentReport> {
  if (!account.ok) return { kind: "account-error", error: account.error };
  if (account.value === null) return { kind: "not-imported" };
  const stored = await readStored(store, loan);
  if (!stored.ok) return { kind: "balances-error", error: stored.error };
  try {
    return numbersOf(loan, account.value, stored.value.balances, matches, facts);
  } catch (error) {
    // An amount left the safe range. Any other exception is an unexpected error.
    if (error instanceof RangeError) return { kind: "out-of-range" };
    throw error;
  }
}

function numbersOf(
  loan: LoanConfig,
  { importedTo, covered }: AccountRecords,
  balances: readonly LoanBalance[],
  matches: LoanPaymentMatches,
  facts: FactIndex,
): PaymentNumbers {
  const divisions = divideLoanPayments(loan, balances, matches.payments, facts);
  const unclear = matches.unclear.filter(({ candidates }) =>
    candidates.some(({ loanId }) => loanId === loan.id),
  );
  const missing =
    covered === null ? null : missingLoanPayments(loan, balances, matches.payments, covered);
  // By the day of the payment itself, never by its due day.
  const days = [
    ...divisions.map(({ payment }) => payment.day),
    ...unclear.map(({ day }) => day),
    ...(missing ?? []),
  ];
  // The totals are made in both forms, so that both give the same exit code.
  const years = [...new Set(days.map(yearOf))].sort().map((year): PaymentYear => {
    const wholeYear: LoanDays = { from: `${year}-01-01`, to: `${year}-12-31` };
    return {
      year,
      totals: totalLoanPayments(loan, divisions, unclear, wholeYear),
      missing: missing === null ? null : missing.filter((day) => yearOf(day) === year).length,
      // On the imported day itself more records can still come, so the covered days have to end after the year.
      inPart: covered === null || covered.from > wholeYear.from || covered.to <= wholeYear.to,
    };
  });
  return { kind: "numbers", divisions, unclear, missing, covered, importedTo, years };
}

/** The year of a day written as YYYY-MM-DD. */
const yearOf = (day: string): string => day.slice(0, 4);
