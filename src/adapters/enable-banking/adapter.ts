// Consent and fetch operations (SPEC.md § Consent, § Fetching). Stateless: every method makes one
// token for its own requests and keeps nothing after it returns. Raw bodies are returned unparsed
// beyond the fields an operation reads; parsing transactions and balances is in parse.ts.

import { createHash, timingSafeEqual } from "node:crypto";
import type { IsoDate } from "../../core/index.js";
import { accountDetails } from "./details.js";
import { get, isObject, str } from "./json.js";
import { makeToken } from "./jwt.js";
import { asJson, type CallContext, send } from "./transport.js";
import type {
  AccountFetch,
  AccountLink,
  AuthorizationStart,
  ConsentSession,
  EbDeps,
  EbError,
  EbOptions,
  EbResult,
  EnableBankingAdapter,
  RawBalances,
  RawTransactions,
  SessionAccount,
  SessionStatus,
} from "./types.js";

type Window = { readonly from: IsoDate; readonly to: IsoDate };

/** The one session status that means the session can be used (SPEC.md § Consent). */
const ACTIVE_STATUS = "AUTHORIZED";
/** The only PSU type this app asks for (SPEC.md § Consent, T021 decision). */
const PSU_TYPE = "personal";

const SHAPE: EbError = { kind: "invalid-response", detail: "shape" };

function fail<T>(error: EbError): EbResult<T> {
  return { ok: false, error };
}

/** Compares two secrets in constant time: equal-length digests, so the length is not revealed. */
function sameSecret(a: string, b: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();
  return timingSafeEqual(digest(a), digest(b));
}

/** A date-time string `Date.parse` accepts, as a Date; null otherwise. */
function dateTime(x: unknown): Date | null {
  const s = str(x);
  if (s === undefined) return null;
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : new Date(ms);
}

/** A non-empty string, else null (an account uid or a session id). */
function nonEmpty(x: unknown): string | null {
  const s = str(x);
  return s === undefined || s === "" ? null : s;
}

function readSession(answer: unknown): EbResult<ConsentSession> {
  const sessionId = nonEmpty(get(answer, "session_id"));
  const validUntil = dateTime(get(get(answer, "access"), "valid_until"));
  const delivered = get(answer, "accounts");
  if (sessionId === null || validUntil === null || !Array.isArray(delivered)) return fail(SHAPE);
  const accounts: SessionAccount[] = [];
  let accountsWithoutUid = 0;
  for (const account of delivered as readonly unknown[]) {
    const uid = nonEmpty(get(account, "uid"));
    if (uid === null) {
      accountsWithoutUid += 1;
      continue;
    }
    const currency = str(get(account, "currency"));
    if (currency === undefined) return fail(SHAPE);
    accounts.push({ uid, currency, ...accountDetails(account) });
  }
  return { ok: true, value: { sessionId, validUntil, accounts, accountsWithoutUid } };
}

function readStatus(answer: unknown): EbResult<SessionStatus> {
  const status = str(get(answer, "status"));
  const validUntil = dateTime(get(get(answer, "access"), "valid_until"));
  if (status === undefined || validUntil === null) return fail(SHAPE);
  return { ok: true, value: { status, active: status === ACTIVE_STATUS, validUntil } };
}

