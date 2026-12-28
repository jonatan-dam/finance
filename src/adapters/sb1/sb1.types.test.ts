// T135 SB1 adapter: the types of the public API are those of SPEC.md § Adapter interface (acceptance criterion
// LT12). The type checker decides these tests (pnpm typecheck); at run time they always pass.
import { describe, expectTypeOf, it } from "vitest";
import type * as sb1 from "./index.js";
import type {
  HttpClient,
  HttpRequest,
  HttpResponse,
  OAuthErrorCode,
  Sb1Client,
  Sb1LogEntry,
  Sb1Login,
  Sb1LoginError,
  Sb1LoginOptions,
  Sb1Result,
  Sb1TransportError,
  TokenGrant,
} from "./index.js";

describe("LT12 types", () => {
  it("results and errors", () => {
    expectTypeOf<Sb1Result<1, 2>>().toEqualTypeOf<
      { readonly ok: true; readonly value: 1 } | { readonly ok: false; readonly error: 2 }
    >();
    expectTypeOf<OAuthErrorCode>().toEqualTypeOf<
      | "invalid_request"
      | "invalid_client"
      | "invalid_grant"
      | "unauthorized_client"
      | "unsupported_grant_type"
      | "invalid_scope"
    >();
    expectTypeOf<Sb1TransportError>().toEqualTypeOf<
      | { readonly kind: "rate-limited"; readonly retryAfterSeconds: number | null }
      | {
          readonly kind: "client-error";
          readonly status: number;
          readonly code: OAuthErrorCode | null;
        }
      | { readonly kind: "server-error"; readonly status: number; readonly attempts: number }
      | {
          readonly kind: "network";
          readonly cause: "network" | "timeout";
          readonly attempts: number;
        }
      | { readonly kind: "invalid-response"; readonly detail: "json" | "shape" }
    >();
    expectTypeOf<Sb1LoginError>().toEqualTypeOf<
      | Sb1TransportError
      | { readonly kind: "state-mismatch" }
      | { readonly kind: "code-refused" }
      | { readonly kind: "consent-expired" }
    >();
  });

  it("the HTTP client", () => {
    expectTypeOf<HttpRequest>().toEqualTypeOf<{
      readonly method: "GET" | "POST";
      readonly url: string;
      readonly headers: Readonly<Record<string, string>>;
      readonly body: string | null;
      readonly timeoutMs: number;
    }>();
    expectTypeOf<HttpResponse>().toEqualTypeOf<{
      readonly status: number;
      readonly headers: Readonly<Record<string, string>>;
      readonly body: string;
    }>();
    expectTypeOf<HttpClient>().toEqualTypeOf<
      (
        req: HttpRequest,
      ) => Promise<
        | { readonly ok: true; readonly response: HttpResponse }
        | { readonly ok: false; readonly failure: "network" | "timeout" }
      >
    >();
    expectTypeOf<typeof sb1.MAX_RESPONSE_BYTES>().toEqualTypeOf<number>();
    expectTypeOf<typeof sb1.createHttpClient>().toEqualTypeOf<
      (send: typeof globalThis.fetch) => HttpClient
    >();
  });

  it("the client, the log and the options", () => {
    expectTypeOf<Sb1Client>().toEqualTypeOf<{
      readonly clientId: () => string;
      readonly clientSecret: () => string;
    }>();
    expectTypeOf<typeof sb1.createClient>().toEqualTypeOf<
      (credentials: string) => Sb1Result<Sb1Client, { readonly kind: "invalid-credentials" }>
    >();
    expectTypeOf<Sb1LogEntry>().toEqualTypeOf<{
      readonly op: "exchange-code" | "refresh-tokens" | "accounts" | "transactions" | "balance";
      readonly method: "GET" | "POST";
      readonly status: number | null;
      readonly attempt: number;
    }>();
    expectTypeOf<Sb1LoginOptions>().toEqualTypeOf<{
      readonly authorizeUrl: string;
      readonly tokenUrl: string;
      readonly clientAuthentication: "body" | "basic";
      readonly scope: string | null;
      readonly bankParameter: { readonly name: string; readonly value: string } | null;
      readonly accessTokenMinutes: number;
      readonly refreshTokenDays: number;
      readonly refreshRollsForward: boolean;
      readonly refreshEndField: string | null;
      readonly grantRefusedCodes: readonly string[];
      readonly requestTimeoutMs: number;
    }>();
  });

  it("the login", () => {
    expectTypeOf<TokenGrant>().toEqualTypeOf<{
      readonly accessToken: string;
      readonly accessTokenUntil: Date;
      readonly refreshToken: string;
      readonly refreshTokenUntil: Date;
      readonly saveFirst: boolean;
    }>();
    expectTypeOf<Sb1Login>().toEqualTypeOf<{
      loginUrl(req: { readonly redirectUrl: string; readonly state: string }): string;
      exchangeCode(req: {
        readonly code: string;
        readonly state: string;
        readonly expectedState: string;
        readonly redirectUrl: string;
      }): Promise<Sb1Result<TokenGrant, Sb1LoginError>>;
      refreshTokens(req: {
        readonly refreshToken: string;
        readonly refreshTokenUntil: Date;
      }): Promise<Sb1Result<TokenGrant, Sb1LoginError>>;
    }>();
    expectTypeOf<typeof sb1.createSb1Login>().toEqualTypeOf<
      (
        deps: {
          readonly http: HttpClient;
          readonly client: Sb1Client;
          readonly now: () => Date;
          readonly log?: (entry: Sb1LogEntry) => void;
        },
        options: Sb1LoginOptions,
      ) => Sb1Login
    >();
  });
});
