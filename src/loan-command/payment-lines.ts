// The lines of `payments` (SPEC.md § Lines of `payments`). Text for both forms is kept apart from the amounts, days and
// years, so that a line without `--show-amounts` cannot hold one of them. The only file that turns payments and records
// into text: it never reads a record id or an account id.
import type { IsoDate } from "../core/index.js";
import type {
  LoanDays,
  LoanPaymentDivision,
  LoanPaymentTotals,
  UnclearLoanRecord,
} from "../loans/index.js";
import type { ReadFailure } from "./balances.js";
import { amountText } from "./lines.js";

export type PaymentYear = {
  readonly year: string;
  readonly totals: LoanPaymentTotals;
  /** The number of missing payment days in the year; null when it is unknown. */
  readonly missing: number | null;
  /** True unless the covered days hold the whole year and the day after it. */
  readonly inPart: boolean;
};

export type PaymentNumbers = {
  readonly kind: "numbers";
  readonly divisions: readonly LoanPaymentDivision[];
  /** The records that have this loan among their candidates. */
  readonly unclear: readonly UnclearLoanRecord[];
  /** Null when no days are covered: then the number is unknown, never 0. */
  readonly missing: readonly IsoDate[] | null;
  readonly covered: LoanDays | null;
  readonly importedTo: IsoDate;
  /** Ascending. */
  readonly years: readonly PaymentYear[];
};

/** What `payments` found for one loan. */
export type PaymentReport =
  | { readonly kind: "not-imported" }
  | { readonly kind: "account-error"; readonly error: ReadFailure }
  | { readonly kind: "balances-error"; readonly error: ReadFailure }
  | { readonly kind: "out-of-range" }
  | PaymentNumbers;

export type PaymentLine =
  /** `added` comes directly after `plain` with amounts. */
  | { readonly plain: string; readonly added: string }
  /** A line that is printed with amounts only. */
  | { readonly amountsOnly: string };

const both = (plain: string, added = ""): PaymentLine => ({ plain, added });
const amountsOnly = (line: string): PaymentLine => ({ amountsOnly: line });

/** The lines of one form, in order. */
export function linesOfForm(lines: readonly PaymentLine[], amounts: boolean): readonly string[] {
  return lines.flatMap((line) => {
    if ("plain" in line) return [amounts ? `${line.plain}${line.added}` : line.plain];
    return amounts ? [line.amountsOnly] : [];
  });
}

export function paymentLines(loanId: string, report: PaymentReport): readonly PaymentLine[] {
  switch (report.kind) {
    case "not-imported":
      return [both(`${loanId}: payments unknown, not imported`)];
    case "account-error":
      return [both(`${loanId}: error, payments unknown, ${report.error}`)];
    case "balances-error":
      return [both(`${loanId}: error, balances, ${report.error}`)];
    case "out-of-range":
      return [both(`${loanId}: error, out-of-range`)];
    case "numbers":
      return [
        loanLine(loanId, report),
        ...report.years.map((year) => amountsOnly(yearLine(loanId, year))),
        ...report.divisions.map((division) => amountsOnly(divisionLine(loanId, division))),
        ...(report.missing ?? []).map((day) => amountsOnly(`${loanId}: no payment for ${day}`)),
        ...unclearLines(loanId, report.unclear),
      ];
  }
}

const missingText = (missing: number | null): string =>
  missing === null ? "unknown" : String(missing);

function loanLine(loanId: string, report: PaymentNumbers): PaymentLine {
  const { divisions, unclear, missing, covered, importedTo } = report;
  const returns = divisions.filter(({ kind }) => kind === "return").length;
  const payments = divisions.length - returns;
  return both(
    `${loanId}: payments ${String(payments)}, returns ${String(returns)}, unclear ${String(unclear.length)}, missing ${missingText(missing?.length ?? null)}`,
    covered === null
      ? `, no booked record up to ${importedTo}`
      : `, records from ${covered.from} to ${covered.to}`,
  );
}

function yearLine(loanId: string, { year, totals, missing, inPart }: PaymentYear): string {
  const { paid, undivided, returned, unclear } = totals;
  const start = `${loanId}: year ${year}${inPart ? " (in part)" : ""}`;
  const sums = `paid ${amountText(paid)}, without estimate ${amountText(undivided)}, returned ${amountText(returned)}`;
  const counts = `unclear ${String(unclear)}, missing ${missingText(missing)}`;
  return `${start}, ${sums}, ${counts}, estimate: ${partsText(totals)}`;
}

function partsText(parts: Pick<LoanPaymentTotals, "fee" | "interest" | "principal">): string {
  const { fee, interest, principal } = parts;
  return `fee ${amountText(fee)}, interest ${amountText(interest)}, principal ${amountText(principal)}`;
}

function divisionLine(loanId: string, division: LoanPaymentDivision): string {
  const { amount, day, dueDay } = division.payment;
  if (division.kind === "return") return `${loanId}: return ${amountText(amount)} on ${day}`;
  const payment = `${loanId}: payment ${amountText(amount)} on ${day}, due ${dueDay}`;
  return division.kind === "estimated"
    ? `${payment}, estimate from the balance on ${division.from.day}: ${partsText(division)}`
    : `${payment}, no estimate, ${division.reason}`;
}

/** One line for each reason, in the order of its first record, each followed by its own records. */
function unclearLines(
  loanId: string,
  unclear: readonly UnclearLoanRecord[],
): readonly PaymentLine[] {
  const groups = new Map<string, UnclearLoanRecord[]>();
  for (const record of unclear) {
    const why = whyText(loanId, record);
    const group = groups.get(why);
    if (group === undefined) groups.set(why, [record]);
    else group.push(record);
  }
  return [...groups].flatMap(([why, records]) => [
    both(`${loanId}: unclear ${String(records.length)}, ${why}${alsoText(loanId, records)}`),
    ...records.map(({ kind, amount, day }) =>
      amountsOnly(`${loanId}: unclear ${kind} ${amountText(amount)} on ${day}`),
    ),
  ]);
}

function whyText(loanId: string, { candidates }: UnclearLoanRecord): string {
  const notFound = candidates.find((candidate) => candidate.loanId === loanId)?.notFound ?? [];
  return notFound.length === 0 ? "every rule fits" : `${notFound.join(" and ")} not found`;
}

/** Every other candidate of any record of the group, each once, in the order of the candidates: by UTF-16 code unit. */
function alsoText(loanId: string, records: readonly UnclearLoanRecord[]): string {
  const ids = records.flatMap(({ candidates }) => candidates.map((candidate) => candidate.loanId));
  const others = [...new Set(ids)].filter((id) => id !== loanId).sort();
  return others.map((id) => `, also ${id}`).join("");
}