export function createEnableBankingAdapter(deps: EbDeps, options: EbOptions): EnableBankingAdapter {
  const base = options.baseUrl;

  async function context(): Promise<CallContext> {
    return { deps, options, token: await makeToken(deps.signer, options, deps.now()) };
  }

  function sessionUrl(sessionId: string): string {
    return `${base}/sessions/${encodeURIComponent(sessionId)}`;
  }

  function accountUrl(uid: string, resource: "transactions" | "balances"): string {
    return `${base}/accounts/${encodeURIComponent(uid)}/${resource}`;
  }

  async function transactions(
    ctx: CallContext,
    link: AccountLink,
    window: Window,
  ): Promise<EbResult<RawTransactions>> {
    const pages: string[] = [];
    const seen = new Set<string>();
    let key: string | null = null;
    for (;;) {
      const query = new URLSearchParams({ date_from: window.from, date_to: window.to });
      if (key !== null) query.set("continuation_key", key);
      const answer = await send(ctx, {
        op: "transactions",
        method: "GET",
        url: `${accountUrl(link.uid, "transactions")}?${query.toString()}`,
        pathTemplate: "/accounts/:uid/transactions",
        body: null,
      });
      if (!answer.ok) return answer;
      pages.push(answer.value);
      const parsed = asJson(answer.value);
      if (!parsed.ok) return parsed;
      if (!isObject(parsed.value)) return fail(SHAPE);
      const next = get(parsed.value, "continuation_key");
      if (next === undefined || next === null || next === "") {
        return { ok: true, value: { accountId: link.accountId, window, pages } };
      }
      if (typeof next !== "string") return fail(SHAPE);
      if (seen.has(next)) return fail({ kind: "pagination-loop" });
      if (pages.length >= options.maxPages) {
        return fail({ kind: "pagination-limit", pages: options.maxPages });
      }
      seen.add(next);
      key = next;
    }
  }

  async function balances(ctx: CallContext, link: AccountLink): Promise<EbResult<RawBalances>> {
    const answer = await send(ctx, {
      op: "balances",
      method: "GET",
      url: accountUrl(link.uid, "balances"),
      pathTemplate: "/accounts/:uid/balances",
      body: null,
    });
    if (!answer.ok) return answer;
    const parsed = asJson(answer.value);
    if (!parsed.ok) return parsed;
    return { ok: true, value: { accountId: link.accountId, body: answer.value } };
  }

  return {
    async startAuthorization(req): Promise<EbResult<AuthorizationStart>> {
      const ctx = await context();
      const body = JSON.stringify({
        access: { valid_until: req.validUntil.toISOString() },
        aspsp: { name: req.aspsp.name, country: req.aspsp.country },
        state: req.state,
        redirect_url: req.redirectUrl,
        psu_type: PSU_TYPE,
      });
      const answer = await send(ctx, {
        op: "start-authorization",
        method: "POST",
        url: `${base}/auth`,
        pathTemplate: "/auth",
        body,
      });
      if (!answer.ok) return answer;
      const parsed = asJson(answer.value);
      if (!parsed.ok) return parsed;
      const url = str(get(parsed.value, "url"));
      return url === undefined ? fail(SHAPE) : { ok: true, value: { url } };
    },

    async completeAuthorization(req): Promise<EbResult<ConsentSession>> {
      if (!sameSecret(req.state, req.expectedState)) return fail({ kind: "state-mismatch" });
      const ctx = await context();
      const answer = await send(ctx, {
        op: "complete-authorization",
        method: "POST",
        url: `${base}/sessions`,
        pathTemplate: "/sessions",
        body: JSON.stringify({ code: req.code }),
      });
      if (!answer.ok) return answer;
      const parsed = asJson(answer.value);
      return parsed.ok ? readSession(parsed.value) : parsed;
    },

    async sessionStatus(sessionId): Promise<EbResult<SessionStatus>> {
      const ctx = await context();
      const answer = await send(ctx, {
        op: "session-status",
        method: "GET",
        url: sessionUrl(sessionId),
        pathTemplate: "/sessions/:id",
        body: null,
      });
      if (!answer.ok) return answer;
      const parsed = asJson(answer.value);
      return parsed.ok ? readStatus(parsed.value) : parsed;
    },

    async revokeSession(sessionId): Promise<EbResult<null>> {
      const ctx = await context();
      const answer = await send(ctx, {
        op: "revoke-session",
        method: "DELETE",
        url: sessionUrl(sessionId),
        pathTemplate: "/sessions/:id",
        body: null,
      });
      return answer.ok ? { ok: true, value: null } : answer;
    },

    async fetchAccounts(links, window): Promise<readonly AccountFetch[]> {
      if (window.from > window.to) {
        const invalid = fail<never>({ kind: "invalid-window" });
        return links.map((l) => ({
          accountId: l.accountId,
          transactions: invalid,
          balances: invalid,
        }));
      }
      if (links.length === 0) return [];
      const ctx = await context();
      const expired = fail<never>({ kind: "consent-expired" });
      const results: AccountFetch[] = [];
      let consentEnded = false;
      for (const link of links) {
        const tx: EbResult<RawTransactions> = consentEnded
          ? expired
          : await transactions(ctx, link, window);
        if (!tx.ok && tx.error.kind === "consent-expired") consentEnded = true;
        const bal: EbResult<RawBalances> = consentEnded ? expired : await balances(ctx, link);
        if (!bal.ok && bal.error.kind === "consent-expired") consentEnded = true;
        results.push({ accountId: link.accountId, transactions: tx, balances: bal });
      }
      return results;
    },
  };
}
