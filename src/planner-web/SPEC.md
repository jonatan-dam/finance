# Planner web: specification

Status: Local server approved at the T007 spec gate (PR #31); T026 amendment (credit limit, other
secured debt, check reason, to match `src/planner/SPEC.md`): approved at the T026 spec gate and merged
(PR #65). T029 amendment (names and labels are trimmed, then counted in the planner's unit): approved
at the T029 spec gate and merged (PR #77). T031 amendment (startup left to a follow-up task,
`referrer-policy`, repairs when the baseline or a change is broken, form fields, and the details the
implementation needs; W25–W32, X19–X30): merged (PR #82). T032 amendment (startup, the two commands, the
access link's destination; W1, W33–W45, Y1–Y10): draft, awaiting spec gate. Not yet implemented.

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

A small local page for the planner (ADR 0007, ADR 0010). The user of the app lists scenarios, builds
each one from changes, edits or unlocks suggested budget values and compares the scenario with the
baseline. The server renders plain HTML forms. The page runs no script. Every number comes from
`src/planner`, and the page does no money arithmetic of its own. It listens on loopback only.
It reads the baseline read-only and saves scenarios through `src/store`. It never writes to Actual
Budget or to real transactions. Results are estimates for planning, not financial advice.

## Public API (TypeScript signatures)

All exports go through `src/planner-web/index.ts`.

<a id="local-server"></a>

### Local server

```ts
import type { Money, MoneyParseError, MoneyResult, Rate, RateParseError } from "../core/index.js";
import type { InstanceConfig } from "../config/index.js";
import type { Plan, PlannerContext, PlannerOptions } from "../planner/index.js";

// ---- Ports (implemented by store, T015; tests use in-memory fakes) ----

/** A saved scenario: the planner's version-1 JSON document with its revision (1 on create, +1 per update). */
export type ScenarioRecord = { readonly id: string; readonly revision: number; readonly document: unknown };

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
  update(id: string, revision: number, document: unknown): Promise<MoneyResult<ScenarioRecord, RepositoryError>>;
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
  | "login" | "logout" | "style" | "list" | "create" | "show" | "rename" | "duplicate"
  | "delete-confirm" | "delete" | "change-form" | "change-add" | "change-delete" | "change-move" | "edits";

export type LogEvent =
  | "login" | "login-refused" | "logout" | "session-expired" | "host-refused" | "csrf-refused"
  | "baseline-error" | "storage-error" | "internal-error";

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
  /** Shows the access link to the operator (§ Startup, Access link). Never routed through `log`. */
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

// ---- Functions ----

/** Builds the handler. Pure apart from the injected dependencies. */
export function createPlannerWeb(deps: PlannerWebDeps): PlannerWeb;

/** Listens on 127.0.0.1 only, reads at most MAX_BODY_BYTES + 1 body bytes and passes each request to `web.handle`. */
export function startServer(
  web: PlannerWeb,
  settings: PlannerWebSettings,
): Promise<MoneyResult<{ readonly address: string; readonly port: number; close(): Promise<void> }, ServerStartError>>;

/** Validates a version-1 baseline document into a plan; reports every issue; messages never contain input values. */
export function parseBaseline(input: unknown): MoneyResult<Plan, readonly BaselineIssue[]>;

/** Display form of øre, e.g. "-12 600,00 kr" (U+00A0 spaces); string operations on `toDecimalString` only. */
export function formatMoney(m: Money): string;

/** Display form of a rate in percent, e.g. "5,25 %" (U+00A0 before %); from core's percent string (T013). */
export function formatPercent(r: Rate): string;

/** Reads a kroner amount typed in a form ("12 600,50", "12600.5"); normalises separators, then `parseMoney`. */
export function parseMoneyInput(s: string): MoneyResult<Money, MoneyParseError>;

/** Reads a percent typed in a form ("5,25"); normalises separators, then `parsePercent`. */
export function parsePercentInput(s: string): MoneyResult<Rate, RateParseError>;

/**
 * Maps the instance config to planner options, page settings and the baseline path reference.
 * Null when the config has no `planner_web` section (the page is not configured) or no `planner` section.
 */
export function settingsFromConfig(config: InstanceConfig): {
  readonly options: PlannerOptions;
  readonly settings: PlannerWebSettings;
  readonly baselinePathRef: string;
} | null;
```

<a id="startup"></a>

#### Startup (T032)

Two commands start the page [V: decision, owner chose the names]:

| Command | Runs | Purpose |
|---|---|---|
| `pnpm finance:web` | `node src/planner-web/main.ts` | The page with the instance config |
| `pnpm finance:demo` | `node src/planner-web/demo-main.ts` | The same page with synthetic data in a temporary directory |

Nothing here is exported from `index.ts`. `main.ts` and `demo-main.ts` are thin entry files: they
install the `.js` to `.ts` resolve hook (as `src/facts/due-main.ts` does), build the arguments below
from `process`, and set `process.exitCode`. The work is in `run.ts`, the composition root, and
`demo.ts`:

```ts
// run.ts

/** Everything the composition root takes from the process; injected so tests need no real one. */
export type RunIo = {
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of the repository's `data` directory; does not depend on the working directory. */
  readonly dataDir: string;
  /** Absolute path of the repository; a secrets directory inside it is refused. */
  readonly repoDir: string;
  /** Whether stdout is a terminal (`process.stdout.isTTY === true`). */
  readonly stdoutIsTerminal: boolean;
  /** Writes one line to stdout. Only access links go here. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: errors, warnings, the ready line and the request log. */
  readonly err: (line: string) => void;
  /** Resolves at the first stop signal. */
  readonly stopped: Promise<void>;
  readonly now: () => number;
  readonly randomBytes: (n: number) => Uint8Array;
};

/** Starts the page and serves until `stopped`; resolves with the exit code. Never rejects. */
export function runPlannerWeb(io: RunIo): Promise<0 | 1>;

// demo.ts

/**
 * What the demo takes from the process. It has no `env`: the demo never sees the instance's paths. The
 * synthetic example files are read from `repoDir`.
 */
export type DemoIo = Omit<RunIo, "env" | "stdoutIsTerminal"> & {
  /** Absolute path in which the demo makes its own temporary directory (`os.tmpdir()`). */
  readonly tempRoot: string;
};

/** Runs the page with synthetic data in a new temporary directory, which it then deletes. */
export function runDemo(io: DemoIo): Promise<0 | 1>;
```

**Steps** of `runPlannerWeb`, in order. The first step that fails writes its messages to stderr, and the
result is 1. A failing step reports every problem it finds, and later steps do not run:

1. **Config**: `configPathFromEnv`, then `loadConfig`. Issues are written with `formatConfigIssues`.
2. **Page settings**: `settingsFromConfig`. Null gives `planner_web is not configured`.
3. **Link destination**: the terminal if `stdoutIsTerminal`, else the file
   `planner_web.access_link_file`. With neither, the message is `stdout is not a terminal and
   planner_web.access_link_file is not set`.
4. **Secrets**: `openSecrets` with `env` and `repoDir`, then `path` of `store.path_ref`, `key` of `store.key_ref` with
   `STORE_KEY_BYTES`, and `path` of `planner_web.baseline_path_ref`. All three are tried, and each
   error is written with `formatSecretError`.
5. **Facts**: `loadData(dataDir)`. Issues are written with `formatFactsIssues`.
6. **Withholding rules** (below): gives warnings only and never stops the start.
7. **Store**: `openStore` with the constants below. An error gives `store: <kind>`. The key array is
   overwritten with zeros as soon as `openStore` has settled, whatever the result.
8. **Page**: `createBaselineSource`, `createPlannerWeb` and `start()`. The link that `start()` announces
   is held back.
9. **Server**: `startServer`. An error gives `cannot listen on the configured port (<code>)`.
10. **Link**: the link held back is delivered. If that fails, the message is `access link file:
    <kind>`, and the server is closed. The line `Planner page is ready` then goes to stderr.

A baseline file that is missing or invalid does not stop the start: the page shows the error
(§ Pages, Baseline errors). If a step after 7 fails, the store is closed before the result is returned.

**Withholding rules** (step 6), for the year `tax.income_year`:
- Without `store.tables_dir` there are no tables, and no warning is given.
- With it, a `PinnedTablesSource` is built from the facts `tax.text_tables.<year>.*`. The URL is the
  fact's text before the first white space. The two sizes are decimal digits. If one of the six facts
  is missing, unknown or not of that form, the reason is `no-pinned-values`. Then
  `loadWithholdingTables` and `parseWithholdingTables` run; on an error, the reason is its `kind`. In
  each of these cases there are no tables, and the warning is `warning: withholding tables not loaded
  (<reason>)`. The app never downloads the tables here.
- `withholdingRules(data, year, tables)` runs with the tables or null. Without tables, net and
  percentage-card incomes still work, and the page shows `no-tables` for an income with a table card.
  If it gives an error, `withholdingRules` is null in the planner's context, the warning is `warning:
  withholding rules not available (<kind>)`, and the planner reports `no-withholding-rules` for each
  gross income.

**Access link**: every link that `announce` gets goes to the one destination from step 3.
- Terminal: the link alone on one line of stdout. `planner_web.access_link_file` is then not used.
- File: store's `createAccessLinkFile` (`src/store/SPEC.md` § Access link file). Nothing goes to stdout.
- The first link is delivered only once the server listens. A second start on a port in use therefore
  shows no link, and does not replace the link of the process that is running.
- If a later link (after a login) cannot be written, the warning is `warning: access link file:
  <kind>`. The server goes on, and existing sessions still work; a new login needs a restart.

**Log**: each `LogEntry` is one line of JSON on stderr with exactly the keys `method`, `route`,
`status` and `event`, in that order.

**Stop**: at the first stop signal the server is closed (with its open connections), then the link file
is removed, then the store is closed, and the result is 0. A signal during the start takes effect once
the start is complete. If the link file cannot be removed, the warning is `warning: access link file:
<kind>`, and the result is still 0. `main.ts` and `demo-main.ts` treat `SIGINT`, `SIGTERM` and `SIGHUP`
as stop signals. They remove their handlers at the first one, so a second signal ends the process at once.

**Messages**: every error and warning is one line that starts with `finance: `; issues that span
several lines give one such line each. No message contains a value from the config, a secret, a link, a
baseline or a scenario, or a library message or stack. The only paths shown are the config file's own
path and those of the repository's data files. An unexpected exception gives `unexpected error` with no
detail, everything opened so far is closed, and the result is 1.

**Demo** (`runDemo`), in this order:
1. Makes a new directory with `mkdtemp` in `tempRoot`, with the prefix `finance-demo-`. All files below go
   there, with mode `0o600`, and directories have mode `0o700`.
2. Writes the config: `config/example.json` without `store.tables_dir`. Writes the baseline: a copy of
   `fixtures/planner-web/baseline-example.json`. Writes a secrets directory with the three secrets that
   step 4 needs: the store path and the baseline path (both inside the directory) and a new random key.
   If either source file does not carry `"_synthetic": true`, the demo stops with the result 1.
3. Writes `Demo with synthetic data` to stderr and calls `runPlannerWeb` with an `env` that holds only the
   two variables, and with `stdoutIsTerminal` true. The link always goes to stdout, since it gives
   access to synthetic data only.
4. Deletes the directory it made, whatever the result, and returns the result of `runPlannerWeb`. A
   process that is killed leaves the directory behind.

The demo uses port 8790 from the example config. It and `pnpm finance:web` cannot run on the same port
at the same time. `demo.ts` is the one file in this module that writes to disk itself, and only inside
the directory it made.

#### Used from other modules

All of these are merged [V: the modules' `index.ts`], apart from those marked T032:

- **`src/store`** (T015): `openStore` gives the `ScenarioRepository` (encrypted at rest) and
  `createBaselineSource` the `BaselineSource`. Only `run.ts` imports store. The port types are
  structural, declared with the same shape in both modules. `createAccessLinkFile` is new in T032.
- **`src/secret-refs`** (T032, new): `openSecrets` and `formatSecretError`. Only `run.ts` imports it.
- **`src/facts`** and **`src/tax`**: `loadData`, `allFacts`, `formatFactsIssues`, `parseWithholdingTables`
  and `withholdingRules`. Only `run.ts` imports them.
- **`src/core`**: `rateToPercentString` (T013), the canonical percent string for `formatPercent`.
- **`src/config`** (T014): the `planner` and `planner_web` sections.
- **`src/planner`** (T026, T029): `parseScenario`, `serialiseScenario`, `applyChanges`,
  `evaluateScenario` and their types.

#### Constants

These are protocol limits, not financial values, so they are named constants in
`src/planner-web/limits.ts` [U: decision].

| Name | Value | Meaning |
|---|---|---|
| `BIND_ADDRESS` | `"127.0.0.1"` | The only address listened on |
| `MAX_BODY_BYTES` | 65 536 | Largest accepted request body |
| `TOKEN_BYTES` | 32 | Random bytes in an access token, a session id and a CSRF token (43 base64url characters) |
| `REQUEST_TIMEOUT_MS` | 10 000 | `node:http` `requestTimeout` and `headersTimeout` |
| `COOKIE_NAME` | `"planner_session"` | Session cookie |
| `SCENARIO_ID_ATTEMPTS` | 3 | New ids tried when `create` says `already-exists` |
| `STORE_KEY_BYTES` | 32 | Length of the store's data key (T032) |
| `STORE_BUSY_TIMEOUT_MS` | 1 000 | `openStore` `busyTimeoutMs` (T032) |
| `MAX_SCENARIO_BYTES` | 262 144 | `openStore` `maxScenarioBytes` (T032) |
| `MAX_BASELINE_BYTES` | 1 048 576 | `createBaselineSource` `maxBytes` (T032) |

#### Request pipeline

Every request passes these checks in order. The first one that fails gives the response, and the
later checks do not run:

1. **Host**. The `host` header, lower-cased, must equal `127.0.0.1:<port>`, `localhost:<port>` or an
   entry of `allowedHosts`. Otherwise the response is **421**, the event is `host-refused` and no cookie
   is set. A missing header is refused too.
2. **Route**. A path that is not in the route table gives **404**. A known path with another method
   gives **405** with an `Allow` header that lists the path's methods (`GET`, `POST` or `GET, POST`).
   Paths are compared exactly as sent: no percent-decoding and no trailing slash. A target that does
   not start with `/` gives 404. The query string matters only for `login` and `change-form`.
3. **Session**. Every route except `login` and `style` needs a valid session. Otherwise the
   response is **401**: a page that says to open the access link printed on the server console, and
   shows no planner data.
4. **Body** (POST only). If the `content-type` is not `application/x-www-form-urlencoded` (a
   `charset` parameter is allowed), the response is **415**. A body over `MAX_BODY_BYTES` gives
   **413**.
5. **CSRF** (POST only). The form field `csrf` must equal the session's CSRF token, compared in
   constant time. If an `origin` header is present, it must be `http://` or `https://` followed by an
   accepted Host value (`null` is refused). If a `sec-fetch-site` header is present, it must be
   `same-origin` or `none`. Any failure gives **403** with the event `csrf-refused`.
6. **Handler**. The route's own work runs.

When a form field or query parameter is sent more than once, the first value counts. A missing field
counts as empty. Fields the route does not know are ignored.

`startServer` makes no response of its own, so the order and the headers also hold on the socket:

- It stops reading a body after `MAX_BODY_BYTES + 1` bytes and passes on what it has read. The
  handler answers (413, or the status of an earlier check), and the connection is then closed.
- A request without a `host` header, or with an `expect` header, reaches the handler too. `node:http`
  would otherwise answer 400 or 417 itself, without the security headers [L]. A request with more than
  one `host` header is passed on as one without, so it gets 421.
- Anything that never becomes a request (a malformed request line or header, headers over Node's size
  limit, a request over `REQUEST_TIMEOUT_MS`) closes the socket with no response and no log entry.
- `close()` stops listening, closes every open connection and then resolves.

Whatever the status, every response carries these headers:

| Header | Value |
|---|---|
| `content-security-policy` | `default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'` |
| `x-content-type-options` | `nosniff` |
| `referrer-policy` | `same-origin` |
| `cache-control` | `no-store` |
| `x-frame-options` | `DENY` |
| `cross-origin-opener-policy` | `same-origin` |
| `cross-origin-resource-policy` | `same-origin` |

It also sets `content-type` (`text/html; charset=utf-8`, or `text/css; charset=utf-8` for `style`).
No `server` or `x-powered-by` header is ever sent. A 303 response has an empty body.

`referrer-policy` was `no-referrer` until T031. With that value a browser sends `origin: null` on a
form post [L], which the CSRF check refuses, so no form would work. `same-origin` still sends no
referrer to any other origin [V: decision, T031].

#### Access token and sessions

- There is at most one **pending access token**. `start()` makes it from `TOKEN_BYTES` random bytes,
  base64url-encoded, and calls `announce("http://127.0.0.1:<port>/login?token=<token>")`.
- `GET /login?token=<t>` with the pending token, compared in constant time, consumes the token. It
  creates a session with a new session id and a new CSRF token, each made from `TOKEN_BYTES` random
  bytes. It then makes and announces a new pending token, so the next device or the next expired
  session can log in. The response is **303** to `/` with
  `Set-Cookie: planner_session=<id>; HttpOnly; SameSite=Strict; Path=/`, plus `; Secure` exactly when
  `cookieSecure`. There is no `Max-Age` or `Expires`. The event is `login`. If the request carries the
  cookie of a live session, that session ends. Other sessions go on, so several devices can be
  logged in at once.
- A wrong, already used or missing token gives **401** with the event `login-refused`. No cookie is
  set and no new token is made.
- Sessions live in memory only and end when the process stops. A request whose session was last seen
  more than `sessionIdleMinutes × 60 000` ms before `now()` ends that session and gets **401**, with
  the event `session-expired`. A request at exactly the limit still passes. Every request that passes
  the session check updates the last-seen time. A 401 for a missing or unknown session cookie has
  event null.
- `POST /logout` ends the session and gives **303** to `/`, with
  `Set-Cookie: planner_session=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/`.

#### Routes

`<id>` is a scenario id (`scn-` plus 16 lower-case hex digits) and `<n>` a 0-based change index in
decimal without leading zeros. Any other shape is **404**. Every POST form carries `csrf`. Each write
to an existing scenario also carries `revision`, the revision the page was rendered from; `create` and
`duplicate` do not.

| Route | Method and path | Fields | Effect | Success |
|---|---|---|---|---|
| login | GET `/login?token=` | | See above | 303 `/` |
| logout | POST `/logout` | | Ends the session | 303 `/` |
| style | GET `/style.css` | | The one stylesheet, a string constant in the module | 200 |
| list | GET `/` | | Baseline status, scenario list (name, links), create form | 200 |
| create | POST `/scenarios` | `name` | `create` with a new id, no changes and empty edits | 303 `/scenarios/<id>` |
| show | GET `/scenarios/<id>` | | Compare page | 200 |
| rename | POST `/scenarios/<id>/rename` | `name`, `revision` | `update` with the new name | 303 `/scenarios/<id>` |
| duplicate | POST `/scenarios/<id>/duplicate` | `name` | `create` with a new id and the same changes and edits | 303 `/scenarios/<new id>` |
| delete-confirm | GET `/scenarios/<id>/delete` | | Confirmation form | 200 |
| delete | POST `/scenarios/<id>/delete` | `revision` | `remove` | 303 `/` |
| change-form | GET `/scenarios/<id>/changes/new?kind=<kind>` | | Form for one change kind | 200 |
| change-add | POST `/scenarios/<id>/changes` | `kind`, the kind's fields, `revision` | Appends the change | 303 `/scenarios/<id>` |
| change-delete | POST `/scenarios/<id>/changes/<n>/delete` | `revision` | Removes change `n` | 303 `/scenarios/<id>` |
| change-move | POST `/scenarios/<id>/changes/<n>/move` | `direction` (`up` or `down`), `revision` | Swaps change `n` with its neighbour | 303 `/scenarios/<id>` |
| edits | POST `/scenarios/<id>/edits` | `savings`, `category.<category id>`, `revision` | Replaces the edits | 303 `/scenarios/<id>` |

Handler rules:

- **New scenario ids** are `scn-` plus the hex of `randomBytes(8)`. If `create` says `already-exists`,
  a new id is drawn, up to `SCENARIO_ID_ATTEMPTS` tries in all. After that the response is **500** with
  the event `internal-error`.
- **Names and labels**: the handler trims the ends of a posted `name` (create, rename, duplicate) and of
  a posted `label` (change forms) with `String.prototype.trim`, and passes the trimmed text on. The
  planner's label rule then applies: 1 to 100 UTF-16 code units (`src/planner/SPEC.md` § Rules, plan
  validation rule 1). Text of only spaces is therefore refused as empty. The planner itself does not
  trim, so labels in the baseline document count as given.
- **Writes**: the handler builds the new `Scenario` and checks
  `parseScenario(serialiseScenario(s))`. Any issue gives **422**, and nothing is written. Otherwise it
  calls the repository. A `revision-conflict` gives **409**: a page saying the scenario changed
  elsewhere, with a link to reload it. A `not-found` gives **404**. A `storage` error gives **500**
  with the event `storage-error`. A `revision` that is missing or not an integer ≥ 1 gives **422**.
- **Order of checks on an existing scenario**: `get` (404 if not found), the shape of `revision`
  (422), the posted against the stored revision (409), a readable document (422), the baseline and
  current changes where the route needs them (422), the fields (422), then the repository call, which
  can still answer 409 or 404. `duplicate` skips the two revision checks. `delete` runs only `get`, the
  two revision checks and the repository call.
- **Unreadable scenarios**: a stored document is unreadable when `parseScenario` rejects it or its id
  differs from the record's id. Its show and change-form pages answer 200 with "Unreadable scenario"
  and a delete link. Its confirmation page and the delete itself work. Every other write gives 422.
- **Repairs** [V: decision, T031]: `create`, `rename`, `duplicate`, `delete`, `change-delete` and
  `change-move` do not need the baseline (only a page shown for a refused write may read it), so they
  work while the baseline is missing or broken and while the planner rejects the current changes.
  `edits` needs a baseline that `parseBaseline` accepts. `change-form` and `change-add` need that and
  an `applyChanges` of the current changes that succeeds. When that fails, `change-form` answers 200 with the error and no change form, and
  `change-add` and `edits` answer 422 with the error and write nothing.
- **Change forms** offer only targets that exist in the plan after the scenario's current changes
  (debts, incomes, fixed costs and borrowers, in plan order). A posted target that is not there
  gives **422**. An unknown `kind` gives **404** on the form and **422** on the post.
- **Change fields**: see the table below. Money is in kroner (`parseMoneyInput`) and rates are in
  percent (`parsePercentInput`); neither may be negative. `term_months` is one or more decimal digits
  after trimming, with a value from 1 up to the largest safe integer. `amortisation` is `annuity` or
  `serial`, `card_method` `table` or `percent`. `property_value` may be empty, which means null.
  `other_secured_debt` may be empty, which means 0. Every other field is required. `table_number` is
  trimmed and must not be empty; whether the table exists is left to the planner. Only the field of
  the chosen `card_method` is read. For `set-borrower`, `target` is an existing borrower id or `new`.
  `new` always means a new borrower, also if the baseline has a borrower with that id.
- **Ids for added items** are `new-loan-<k>`, `new-income-<k>`, `new-cost-<k>` and `new-borrower-<k>`.
  `k` is the smallest integer ≥ 1 for which the id is used neither in that collection of the baseline
  nor by any change of the scenario.
- **Move**: `up` on change 0, `down` on the last change, another `direction`, or an index out of range
  gives **422**. Deleting a change with an index out of range gives 422 too.
- **Edits**: only the fields for savings and the baseline's categories are read (no change adds or
  removes a category). An empty field means not edited (unlocked); a value locks it. Edits for
  categories no longer in the plan are dropped on this write. The saved `edits` object has `savings`
  and `categories` only when something in them is locked, so with nothing locked it is `{}`.
