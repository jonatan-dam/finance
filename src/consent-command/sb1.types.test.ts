// T155 consent command: the types of the SB1 route (src/consent-command/SPEC.md § Functions for a run; acceptance
// criterion CC1 as amended, "with the signatures there"). The type checker does the work: these tests fail in
// `pnpm typecheck`. The lists of exports and imports are in consent-command.exports.test.ts.
import { describe, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Sb1Login, Sb1LoginOptions, Sb1TransportError } from "../adapters/sb1/index.js";
import type { BankConfig, Sb1Config } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { ConsentRepository } from "../store/index.js";
import type {
  readSb1Consent,
  refreshSb1Access,
  Sb1Access,
  Sb1AccessDeps,
  Sb1AccessError,
  Sb1Consent,
  sb1LoginOptions,
} from "./index.js";

describe("CC1 the SB1 route has the SPEC's types (type checker)", () => {
  it("readSb1Consent, refreshSb1Access and sb1LoginOptions", () => {
    expectTypeOf<typeof readSb1Consent>().toEqualTypeOf<
      (
        consents: ConsentRepository,
        bankId: string,
        accountIds: readonly string[],
      ) => Promise<MoneyResult<Sb1Consent, { readonly kind: "storage" | "stored-invalid" }>>
    >();
    expectTypeOf<typeof refreshSb1Access>().toEqualTypeOf<
      (
        deps: Sb1AccessDeps,
        bankId: string,
        consentId: string,
      ) => Promise<MoneyResult<Sb1Access, Sb1AccessError>>
    >();
    expectTypeOf<typeof sb1LoginOptions>().toEqualTypeOf<
      (
        facts: FactIndex,
        config: Sb1Config,
        bank: BankConfig,
      ) => MoneyResult<
        Sb1LoginOptions,
        | { readonly kind: "fact-unknown" | "fact-invalid"; readonly id: string }
        | { readonly kind: "bank-key-missing" }
      >
    >();
  });

  it("Sb1Consent, Sb1Access, Sb1AccessError and Sb1AccessDeps", () => {
    expectTypeOf<Sb1Consent>().toEqualTypeOf<{
      readonly consent: { readonly id: string; readonly validUntil: Date } | null;
      readonly links: readonly { readonly accountId: string; readonly accountKey: string }[];
    }>();
    expectTypeOf<Sb1Access>().toEqualTypeOf<{
      readonly accessToken: () => string;
      readonly accessTokenUntil: Date;
      readonly consent: { readonly id: string; readonly validUntil: Date };
    }>();
    expectTypeOf<Sb1AccessError>().toEqualTypeOf<
      | {
          readonly kind:
            | "no-consent"
            | "consent-expired"
            | "busy"
            | "conflict"
            | "not-saved"
            | "storage"
            | "stored-invalid";
        }
      | { readonly kind: "refresh-failed"; readonly cause: Sb1TransportError }
    >();
    expectTypeOf<Sb1AccessDeps>().toEqualTypeOf<{
      readonly consents: ConsentRepository;
      readonly login: Pick<Sb1Login, "refreshTokens">;
      readonly now: () => Date;
      readonly sleep: (ms: number) => Promise<void>;
      readonly randomBytes: (count: number) => Uint8Array;
    }>();
  });
});
