// The request pipeline (SPEC § Request pipeline, § Logging; plan D7). The checks run in the SPEC's order;
// the first one that fails gives the response.

import { CLIENT_FILES } from "./client-files.js";
import { correctionReply, isCorrectionRoute } from "./investment-corrections.js";
import { investmentFormReply, isInvestmentFormRoute } from "./investment-forms.js";
import { investmentReply, isInvestmentRoute } from "./investments.js";
import { BIND_ADDRESS, MAX_BODY_BYTES } from "./limits.js";
import { internalError, messagePage, notFound, redirect, type Reply } from "./pages.js";
import { isPreviewRoute, PREVIEW_ROUTES, refusedReply } from "./preview.js";
import { matchRoute } from "./routes.js";
import { SCENARIO_ROUTES } from "./scenarios.js";
import { CLEARED_COOKIE, createSessions, sameSecret, type Session } from "./sessions.js";
import { STYLESHEET } from "./style.js";
import type { LogEntry, PlannerWeb, PlannerWebDeps, WebRequest } from "./types.js";

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "content-security-policy":
    "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; require-trusted-types-for 'script'; trusted-types 'none'",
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

  /** A `sec-fetch-site` header, when the browser sends one, that names this origin or a typed URL. */
  const isOwnSite = (site: string | undefined): boolean =>
    site === undefined || site === "same-origin" || site === "none";

  /**
   * Check 5: the CSRF token, and the origin and site when the browser names them. `token` is the
   * form's `csrf` field, or for the JSON routes the `x-csrf-token` header (T039).
   */
  const isOwnForm = ({ headers }: WebRequest, token: string, csrf: string): boolean => {
    const { origin, "sec-fetch-site": site } = headers;
    return (
      sameSecret(token, csrf) && (origin === undefined || isOwnOrigin(origin)) && isOwnSite(site)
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
    if (name === "client-script") {
      const file = `${match.file}.js`;
      const text = Object.hasOwn(CLIENT_FILES, file) ? CLIENT_FILES[file] : undefined;
      if (text === undefined) return notFound(null);
      const scriptType = { "content-type": "text/javascript; charset=utf-8" };
      return { status: 200, headers: scriptType, body: text, event: null };
    }
    if (name === "login") return login(match.query.get("token") ?? "", headers["cookie"]);

    // 3. Session
    const check = sessions.check(headers["cookie"]);
    const json = isPreviewRoute(name);
    if (check.kind !== "live") {
      const event = check.kind === "expired" ? "session-expired" : null;
      return json ? refusedReply(401, "session", event) : signInPage(event);
    }
    const { session } = check;
    const { csrf } = session;
    progress.session = session;

    let form = new URLSearchParams();
    if (method === "POST") {
      // 4. Body
      if (!isForm(headers["content-type"]))
        return json
          ? refusedReply(415, "media-type")
          : messagePage(415, "Wrong content type", "Only a form can be posted.", csrf);
      if (body.length > MAX_BODY_BYTES)
        return json
          ? refusedReply(413, "too-large")
          : messagePage(413, "Too large", "The form is too large.", csrf);

      // 5. CSRF. The JSON routes read the token from the header only, so a plain form post
      // cannot reach them.
      form = new URLSearchParams(new TextDecoder().decode(body));
      const token = json ? (headers["x-csrf-token"] ?? "") : (form.get("csrf") ?? "");
      if (!isOwnForm(request, token, csrf)) {
        if (json) return refusedReply(403, "csrf", "csrf-refused");
        const reason = "The form did not come from this page. Reload the page and try again.";
        return messagePage(403, "Refused", reason, csrf, "csrf-refused");
      }
    }

    // 6. Handler
    if (name === "logout") {
      sessions.end(session);
      return redirect("/", "logout", { "set-cookie": CLEARED_COOKIE });
    }
    if (name === "evaluation" && !isOwnSite(headers["sec-fetch-site"]))
      return refusedReply(403, "csrf", "csrf-refused");
    const { id, index, entry, stored, query } = match;
    const field = (key: string): string => form.get(key) ?? "";
    if (isInvestmentRoute(name)) return investmentReply(deps.investmentEntries, name, csrf, id);
    if (isInvestmentFormRoute(name))
      return investmentFormReply(deps, name, { csrf, id, entry, field });
    if (isCorrectionRoute(name)) {
      // Cannot happen: each of these paths names an entry.
      if (stored === null) throw new Error("the path of a correction names no entry");
      return correctionReply(deps, name, { csrf, id, name: stored, field });
    }
    const visit = {
      deps,
      route: name,
      csrf,
      id,
      index,
      query: (key: string) => query.get(key) ?? "",
      field,
    };
    return isPreviewRoute(name) ? PREVIEW_ROUTES[name](visit) : SCENARIO_ROUTES[name](visit);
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
        reply = isPreviewRoute(progress.route)
          ? refusedReply(500, "internal", "internal-error")
          : internalError(progress.session?.csrf ?? null);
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
