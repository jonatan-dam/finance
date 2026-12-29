// A new access token for an SB1 bank (SPEC.md § Getting an access token and § Details of the stored access, T155,
// ADR 0024). The order is the point of this file: a claim is saved before the request, and a new refresh token is
// saved before the access token is given out. No error holds a token, and no exception is kept or described.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Sb1LoginError, Sb1TransportError, TokenGrant } from "../adapters/sb1/index.js";
import type { MoneyResult } from "../core/index.js";
import { type ChangeError, changeDocument, type Edited } from "./change-document.js";
import {
  CONSENT_ID_BYTES,
  GRANT_CHANGE_WAIT_MS,
  MAX_GRANT_CHANGES,
  REFRESH_CLAIM_MS,
} from "./limits.js";
import { randomText } from "./random-text.js";
import { accessToChange, type StoredAccess } from "./stored-access.js";
import { dropExpiredAccess, isAfter } from "./stored-changes.js";
import type { Sb1Access, Sb1AccessDeps, Sb1AccessError } from "./types.js";

type Refusal = Exclude<Sb1AccessError["kind"], "refresh-failed">;
/** The newest document, as a change on this route sees it. */
type Newest = StoredAccess | "other-route";
type Edit<Value> = (newest: Newest, now: Date) => Edited<StoredAccess, Value>;
type Change = <Value>(edit: Edit<Value>) => Promise<MoneyResult<Value, ChangeError>>;

/** What this call holds: its claim, and the token that it sends for the consent `id`. */
type Held = {
  readonly claim: string;
  readonly id: string;
  readonly refreshToken: string;
  readonly validUntil: string;
};

const refuse = (kind: Refusal) => ({ ok: false, error: { kind } }) as const;

/** Gets a new access token with one refresh, and saves a new refresh token before it returns. */
export function refreshSb1Access(
  deps: Sb1AccessDeps,
  bankId: string,
  /** The `id` of the consent whose links the caller uses. */
  consentId: string,
): Promise<MoneyResult<Sb1Access, Sb1AccessError>> {
  return refreshAccess(deps, bankId, consentId, "refuse");
}

/** What to do when the end that the app counts has passed. Only `status --check` asks the bank then. */
type AfterEnd = "refuse" | "ask";

/** The steps of `refreshSb1Access`. Internal; not exported from index.ts, so an import never refreshes after the end. */
export async function refreshAccess(
  deps: Sb1AccessDeps,
  bankId: string,
  consentId: string,
  afterEnd: AfterEnd,
): Promise<MoneyResult<Sb1Access, Sb1AccessError>> {
  // Both before the first load, so that nothing can fail on them once there is a claim or a new token.
  const claim = randomText(deps, CONSENT_ID_BYTES, "hex");
  const newId = randomText(deps, CONSENT_ID_BYTES, "hex");
  const change: Change = (edit) =>
    changeDocument(deps.consents, bankId, deps.now, accessToChange, edit);

  const claimed = await change(claimRefresh(claim, consentId, afterEnd));
  if (!claimed.ok) return refuse(claimed.error);
  if (!claimed.value.ok) return refuse(claimed.value.error);
  const held = claimed.value.value;

  // Outside every `try`: after an exception it is unknown whether the bank got the request, so the claim stays.
  const answer = await deps.login.refreshTokens({
    refreshToken: held.refreshToken,
    refreshTokenUntil: new Date(held.validUntil),
  });
  if (answer.ok) return saveGrant(deps, change, held, answer.value, newId);
  if (answer.error.kind === "consent-expired") return refuse(await saveRefusal(change, held));
  // A failure changes no result: the claim runs out by itself.
  await change((newest, now) => ({
    save: newest === "other-route" ? null : withoutClaim(dropExpiredAccess(newest, now), held),
    value: null,
  }));
  return { ok: false, error: { kind: "refresh-failed", cause: causeOf(answer.error) } };
}

// ---- Parts of the edits ----

/** Only the claim of this call goes; one of another process stays. */
function withoutClaim(stored: StoredAccess, { claim }: Held): StoredAccess {
  return stored.refreshing?.claim === claim ? { ...stored, refreshing: null } : stored;
}

/** A claim further ahead than a new one was made before the clock was set back, so it does not count. */
function counts(until: string, now: Date): boolean {
  return isAfter(until, now) && Date.parse(until) <= now.getTime() + REFRESH_CLAIM_MS;
}

// ---- Step 2: the claim ----

