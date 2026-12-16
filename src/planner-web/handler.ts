// The request pipeline (SPEC § Request pipeline, § Logging; plan D7). The checks run in the SPEC's order;
// the first one that fails gives the response.

import { BIND_ADDRESS, MAX_BODY_BYTES } from "./limits.js";
import { internalError, messagePage, notFound, redirect, type Reply } from "./pages.js";
import { matchRoute } from "./routes.js";
import { SCENARIO_ROUTES } from "./scenarios.js";
import { CLEARED_COOKIE, createSessions, sameSecret, type Session } from "./sessions.js";
import { STYLESHEET } from "./style.js";
import type { LogEntry, PlannerWeb, PlannerWebDeps, WebRequest } from "./types.js";

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "content-security-policy":
    "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "cache-control": "no-store",
  "x-frame-options": "DENY",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
};

const FORM_TYPE = "application/x-www-form-urlencoded";

/** True for the form content type, alone or with a charset parameter. */
function isForm(contentType: string | undefined): boolean {
  const [type, parameter, ...rest] = (contentType ?? "")
    .split(";")
    .map((part) => part.trim().toLowerCase());
  return (
    type === FORM_TYPE &&
    rest.length === 0 &&
    (parameter === undefined || parameter.startsWith("charset="))
  );
}

const loggedMethod = (method: string): LogEntry["method"] =>
  method === "GET" || method === "POST" ? method : "OTHER";

/** What is known about a request so far; kept outside the pipeline for the log and the 500 page. */
type Progress = { route: LogEntry["route"]; session: Session | null };

/** Builds the handler. Pure apart from the injected dependencies. */
export function createPlannerWeb(deps: PlannerWebDeps): PlannerWeb {
  const { settings } = deps;
  const sessions = createSessions(deps);
  const port = String(settings.port);
  const hosts = new Set([`${BIND_ADDRESS}:${port}`, `localhost:${port}`, ...settings.allowedHosts]);

  const isOwnOrigin = (origin: string): boolean =>
    ["http://", "https://"].some(
      (scheme) => origin.startsWith(scheme) && hosts.has(origin.slice(scheme.length)),
    );

  /** Check 5: the CSRF token, and the origin and site when the browser names them. */
  const isOwnForm = ({ headers }: WebRequest, form: URLSearchParams, csrf: string): boolean => {
    const { origin, "sec-fetch-site": site } = headers;
    return (
      sameSecret(form.get("csrf") ?? "", csrf) &&
      (origin === undefined || isOwnOrigin(origin)) &&
      (site === undefined || site === "same-origin" || site === "none")
    );
  };

  const login = (token: string, cookie: string | undefined): Reply => {
    const setCookie = sessions.login(token, cookie);
    return setCookie === null
      ? signInPage("login-refused")
      : redirect("/", "login", { "set-cookie": setCookie });
  };

  const answer = async (request: WebRequest, progress: Progress): Promise<Reply> => {
    const { method, target, headers, body } = request;

    // 1. Host
    const host = headers["host"]?.toLowerCase();
    if (host === undefined || !hosts.has(host))
      return messagePage(421, "Wrong host", "This host is not served.", null, "host-refused");

    // 2. Route
    const match = matchRoute(method, target);
    if (match.kind === "unknown-path") return notFound(null);
    const { name } = match;
    progress.route = name;
    if (match.kind === "wrong-method") {
      const reply = messagePage(405, "Wrong method", "This page has no such method.", null);
      return { ...reply, headers: { ...reply.headers, allow: match.allow } };
    }
    if (name === "style")
      return {
        status: 200,
        headers: { "content-type": "text/css; charset=utf-8" },
        body: STYLESHEET,
        event: null,
      };
    if (name === "login") return login(match.query.get("token") ?? "", headers["cookie"]);

    // 3. Session
    const check = sessions.check(headers["cookie"]);
    if (check.kind !== "live")
      return signInPage(check.kind === "expired" ? "session-expired" : null);
    const { session } = check;
    const { csrf } = session;
    progress.session = session;

    let form = new URLSearchParams();
    if (method === "POST") {
      // 4. Body
      if (!isForm(headers["content-type"]))
        return messagePage(415, "Wrong content type", "Only a form can be posted.", csrf);
      if (body.length > MAX_BODY_BYTES)
        return messagePage(413, "Too large", "The form is too large.", csrf);

      // 5. CSRF
      form = new URLSearchParams(new TextDecoder().decode(body));
      if (!isOwnForm(request, form, csrf)) {
        const reason = "The form did not come from this page. Reload the page and try again.";
        return messagePage(403, "Refused", reason, csrf, "csrf-refused");
      }
    }

    // 6. Handler
    if (name === "logout") {
      sessions.end(session);
      return redirect("/", "logout", { "set-cookie": CLEARED_COOKIE });
    }
    const { id, index, query } = match;
    return SCENARIO_ROUTES[name]({
      deps,
      route: name,
      csrf,
      id,
      index,
      query: (key) => query.get(key) ?? "",
      field: (key) => form.get(key) ?? "",
    });
  };

  return {
    start() {
      sessions.announceLink();
    },
    async handle(request) {
      const progress: Progress = { route: "unmatched", session: null };
      let reply: Reply;
      try {
        reply = await answer(request, progress);
      } catch {
        reply = internalError(progress.session?.csrf ?? null);
      }
      const { status, headers, body, event } = reply;
      deps.log({ method: loggedMethod(request.method), route: progress.route, status, event });
      return { status, headers: { ...headers, ...SECURITY_HEADERS }, body };
    },
  };
}

/** The 401 page. It shows no planner data. */
function signInPage(event: "login-refused" | "session-expired" | null): Reply {
  const message = "Open the access link printed on the server console to sign in.";
  return messagePage(401, "Sign in", message, null, event);
}
