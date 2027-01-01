// T180 SB1 adapter, parsing: the types are those of SPEC.md § Types of parsing and profiles (acceptance criterion
// SP11). The type checker decides these tests (pnpm typecheck); at run time they always pass.
import { describe, expectTypeOf, it } from "vitest";
import type { BankConfig, BankProfile } from "../../config/index.js";
import type * as core from "../../core/index.js";
import type * as sb1 from "./index.js";
import type {
  AccountBalance,
  FetchBatch,
  FetchedTransaction,
  ParsedTransactions,
  RawBalance,
  RawTransactions,
  Sb1Incomplete,
  Sb1ParseError,
  Sb1ParseRules,
  Sb1Result,
  Sb1SetupError,
  SkippedItem,
} from "./index.js";

describe("SP11 types of parsing and profiles", () => {
  it("the types of core are re-exported unchanged", () => {
    expectTypeOf<AccountBalance>().toEqualTypeOf<core.AccountBalance>();
    expectTypeOf<FetchBatch>().toEqualTypeOf<core.FetchBatch>();
    expectTypeOf<FetchedTransaction>().toEqualTypeOf<core.FetchedTransaction>();
  });

  it("the parsed transactions and the rules", () => {
    // The stub still has "row-limit"; that it goes is a test of sb1.cut-lists.types.test.ts.
    expectTypeOf<Exclude<Sb1Incomplete, "row-limit">>().toEqualTypeOf<
      "errors" | "not-shown" | "skipped"
    >();
    expectTypeOf<SkippedItem>().toEqualTypeOf<{
      readonly index: number;
      readonly reason: "status" | "amount" | "currency" | "date";
    }>();
    expectTypeOf<ParsedTransactions>().toEqualTypeOf<{
      readonly batch: FetchBatch;
      readonly incomplete: readonly Sb1Incomplete[];
      readonly skipped: readonly SkippedItem[];
    }>();
    expectTypeOf<Sb1ParseRules>().toEqualTypeOf<{ readonly pendingComplete: boolean }>();
  });

  it("the errors", () => {
    expectTypeOf<Sb1ParseError>().toEqualTypeOf<
      | { readonly kind: "invalid-response"; readonly detail: "json" | "shape" }
      | { readonly kind: "unsupported-currency" }
      | { readonly kind: "invalid-amount" }
      | { readonly kind: "missing-balance-type"; readonly balanceType: string }
    >();
    expectTypeOf<Sb1SetupError>().toEqualTypeOf<
      | { readonly kind: "wrong-adapter"; readonly bank: string }
      | { readonly kind: "profile-not-found"; readonly bank: string; readonly profileId: string }
      | {
          readonly kind: "unknown-field";
          readonly profileId: string;
          readonly setting: string;
          readonly field: string;
        }
      | {
          readonly kind: "unstable-field";
          readonly profileId: string;
          readonly setting: string;
          readonly field: string;
        }
    >();
  });

  it("the constants and the functions", () => {
    expectTypeOf<typeof sb1.SB1_FIELDS>().toEqualTypeOf<readonly string[]>();
    expectTypeOf<typeof sb1.SB1_UNSTABLE_FIELDS>().toEqualTypeOf<readonly string[]>();
    expectTypeOf<typeof sb1.SB1_BALANCE_TYPES>().toEqualTypeOf<readonly string[]>();
    expectTypeOf<typeof sb1.checkBank>().toEqualTypeOf<
      (
        bank: BankConfig,
        profiles: Readonly<Record<string, BankProfile>>,
        refreshTokenDays: number,
      ) => Sb1Result<BankProfile, Sb1SetupError>
    >();
    expectTypeOf<typeof sb1.parseTransactions>().toEqualTypeOf<
      (
        raw: RawTransactions,
        rawRef: string,
        profile: BankProfile,
        rules: Sb1ParseRules,
      ) => Sb1Result<ParsedTransactions, Sb1ParseError>
    >();
    expectTypeOf<typeof sb1.parseBalance>().toEqualTypeOf<
      (
        raw: RawBalance,
        rawRef: string,
        profile: BankProfile,
      ) => Sb1Result<AccountBalance, Sb1ParseError>
    >();
  });
});
