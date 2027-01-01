// T177 SB1 adapter, fetching: the types are those of SPEC.md § Types of fetching (acceptance criterion SF12).
// The type checker decides these tests (pnpm typecheck); at run time they always pass.
import { describe, expectTypeOf, it } from "vitest";
import type { IsoDate } from "../../core/index.js";
import type * as sb1 from "./index.js";
import type {
  AccountFetch,
  AccountLink,
  HttpClient,
  RawBalance,
  RawTransactions,
  Sb1Account,
  Sb1AccountList,
  Sb1LogEntry,
  Sb1Reader,
  Sb1ReaderOptions,
  Sb1ReadError,
  Sb1RequestCount,
  Sb1Result,
  Sb1TransportError,
} from "./index.js";

describe("SF12 types of fetching", () => {
  it("the errors", () => {
    expectTypeOf<Sb1ReadError>().toEqualTypeOf<
      | Sb1TransportError
      | { readonly kind: "access-refused" }
      | { readonly kind: "invalid-window" }
      | { readonly kind: "invalid-link" }
      | { readonly kind: "account-not-listed" }
    >();
  });

  it("the list of accounts", () => {
    expectTypeOf<Sb1Account>().toEqualTypeOf<{
      readonly accountKey: string;
      readonly currency: string | null;
      readonly name: string | null;
      readonly numberEnd: string | null;
      readonly matchKey: string | null;
    }>();
    expectTypeOf<Sb1AccountList>().toEqualTypeOf<{
      readonly accounts: readonly Sb1Account[];
      readonly accountsWithoutKey: number;
      readonly accountsWithoutOwner: number;
      readonly incomplete: boolean;
    }>();
  });

  it("what is fetched for one account", () => {
    expectTypeOf<AccountLink>().toEqualTypeOf<{
      readonly accountId: string;
      readonly accountKey: string;
    }>();
    expectTypeOf<RawTransactions>().toEqualTypeOf<{
      readonly accountId: string;
      readonly window: { readonly from: IsoDate; readonly to: IsoDate };
      readonly pages: readonly string[];
    }>();
    expectTypeOf<RawBalance>().toEqualTypeOf<{
      readonly accountId: string;
      readonly body: string;
    }>();
    // In the stub `requests` is optional; that it is required is a test of sb1.cut-lists.types.test.ts.
    expectTypeOf<Required<AccountFetch>>().toEqualTypeOf<{
      readonly transactions: Sb1Result<RawTransactions, Sb1ReadError>;
      readonly balance: Sb1Result<RawBalance, Sb1ReadError>;
      readonly requests: Sb1RequestCount;
    }>();
  });

  it("the options and the reader", () => {
    // The stub still has `rowLimit`; that it goes is a test of sb1.cut-lists.types.test.ts.
    expectTypeOf<Omit<Sb1ReaderOptions, "rowLimit">>().toEqualTypeOf<{
      readonly baseUrl: string;
      readonly accept: string;
      readonly accountsRequest: string;
      readonly transactionsRequest: string;
      readonly accountKeyStable: boolean;
      readonly maxRetries: number;
      readonly retryBackoffMs: number;
      readonly requestTimeoutMs: number;
    }>();
    expectTypeOf<Sb1Reader>().toEqualTypeOf<{
      listAccounts(accessToken: string): Promise<Sb1Result<Sb1AccountList, Sb1ReadError>>;
      fetchAccount(req: {
        readonly accessToken: string;
        readonly link: AccountLink;
        readonly window: { readonly from: IsoDate; readonly to: IsoDate };
        readonly othersMost?: number | null;
      }): Promise<AccountFetch>;
    }>();
    expectTypeOf<typeof sb1.createSb1Reader>().toEqualTypeOf<
      (
        deps: {
          readonly http: HttpClient;
          readonly sleep: (ms: number) => Promise<void>;
          readonly log?: (entry: Sb1LogEntry) => void;
        },
        options: Sb1ReaderOptions,
      ) => Sb1Reader
    >();
  });
});