- **Form errors** (422) render the same form again with the typed text (escaped) and one message per
  bad field, naming the field and the rule, never the value. Nothing is written. `create` renders the
  list page, `change-add` the change form, `delete` its confirmation page, and the other writes the
  compare page. A `change-add` that fails for another reason than its fields (an unknown `kind`, the
  baseline, the current changes) renders the compare page.
- **Evaluation errors** are not write errors. A saved scenario that the planner rejects, for example
  after a change is deleted or the baseline file changes, is shown with the planner error in place of
  the results.
- **Amounts too large**: the planner throws `RangeError` when a result leaves the safe range
  (`src/planner/SPEC.md` § Rules). The handler catches a `RangeError` from `applyChanges` and
  `evaluateScenario` only, and treats it as a planner error with the text "Amounts are too large to
  calculate". The compare page then still offers the buttons that delete the change.
- **GET requests never call `create`, `update` or `remove`.**

Fields of the change forms, by kind:

| `kind` | Fields |
|---|---|
| `add-loan` | `label`, `principal`, `rate`, `amortisation`, `term_months`, `fee`, `property_value`, `other_secured_debt` |
| `set-rate` | `target` (debt), `rate` |
| `remove-debt` | `target` (debt) |
| `add-income` | `label`, `gross_monthly`, `card_method`, `table_number`, `card_percent` (0 to 100) |
| `remove-income` | `target` (income) |
| `add-fixed-cost` | `label`, `monthly` |
| `set-fixed-cost` | `target` (fixed cost), `monthly` |
| `remove-fixed-cost` | `target` (fixed cost) |
| `set-borrower` | `target` (borrower or `new`), `gross_yearly`, `other_debt` |
| `remove-borrower` | `target` (borrower) |