function claimRefresh(
  claim: string,
  consentId: string,
  afterEnd: AfterEnd,
): Edit<MoneyResult<Held, Refusal>> {
  const no = (error: Refusal) => ({ save: null, value: { ok: false, error } }) as const;
  return (newest, now) => {
    if (newest === "other-route" || newest.current === null) return no("no-consent");
    const { id, refreshToken, validUntil } = newest.current;
    if (id !== consentId) return no("conflict");
    if (refreshToken === null) return no("consent-expired");
    if (afterEnd === "refuse" && !isAfter(validUntil, now)) return no("consent-expired");
    if (newest.refreshing !== null && counts(newest.refreshing.until, now)) return no("busy");
    const until = new Date(now.getTime() + REFRESH_CLAIM_MS).toISOString();
    return {
      save: { ...dropExpiredAccess(newest, now), refreshing: { claim, until } },
      value: { ok: true, value: { claim, id, refreshToken, validUntil } },
    };
  };
}

// ---- Steps 4 and 5: the save after the answer ----

type Saved = Sb1Access["consent"] | "conflict";

/** The first two rows of the table of step 4. */
function useGrant(held: Held, grant: TokenGrant, newId: string): Edit<Saved> {
  const { refreshToken } = grant;
  const end = grant.refreshTokenUntil.toISOString();
  return (newest, now) => {
    // It may not be changed, so the end of the grant cannot be noted.
    if (newest === "other-route") return { save: null, value: "conflict" };
    const rest = withoutClaim(dropExpiredAccess(newest, now), held);
    const { current, mayBeOpen } = rest;
    // A token that is null was refused to another process while this call waited; the grant is newer.
    const same =
      current?.id === held.id &&
      (current.refreshToken === held.refreshToken || current.refreshToken === null);
    if (!same) {
      const noted = isAfter(end, now) ? [...mayBeOpen, end] : mayBeOpen;
      return { save: { ...rest, mayBeOpen: noted }, value: "conflict" };
    }
    const id = isAfter(end, new Date(current.validUntil)) ? newId : current.id;
    return {
      save: { ...rest, current: { ...current, id, refreshToken, validUntil: end } },
      value: { id, validUntil: new Date(end) },
    };
  };
}

/** The only copy of a new refresh token is in memory, so a change that fails is made again. */
async function saveGrant(
  { sleep }: Sb1AccessDeps,
  change: Change,
  held: Held,
  grant: TokenGrant,
  newId: string,
): Promise<MoneyResult<Sb1Access, Sb1AccessError>> {
  const edit = useGrant(held, grant, newId);
  for (let changes = 1; ; changes += 1) {
    const saved = await change(edit);
    if (saved.ok)
      return saved.value === "conflict" ? refuse("conflict") : access(grant, saved.value);
    if (saved.error === "stored-invalid") return refuse("stored-invalid");
    if (changes === MAX_GRANT_CHANGES) return refuse("not-saved");
    await sleep(GRANT_CHANGE_WAIT_MS);
  }
}

/** The access token is only inside the function, so that printing the object does not show it. */
function access(
  { accessToken, accessTokenUntil }: TokenGrant,
  consent: Sb1Access["consent"],
): MoneyResult<Sb1Access, never> {
  return { ok: true, value: { accessToken: () => accessToken, accessTokenUntil, consent } };
}

/** The bank has refused the token that was sent. A failed save does not change what the last document told. */
async function saveRefusal(change: Change, held: Held): Promise<"consent-expired" | "conflict"> {
  const judged: { result: "consent-expired" | "conflict" } = { result: "consent-expired" };
  await change((newest, now) => {
    judged.result = "conflict";
    if (newest === "other-route") return { save: null, value: null };
    const stored = dropExpiredAccess(newest, now);
    const rest = withoutClaim(stored, held);
    const { current } = stored;
    if (
      current?.id !== held.id ||
      current.refreshToken !== held.refreshToken ||
      stored.refreshing?.claim !== held.claim
    )
      return { save: rest, value: null };
    judged.result = "consent-expired";
    const validUntil = isAfter(current.validUntil, now) ? now.toISOString() : current.validUntil;
    return {
      save: { ...rest, current: { ...current, refreshToken: null, validUntil } },
      value: null,
    };
  });
  return judged.result;
}

// ---- The error of the adapter ----

/** Copied key by key, so that nothing else of the error can come along. */
function causeOf(error: Exclude<Sb1LoginError, { kind: "consent-expired" }>): Sb1TransportError {
  switch (error.kind) {
    case "rate-limited":
      return { kind: error.kind, retryAfterSeconds: error.retryAfterSeconds };
    case "client-error":
      return { kind: error.kind, status: error.status, code: error.code };
    case "server-error":
      return { kind: error.kind, status: error.status, attempts: error.attempts };
    case "network":
      return { kind: error.kind, cause: error.cause, attempts: error.attempts };
    case "invalid-response":
      return { kind: error.kind, detail: error.detail };
    // These two cannot come from a refresh.
    case "state-mismatch":
    case "code-refused":
      return { kind: "invalid-response", detail: "shape" };
  }
}
