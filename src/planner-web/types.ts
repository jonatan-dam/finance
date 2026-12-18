// Types of the planner-web Local server API (SPEC.md § Public API › Local server, T007, amended in T031).
import type { MoneyResult } from "../core/index.js";
import type { PlannerContext, PlannerOptions } from "../planner/index.js";

// ---- Ports (implemented by store, T015; tests use in-memory fakes) ----

/** A saved scenario: the planner's version-1 JSON document with its revision (1 on create, +1 per update). */
export type ScenarioRecord = {
  readonly id: string;
  readonly revision: number;
  readonly document: unknown;
};

export type RepositoryError =
  | { readonly kind: "not-found" }
  | { readonly kind: "already-exists" }
  | { readonly kind: "revision-conflict" }
  | { readonly kind: "storage" };

/** Scenario persistence. Each call is atomic; store keeps documents encrypted at rest. */
export type ScenarioRepository = {
  /** Every saved scenario, sorted by id. */
  list(): Promise<MoneyResult<readonly ScenarioRecord[], RepositoryError>>;
  get(id: string): Promise<MoneyResult<ScenarioRecord, RepositoryError>>;
  /** Saves with revision 1; `already-exists` if the id is taken. */
  create(id: string, document: unknown): Promise<MoneyResult<ScenarioRecord, RepositoryError>>;
  /** Saves with `revision + 1` only if the stored revision equals `revision`, else `revision-conflict`. */
  update(
    id: string,
    revision: number,
    document: unknown,
  ): Promise<MoneyResult<ScenarioRecord, RepositoryError>>;
  /** Deletes only if the stored revision equals `revision`, else `revision-conflict`. */
  remove(id: string, revision: number): Promise<MoneyResult<null, RepositoryError>>;
};

export type BaselineReadError =
  | { readonly kind: "missing" }
  | { readonly kind: "unreadable" }
  | { readonly kind: "invalid-json" };

/** Reads the baseline document (parsed JSON) again on every call; there is no way to write it. */
export type BaselineSource = () => Promise<MoneyResult<unknown, BaselineReadError>>;

// ---- Settings, requests and responses ----

/** Page settings, mapped from the instance config by `settingsFromConfig`. */
export type PlannerWebSettings = {
  /**
   * TCP port on 127.0.0.1. The handler uses it for the Host check and the access link; `startServer`
   * uses it only to listen, and also accepts 0 (any free port, for tests).
   */
  readonly port: number;
  /** Extra accepted Host header values (`host` or `host:port`, lower case), besides the loopback defaults. */
  readonly allowedHosts: readonly string[];
  /** A session ends after this many minutes without a request; integer ≥ 1. */
  readonly sessionIdleMinutes: number;
  /** Adds `Secure` to the session cookie; for access over HTTPS through a proxy. */
  readonly cookieSecure: boolean;
};

/** Route names: the only request detail that is ever logged. */
export type RouteName =
  | "login"
  | "logout"
  | "style"
  | "list"
  | "create"
  | "show"
  | "rename"
  | "duplicate"
  | "delete-confirm"
  | "delete"
  | "change-form"
  | "change-add"
  | "change-delete"
  | "change-move"
  | "edits"
  | "client-script"
  | "evaluation"
  | "preview-edits"
  | "preview-change";

export type LogEvent =
  | "login"
  | "login-refused"
  | "logout"
  | "session-expired"
  | "host-refused"
  | "csrf-refused"
  | "baseline-error"
  | "storage-error"
  | "internal-error";

/** One entry per request. Never holds a path, query, header, body, id, label, amount or token. */
export type LogEntry = {
  /** "GET", "POST" or "OTHER". */
  readonly method: "GET" | "POST" | "OTHER";
  readonly route: RouteName | "unmatched";
  readonly status: number;
  readonly event: LogEvent | null;
};

/** Everything the handler needs; injected so tests need no disk, socket, clock or global randomness. */
export type PlannerWebDeps = {
  readonly scenarios: ScenarioRepository;
  readonly baseline: BaselineSource;
  readonly context: PlannerContext;
  readonly options: PlannerOptions;
  readonly settings: PlannerWebSettings;
  /** Milliseconds since the epoch. */
  readonly now: () => number;
  /** Cryptographically strong random bytes (`node:crypto` `randomBytes` in production). */
  readonly randomBytes: (n: number) => Uint8Array;
  /** Shows the access link to the operator (stdout in production). Never routed through `log`. */
  readonly announce: (accessUrl: string) => void;
  readonly log: (entry: LogEntry) => void;
};

/** A request as the handler sees it; `startServer` builds it from `node:http`. */
export type WebRequest = {
  readonly method: string;
  /** Path and query as sent, e.g. "/scenarios/scn-0011223344556677". */
  readonly target: string;
  /** Header names in lower case. */
  readonly headers: Readonly<Record<string, string | undefined>>;
  /** Raw body, cut off after MAX_BODY_BYTES + 1 bytes; empty for every method but POST. */
  readonly body: Uint8Array;
};

export type WebResponse = {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
};

/** The request handler with its in-memory sessions; one per process. */
export type PlannerWeb = {
  /** Makes the first pending access token and announces its link. Call once, before serving. */
  start(): void;
  /** Answers one request. Never rejects: an unexpected exception becomes a 500 response. */
  handle(request: WebRequest): Promise<WebResponse>;
};

export type ServerStartError = { readonly kind: "listen-failed"; readonly code: string };

export type BaselineIssue = { readonly path: string; readonly message: string };