#### Pages

- Every page is a complete `<!doctype html>` document with `<html lang="en">`, one stylesheet link
  `/style.css`, and a logout form when the request passed the session check. The text is English.
  Tag and attribute names are lower case and attribute values stand in double quotes.
- No page contains a `script` or `style` element, a `style` attribute, an `on…` event attribute, or
  a URL with a scheme or a leading `//`. Every `href`, `src` and `action` is a path that starts with a
  single `/`.
- Every piece of text from the baseline, the scenarios or form input is HTML-escaped (`&`, `<`, `>`,
  `"`, `'`) in text and attribute values.
- The **list** page shows the baseline status: "Baseline loaded", or the baseline error below. It
  lists every scenario by name, sorted by name and then id (compared by UTF-16 code units), and shows
  the create form. An unreadable scenario is listed after the others, sorted by id, as "Unreadable
  scenario" with its id and a delete link.
- The **compare** (show) page:
  - Shows the disclaimer "Estimates for planning, not financial advice." near the top.
  - Has three columns, baseline, scenario and difference, for every money value of `Evaluation` and
    `Difference`. Each value sits in an element with `data-value="<side>.<path>"`, where `<side>` is
    `baseline`, `scenario` or `difference`. `<path>` uses the planner's field names, with list items
    by id, for example `scenario.budget.categories.cat-food.amount`,
    `baseline.debts.debt-001.monthlyCost`, `difference.debtCostsTotal` and
    `difference.categories.cat-food.amount`. The `limit` and `actual` of a lending check are under
    `<side>.lending.<rule>`, followed by `.<subject>` when the subject is not null, for example
    `scenario.lending.stress-test.actual` and `scenario.lending.loan-to-value.new-loan-1.limit`. The
    element's text is exactly `formatMoney(value)`, or `-` for a null value. Where a side has no such
    value (an item that exists on one side only, or a field `Difference` does not have), the cell is
    empty and has no `data-value`.
  - Marks an edited budget line with the text "edited" next to the amount. The amount's `data-value`
    element also has `data-edited="true"`; no other element has that attribute.
  - Shows each lending check with its rule, subject, status (`pass`, `fail`, `unknown`,
    `not-applicable`), `reason` when it is not null (`unknown-fact` or `other-debt`), `limit` and
    `actual` (as `formatMoney`, or `-` when null), and its sources as `<ref> [<label>]`.
  - Shows the interest deduction as `data-value="interestDeduction.yearly"`, or, without that element,
    the text "unknown", with its sources.
  - Lists the changes in order with a short description, using `formatMoney` and `formatPercent` and
    escaped labels, plus delete, up and down buttons. Up is left out for the first change and down
    for the last.
  - Has links to the change form of each of the 10 kinds, the edits form (pre-filled with the
    current edits, with each category's amount in the scenario and its past average shown), and rename,
    duplicate and delete. An amount is pre-filled as `formatMoney` without the trailing U+00A0 `kr`.
  - With a baseline error, shows the changes and the forms that still work (§ Routes, Repairs), but no
    change-form links and no edits form. With a planner error, the edits form is shown without
    amounts and past averages, and the change-form links are left out when `applyChanges` fails.
- **Baseline errors**: `missing` shows "Baseline file not found", `unreadable` shows "Baseline file
  could not be read", and `invalid-json` shows "Baseline file is not valid JSON". `parseBaseline`
  issues are listed as `<path>: <message>`. The list page still works. The show page returns 200 with
  the error and no results. Every request that reads the baseline and gets such an error logs the
  event `baseline-error`, the list page included. The server keeps running.
- **Planner errors** are shown as their kind plus the ids, paths, rules or indexes they carry, a nested
  withholding or loan error included. Their event is null.

#### Logging

Each call of `handle` gives exactly one `log` call with `LogEntry`. A request refused before the
route check (421) or with an unknown path (404) has route `unmatched`; a 405 has the first route of that
path in the table above. A `GET` or `POST` method is logged as is;
any other method is logged as `OTHER`. `route` is the matched route name or `unmatched`. Unexpected
exceptions are caught and give **500** with a generic page and the event `internal-error`. The
exception's message and stack are not logged. The access link goes only to `announce`.

#### Baseline document (JSON, version 1)

This is a plain JSON file that the user of the app maintains. It sits in the instance's private data
directory, outside this repository, and is found through `planner_web.baseline_path_ref`. The app
reads it fresh for each list or show page and never writes it. The example below shows the format;
the test fixture for baseline B is a separate document. The conventions are the same as the
planner's scenario document: snake_case keys, integer øre in fields ending `_ore`, rates as decimal
strings in percent (`parsePercent`), and unknown keys rejected at every level. An optional top-level
`"_synthetic": true` is allowed (`false` is rejected).

```json
{
  "_synthetic": true,
  "version": 1,
  "incomes": [
    { "id": "inc-001", "label": "salary", "net_monthly_ore": 4000000 },
    { "id": "inc-002", "label": "side job", "gross_monthly_ore": 500000,
      "card": { "method": "percent", "percent": "30" } }
  ],
  "debts": [
    { "id": "debt-001", "label": "loan", "balance_ore": 12000000, "rate": "0", "amortisation": "serial",
      "term": { "kind": "months", "months": 120 }, "fee_per_payment_ore": 0 },
    { "id": "debt-002", "label": "other loan", "balance_ore": 3000000, "rate": "0", "amortisation": "annuity",
      "term": { "kind": "payment", "payment_ore": 100000 }, "fee_per_payment_ore": 0 },
    { "id": "debt-003", "label": "credit line", "balance_ore": 0, "rate": "0", "amortisation": "serial",
      "term": { "kind": "months", "months": 100 }, "fee_per_payment_ore": 0, "credit_limit_ore": 3000000 }
  ],
  "fixed_costs": [
    { "id": "fc-housing", "label": "housing", "monthly_ore": 1000000 },
    { "id": "fc-insurance", "label": "insurance", "monthly_ore": 200000 }
  ],
  "categories": [
    { "id": "cat-food", "label": "food", "past_monthly_ore": [600000, 600000, 600000, 600000] }
  ],
  "borrowers": [
    { "id": "b1", "gross_yearly_ore": 60000000, "other_debt_ore": 0 }
  ]
}
```

- An income has `net_monthly_ore`, or `gross_monthly_ore` together with `card`, but never both (path
  `incomes[i]`, rule `net-or-gross`). `card` has the planner scenario document's shape.
- `term` is `{ "kind": "months", "months": <int ≥ 1> }` or
  `{ "kind": "payment", "payment_ore": <øre> }`. `amortisation` is `annuity` or `serial`.
- `credit_limit_ore` is optional on a debt, and only for credit lines; absent means `creditLimit` null.
  A null value is rejected.
- All five lists are required and may be empty. Every baseline debt has `propertyValue` null and
  `otherSecuredDebt` 0; the document has no key for either.
- Ids, labels and amounts follow the planner's plan rules. The rules that need more than one field
  (duplicate ids, same history length, a payment term only for annuity, a credit limit only with a
  months term) are left to the planner,
  which reports them as `invalid-plan` or `duplicate-id` on the show page.
- `parseBaseline` reports every issue, each with a path (e.g. `debts[1].term.months`) and a message
  that names the rule and never contains a value from the input. In a path, a key that does not match
  `^[A-Za-z0-9_.-]{1,64}$` is written as `<unprintable key>`, as the planner does.

#### Display formatting and form input

- `formatMoney(m)`: start from `toDecimalString(m)`. Split off the sign and the two decimals, group
  the integer digits in threes from the right with U+00A0, replace `.` with `,` and append
  U+00A0 `kr`. Negative values start with `-` (U+002D). This is string work only.
- `formatPercent(r)`: start from core's `rateToPercentString(r)` (T013). Group nothing, replace `.` with `,`
  and append U+00A0 `%`.
- `parseMoneyInput(s)` and `parsePercentInput(s)`: trim the ends, remove every U+0020, U+00A0 and
  U+202F, replace each `,` with `.`, then call `parseMoney` or `parsePercent` and return its result
  unchanged.

## Acceptance criteria

### Local server (T007)

Exports and boundaries
- [ ] W1 (amended by T032) `src/planner-web/index.ts` exports exactly the names in § Local server, so
      nothing from § Startup. The boundary test sees imports only from the index files of `core`,
      `config` and `planner`, plus `node:http` and `node:crypto`, with these exceptions: `run.ts` may
      also import the index files of `facts`, `tax`, `store` and `secret-refs`; `demo.ts` may also
      import `node:fs` and `node:path`; `main.ts` and `demo-main.ts` may also import `node:module`,
      `node:url`, `node:path` and `node:os`. No other file imports `run.ts`, `demo.ts` or an entry
      file. Test files may import what they need. `node:http` appears only in `server.ts`. From `core`
      only types, `ore`, `ZERO`, `isNegative`, `parseMoney`, `toDecimalString`, `parsePercent`,
      `rateSign` and `rateToPercentString` are imported, so there is no money arithmetic. No
      `node:net`, `node:https` or `node:child_process`, no global `fetch`, no `Math.random`, and no
      rate, limit or tax literal.

Network and headers
- [ ] W2 `startServer` with port 0 reports address `127.0.0.1` and serves a request sent there. A body
      over `MAX_BODY_BYTES` sent to the running server gets 413.
- [ ] W3 Host check: no header, another host, an allowed host on the wrong port and a name that
      resolves to loopback but is not listed each give 421 with no `set-cookie` and no planner data.
      The two loopback defaults and every configured host pass, in any letter case.
- [ ] W4 Every response, including 3xx, 4xx and 5xx, carries exactly the header values in the
      security table and never a `server` or `x-powered-by` header.

Access and sessions
- [ ] W5 `start()` calls `announce` once with `http://127.0.0.1:<port>/login?token=` and 43 base64url
      characters. The token never appears in a log entry or a page.
- [ ] W6 Login with the pending token gives 303 to `/` and a cookie with exactly the stated
      attributes (`Secure` exactly when `cookieSecure`), and announces a new, different token. Using the
      same token again, a wrong token, or no token gives 401 with no cookie and no new announcement.
- [ ] W7 Every route except `login` and `style` without a valid session gives 401 with no planner
      data. A request exactly `sessionIdleMinutes` after the last one passes, and 1 ms later gives 401;
      the session is then gone. `POST /logout` ends the session and clears the cookie.

Requests and CSRF
- [ ] W8 Each POST route without `csrf`, with a wrong `csrf`, with an `origin` that is not accepted or is
      `null`, or with `sec-fetch-site` `cross-site` or `same-site` gives 403. The repository spy then
      records no write.
- [ ] W9 A POST with another content type gives 415, a body of `MAX_BODY_BYTES + 1` gives 413, an
      unknown path gives 404, and a known path with the wrong method gives 405 with `Allow`. A request
      that fails several checks gets the status of the earliest check in the pipeline order.
- [ ] W10 No GET request calls `create`, `update` or `remove` (repository spy over every GET route).

Scenario operations
- [ ] W11 Create, rename, duplicate, delete (after its confirmation page), add a change of each of the
      10 kinds, delete a change, and move a change up and down each make the stated repository call
      with the stated document and answer 303 to the stated path. Added items get ids by the
      `new-<kind>-<k>` rule.
- [ ] W12 A write with a stale `revision` gives 409 and writes nothing. A successful write leaves the
      stored revision one higher. A missing or non-integer `revision` gives 422.
- [ ] W13 A bad field (a name or label that is empty or too long after trimming, money or percent that
      the input parsers reject, a negative amount, `term_months` 0, an unknown target id, an unknown
      kind, a move past either end) gives 422. The form comes back with the typed text escaped and one message per bad field, and
      nothing is written. No message contains the typed value.
- [ ] W14 The edits form locks the filled fields and unlocks the empty ones. It reads only the
      current categories, and drops edits for categories no longer in the plan.
- [ ] W15 When `create` answers `already-exists`, a new id is drawn; after `SCENARIO_ID_ATTEMPTS`
      failures the response is 500. A `storage` error gives 500 with the event `storage-error`.

Pages
- [ ] W16 No response body of any route, error pages included, contains `<script`, `<style`, a
      `style=` attribute, an `on…=` attribute or a URL with a scheme or a leading `//`. Every `href`,
      `src` and `action` starts with a single `/`.
- [ ] W17 A baseline label, a scenario name and a typed field containing `<>&"'` each appear only as
      entities.
- [ ] W18 The compare page shows every money value of `ScenarioEvaluation` in its `data-value`
      element with the text `formatMoney(value)` (or `-` for null). It marks edited lines, shows every
      lending check's status, reason when not null, limit, actual and sources with labels, shows the
      deduction or "unknown" with sources, and shows the disclaimer.
- [ ] W19 With the baseline `missing`, `unreadable`, `invalid-json`, or failing `parseBaseline`, the
      list page answers 200 with the stated message. The show page answers 200 with the message and
      no `data-value` element, and logs `baseline-error`. A planner error is shown with its kind.
      A scenario that fails `parseScenario` is listed as "Unreadable scenario" and can be deleted.

Formatting and parsing
- [ ] W20 Every formatting and input example below passes. For every Money `m`,
      `parseMoneyInput(formatMoney(m)` with the trailing U+00A0 `kr` removed`)` returns `m`.
- [ ] W21 The baseline example parses with `ok: true` to the matching `Plan`. A missing required key,
      an unknown key at each level, a `version` other than 1, both or neither of net and gross, a bad
      `term`, a negative, fractional or unsafe `_ore` value, a bad id, an empty label, a bad rate
      string and `_synthetic: false` each give an issue at its path. A document with three problems
      gives three issues. No message contains a value injected into any field.

Logging and config
- [ ] W22 Each `handle` call gives exactly one log entry with the method, route name, status and the event
      stated for that case. Distinctive values injected into the path, query, headers, cookie, body,
      baseline and scenarios never appear in any entry. An exception in a handler gives 500 and the
      event `internal-error` with no message.
- [ ] W23 `settingsFromConfig` maps every row of § Config options, defaults included. It returns null
      for a config without `planner_web`.

General
- [ ] W24 Every synthetic example below passes as a test. Every fixture carries `"_synthetic": true`.

Added by T031
- [ ] W25 On the running server (raw sockets in tests): a request without `host`, one with two `host`
      headers and one with an `expect` header other than `100-continue` are answered by the handler,
      with every security header; the first two get 421. A body over the limit on an unknown path
      gets 404, not 413. A malformed request line closes the socket with no response and no log entry.
      After `close()` resolves, a new connection is refused and no connection is left open.
- [ ] W26 Every response has `referrer-policy: same-origin`. A POST with `origin`
      `http://127.0.0.1:<port>`, `sec-fetch-site: same-origin` and a valid `csrf` succeeds.
- [ ] W27 With the baseline `missing`, and also with a planner error in the current changes: create,
      rename, duplicate, delete, change-delete and change-move succeed, without a call to the baseline
      source. change-add gives 422 and writes nothing, and change-form gives 200 without a change form.
      edits gives 422 with the baseline missing, and succeeds with only the planner error.
- [ ] W28 Each change kind is posted with exactly the fields in the change-form table. A missing
      required field, a negative rate, `card_percent` above 100 and an empty `table_number` give 422 for
      that field. A bad value in the card field that `card_method` does not choose is ignored.
- [ ] W29 The checks on an existing scenario run in the stated order: an unknown id with a bad
      `revision` gives 404, and a stale `revision` with a bad field gives 409.
- [ ] W30 When the planner throws `RangeError`, show answers 200 with "Amounts are too large to
      calculate", no `data-value` element, event null and the button that deletes the change. Any
      other exception gives 500 with the event `internal-error`.
- [ ] W31 An unreadable scenario (a rejected document, or a document with another id) is listed and
      shown as stated and can be deleted. Every other write on it gives 422 and writes nothing.
- [ ] W32 Login with a live session's cookie ends that session. Two sessions made by two logins
      without a cookie both work, and logging out of one leaves the other valid.

### Startup (T032)

Tests call `runPlannerWeb` and `runDemo` with temporary directories, invented secrets, captured output
and a `stopped` promise that the test resolves. The "valid setup" is a synthetic config on a free port
without `store.tables_dir`, a secrets directory with the three secrets, and the example baseline.

Start and stop
- [ ] W33 With the valid setup and a terminal, stdout gets exactly one line, the access link, and stderr
      gets `Planner page is ready`. Opening the link gives 303 and a cookie, and `/` then gives 200 with
      "Baseline loaded". stdout then has a second link.
- [ ] W34 A scenario created in one run is listed in the next run with the same setup.
- [ ] W35 After `stopped` resolves, the result is 0, a new connection is refused, and the store file can
      be opened again. With `stopped` already resolved at the start, the result is 0 too.
- [ ] W36 The command itself, run as a child process with a valid setup and a link file, starts from
      another working directory, stops on `SIGTERM` and on `SIGINT` with exit code 0, and exits with
      code 1 when `FINANCE_CONFIG` is not set.

Errors
- [ ] W37 Each of these gives the result 1, the stated message, and nothing on stdout: no
      `FINANCE_CONFIG`; an invalid config (every issue is listed); no `planner_web`; no terminal and no
      `access_link_file`; no `FINANCE_SECRETS_DIR`; a secrets directory inside
      `repoDir`; a broken data directory; a wrong store key (`store:
      wrong-key`); a port in use (`EADDRINUSE`).
- [ ] W38 With all three secrets missing or bad, stderr has one line for each, with its name. No store
      file is created when any step before 7 fails.
- [ ] W39 Distinctive values put in the config, the secrets (as pasted values, paths and a bad key), the
      baseline and a scenario never appear on stderr, in any case of W37 and W38 and in a normal run.
      No access token appears there either. Every error and warning line starts with `finance: `.
- [ ] W40 An exception thrown by an injected function during the start gives `finance: unexpected error`
      with no other detail, and the result 1. The store is closed after it.

Access link
- [ ] W41 Without a terminal and with `access_link_file` set, stdout stays empty. The file holds the
      link with mode `0o600`, it holds the next link after a login, and it is gone after the stop.
- [ ] W42 A second run with the same link file while the first is running, on the same port, gives 1
      and leaves the first run's link in the file. A file with other content at the path gives 1 with
      `access link file: not-replaceable`, is unchanged, and the port is free again. If the file is
      replaced by other content during a run, the next login still gives 303, and stderr has the warning.

Withholding and log
- [ ] W43 Without `store.tables_dir` there is no warning, and the percentage-card income of the example
      baseline is calculated. With an empty tables directory the start succeeds with the warning
      `(missing)`, and an income with a table card gives the planner error with `no-tables` on the page.
      With an income year without pinned facts the warning names `no-pinned-values`. With an income year
      that has no tax file the rules are null, with the warning `(missing-year)`. With valid synthetic
      tables, an income with a table card is calculated.
- [ ] W44 Each request gives one stderr line that `JSON.parse` reads into exactly the four keys of
      `LogEntry`.

Demo
- [ ] W45 `runDemo` writes `Demo with synthetic data` to stderr and one link to stdout, and the link
      works. While it runs, `tempRoot` has one new directory, with the stated modes, and its config and
      baseline carry `"_synthetic": true`. After the stop the result is 0 and `tempRoot` is empty. With
      the port in use the result is 1, and `tempRoot` is empty too. Two runs use different keys. The
      demo reads neither `FINANCE_CONFIG` nor `FINANCE_SECRETS_DIR`. `package.json` has the two commands
      as stated, and no new dependency.

## Invariants

Property tests over generated synthetic requests, baselines, scenarios and clocks:

- No request without an accepted Host, a valid session and, for POST, a valid CSRF token and origin
  causes a repository write.
- No GET request causes a repository write. Nothing ever writes the baseline.
- Every response carries the security headers. No response body contains a script, an inline style,
  an event attribute or a URL to another origin.
- Text from the baseline, scenarios and requests appears in pages only escaped.
- No log entry contains any value from a request, the baseline or a scenario. The access token and
  session ids appear only in `announce` and in `set-cookie`.
- After a successful write the stored revision is exactly one higher. After a refused write, storage
  is unchanged.
- Every money value on the compare page equals `formatMoney` of the planner's value. The module never
  computes money itself.
- `formatMoney` round trip: removing the U+00A0 characters and the `kr` suffix and replacing `,` with
  `.` gives `toDecimalString(m)`.
- Session expiry is monotonic: once a session is refused as idle, it is never accepted again.
- No real data. Synthetic fixtures only, each with `"_synthetic": true`. Money is integer øre.
- Startup (T032): for any subset of the three secrets that is missing or malformed, the result is 1,
  stderr names exactly that subset, and neither output contains a secret's value.
- stdout only ever gets access links, and only when it is a terminal or the demo runs.

## Synthetic examples

Every example and fixture carries `"_synthetic": true`. The baseline is the planner's baseline B
(`src/planner/SPEC.md` § Synthetic examples), written as a baseline document. Settings: port 8790,
`allowedHosts` `["planner.example"]`, `sessionIdleMinutes` 30, `cookieSecure` false. The clock
starts at 0. `randomBytes` is a seeded test generator.

Formatting and input (amounts in øre):

| Input | Result |
|---|---|
| `formatMoney(ore(123456))` | `"1 234,56 kr"` (U+00A0 after `1` and before `kr`) |
| `formatMoney(ore(1260000))` | `"12 600,00 kr"` |
| `formatMoney(ore(-5))` | `"-0,05 kr"` |
| `formatMoney(ZERO)` | `"0,00 kr"` |
| `formatMoney(ore(100000000000))` | `"1 000 000 000,00 kr"` |
| `formatPercent(parsePercent("5.25"))` | `"5,25 %"` |
| `parseMoneyInput("12 600,50")` | ok, 1260050 |
| `parseMoneyInput(" 12600.5 ")` | ok, 1260050 |
| `parseMoneyInput("600 000")` (U+00A0) | ok, 60000000 |
| `parseMoneyInput("1.234,56")` | error `syntax` |
| `parseMoneyInput("12,345")` | error `too-many-decimals` |
| `parseMoneyInput("")` | error `empty` |
| `parsePercentInput("5,25")` | same Rate as `parsePercent("5.25")` |

Requests:

| # | Request | Expected |
|---|---|---|
| X1 | GET `/` with Host `attacker.example` | 421, event `host-refused`, no `set-cookie` |
| X2 | GET `/` with Host `PLANNER.EXAMPLE`, no cookie | 401, route `list` |
| X3 | GET `/login?token=<pending>` | 303 `/`, cookie set, `announce` called a second time with a new token |
| X4 | X3's URL again | 401, event `login-refused` |
| X5 | POST `/scenarios` with `name=Example` and no `csrf` | 403, event `csrf-refused`, no write |
| X6 | X5 with the session's `csrf` | 303 `/scenarios/scn-<16 hex>`; stored revision 1, no changes, empty edits |
| X7 | GET `/` at 30 min after the last request, then a second GET 30 min + 1 ms after that one | 200, then 401 with event `session-expired` |
| X8 | POST change-add `kind=add-loan`, `label=home`, `principal=600 000`, `rate=0`, `amortisation=serial`, `term_months=300`, `fee=0`, `property_value=750 000`, `other_secured_debt` empty | stored change equals the planner's change A with id `new-loan-1` |
| X9 | GET show after X8 | `scenario.budget.categories.cat-food.amount` is `12 600,00 kr`; `difference.debtCostsTotal` is `2 000,00 kr`; disclaimer present (planner E2) |
| X10 | POST edits `category.cat-food=10000`, others empty | food `10 000,00 kr` with `data-edited="true"`, transport `5 500,00 kr` (planner E3) |
| X11 | Two POST rename with `revision=2` | first 303, second 409; the name is from the first |
| X12 | POST rename with `name=<script>x</script>` | the list page shows `&lt;script&gt;x&lt;/script&gt;` |
| X13 | POST with 65 537 bytes of body | 413 |
| X14 | POST with a valid `csrf` and `origin: https://other.example` | 403 |
| X15 | POST change-move `n=0`, `direction=up` | 422, no write |
| X16 | Baseline source answers `missing`; GET `/` and GET show | 200 with "Baseline file not found"; show has no `data-value`, event `baseline-error` |
| X17 | Scenario with `set-rate debt-999` (stored) | show 200 with planner error `unknown-reference`, change 0 |
| X18 | DELETE `/` | 405 with `Allow: GET` |
| X19 | PUT `/scenarios/<id>/delete` | 405 with `Allow: GET, POST`, route `delete-confirm`, method `OTHER` |
| X20 | POST `/scenarios` with `name=Example`, a valid `csrf`, `origin: http://127.0.0.1:8790`, `sec-fetch-site: same-origin` | 303 |
| X21 | X20 with `origin: null` | 403, event `csrf-refused`, no write |
| X22 | X17's scenario: POST change-delete `n=0` | 303; the stored scenario has no changes and show has results |
| X23 | X17's scenario: POST change-add `kind=remove-debt`, `target=debt-001` | 422 with `unknown-reference`, no write |
| X24 | Baseline source answers `missing`: POST rename, then POST edits | 303, then 422 with "Baseline file not found", event `baseline-error` |
| X25 | POST change-add `kind=add-income`, `label=new job`, `gross_monthly=50 000`, `card_method=percent`, `card_percent=30`, `table_number` empty | stored change `add-income` with id `new-income-1`, gross 5000000 øre, percent card 30 |
| X26 | POST change-add `kind=set-borrower`, `target=new`, `gross_yearly=400 000`, `other_debt=0` | stored change `set-borrower` with id `new-borrower-1` |
| X27 | POST change-add `kind=set-rate`, `target=debt-001`, `rate=-1` | 422 for `rate`, no write; the typed text is back in the form |
| X28 | Two changes `add-fixed-cost`, each with `monthly_ore` 9007199254740991 (stored); GET show | 200 with "Amounts are too large to calculate", no `data-value` |
| X29 | GET show after X8 | `scenario.lending.loan-to-value.new-loan-1.actual` is `600 000,00 kr`; no element has `baseline.lending.loan-to-value.new-loan-1.actual` |
| X30 | POST edits with every field empty | stored `edits` is `{}` |

X29 needs `lending.loan_to_value.max_share` and the other loan-to-value facts to be known, so it uses
the planner's synthetic test facts.

Startup (T032). Each row changes the valid setup of § Acceptance criteria, Startup; the secrets are named
`store-path`, `store-key` and `planner-baseline-path`:

| # | Change | Result and stderr |
|---|---|---|
| Y1 | none, terminal; then stop | 0; `Planner page is ready`; one link on stdout |
| Y2 | `FINANCE_CONFIG` unset | 1; `finance: FINANCE_CONFIG is not set` |
| Y3 | config without `planner_web` | 1; `finance: planner_web is not configured` |
| Y4 | no terminal, no `access_link_file` | 1; `finance: stdout is not a terminal and planner_web.access_link_file is not set` |
| Y5 | `FINANCE_SECRETS_DIR` unset | 1; `finance: secrets directory: FINANCE_SECRETS_DIR is not set` |
| Y6 | no file `store-key`, and `store-path` with mode `0o644` | 1; two lines, one that starts with `finance: secret "store-path": ` and one with `finance: secret "store-key": ` |
| Y7 | a store made with another key | 1; `finance: store: wrong-key` |
| Y8 | the port in use | 1; `finance: cannot listen on the configured port (EADDRINUSE)`; no link |
| Y9 | `tables_dir` is an empty directory; then stop | 0; `finance: warning: withholding tables not loaded (missing)` |
| Y10 | no baseline file; then stop | 0; the list page says "Baseline file not found" |

## Config options

In the instance-config schema since T014, apart from `access_link_file` (T032). Real values live in the
private instance config. The values below are synthetic.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `planner_web` | object | optional | Absent means the page is not configured, and `pnpm finance:web` exits with an error | see below |
| `planner_web.port` | integer 1024–65535 | `8790` | Loopback port | `8790` |
| `planner_web.allowed_hosts` | list of lower-case `host` or `host:port` strings, no scheme or path | `[]` | Extra Host values, for access through a proxy set up outside the app | `["planner.example"]` |
| `planner_web.session_idle_minutes` | integer 1–1440 | `30` | Idle time before a session ends | `30` |
| `planner_web.cookie_secure` | boolean | `false` | Add `Secure` to the cookie (HTTPS through a proxy) | `false` |
| `planner_web.baseline_path_ref` | `secret:<name>` | required | Reference to the baseline file's path | `"secret:planner-baseline-path"` |
| `planner_web.access_link_file` (T032) | absolute path | absent | Private file for the access link; needed when stdout is not a terminal, for example under a service manager | `"/run/example-app/access-link"` |
| `store.path_ref`, `store.key_ref`, `store.tables_dir` (existing) | | | Store path, store key (64 hex digits) and tables directory, used at startup | see config SPEC |
| `FINANCE_CONFIG`, `FINANCE_SECRETS_DIR` (env) | path | required | The config file and the secrets directory | see config and secret-refs SPECs |
| `planner.*` (T006, T014) | | | Savings target and past months; mapped to `PlannerOptions` | see planner SPEC |
| `tax.income_year`, `tax.finnmark_zone` (existing) | | | Mapped to `PlannerOptions` | see config SPEC |

`hosting.access` stays `"vpn-only"`. The app never listens beyond loopback, and how the VPN reaches
the port is part of the private instance setup (ADR 0010).

## Out of scope

- Building the baseline from stored transactions, balances and loan entries (a later task, after the
  store schema).
- Comparing several scenarios with each other, charts, export and printing.
- Any script in the page and live recalculation while typing.
- TLS in the app, the VPN, and any proxy or port forward (private instance setup).
- More than one user, accounts or roles. Rate limiting (the token is 256 random bits and single-use).
- Listening on IPv6 loopback or any non-loopback address.
- A service file, running in the background, restarting, and reloading the config while running (T032).
- Creating the store key or any other secret, and a first-run assistant (T032).
- Downloading the withholding tables at startup or with a command (T032).
- Example scenarios in the demo; the list starts empty (T032).
- The store side of the ports (T015) and the config schema change (T014).
- Any write to Actual Budget or to real transactions. Any AI (ADR 0005). The optimiser (ADR 0007).
- Locale choice: the UI is English with Norwegian number formatting only.

## Open questions

- The baseline file is plain JSON like the instance config, while store data is encrypted at rest.
  Is that acceptable, or should the baseline also be encrypted (it then cannot be edited by hand)
  [U: decision, plain]?
- The access link's destination is settled in T032: a terminal, or else a private file. A terminal whose
  output is recorded still keeps the link until it is used [U].
- How `secret:<name>` references are resolved is settled in T032 (ADR 0012, `src/secret-refs`).
- Whether `pnpm` passes `SIGTERM` on to the command and waits for it [U]. A service manager can run
  `node src/planner-web/main.ts` directly instead. W36 tests the node command, so this does not block.
- How long reading and parsing the full tables file takes at startup [U]. It is done only when
  `store.tables_dir` is set.
- Whether `pnpm finance:web` should refuse a config marked `"_synthetic": true` [?]. Today it accepts it;
  the same question is open in the config SPEC.
- Whether browsers send `origin: null` on a form post from a `no-referrer` page [L]. The chosen
  `same-origin` policy works either way, so this does not block T031.
- Which requests `node:http` answers by itself (missing `host`, unknown `expect`) in the pinned Node
  version [L]. W25 tests the behaviour, so it does not block T031.
- Browsers do not separate cookies by port [L], so another server on the same host name receives the
  session cookie if the user visits it in the same browser. `HttpOnly`, the CSRF token and the idle
  limit reduce the risk but do not remove it.
- Scenario encryption: settled in store's Encryption section, approved and merged in T015 (PR #39).
- Whether the protocol limits (body size, timeouts) should become config options rather than
  constants [U: decision, constants].
- Whether a browser reaching the page through a proxy sends `origin` and `sec-fetch-site` as this
  spec expects [L]; the CSRF token is the main protection and does not depend on them.
