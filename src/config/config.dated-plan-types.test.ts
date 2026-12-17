// T038 config, criterion DX12 (src/config/SPEC.md § Acceptance criteria › Dated extra payments and
// payment holidays): LoanConfig has the four new fields, required and readonly, with exactly the types of
// § Dated extra payments and payment holidays; ExtraPaymentConfig and PaymentHolidayConfig are exported
// from src/config/index.ts with exactly the SPEC shapes. The assertions are compiled at test time against
// the project's tsconfig, so a type that differs from the SPEC fails this test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";
// Type-only imports: these fail `pnpm typecheck` if the SPEC types are not exported from index.ts.
import type { ExtraPaymentConfig, PaymentHolidayConfig } from "./index.js";

const VIRTUAL_FILE = "src/config/dx12-type-check.virtual.ts";

const PRELUDE = `
import type { IsoDate, Money } from "../core/index.js";
import type { ExtraPaymentConfig, LoanConfig, PaymentHolidayConfig } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
`;

const errorsOf = (check: string) => typeErrors(VIRTUAL_FILE, `${PRELUDE}\n${check}\nexport {};`);

/** Each check compiles only when the SPEC type holds. */
const LOAN_FIELD_CHECKS: [string, string][] = [
  [
    'after_extra_payment is a required readonly "keep-term" | "keep-payment"',
    `const a: Equal<
       Pick<LoanConfig, "after_extra_payment">,
       { readonly after_extra_payment: "keep-term" | "keep-payment" }
     > = true;`,
  ],
  [
    'after_payment_holiday is a required readonly "extend" | "keep-end"',
    `const b: Equal<
       Pick<LoanConfig, "after_payment_holiday">,
       { readonly after_payment_holiday: "extend" | "keep-end" }
     > = true;`,
  ],
  [
    "extra_payments is a required readonly list of readonly { date: IsoDate; amount_ore: Money }",
    `const c: Equal<
       Pick<LoanConfig, "extra_payments">,
       { readonly extra_payments: readonly { readonly date: IsoDate; readonly amount_ore: Money }[] }
     > = true;`,
  ],
  [
    'payment_holidays is a required readonly list of readonly { from; to; kind: "principal" | "full" }',
    `const d: Equal<
       Pick<LoanConfig, "payment_holidays">,
       {
         readonly payment_holidays: readonly {
           readonly from: IsoDate;
           readonly to: IsoDate;
           readonly kind: "principal" | "full";
         }[];
       }
     > = true;`,
  ],
];

const EXPORTED_TYPE_CHECKS: [string, string][] = [
  [
    "ExtraPaymentConfig is exactly { readonly date: IsoDate; readonly amount_ore: Money }",
    `const e: Equal<ExtraPaymentConfig, { readonly date: IsoDate; readonly amount_ore: Money }> = true;`,
  ],
  [
    'PaymentHolidayConfig is exactly { readonly from: IsoDate; readonly to: IsoDate; readonly kind: "principal" | "full" }',
    `const f: Equal<
       PaymentHolidayConfig,
       { readonly from: IsoDate; readonly to: IsoDate; readonly kind: "principal" | "full" }
     > = true;`,
  ],
];

describe("DX12: LoanConfig has the four T038 fields, required and readonly, with the SPEC types", () => {
  it("the harness reports a false assertion (self-test)", () => {
    expect(errorsOf("const x: Equal<string, number> = true;")).not.toEqual([]);
    expect(
      errorsOf(`const y: Equal<{ readonly a?: 1 }, { readonly a: 1 }> = true;`),
      "an optional field must not equal a required one",
    ).not.toEqual([]);
  }, 60_000);

  for (const [name, check] of LOAN_FIELD_CHECKS) {
    it(name, () => {
      expect(errorsOf(check)).toEqual([]);
    }, 60_000);
  }
});

describe("DX12: ExtraPaymentConfig and PaymentHolidayConfig are exported from src/config/index.ts", () => {
  it("both names are exported (checked by the type checker)", () => {
    type Both = [ExtraPaymentConfig, PaymentHolidayConfig];
    const count: Both["length"] = 2;
    expect(count).toBe(2);
  });

  for (const [name, check] of EXPORTED_TYPE_CHECKS) {
    it(name, () => {
      expect(errorsOf(check)).toEqual([]);
    }, 60_000);
  }
});
