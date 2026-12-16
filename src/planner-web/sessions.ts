// The access token and the in-memory sessions (SPEC § Access token and sessions; plan D8).

import { timingSafeEqual } from "node:crypto";
import { BIND_ADDRESS, COOKIE_NAME, TOKEN_BYTES } from "./limits.js";
import type { PlannerWebDeps } from "./types.js";

const MS_PER_MINUTE = 60_000;
const COOKIE_ATTRIBUTES = "HttpOnly; SameSite=Strict; Path=/";

/** The `set-cookie` value that removes the session cookie. */
export const CLEARED_COOKIE = `${COOKIE_NAME}=; Max-Age=0; ${COOKIE_ATTRIBUTES}`;

export type Session = { readonly id: string; readonly csrf: string; lastSeen: number };

export type SessionCheck =
  | { readonly kind: "live"; readonly session: Session }
  | { readonly kind: "expired" }
  | { readonly kind: "none" };

/** Compares two secrets in constant time. Only their length, which is public, can end it early. */
export function sameSecret(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

function sessionIdIn(cookieHeader: string | undefined): string | null {
  const prefix = `${COOKIE_NAME}=`;
  const cookie = (cookieHeader ?? "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  return cookie?.slice(prefix.length) ?? null;
}

export type Sessions = {
  /** Makes a new pending access token and announces its link. */
  announceLink(): void;
  /** The `set-cookie` value of a new session, or null when `token` is not the pending one. */
  login(token: string, cookieHeader: string | undefined): string | null;
  /** The session of a cookie. A live one is marked as seen now; an idle one is ended. */
  check(cookieHeader: string | undefined): SessionCheck;
  end(session: Session): void;
};

export function createSessions({
  settings,
  now,
  randomBytes,
  announce,
}: Pick<PlannerWebDeps, "settings" | "now" | "randomBytes" | "announce">): Sessions {
  const idleLimit = settings.sessionIdleMinutes * MS_PER_MINUTE;
  let pending: string | null = null;
  let sessions: readonly Session[] = [];

  const newSecret = (): string => Buffer.from(randomBytes(TOKEN_BYTES)).toString("base64url");

  const announceLink = (): void => {
    pending = newSecret();
    announce(`http://${BIND_ADDRESS}:${String(settings.port)}/login?token=${pending}`);
  };

  /** Looks at every session, so that the time does not tell where a match was. */
  const find = (cookieHeader: string | undefined): Session | undefined => {
    const id = sessionIdIn(cookieHeader);
    return id === null ? undefined : sessions.filter((s) => sameSecret(s.id, id))[0];
  };

  const end = (session: Session): void => {
    sessions = sessions.filter((s) => s !== session);
  };

  return {
    announceLink,
    end,
    login(token, cookieHeader) {
      if (pending === null || !sameSecret(pending, token)) return null;
      pending = null;
      const previous = find(cookieHeader);
      if (previous !== undefined) end(previous);
      const session = { id: newSecret(), csrf: newSecret(), lastSeen: now() };
      sessions = [...sessions, session];
      announceLink();
      const secure = settings.cookieSecure ? "; Secure" : "";
      return `${COOKIE_NAME}=${session.id}; ${COOKIE_ATTRIBUTES}${secure}`;
    },
    check(cookieHeader) {
      const session = find(cookieHeader);
      if (session === undefined) return { kind: "none" };
      const time = now();
      if (time - session.lastSeen > idleLimit) {
        end(session);
        return { kind: "expired" };
      }
      session.lastSeen = time;
      return { kind: "live", session };
    },
  };
}
