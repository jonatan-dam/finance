// T147 loans, criterion LP1: the nine types and four signatures of src/loans/SPEC.md § Payment detection, and
// LoanPaymentRecord next to the IngestRecord of src/ingest. The checks are made by the type checker
// (`pnpm typecheck`). The list of all exported names is in monthly-balances.exports.test.ts, the runtime
// exports, the allowed imports and the rest of A16 are in amortisation.exports.test.ts.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { Money } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { IngestRecord } from "../ingest/index.js";
import type {
  divideLoanPayments,
  findLoanPayments,
  LoanBalance,
  LoanDays,
  LoanMatcher,
  LoanPayment,
  LoanPaymentDivision,
  LoanPaymentKind,
  LoanPaymentMatches,
  LoanPaymentRecord,
  LoanPaymentTotals,
  missingLoanPayments,
  totalLoanPayments,
  UnclearLoanRecord,
} from "./index.js";

// True only for identical types, readonly and optional modifiers included.
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T defers the comparison
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("LP1 the nine types are exactly those of the SPEC (checked by the type checker)", () => {
  it("LoanPaymentRecord has exactly its seven keys", () => {
    const record: Equal<
      LoanPaymentRecord,
      {
        readonly accountId: string;
        readonly id: string;
        readonly status: "pending" | "booked" | "vanished";
        readonly bookingDate: IsoDate | null;
        readonly amount: Money;
        readonly description: string;
        readonly fields: Readonly<Record<string, string | null>>;
      }
    > = true;
    expect(record).toBe(true);
  });

  it("each key of LoanPaymentRecord has the type that IngestRecord gives it, so an IngestRecord can be passed", () => {
    const same: { readonly [K in keyof LoanPaymentRecord]: true } & {
      readonly [K in keyof LoanPaymentRecord as Equal<
        LoanPaymentRecord[K],
        IngestRecord[K]
      > extends true
        ? never
        : K]: never;
    } = {
      accountId: true,
      id: true,
      status: true,
      bookingDate: true,
      amount: true,
      description: true,
      fields: true,
    };
    const passes: IngestRecord extends LoanPaymentRecord ? true : false = true;
    expect(Object.keys(same)).toHaveLength(7);
    expect(passes).toBe(true);
  });

  it("LoanPaymentKind and LoanMatcher are the stated names", () => {
    const kind: Equal<LoanPaymentKind, "payment" | "return"> = true;
    const matcher: Equal<LoanMatcher, "payee_account" | "kid" | "payee_name_contains"> = true;
    expect([kind, matcher]).toEqual([true, true]);
  });

  it("LoanPayment has exactly its seven keys", () => {
    const payment: Equal<
      LoanPayment,
      {
        readonly loanId: string;
        readonly accountId: string;
        readonly recordId: string;
        readonly kind: LoanPaymentKind;
        readonly day: IsoDate;
        readonly dueDay: IsoDate;
        readonly amount: Money;
      }
    > = true;
    expect(payment).toBe(true);
  });

  it("UnclearLoanRecord has the record's keys and the candidates with notFound", () => {
    const unclear: Equal<
      UnclearLoanRecord,
      {
        readonly accountId: string;
        readonly recordId: string;
        readonly kind: LoanPaymentKind;
        readonly day: IsoDate;
        readonly amount: Money;
        readonly candidates: readonly {
          readonly loanId: string;
          readonly notFound: readonly LoanMatcher[];
        }[];
      }
    > = true;
    expect(unclear).toBe(true);
  });

  it("LoanPaymentMatches has payments and unclear", () => {
    const matches: Equal<
      LoanPaymentMatches,
      { readonly payments: readonly LoanPayment[]; readonly unclear: readonly UnclearLoanRecord[] }
    > = true;
    expect(matches).toBe(true);
  });

  it("LoanPaymentDivision is estimated, not-divided or return, each with its fields", () => {
    const division: Equal<
      LoanPaymentDivision,
      | {
          readonly kind: "estimated";
          readonly payment: LoanPayment;
          readonly from: LoanBalance;
          readonly fee: Money;
          readonly interest: Money;
          readonly principal: Money;
          readonly balanceAfter: Money;
        }
      | {
          readonly kind: "not-divided";
          readonly payment: LoanPayment;
          readonly reason: "no-balance" | "no-rate" | "after-return" | "above-balance";
        }
      | { readonly kind: "return"; readonly payment: LoanPayment }
    > = true;
    expect(division).toBe(true);
  });

  it("LoanDays has from and to", () => {
    const days: Equal<LoanDays, { readonly from: IsoDate; readonly to: IsoDate }> = true;
    expect(days).toBe(true);
  });

  it("LoanPaymentTotals has six amounts and the number unclear", () => {
    const totals: Equal<
      LoanPaymentTotals,
      {
        readonly paid: Money;
        readonly fee: Money;
        readonly interest: Money;
        readonly principal: Money;
        readonly undivided: Money;
        readonly returned: Money;
        readonly unclear: number;
      }
    > = true;
    expect(totals).toBe(true);
  });
});

describe("LP1 the four signatures are exactly those of the SPEC (checked by the type checker)", () => {
  it("findLoanPayments takes (loans, records) and returns the matches", () => {
    const signature: Equal<
      typeof findLoanPayments,
      (loans: readonly LoanConfig[], records: readonly LoanPaymentRecord[]) => LoanPaymentMatches
    > = true;
    expect(signature).toBe(true);
  });

  it("divideLoanPayments takes (loan, balances, payments, facts) and returns the divisions", () => {
    const signature: Equal<
      typeof divideLoanPayments,
      (
        loan: LoanConfig,
        balances: readonly LoanBalance[],
        payments: readonly LoanPayment[],
        facts: FactIndex,
      ) => readonly LoanPaymentDivision[]
    > = true;
    expect(signature).toBe(true);
  });

  it("missingLoanPayments takes (loan, balances, payments, days) and returns days", () => {
    const signature: Equal<
      typeof missingLoanPayments,
      (
        loan: LoanConfig,
        balances: readonly LoanBalance[],
        payments: readonly LoanPayment[],
        days: LoanDays,
      ) => readonly IsoDate[]
    > = true;
    expect(signature).toBe(true);
  });

  it("totalLoanPayments takes (loan, divisions, unclear, days) and returns the totals", () => {
    const signature: Equal<
      typeof totalLoanPayments,
      (
        loan: LoanConfig,
        divisions: readonly LoanPaymentDivision[],
        unclear: readonly UnclearLoanRecord[],
        days: LoanDays,
      ) => LoanPaymentTotals
    > = true;
    expect(signature).toBe(true);
  });
});
