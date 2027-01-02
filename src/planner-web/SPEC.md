# Planner web: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

A small local page for the planner (ADR 0007, ADR 0010). The user of the app lists scenarios, builds
each one from changes, edits or unlocks suggested budget values and compares the scenario with the
baseline. The server renders plain HTML forms, and they work without scripts. Since T039 (ADR 0013),
the app's own scripts add a live preview and charts (§ Interactive pages). Every number comes from
`src/planner`, and the page does no money arithmetic of its own. It listens on loopback only. Amended by T132: the
amounts that say where a baseline from stored data comes from are given by `src/planner-baseline`.
It reads the baseline read-only and saves scenarios through `src/store`. It never writes to Actual
Budget or to real transactions. Results are estimates for planning, not financial advice.

Two more pages show the investment overview of `src/investments` (§ Investments, ADR 0023). The forms to enter
its entries are in § Investment forms (T215, built by T216). Those to correct and withdraw them are in § Correcting and withdrawing
investments (T217, built by T218), and those to rename, withdraw and bring back a fund in § Renaming, withdrawing and bringing back a fund
(T219, spec only).

## Public API (TypeScript signatures)

All exports go through `src/planner-web/index.ts`.

<a id="local-server"></a>

### Local server

```ts
import type { IsoDate, Money, MoneyParseError, MoneyResult, Rate, RateParseError } from "../core/index.js";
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
  | "delete-confirm" | "delete" | "change-form" | "change-add" | "change-delete" | "change-move" | "edits"
  // T039 (§ Interactive pages)
  | "client-script" | "evaluation" | "preview-edits" | "preview-change"
  // T141 (§ Investments)
  | "investments" | "investment-fund"
  // T215 (§ Investment forms)
  | "investment-fund-form" | "investment-fund-add" | "investment-entry-form" | "investment-entry-add"
  // T217 (§ Correcting and withdrawing investments)
  | "investment-entry-edit-form" | "investment-entry-edit"
  | "investment-entry-withdraw-form" | "investment-entry-withdraw"
  // T219 (§ Renaming, withdrawing and bringing back a fund)
  | "investment-fund-edit-form" | "investment-fund-edit"
  | "investment-fund-withdraw-form" | "investment-fund-withdraw";

export type LogEvent =
  | "login" | "login-refused" | "logout" | "session-expired" | "host-refused" | "csrf-refused"
  | "baseline-error" | "storage-error" | "internal-error"
  | "investments-error"; // T141 (§ Investments)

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
  /** T141: the type is defined in § Investments. */
  readonly investmentEntries: InvestmentEntryRepository;
  readonly baseline: BaselineSource;
  readonly context: PlannerContext;
  readonly options: PlannerOptions;
  readonly settings: PlannerWebSettings;
  /** Milliseconds since the epoch. */
  readonly now: () => number;
  /** T215 (§ Investment forms): the current calendar day in `sync.timezone`. */
  readonly today: () => IsoDate;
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

// T043 (§ Scenario page)

/** Whole-krone display form, half a krone away from zero, e.g. "-12 601 kr"; display only, never parsed back. */
export function formatKroner(m: Money): string;

/** A difference with its sign and øre, e.g. "+2 000,00 kr"; "No change" at zero. */
export function formatMoneyDifference(m: Money): string;

/** A difference with its sign in whole kroner, e.g. "+2 000 kr"; "No change" at zero, "Under 1 kr" below half a krone. */
export function formatKronerDifference(m: Money): string;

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
| `pnpm finance:web` | `node --disable-sigusr1 src/planner-web/main.ts` | The page with the instance config |
| `pnpm finance:demo` | `node --disable-sigusr1 src/planner-web/demo-main.ts` | The same page with synthetic data in a temporary directory |

Nothing here is exported from `index.ts`. `main.ts` and `demo-main.ts` are thin entry files: they
check the start (below), install the `.js` to `.ts` resolve hook (as `src/facts/due-main.ts` does), build
the arguments below from `process`, and set `process.exitCode`. The work is in `run.ts`, the composition
root, and `demo.ts`.

**Check of the start** (T063, ADR 0017). Without `--disable-sigusr1`, another process of the same user can
open the Node.js inspector in the page's process by sending SIGUSR1, and run any code there [V]. The
page's process holds the store key.
- When `process.execArgv` does not hold `--disable-sigusr1`, both entry files write only the line `finance:
  start Node.js with --disable-sigusr1` to stderr and end with exit code 1 [V: decision, owner].
- This check comes before everything else: no variable or file has been read, no other file of the app has
  been loaded, and the demo has made no directory.
- The flag in `NODE_OPTIONS` alone is refused too, because it is not in `process.execArgv` [L, tried on
  Node.js 26.13.1 on 2026-12-22]. The push command does the same (`src/push-command/SPEC.md` § Entry file).
- With the flag, SIGUSR1 opens no inspector and the page goes on [L, tried with a small program].
- Whoever starts `node` directly, for example a service manager, puts the flag on the command line and uses
  no option that opens the inspector, such as `--inspect`, not even through `NODE_OPTIONS`. The app checks
  only that the flag is there.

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
   is held back. With `planner_web.stored_baseline`, the page also gets `stored` (§ Baseline from stored data).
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
  (<reason>)`. The app never downloads the tables here. From T159 on, `pinnedTables` of `src/facts`
  (`src/facts/SPEC.md` § Pinned tables) reads the six facts by these same rules, in place of a function in
  `run.ts`. The reasons and the messages stay the same, and the fact that it names is not shown.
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
   T141 adds a third source file and invented entries in the demo's store (§ Demo with investments).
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
  `createBaselineSource` the `BaselineSource`. Only `run.ts` imports store; amended by T141: `demo.ts` does
  too, for its invented entries (§ Demo with investments). The port types are
  structural, declared with the same shape in both modules. `createAccessLinkFile` is new in T032.
- **`src/secret-refs`** (T032, new): `openSecrets` and `formatSecretError`. Only `run.ts` imports it.
- **`src/facts`** and **`src/tax`**: `loadData`, `formatFactsIssues`, `pinnedTables` (T159, in place of `allFacts`, which only
  the former function in `run.ts` used; § Startup, Withholding rules), `parseWithholdingTables` and `withholdingRules`. Only
  `run.ts` imports them.
- **`src/core`**: `rateToPercentString` (T013), the canonical percent string for `formatPercent`.
- **`src/config`** (T014): the `planner` and `planner_web` sections. With `stored_baseline` (T132), `run.ts` also passes
  the whole config on to `src/planner-baseline`, and reads `sync.timezone` and `loans`.
- **`src/planner-baseline`** (T132, built by T174): `readBaselineData`, `baselineDebts` and `buildBaseline`. Only `run.ts`
  imports it.
- **`src/planner`** (T026, T029): `parseScenario`, `serialiseScenario`, `applyChanges`,
  `evaluateScenario` and their types.
- **`src/investments`** (T138): `readInvestments`, `investmentOverview` and their types (§ Investments).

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
| `content-security-policy` | `default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; require-trusted-types-for 'script'; trusted-types 'none'` (T039; before T039 without `script-src`, `connect-src` and the two trusted-types directives) |
| `x-content-type-options` | `nosniff` |
| `referrer-policy` | `same-origin` |
| `cache-control` | `no-store` |
| `x-frame-options` | `DENY` |
| `cross-origin-opener-policy` | `same-origin` |
| `cross-origin-resource-policy` | `same-origin` |

It also sets `content-type` (`text/html; charset=utf-8`, or `text/css; charset=utf-8` for `style`;
since T039 `text/javascript; charset=utf-8` for `client-script` and `application/json; charset=utf-8`
for the JSON routes of § Interactive pages).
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
  elsewhere, with a link to reload it. A `not-found` gives **404**. A `storage` error of the scenario
  repository, on a read or a write, gives **500** with the event `storage-error`. (T132: stored data for the
  baseline that cannot be read is a baseline error instead, § Baseline from stored data.) A `revision` that is missing or not an integer ≥ 1 gives **422**.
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
- No page contains a `style` element, a `style` attribute, an `on…` event attribute, or
  a URL with a scheme or a leading `//`. Every `href`, `src` and `action` is a path that starts with a
  single `/`. The only `script` element is the one of § Interactive pages, on pages with a preview
  panel; it has no content (T039; before T039 no page had a `script` element).
- Every piece of text from the baseline, the scenarios or form input is HTML-escaped (`&`, `<`, `>`,
  `"`, `'`) in text and attribute values.
- The **list** page shows the baseline status: "Baseline loaded", or the baseline error below. With stored
  data (T132) it has another text and the source block (§ Baseline from stored data). It
  lists every scenario by name, sorted by name and then id (compared by UTF-16 code units), and shows
  the create form. An unreadable scenario is listed after the others, sorted by id, as "Unreadable
  scenario" with its id and a delete link.
- The **compare** (show) page. The order of its parts, the summary band, the collapsible sections and the
  suggestions in the edits form are in § Scenario page, Layout (T044):
  - Shows the disclaimer "Estimates for planning, not financial advice." near the top.
  - Has three columns, baseline, scenario and difference, for every money value of `Evaluation` and
    `Difference`. Each value sits in an element with `data-value="<side>.<path>"`, where `<side>` is
    `baseline`, `scenario` or `difference`. `<path>` uses the planner's field names, with list items
    by id, for example `scenario.budget.categories.cat-food.amount`,
    `baseline.debts.debt-001.monthlyCost`, `difference.debtCostsTotal` and
    `difference.categories.cat-food.amount`. The `limit` and `actual` of a lending check are under
    `<side>.lending.<rule>`, followed by `.<subject>` when the subject is not null, for example
    `scenario.lending.stress-test.actual` and `scenario.lending.loan-to-value.new-loan-1.limit`. The
    element's text is exactly `formatMoney(value)` for the sides `baseline` and `scenario`,
    `formatMoneyDifference(value)` for `difference` (T043), or `-` for a null value. Where a side has no such
    value (an item that exists on one side only, or a field `Difference` does not have), the cell is
    empty and has no `data-value`.
  - Marks an edited budget line with the text "edited" next to the amount. The amount's `data-value`
    element also has `data-edited="true"`; no other element has that attribute.
  - Shows each lending check with its rule, subject, status (`pass`, `fail`, `unknown`,
    `not-applicable`; since T045 in the words of § Scenario page, Bars and badges), `reason` when it is
    not null (`unknown-fact` or `other-debt`), `limit` and `actual` (as `formatMoney`, or `-` when
    null), and its sources as `<ref> [<label>]`.
  - Shows the interest deduction as `data-value="interestDeduction.yearly"` with the text
    `formatKroner(yearly)` (T043; the planner already gives whole kroner), or, without that element,
    the text "unknown", with its sources.
  - Lists the changes in order with a short description, using `formatMoney` and `formatPercent` and
    escaped labels, plus delete, up and down buttons. Up is left out for the first change and down
    for the last.
  - Has links to the change form of each of the 10 kinds, the edits form (pre-filled with the
    current edits, with each category's amount in the scenario and its past average shown with
    `formatKroner`, T043), and rename, duplicate and delete. An amount is pre-filled as `formatMoney`
    without the trailing U+00A0 `kr`, so øre are kept.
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
directory, outside this repository, and is found through `planner_web.baseline_path_ref`. It is the whole
baseline, or with `planner_web.stored_baseline` the part entered by hand (§ Baseline from stored data). The app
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
- `formatKroner(m)`, `formatMoneyDifference(m)` and `formatKronerDifference(m)`: § Scenario page (T043).
- `formatPercent(r)`: start from core's `rateToPercentString(r)` (T013). Group nothing, replace `.` with `,`
  and append U+00A0 `%`.
- `parseMoneyInput(s)` and `parsePercentInput(s)`: trim the ends, remove every U+0020, U+00A0 and
  U+202F, replace each `,` with `.`, then call `parseMoney` or `parsePercent` and return its result
  unchanged.

<a id="interactive-pages"></a>

### Interactive pages (T039)

ADR 0013 lets the pages run the app's own scripts. On the compare page and the change-form page, a
**preview panel** shows the planner's answer while the user of the app types, together with two SVG
charts that compare the baseline with the scenario. The server does all the money arithmetic and
sends display strings next to integer øre. The script shows only the server's strings, and uses the
øre only to draw. A preview never writes: saving still takes the form's own button. Without scripts,
the pages work exactly as before and the panel stays hidden [V: decision, owner, T039 spec].

#### Wire format

The wire format is in `src/planner-web/wire.ts`: types only, used by the server and by the client code.
It is not exported from `index.ts`.

```ts
/** One amount: integer øre to draw with, and the server's display text. */
export type WireAmount = {
  /** A safe integer; null when the planner's value is null. Used only for chart geometry. */
  readonly ore: number | null;
  /**
   * `formatKroner` of the value, or `formatKronerDifference` for a row's `difference` (T043; before T043
   * `formatMoney`); "-" when `ore` is null. The only text shown for this amount.
   */
  readonly text: string;
};

/** One row of the key-figures table. A side is null where it has no such value (an empty cell). */
export type WireRow = {
  /** The compare page's `<path>` without the side, e.g. "budget.categories.cat-food.amount". */
  readonly key: string;
  /** The row heading as plain text (a category label is the planner's label). */
  readonly heading: string;
  readonly baseline: WireAmount | null;
  readonly scenario: WireAmount | null;
  readonly difference: WireAmount | null;
  /** True when the scenario's line is edited (locked); false for every row that is not a budget line. */
  readonly edited: boolean;
  /** True for the rows the budget chart draws. */
  readonly inBudgetChart: boolean;
};

/** One lending check on one side. */
export type WireCheck = {
  /** `<rule>` or `<rule>.<subject>`, as in the compare page's `lending` paths. */
  readonly key: string;
  /** `<rule>` or `<rule>: <subject>`. */
  readonly heading: string;
  readonly status: "pass" | "fail" | "unknown" | "not-applicable";
  readonly reason: "unknown-fact" | "other-debt" | null;
  readonly limit: WireAmount;
  readonly actual: WireAmount;
};

/** A field error, the same rule text as the form's message; never the typed value. */
export type WireFieldError = { readonly field: string; readonly message: string };

/** Every JSON body of the routes in this section. */
export type PreviewResponse =
  | {
      readonly kind: "result";
      /** The stored revision the preview was computed from. */
      readonly revision: number;
      readonly rows: readonly WireRow[];
      readonly lending: { readonly baseline: readonly WireCheck[]; readonly scenario: readonly WireCheck[] };
      /** The yearly interest-deduction estimate; null when the planner says unknown. */
      readonly deduction: WireAmount | null;
      /** T046: there exactly in a `preview-edits` result (§ Scenario page, Live updates). */
      readonly live?: WireLive;
    }
  /** The planner rejected the scenario; the same lines as the compare page shows. */
  | { readonly kind: "planner-error"; readonly revision: number; readonly lines: readonly string[] }
  /** The baseline is missing or broken; the same lines as § Pages, Baseline errors. */
  | { readonly kind: "baseline-error"; readonly lines: readonly string[] }
  | { readonly kind: "field-errors"; readonly errors: readonly WireFieldError[] }
  | {
      readonly kind: "refused";
      readonly reason:
        | "session" | "csrf" | "media-type" | "too-large" | "not-found"
        | "revision" | "conflict" | "unreadable" | "internal";
    };
```

`RouteName` (§ Local server) gains `"client-script" | "evaluation" | "preview-edits" | "preview-change"`.

#### Routes

| Route | Method and path | Fields | Answer |
|---|---|---|---|
| client-script | GET `/client/<name>.js` | | One file of `CLIENT_FILES`, 200, `text/javascript; charset=utf-8`; another name gives 404 |
| evaluation | GET `/scenarios/<id>/evaluation` | | `PreviewResponse` of the saved scenario |
| preview-edits | POST `/scenarios/<id>/preview/edits` | Those of `edits`, with `revision` | `PreviewResponse` of the scenario with these edits; nothing is written |
| preview-change | POST `/scenarios/<id>/preview/changes` | Those of `change-add`, with `revision` | `PreviewResponse` of the scenario with this change appended; nothing is written |

`<name>` is one or more of `a-z` and `-`. Like `style`, `client-script` needs no session.

**Pipeline** (§ Request pipeline) for the three JSON routes. The order and checks are the same, with these
differences:
- Every answer after the route check is JSON (`application/json; charset=utf-8`) with the security
  headers. A 421, an unknown path and a 405 are answered as before, in HTML, because the route is not known yet.
- Session: without a valid session the answer is 401 `refused` `session`. The events are the same as for the other routes.
- Body (POST): another content type gives 415 `media-type`, and a body over `MAX_BODY_BYTES` gives 413 `too-large`.
- CSRF (POST): the header `x-csrf-token` must equal the session's CSRF token, compared in constant time.
  The form field `csrf` is ignored, so a plain form post cannot reach these routes. The `origin` and
  `sec-fetch-site` rules are the same as before. A failure gives 403 `refused` `csrf`, with the event `csrf-refused`.
- `evaluation` (GET): when a `sec-fetch-site` header is present and is not `same-origin` or `none`, the
  answer is 403 `refused` `csrf`, with the event `csrf-refused`.

**Handler**: the previews run the checks of `edits` and `change-add` in the same order (§ Routes,
Order of checks), and the answers map to them:

| Case | Status | Body |
|---|---|---|
| Scenario not found | 404 | `refused` `not-found` |
| `revision` missing or not an integer ≥ 1 | 422 | `refused` `revision` |
| Stale `revision` | 409 | `refused` `conflict` |
| Unreadable scenario | 422 | `refused` `unreadable` |
| Baseline error | 422 for a preview, 200 for `evaluation`; event `baseline-error` | `baseline-error` |
| Current changes fail `applyChanges` (`preview-change` only) | 422 | `planner-error` |
| Bad fields, or `parseScenario(serialiseScenario(s))` issues | 422 | `field-errors`, one per field as the form would show |
| The planner rejects the result, or a `RangeError` ("Amounts are too large to calculate") | 200 | `planner-error` |
| Evaluated | 200 | `result` |
| Any other exception | 500; event `internal-error` | `refused` `internal` |

`evaluation` runs `get`, the readable check, the baseline and the evaluation. It reads no `revision`.
`preview-change` gives the added item the id that `change-add` would give it. No route in this section
calls `create`, `update` or `remove`.

**Rows** of `result`, in this order. Since T043 `Difference` has a field for every row, so no
difference cell is null.

| `key` | `heading` | In budget chart |
|---|---|---|
| `netIncome` | Net income | no |
| `fixedCostsTotal` | Fixed costs | yes |
| `debtCostsTotal` | Debt costs | yes |
| `firstYearInterestTotal` | Interest the first year | no |
| `budget.available` | Available | no |
| `budget.savings.amount` | Savings | yes |
| `budget.categories.<id>.amount`, one per category in plan order | the category's label | yes |
| `budget.unallocated` | Unallocated | no |
| `budget.shortfall` | Shortfall | yes |

Each `WireAmount` has `ore` equal to the planner's value, which is never rounded, and `text` in whole
kroner as § Wire format says (T043; the compare page's tables show the same value with øre).
`lending.<side>` lists that side's checks in the planner's order.

#### Client scripts

- **Source**: `src/planner-web/client/*.ts`. The files use only erasable syntax. They import values only
  from each other, as `./<name>.js`, and types only from `../wire.js`. They use no DOM library types:
  `client/dom.ts` declares the few structural interfaces the code needs, so the existing `pnpm typecheck`
  checks them [V: decision, T039 spec; see Decisions in the task file]. Only the entry file
  `client/planner.ts` refers to browser globals (`document`, `fetch`, `setTimeout`, `clearTimeout`,
  `FormData`, `URLSearchParams`, and since T110 `addEventListener`, for `beforeunload` only). It calls
  `startPlannerClient` with them and does nothing else.
- **Build**: `pnpm build:client` runs `node src/planner-web/build-client.ts`. It strips the types from
  each client file, using a tool already in the repository (`node:module` `stripTypeScriptTypes` or the
  pinned `typescript`; chosen in the plan) [U]. It then writes `src/planner-web/client-files.ts`, which
  holds `export const CLIENT_FILES: Readonly<Record<string, string>>` from `<name>.js` to the JavaScript,
  with a header comment that says it is generated. The output is committed and served from memory, like
  the stylesheet. The output does not depend on the time or the machine.
- **Pages**: a page that has a preview panel has exactly one script element in `<head>`:
  `<script type="module" src="/client/planner.js"></script>`. No other page has one. The panel is
  `<section id="preview" class="preview" data-preview-source="/scenarios/<id>/evaluation" hidden>`,
  with the heading "Preview", the disclaimer, and an empty `<div data-preview-body>`. It appears:
  - on the change-form page when the change form is shown. That form gets
    `data-preview="/scenarios/<id>/preview/changes"`.

  The compare page had a panel too until T046. It now has the script element without a panel, under the
  conditions of § Scenario page, Live updates.
- **Signatures** (the plan names the files in `client/`. The shapes of `DocumentLike` and the fake DOM
  are the plan's):

  ```ts
  // client-files.ts (generated by `pnpm build:client`)
  /** `<name>.js` to the JavaScript served at `/client/<name>.js`. */
  export const CLIENT_FILES: Readonly<Record<string, string>>;

  // client/
  /** What the client takes from the browser; injected so tests need no browser. */
  export type ClientEnv = {
    readonly document: DocumentLike;
    readonly fetch: (path: string, init: FetchInitLike) => Promise<ResponseLike>;
    readonly setTimeout: (run: () => void, ms: number) => unknown;
    readonly clearTimeout: (handle: unknown) => void;
    /** The form's fields, form-encoded in document order (`new URLSearchParams(new FormData(form))`). */
    readonly formBody: (form: FormLike) => string;
    /** Calls the listener each time the page is about to be left (`beforeunload` of the window; T110). */
    readonly addLeaveListener: (listener: (event: LeaveEventLike) => void) => void;
  };
  /** A `beforeunload` event: the browser asks the user when it is prevented or has a return value (T110). */
  export interface LeaveEventLike {
    preventDefault(): void;
    returnValue: unknown;
  }
  /** Wires the preview panel or the live updates (T046) of the current page; does nothing without either. */
  export function startPlannerClient(env: ClientEnv): void;
  /** Wait after the last input before a preview request. */
  export const PREVIEW_DELAY_MS = 300;
  /** Width of a chart's bar area in SVG user units. */
  export const CHART_UNITS = 1000;
  ```

- **Behaviour of `startPlannerClient`** on a page with a panel (for the compare page, see § Scenario page,
  Live updates):
  1. It finds `#preview`. If there is none, it goes on with the live updates, or stops on a page without them. It reads paths only from `data-preview-source` and
     `data-preview`, and only paths that start with a single `/`. It never requests any other URL.
  2. It removes `hidden`, sends `GET` to the source path and shows the answer.
  3. On every `input` and `change` event in the `data-preview` form, it waits `PREVIEW_DELAY_MS` after
     the last event, then `POST`s the form's fields form-encoded, with `x-csrf-token` set to the value of
     the form's `csrf` field. Requests use `credentials: "same-origin"`, `cache: "no-store"` and
     `redirect: "error"`.
  4. Only the answer to the latest request is shown, whatever order the answers arrive in.
  5. `result`: it rebuilds `[data-preview-body]` with the deduction line, the key-figures table (caption
     "Key figures", columns Baseline, Preview and Difference, an "edited" note on edited rows), and the
     two charts.
  6. `field-errors`: it shows each message in a `<span class="field-error">` right after the input of
     that `name`, but only for fields the user has typed in or changed since the page loaded. The
     panel shows "Fill in or fix the marked fields to see a preview." It removes old field messages on
     every new answer.
  7. `planner-error` and `baseline-error`: the panel shows the lines. `refused`: the panel shows
     `conflict`: "This scenario was changed elsewhere. Reload the page."; `session`: "The session has
     ended. Open the access link again."; any other reason: "Preview not available.". If the answer is
     not JSON, or the request fails, it shows "Preview not available." too. In each of these cases, the
     table and the charts are removed.
  8. It never submits a form, never writes to browser storage, and never changes `location`.
- **DOM rules**: it builds elements with `createElement` and `createElementNS` (the SVG namespace),
  and sets text with `textContent` only. It sets attributes only from this list: `class`, `id`, `role`,
  `aria-label`, `aria-labelledby`, `hidden`, `viewBox`, `x`, `y`, `x1`, `x2`, `y1`, `y2`, `width`,
  `height`, `data-key`, `data-side`, and since T046 for the live updates `aria-hidden`, `placeholder`,
  `data-bar`, `data-summary` and `data-edited`. It never sets a `style`, an `on…` attribute or property, or
  an `href` or `src`.
- **Text**: every text the script shows is either a string from a response, or one of the fixed
  English messages and headings in this section or in § Scenario page, Live updates. It never formats a
  number itself.

#### Charts

Both charts are SVG, drawn by the client from a `result`. Colours and sizes come from classes in the
stylesheet (`bar`, `baseline`, `scenario`, `limit`, `axis`).

- **Scale**: a chart part has a domain `lo = min(0, values)` and `hi = max(0, values)` over its non-null
  øre. A value `v` is at `x(v) = Math.round((v − lo) / (hi − lo) × CHART_UNITS)`, and every `x` is 0
  when `hi = lo`. A bar runs from `x(0)` to `x(v)`, so its `x` attribute is the smaller of the two and
  its `width` is the difference. This is geometry only; no number from it is ever shown.
- **Budget chart** (`aria-label` "Budget a month, baseline and scenario"): one group for each row with
  `inBudgetChart`, in row order. Each group has a baseline bar and a scenario bar (`data-key` = row key,
  `data-side` = `baseline` or `scenario`), one domain for the whole chart, and the row heading as a text
  label. Each bar has a `<title>` child: `<heading>, <Baseline|Scenario>: <text>`.
- **Lending chart** (`aria-label` "Lending checks, baseline and scenario"): one group for each check key
  that is on either side, in the baseline's order and then the keys that only the scenario has. The
  domain is per group, over the `actual` and `limit` of both sides. For each side that has the check, and
  where `actual` and `limit` are both non-null, there is a bar to `actual` and a `line` with class
  `limit` at `x(limit)`. Each side that has the check gets the text `<Baseline|Scenario>: <status>`,
  and its bar's `<title>` is `<heading>, <side>: <actual text> (limit <limit text>)`.
- Each `svg` has `role="img"` and `aria-label`. The key-figures table carries the same numbers as text.

#### Constants (T039)

| Name | Where | Value | Meaning |
|---|---|---|---|
| `PREVIEW_DELAY_MS` | `client/` | 300 | Wait after the last input before a preview request |
| `CHART_UNITS` | `client/` | 1 000 | Width of a chart's bar area in SVG user units |

These are interface timings and geometry, not financial values [V: decision, T039 spec].

<a id="scenario-page"></a>

### Scenario page (T043, T044, T045, T046)

The scenario page is the compare page. Its redesign comes in four tasks [V: decision, owner, T043 and
T044]. T043 changed how amounts are shown. T044 added the layout (§ Layout below). T045 added the bars and
the lending badges (§ Bars and badges below). T046 adds the live updates (§ Live updates below). T110 adds a
warning about unsaved amounts to them (§ Live updates, Warning about unsaved amounts).

**Where each form is used** [V: decision, owner, T043 spec]:

| Place | Amounts | Differences |
|---|---|---|
| Compare page: tables "Budget a month", "Incomes a month", "Debts" and the lending checks | `formatMoney` | `formatMoneyDifference` |
| Compare page: descriptions of the changes, and an amount in a planner error | `formatMoney` | none |
| Compare page: edits form, "In the scenario" and "Past average" | `formatKroner` | none |
| Compare page: edits form, the input fields | `formatMoney` without U+00A0 `kr` | none |
| Compare page: edits form, the suggestion in an empty field (T044) | `formatKroner` | none |
| Compare page: summary band (T044) | `formatKroner` | `formatKronerDifference` |
| Compare page: texts of the bars (T045) | `formatKroner` | none |
| Compare page: interest deduction | `formatKroner` | none |
| List page and compare page: the source block (T132), apart from a card balance | `formatMoney` | none |
| List page and compare page: a card balance in the source block (T175) | `formatMoney` without its `-` | none |
| Preview panel and charts, through `WireAmount.text` | `formatKroner` | `formatKronerDifference` |
| Compare page: live updates, through `WireLive` (T046) | that of the element it replaces | that of the element it replaces |

"Differences" are the fields of the planner's `Difference` only. A negative amount that is not a
difference, such as a negative `available`, has `-` but never `+`. A card balance (T175) is an exception: it has
neither, because the words next to it say who owes whom (§ Card balances).

**Two new differences**: `Difference` has `available` and `unallocated` since T043 (`src/planner/SPEC.md`,
P37). The compare page shows them in the rows "Available" and "Not allocated" as
`data-value="difference.available"` and `data-value="difference.unallocated"`. The preview shows them in
the rows `budget.available` and `budget.unallocated`.

**Formatting rules**:
- `formatKroner(m)`: the nearest whole krone, half a krone away from zero, also for negative amounts.
  The digits are grouped as in `formatMoney`, with no decimals, then U+00A0 `kr`. A result of 0 is
  `0 kr`, never `-0 kr`. It is defined for every `Money`, also where the rounded amount would leave the
  safe range. Core's `roundTo` throws there, so it is not used: the rounding is string and `bigint`
  work on `toDecimalString(m)`, for display only.
- `formatMoneyDifference(m)`: `No change` when `m` is 0. Otherwise `formatMoney(m)`, with `+` (U+002B) in
  front when `m` is positive.
- `formatKronerDifference(m)`: `No change` when `m` is 0. `Under 1 kr` (U+00A0 before `kr`, no sign) when
  `m` is not 0 but `formatKroner(m)` is `0 kr`. Otherwise `formatKroner(m)`, with `+` in front when `m`
  is positive. So `No change` always means exactly equal.
- A difference is rounded from the exact øre difference, not taken between two rounded amounts. A row
  in whole kroner can therefore look 1 kr off; the tables with øre show the exact amounts.
- Rounding is for display only. No rounded amount is stored, sent back in a form, compared or used in a
  calculation. Lending statuses come from the planner's exact amounts, so a check can fail while its
  amount and limit show the same whole krone. The compare page's table then shows the øre.

#### Layout (T044)

T044 changes the compare page's markup and the stylesheet only. It adds no route, exported name, script or
planner field: `src/planner`, `client/`, `client-files.ts`, the wire format and the CSP stay as they are.
Every figure is a field the planner already gives.

**Order of the parts** [V: decision, owner, T044]. Each part is there under the same conditions as before:
1. the heading with the scenario's name, the disclaimer, and the messages of a refused write;
2. the **summary band** and then the **budget bars** (T045), or in their place the baseline error or the
   planner error;
3. "Changes", with the links to the change forms;
4. "Edit the budget" (with the preview panel after it until T046);
5. "Full tables";
6. "Lending checks";
7. "Interest deduction";
8. "Rename", "Duplicate", the delete link and the link to all scenarios.

With a baseline from stored data (T132) there are two more parts: a note right after the disclaimer of part 1, and the
section "Where the baseline comes from" between parts 7 and 8 (§ Baseline from stored data, Places).

**Summary band**: `<section class="summary">` with the heading "Summary" and the note "Amounts a month in
the scenario. Differences are from the baseline." It has five figures in this order. Each has a heading,
the scenario's amount, a caption and the difference:

| Heading | Amount | Difference | Caption |
|---|---|---|---|
| Available | `scenario.budget.available` | `difference.available` | Difference |
| Not allocated, or Shortfall | see the next table | see the next table | see the next table |
| Income after tax | `scenario.netIncome` | `difference.netIncome` | Difference |
| Fixed costs | `scenario.fixedCostsTotal` | `difference.fixedCostsTotal` | Difference |
| Debt costs | `scenario.debtCostsTotal` | `difference.debtCostsTotal` | Difference |

The second figure shows one of two amounts. The planner never gives a side both an `unallocated` and a
`shortfall` above 0 (`src/planner/SPEC.md`, Budget rules 6 and 7), so these rows cover every case:

| Scenario | Baseline | Heading and amount | Difference | Caption |
|---|---|---|---|---|
| `shortfall` > 0 | `unallocated` = 0 | Shortfall, `scenario.budget.shortfall` | `difference.shortfall` | Difference |
| `shortfall` > 0 | `unallocated` > 0 | Shortfall, `scenario.budget.shortfall` | `difference.available` | Change in available money |
| `unallocated` > 0 | `shortfall` = 0 | Not allocated, `scenario.budget.unallocated` | `difference.unallocated` | Difference |
| `unallocated` > 0 | `shortfall` > 0 | Not allocated, `scenario.budget.unallocated` | `difference.available` | Change in available money |
| both 0 | `shortfall` > 0 | Shortfall, `scenario.budget.shortfall` (`0 kr`) | `difference.shortfall` | Difference |
| both 0 | `shortfall` = 0 | Not allocated, `scenario.budget.unallocated` (`0 kr`) | `difference.unallocated` | Difference |

- The rows with "Change in available money" are the owner's choice [V: decision, owner, T044]. The fifth
  row is there so that a shortfall that went away is not shown as "No change" [U: decision].
- The amount and the difference each stand in an element with `data-summary="<path>"`, with the paths of the
  tables above. The element's text is exactly the formatted amount. The band has no `data-value`, so each
  `data-value` stays unique on the page [U: decision].
- A difference looks the same whether it is a rise, a fall or no change: nothing but its text depends on
  the sign [V: decision, owner, T044].
- The band is there exactly when the planner gave an evaluation. After a refused write it shows the stored
  scenario, as the tables do.

**Suggestion in an empty field** [V: decision, owner, T044]: in the edits form, the input of a line has
`placeholder="<formatKroner(amount)>"`, where `amount` is the line's amount in `scenario.budget`, exactly
when there is an evaluation and the line's `edited` is false. Otherwise it has no `placeholder`.
- For a locked line the planner gives only the locked value, so there is no suggestion to show. This also
  holds when a refused write left that field empty.
- A suggestion is never the input's `value`. An empty field is posted as empty and stays unlocked.
- The columns "In the scenario" and "Past average" stay, so the amount is also there as normal text.
- The text above the form is "An amount you fill in is kept. An empty field follows the suggestion, shown
  in grey. Nothing is saved until you choose Save amounts." (amended by T046, so that it is true with and
  without scripts).

**Collapsible sections** are `details` elements with a `summary`, and work without scripts. None has the
`open` attribute, so all start closed on every page load, also after a save [V: decision, owner, T044].
No form and no error message is inside a `details`.
- "Full tables" has three: "Budget a month", "Incomes a month" and "Debts". The `summary` is the table's
  former caption. The table has no `caption`, and has the same text as `aria-label` instead.
- "Lending checks" has one per check, in today's order, with today's table inside. The `summary` is
  `<rule>.` or `<rule>: <subject>.`, then ` Baseline: <status>.` and ` Scenario: <status>.`, each only when
  that side has the check. So a failed or unknown check is always visible [V: decision, owner, T044].
  Since T045 each `<status>` is a badge (§ Bars and badges).
- "Where the baseline comes from" has one (T132), and is there only with a baseline from stored data.

**Narrow screens** [V: decision, owner, T044]: at a width of 360 CSS pixels the page itself does not scroll
sideways. Every table the server puts on the compare page stands in its own `<div class="table-scroll">`,
which scrolls sideways when the table is wider. `[data-preview-body]` does the same for the preview's
table. The band's figures wrap into as many columns as fit, down to one.

**Light and dark mode**: the pages follow the browser's setting. There is no switch and no stored choice
[U: decision]. In the stylesheet:
- Every colour is a custom property, defined in `:root` for light mode and again in `:root` under
  `@media (prefers-color-scheme: dark)`. No other rule has a literal colour.
- The properties are `--background`, `--text`, `--muted` (placeholders), `--line` (borders), `--error`, and
  for the charts `--baseline`, `--scenario` and `--limit`. T045 adds `--pass` and `--unknown` for the badges.
  Each value is `#` and six hex digits.
- `body` and `input` use `--background` and `--text`. `color-scheme: light dark` stays, for the browser's own
  controls.
- Against `--background`, in both modes, the WCAG contrast ratio is at least 4.5 for `--text`, `--muted` and
  `--error`, `--pass` and `--unknown`, and at least 3 for `--baseline`, `--scenario` and `--limit` [L: WCAG 2
  AA levels, not re-checked]. `--limit` also has at least 3 against `--baseline` and `--scenario`, since the
  limit line is drawn over the bars (T045). These are design constants, not financial values.

The stylesheet is shared, so the colours also apply to the other pages. Their markup does not change.

#### Bars and badges (T045)

The server draws the bars and badges from the same evaluation as the rest of the page, so they show without
scripts. They show the stored scenario, also after a refused write, as the summary band does. T045 adds no
route, exported name, script, planner field or config option: `src/planner`, `client/`, `client-files.ts`,
the wire format and the CSP stay as they are. The preview panel keeps its own two charts, and the planner's
own status words [V: decision, owner, T045]. Since T046 only the change-form page has that panel.

**Budget bars** [V: decision, owner, T045]: `<section class="comparison">` right after the summary band, with
the heading "Baseline and scenario" and the note "Amounts a month. All bars have the same scale." It is there
exactly when the summary band is. Its rows, in this order, each have the heading in an `h3`:

| Heading | `<path>` | Left out |
|---|---|---|
| Fixed costs | `fixedCostsTotal` | never |
| Debt costs | `debtCostsTotal` | never |
| Savings | `budget.savings.amount` | never |
| the category's label, one row per category, in the order of the full table | `budget.categories.<id>.amount` | never |
| Not allocated | `budget.unallocated` | when it is exactly 0 on both sides |
| Shortfall | `budget.shortfall` | when it is exactly 0 on both sides |

- Each row has the baseline and then the scenario. Each side is an element with `data-bar="<side>.<path>"`
  that holds the text `<Baseline|Scenario>: <formatKroner(amount)>` and one bar. A side that does not have the
  row is left out.
- "Exactly 0" is about the exact øre. A shortfall of 30 øre keeps its row, with the text `0 kr`.
- All rows of the section share one scale, over every amount they show on both sides.

**Lending badges** [V: decision, owner, T045]: each status in the `summary` of a check is a badge. The word is
always there, so neither the colour nor the symbol is the only sign.

| Status | Symbol | Word | Colour | Border |
|---|---|---|---|---|
| `pass` | `✓` (U+2713) | Pass | `--pass` | solid |
| `fail` | `✗` (U+2717) | Fail | `--error` | solid |
| `unknown` | `?` | Unknown | `--unknown` | dashed |
| `not-applicable` | `–` (U+2013) | Not applicable | `--muted` | solid |

- A badge is `<span class="badge badge-<status>">` with the symbol in a `<span aria-hidden="true">` and then
  the word. The colour is that of its text and its border; its background is the page's.
- Without the `aria-hidden` elements, and with each run of white space read as one space, the text of the
  `summary` is as in § Layout with the words above, for example `stress-test. Baseline: Pass. Scenario: Fail.`
- The "Status" row of the table inside shows the same words, without a symbol. The "Reason" row does not
  change.

**Lending bars** [V: decision, owner, T045]: right after each check's `details`, and outside it, so that they
show without opening anything. Each side that has the check is an element with
`data-bar="<side>.lending.<key>"`, where `<key>` is `<rule>` or `<rule>.<subject>`, the baseline first. Its
text is `<Baseline|Scenario>: ` and then:

| Check on that side | Text |
|---|---|
| `debt-to-income` or `loan-to-value`, with `pass` or `fail` | `<actual>, limit: at most <limit>` |
| `stress-test`, with `pass` or `fail` | `<actual> left, limit: at least <limit>` |
| `unknown`, reason `unknown-fact` | `no amounts, a value from the lending rules is unknown` |
| `unknown`, reason `other-debt` | `no amounts, the monthly cost of other debt is unknown` |
| `not-applicable`, `debt-to-income` | `no amounts, no borrower is entered` |
| `not-applicable`, `loan-to-value` | `no amounts, no property value is entered` |

- `<actual>` and `<limit>` are `formatKroner` of the planner's values. A check can fail while both show the
  same whole krone (§ Formatting rules). The badge is then still right, and the table inside shows the øre.
- The two `not-applicable` texts follow from the planner's rules, which give that status in no other case
  (`src/planner/SPEC.md`, Lending checks). The planner never gives it for the stress test.
- Exactly the sides with `pass` or `fail` have a bar, drawn to `actual`, with a limit line at `limit`. Each
  check has its own scale, over the `actual` and `limit` of both sides.

**Drawing a bar** [U: decision]:
- A bar is one `<svg aria-hidden="true">` with a `line` of class `axis` at 0, then a `rect` with the classes
  `bar` and `baseline` or `scenario`, and for a lending check a `line` of class `limit` last, so that it is
  drawn on top. It has no text and no `title`: its meaning is the visible text next to it.
- The scale is that of § Charts, with the same formula and 1 000 units, from the exact øre. Positions are per
  cent of the width with at most one decimal: `x(v) / 10` and `%`, such as `0%`, `37.7%` or `100%`. The `rect`
  has `x` and `width`. Each line has `x1` and `x2` equal, at `x(0)` or `x(limit)`. This is geometry only; no
  number from it is ever shown as text.
- With per cent no `viewBox` is needed. The bars then fit every width with the same line widths, and every
  text is normal page text that stays readable on narrow screens. There is no `style` attribute.
- An amount that rounds to 0 units has a bar with width `0%`. The text still gives the amount.

**Stylesheet**: the server's `svg` elements have `width: 100%` and `overflow: visible`, so that a limit line at
the edge is not cut. At 360 CSS pixels the page still does not scroll sideways. The client's charts keep
their rules.

#### Live updates (T046)

While the user of the app types in the edits form, the results that an edit can change update where they
stand and are marked "Not saved yet". The compare page has no preview panel any more. Nothing is written
until the form is saved, and without scripts the page and its forms work as before [V: decision, owner,
T046].

**What an edit can change.** A budget edit changes only the scenario's savings, categories, `unallocated`
and `shortfall`, and their differences [V: `src/planner/evaluate.ts`, `budget.ts` and `lending.ts`, read
2026-12-18]. Available money, incomes, fixed costs, debts, the lending checks (they use past averages) and
the interest deduction stay the same. So exactly these four **live parts** update, and the rest of the page
is right for saved and unsaved amounts alike [V: decision, owner, T046]:

| Live part | What changes | Where the mark stands |
|---|---|---|
| Summary band | the second figure | in the heading "Summary" |
| Budget bars | all rows: texts, bars, and which rows there are | in the heading "Baseline and scenario" |
| Edits form | each input's `placeholder`, and the column "In the scenario" | in the heading "Edit the budget" |
| Table "Budget a month" | the `data-value` elements of `WireLive.table`, and their "edited" notes | in the `summary` |

**Markup from the server.** All of this is there exactly when the page has an evaluation. Otherwise the page
has no live updates and no script element, also where an edit could solve a planner error: the results then
come after saving [U: decision].
- The one script element of § Client scripts, in `<head>`.
- The edits form has `data-preview="/scenarios/<id>/preview/edits"` and `data-baseline="<fingerprint>"`.
- The second figure's `div` has `data-live="figure"`. The rows of the budget bars stand in one
  `<div data-live="bars">`. Each "In the scenario" cell has `data-live-amount="<name>"`, with the name of the
  input in its row.
- A mark is a `<span class="live-mark" data-live="mark" hidden></span>`, the last thing inside its heading or
  `summary`, so that it adds no line above the fields. The heading's own text does not change.
- The message is `<p data-live="message" role="status"></p>`, empty, after the form's fields and inside the
  section "Edit the budget". It is the page's only live region, so screen readers hear one text per update.
- The bar is the last element of the page's content: `<div class="live-bar" aria-hidden="true" hidden>` with a
  mark and an empty `<span data-live="bar-text"></span>`. It has no link, button or field. It only repeats the
  message, so screen readers skip it.

**Baseline fingerprint.** The baseline file is read for every request, so an answer can come from another
baseline than the page. The fingerprint is the SHA-256, as 64 lower-case hex digits, of the parsed baseline
plan in one fixed written form (chosen in the plan). Equal plans give equal fingerprints. A change to any
value, id, label or order gives another one. The facts and the planner's options are fixed while the server
runs, so they are not part of it. The fingerprint is never logged.

**Wire format**, in `wire.ts`. `preview-edits` adds `live` to its `result`; `evaluation` and `preview-change`
never have it. All other fields and all statuses of the JSON routes stay as they are.

```ts
/** What an edit can change on the compare page, as that page would show it after saving the edits. */
export type WireLive = {
  /** The fingerprint of the baseline used, to compare with the form's `data-baseline`. */
  readonly baseline: string;
  /** True when the typed edits are the stored edits: the same locked lines with exactly the same øre. */
  readonly saved: boolean;
  /** The summary band's second figure. */
  readonly figure: {
    readonly heading: string;
    /** `data-summary` of the amount, and its text. */
    readonly amountPath: string;
    readonly amount: string;
    readonly caption: string;
    /** `data-summary` of the difference, and its text. */
    readonly differencePath: string;
    readonly difference: string;
  };
  /** The rows of the budget bars that are shown, in order. */
  readonly bars: readonly { readonly heading: string; readonly sides: readonly WireBar[] }[];
  /** One per line of the edits form, in order. */
  readonly lines: readonly WireLine[];
  /** The cells of "Budget a month" that an edit can change. */
  readonly table: readonly WireCell[];
};

/** One side of a row of the budget bars. The positions are per cent texts such as "37.7%", for geometry only. */
export type WireBar = {
  readonly side: "baseline" | "scenario";
  /** The `data-bar` value. */
  readonly path: string;
  /** The whole text, for example "Scenario: 4 000 kr". */
  readonly text: string;
  readonly axis: string;
  readonly x: string;
  readonly width: string;
};

/** A line of the edits form. */
export type WireLine = {
  /** The input's name: "savings" or "category.<id>". */
  readonly name: string;
  /** The text for "In the scenario"; also the `placeholder` when `edited` is false. */
  readonly text: string;
  readonly edited: boolean;
};

/** A cell of "Budget a month". */
export type WireCell = {
  /** The `data-value`. */
  readonly path: string;
  readonly text: string;
  /** Whether the cell has `data-edited` and the "edited" note. */
  readonly edited: boolean;
};
```

`table` has, in the order of the page: `scenario.` and `difference.` of `savings`, of each category, of
`unallocated` and of `shortfall`, with the `data-value` paths the page uses. The page and the answer get
these texts and positions from the same server code, so there is one place for each rule. The client does no
arithmetic and compares no amounts: `saved` is the server's answer.

**States.** The page is always in one of these:

| State | Results in the live parts | Marks | Bar | Message |
|---|---|---|---|---|
| saved | the server's own | hidden | hidden | empty until another state has been shown, then "Same as the saved amounts." |
| updating | as they were | "Updating…" | shown, its text as it was | as it was |
| unsaved | those of `live` | "Not saved yet" | shown, `<heading>: <amount>` of `live.figure` | "Not saved yet. " and the bar's text |
| no new results | the server's own | "Saved amounts" | shown, the reason below | "The results are for the saved amounts. " and the reason |

| Answer | State and reason |
|---|---|
| `result`, `live.baseline` equal to `data-baseline`, `live.saved` true | saved |
| `result`, `live.baseline` equal to `data-baseline`, `live.saved` false | unsaved |
| `result`, another `live.baseline` | no new results: "The baseline has changed. Save the amounts or reload the page." |
| `field-errors` | no new results: "Fix the marked fields." |
| `planner-error` | no new results: "The typed amounts give no result: " and the lines, joined by "; " |
| `baseline-error` | no new results: "The baseline cannot be read now." |
| `refused` `conflict` | no new results: "This scenario was changed elsewhere. Reload the page." |
| `refused` `session` | no new results: "The session has ended. Open the access link again." |
| any other `refused`, not JSON, a failed request, a `result` without a valid `live`, or one that names an element the page does not have | no new results: "Live results are not available now." |

**Behaviour of the client** on a page without `#preview` and with a `form[data-preview][data-baseline]`:
1. It keeps the server's own content of the live parts, so that it can put the saved results back without a
   request.
2. When it starts, it sends one `POST` with the form's fields, and shows no mark until the answer comes. So
   text that a refused write or the browser left in the form does not stay next to saved results without a
   message.
3. An `input` or `change` event in the form changes the page to "updating" at once, and `PREVIEW_DELAY_MS`
   after the last such event it sends a `POST` as in § Client scripts (same body, header and options). An
   event after which the fields are the same as after the event before it (or as at the start) does nothing.
   So leaving a field does not start an update.
4. It shows an answer only when no field has changed since that request was sent, and no later request was
   sent. It ignores every other answer. The next change after a failure tries again.
5. It shows an answer in one step: all four parts, marks, bar and message together, never some of them.
6. For `field-errors`, each message stands in a `<span class="field-error">` right after the input of that
   `name`, for every field in the answer, also one that was not touched since the page loaded: an empty field
   is valid here, so an error is always about text in the field. The next answer that is shown removes them.
7. It never changes an input's value, never replaces or moves an input, and never opens or closes a
   `details`. So the cursor stays in its field and opened sections stay open.
8. It never submits a form, never writes to browser storage and never leaves the page. Saving is the form's
   own button, as before.

**Stylesheet**: `.live-bar` has `position: sticky` and `bottom: 0`, `--background` as its background and a
`--line` border at the top. It takes its own space at the end of the page, so it never covers the last
content. `html` has a `scroll-padding-bottom`, so that the bar does not cover a field that gets the focus.
`.live-mark` has normal font size and weight, also inside a heading. A hidden mark or bar is not shown. There
is no new colour, and the mark's words, not a colour, carry the meaning.

**Warning about unsaved amounts** (T110). When the user of the app leaves the page while typed amounts may be
unsaved, the browser asks first, with its own dialog and its own text. Leaving is everything that fires
`beforeunload`: a link, another form of the page, reloading, going back, closing the tab [L]. The client keeps
one yes-or-no value, the **warning**, next to the states above. It never compares amounts: only `live.saved`
says that the amounts are saved [V: decision, T046].

| Event | Warning |
|---|---|
| The client starts | off, until a field changes or the first answer is shown |
| An `input` or `change` event that changes a field, so "updating" | on, at once |
| An answer is shown: a `result` with a valid `live` and `live.saved` true, also with another `live.baseline` or one that does not fit the page | off |
| Any other answer is shown: `live.saved` false, `field-errors`, `planner-error`, `baseline-error`, `refused`, or an answer that cannot be used | on |
| An answer is ignored (rule 4 above), or an event changes no field | as it was |

- **Not known means on.** An answer that does not say whether the amounts are saved gives the warning, because
  a warning too many is better than lost amounts [U: decision]. Only the short time before the first answer is
  an exception: a page that nobody typed in would otherwise ask when a link is followed quickly [U: decision].
- **Text left in the form** by a refused write or by the browser is covered by the first request: its answer
  turns the warning on when the text is not the stored amounts.
- **Asking**: at each leaving with the warning on, the client calls `preventDefault()` and sets `returnValue` to
  `true` on the event. With the warning off it does neither. In both cases it changes nothing on the page and
  sends nothing. So when the user stays, the page is as it was, and the next leaving asks again.
- **Saving**: a `submit` event of the edits form, from its button or the Enter key, means that the next leaving
  does not ask, whatever the warning is. That holds for one leaving only, and ends early when a field changes.
  So if the page stays after all, for example because the user stops the loading, the next leaving asks again.
  Submitting any other form of the page is an ordinary leaving.
- **Refused saving**: a 422 answer is a new page with the typed text in the form, so the first request there
  decides. If that page has no evaluation, it has no live updates and so no warning. A 401, 403, 409 or 413
  answer is a page without the form, and the typed text is not on it; that is as before T110 [U: decision].
- **Back from the browser's history**: a page that is loaded again starts again, and its first request
  decides. A page that the browser kept in memory goes on with the warning and the state it had. After a
  saving, such a page may ask although the amounts are saved [U: decision]. It should be rare, since every
  page has `cache-control: no-store` [L].
- `startPlannerClient` calls `addLeaveListener` exactly once on a page where the live updates start, and never
  on another page.

<a id="investments"></a>

### Investments (T141)

Two pages show the investment overview of the funds that the user of the app entered (ADR 0023). Every
figure comes from `readInvestments` and `investmentOverview` (`src/investments/SPEC.md` § Overview), and the
documents from `investmentEntries` of the open store (`src/store/SPEC.md` § Investment entries). This module
formats them and computes nothing. The pages only show: they have no form but the logout form, need no script
and write nothing. ADR 0010 and ADR 0013 hold unchanged.

```ts
/** The entries about all funds, with the same shape as store's port. Entries are only added. */
export type InvestmentEntryRepository = {
  /** Every document, in the order in which they were added. */
  list(): Promise<MoneyResult<readonly unknown[], RepositoryError>>;
  /** Adds the documents after all others: all of them or none. Not called by the pages of this section. */
  add(documents: readonly unknown[]): Promise<MoneyResult<null, RepositoryError>>;
};
```

`src/planner-web/index.ts` also exports this type and nothing else new. `PlannerWebDeps` gets the required
field `investmentEntries`, `RouteName` gets `investments` and `investment-fund`, and `LogEvent` gets
`investments-error` (§ Local server). `run.ts` passes `store.investmentEntries` of the store that is already
open. There is no new port, host, secret, dependency or config option.

**Import rules**: every file of the module outside `client/`, apart from `client-files.ts`, may import
`src/investments/index.ts`, and `demo.ts` may also import `src/store/index.ts` (§ Demo with investments). This
amends W1 and the rule in § Used from other modules that only `run.ts` imports store. The rest of both stays as it
is: `run.ts` is still the only file that imports `facts`, `tax` and `secret-refs`.

#### Investment routes

| Route | Method and path | Answer |
|---|---|---|
| investments | GET `/investments` | The overview page |
| investment-fund | GET `/investments/funds/<fund id>` | The page of one fund |

- `<fund id>` matches `^[a-z0-9][a-z0-9-]{0,63}$`, the form of an id in `src/investments`. Any other shape is
  an unknown path: 404 with the route `unmatched`.
- Funds stand below `/investments/funds/`, so that no id can be the same as another path below `/investments/`,
  such as that of a later form.
- The query string has no meaning.
- **Checks** (§ Request pipeline): both routes pass the checks for the host (421), the route (404, 405 with
  `Allow: GET`) and the session (401, without any investment data), in that order. The checks for the body and
  CSRF are for POST, and neither route has one. Every answer has the security headers. The id says nothing
  about the fund, and a log entry holds the route name only.
- **Links**: the list page ends with the section "Investments" with one link to `/investments`, "Investment
  overview". It reads no entry for that. The overview links to each fund and to `/` ("All scenarios"). The fund
  page links to `/investments` ("All investments").
- **Forms** for the entries stand on pages of their own that these two link to, with their own paths below
  `/investments` (§ Investment forms, T215, built by T216).

**Handler**, for both routes. The entries are read again on each request, with one call of `list`. The first
row that holds gives the answer:

| Case | Status | Event | Page |
|---|---|---|---|
| `list` gives an error, of any kind | 500 | `storage-error` | "The investments are not available." |
| `readInvestments` gives `stored-invalid` | 500 | `investments-error` | "The stored investment entries cannot be used, so no figure is shown. Nothing was changed." |
| `investment-fund`: no fund that counts has the id, also when it was withdrawn | 404 | null | as for an unknown path, with the logout form |
| `investments`: no fund counts | 200 | null | "No funds are entered yet.", in place of the parts 2 to 4 of § Overview page |
| `investmentOverview` throws a `RangeError` | 200 | null | "Amounts are too large to calculate", see below |
| otherwise | 200 | null | § Overview page or § Fund page |

- The two 500 pages have the title "Error" and the link "All scenarios". Any other exception gives 500 with
  `internal-error` (§ Logging). A `RangeError` is caught from `investmentOverview` only.
- **Amounts too large**: the text stands in place of the parts 2 to 4 of the overview page, or of part 3 of the fund
  page, and the page shows no figure, mark or bar. The overview then has a list of the funds with their links, and
  the fund page still has its three tables, without the column "How it counts". So the user can find the entry that
  is wrong.
- **Independent of the planner**: these routes never call `baseline`, `stored` (T132) or `scenarios`, so they work
  without a baseline that can be read. No other route calls `investmentEntries`, so entries that cannot be read change
  no planner page.

#### Texts for figures

| Figure | Text |
|---|---|
| an amount | `formatMoney`, with øre |
| a gain or loss | `formatMoney`, with `+` (U+002B) in front when it is above 0. 0 is `0,00 kr` |
| a day | as stored, `YYYY-MM-DD` |
| a share | the hundredths of a per cent with two decimals, `,` and U+00A0 `%`: 8 553 is `85,53 %`, 0 is `0,00 %` |
| a share of 0 where the value (of the fund, or of the group) is above 0 | `less than 0,01 %` (U+00A0 before `%`) |

A figure that is not known has one of these texts in its place. It is never 0, `-` or an empty cell:

| Figure | Reason | Text |
|---|---|---|
| paid in, gain | `opening-unknown` | `Unknown: what was paid in for the opening holding is not entered` |
| paid in | `not-entered` | `Unknown: no purchase and no opening holding is entered` |
| gain | `not-entered` | `Unknown: no purchase or opening holding up to the day of the value is entered` |
| value, day, gain, share | `no-value` | `Unknown: no value is entered` |
| gain | `value-before-opening` | `Unknown: the newest value is from before the day of the opening holding` |
| share | `total-zero` | `No share: the total value is zero` |
| a total | `amount` is null | `Unknown for every fund` |

A gain looks the same as a loss apart from its text: no colour and no symbol depends on the sign.

**Marks of a fund**, in this order. `<n movements>` is `1 movement` or, for example, `2 movements`:

| Mark | Shown exactly when | Text |
|---|---|---|
| `before-opening` | the gain has the reason `value-before-opening` | `Outdated value. It is from before the day of the opening holding.` |
| `later` | `later.count` > 0 | `Outdated value. <n movements> after its day: paid in <later.paidIn>, received <later.received>. The value and the gain or loss do not include this.` |
| `covered` | `coveredByOpening` > 0 | `<n movements> on or before the day of the opening holding: part of it, and not counted again.` |

So a fund has one of the first two marks, or both, exactly when its value is `outdated`.

**Marks of the total**. `<names>` are the names of the funds, in the given order, with `, ` between them:

| Mark | Shown exactly when | Text |
|---|---|---|
| `paidIn.without`, `value.without`, `gain.without` | the sum's `without` is not empty and its `amount` is not null | `Without: <names>.` |
| `value.days` | `valueDays` is not null | `Value on <first>.` when both days are the same, else `Values from <first> to <last>, added up as they are.` |
| `value.outdated` | `outdated` is not empty | `Outdated: <names>.` |

**Elements for the tests**: each figure is the whole text of one element with `data-figure="<path>"`, and each
mark that of one with `data-mark="<path>"`. The paths are:
- total: `total.paidIn`, `total.received`, `total.value`, `total.gain`, and the marks `total.<mark>`;
- a fund on the overview: `funds.<fund id>.` and then `paidIn`, `received`, `value`, `day`, `gain`, `share` or
  the mark;
- the fund page: `fund.` and then the same words.

Each path is on a page at most once. These pages have no `data-value`, `data-summary` or `data-live`.

#### Overview page

The title is "Investments". The parts, in this order:

1. The notes, each a paragraph with exactly this text:
   - "This is an overview of what was entered, not financial advice."
   - "A gain or loss here is not a taxable gain and not a yearly return."
   - "The app cannot see that an entry is missing. A missing entry makes the figures wrong."
2. "Total": four figures, "Paid in", "Received", "Value" and "Gain or loss", each with its marks right after it.
   Then the note "A sale or a payout does not lower what was paid in. Each gain or loss is on the day of the
   fund's own value, so the total can differ from value plus received minus paid in."
3. "Funds": a table with one row per fund, in the order of the overview, and the columns "Fund" (the name, as a
   link to its page), "Paid in", "Received", "Value", "Day of the value", "Gain or loss", "Share" and "Notes"
   (the fund's marks, or `None`).
4. "How the value is divided", with "By fund" and "By group" (§ Shares and bars).
5. The link "All scenarios".

The funds are never sorted by an amount: the overview ranks nothing.

#### Shares and bars

- **By fund**: one element with `data-bar="funds.<fund id>"` per fund, in the order of the overview, with the
  text `<name>: <share>`.
- **By group**: the same with `data-bar="groups.<n>"`, where `<n>` is the 0-based place in `groups`. The text is
  `<group>: <share>, value <formatMoney(value)>` when the share is known, and then `, without <names>` when the
  group's `without` is not empty. Otherwise it is `<group>: <text for the reason>`. The group null is called
  "Funds without a group".
- "By group" is left out when no fund has a group: it would repeat the total.
- An element has a bar exactly when its share is known. The bar is drawn as in § Bars and badges, one `svg` with
  `aria-hidden="true"` and no text: a `line` of class `axis` at `0%`, then a `rect` with the classes `bar` and
  `share`, `x="0%"` and as `width` the share itself in per cent, with at most two decimals and no zeros at the
  end: `85.53%`, `100%`, `0%`. A full width is therefore 100 %, on every bar of the page, and nothing is rounded.
- The note above the bars is "Shares of the total value. A full bar is 100 %." (U+00A0 before `%`).
- `.bar.share` has the colour `--scenario`. There is no new colour. The rules for `[data-bar] svg` hold.

#### Fund page

The title is the fund's name. The parts, in this order:

1. The three notes of the overview page, and then `Group: <group>` or "No group".
2. The heading "Figures".
3. "Paid in", "Received", "Value", "Day of the value", "Gain or loss" and "Share of the total value", then the
   fund's marks, then the note "The gain or loss is the value plus what was received minus what was paid in, each
   up to and including the day of the value."
4. "Entries", with the note "Corrected and withdrawn entries are not shown." and three tables, each with its
   heading. In place of an empty table stands the text in the last column:

   | Heading | Rows | Columns | Without a row |
   |---|---|---|---|
   | Opening holding | the opening | "Day", "Paid in" (an amount, or `Unknown: not entered`) | "No opening holding is entered." |
   | Movements | `movements`, in the given order | "Day", "Type" (`Purchase`, `Sale` or `Payout`), "Amount", "How it counts" | "No movements are entered." |
   | Values | `values`, in the given order | "Day", "Value", "How it counts" | "No values are entered." |

5. The link "All investments".

**How it counts**, from the numbers of the overview and without comparing days: the first `coveredByOpening`
movements are `Part of the opening holding`, the last `later.count` are `After the day of the value`, and the
others are `Counted`. This is right because movements are ordered by day, the covered ones are those up to the
day of the opening, and the later ones are among the rest. Without a value there is no later one. Of the values the
last one is `Newest`, and each other is `Not used, a newer one is entered`.

**Both pages**: every table stands in its own `<div class="table-scroll">`, and at 360 CSS pixels the page does
not scroll sideways, as in § Layout. Names and groups are escaped like every other text.

#### Demo with investments

`runDemo` (§ Startup, Demo) has a third source file, `fixtures/planner-web/investments-example.json`:
`{ "_synthetic": true, "documents": [...] }`, with the documents of example J1 in years that have passed (2029
becomes 2024, and 2030 becomes 2025). Without the mark the demo stops with the result 1, as for the other two.
After step 2 the demo opens the new store in its own directory with the key and the constants of step 7 of
`runPlannerWeb`, adds the documents with one call of `add`, and closes the store again. Then step 3 runs. An error
of `openStore` or `add` gives the message `store: <kind>` and the result 1, and the directory is deleted. The key
array is overwritten with zeros as soon as `openStore` has settled. The file is not copied into the directory.
`runPlannerWeb` never adds an entry.

<a id="investment-forms"></a>

### Investment forms (T215)

With these forms the user of the app enters funds and entries by hand (ADR 0023). T215 writes no code; T216 builds this
section (W151 to W161). Correcting and withdrawing an entry has a section of its own (§ Correcting and withdrawing investments, built by
T218), and so has renaming, withdrawing and bringing back a fund (§ Renaming, withdrawing and bringing back a fund, T219). Until that is
built, no page has a form, a link or a text about it.

Each entry is checked by `createInvestmentDocument` (`src/investments/SPEC.md` § Entry rules) and saved with `add` of
`investmentEntries`. Nothing stored is deleted or changed. The forms are plain HTML and need no script. Each form has a page of its own, so the two pages of § Investments still have no form but the logout
form: they get links. ADR 0010, ADR 0013 and ADR 0023 hold unchanged, and there is no new port, host, secret, dependency or
config option.

```ts
/** T215: `PlannerWebDeps` also has this required field. Fields not shown are unchanged. */
export type PlannerWebDeps = {
  // ...
  /** The current calendar day in `sync.timezone`, worked out again at each call. */
  readonly today: () => IsoDate;
};
```

- **The current day**: `run.ts` passes `() => dayIn(io.now(), config.sync.timezone)`, with the `dayIn` of `day.ts`. The handler
  calls `today` once in each POST that reaches step 6 of § Saving, and in no other request. A test of the handler passes a
  function with a fixed day, and a test of `runPlannerWeb` sets `io.now`. When `dayIn` throws (a clock outside 1970 to 9999), the
  answer is 500 with `internal-error`, and nothing is saved.
- `index.ts` exports nothing new. `RouteName` gets the names of § Form routes, and `LogEvent` gets nothing.
- Two constants in `limits.ts`, technical limits and no facts: `INVESTMENT_ID_BYTES` = 16 and `EARLIEST_ENTRY_DAY` = `"1900-01-01"`.

#### Form routes

Each path has a GET for the form and a POST for saving:

| Routes (GET, POST) | Path | Form |
|---|---|---|
| `investment-fund-form`, `investment-fund-add` | `/investments/new-fund` | A new fund |
| `investment-entry-form`, `investment-entry-add` | `/investments/funds/<fund id>/enter/<kind>` | A new entry. `<kind>` is `opening`, `purchase`, `sale`, `sale-in-full`, `payout` or `value` |

- `<fund id>` has the form of § Investment routes. Any other shape or kind is an unknown path: 404, `unmatched`.
- Another method gives 405 with `Allow: GET, POST` and the GET route.
- No fund id can equal a part of these paths: an id stands only right after `/funds/`, and every form of a fund is a level below it.
- The query string has no meaning. A log entry has the route name only, so neither the kind nor the day is in it.

**Links**:
- Overview page: "Add a fund" to `/investments/new-fund`, right before "All scenarios", also when no fund counts or amounts are too
  large.
- Fund page: after the three tables the heading "Add an entry" with the links "Opening holding" (only when no opening counts),
  "Purchase", "Sale", "Sale in full", "Payout" and "Value", right before "All investments", also when amounts are too large.

#### Form fields

| Form | Fields that the user fills in | Hidden fields |
|---|---|---|
| new fund | `name`, `group` | `fund_id`, `revision` |
| opening, value | `day`, `amount` | `revision` |
| purchase, sale, sale in full, payout | `day`, `amount` | `movement_id`, `revision` |

Each form also has `csrf`. Every field that is typed has a label and `autocomplete="off"`. The labels are `Name`, `Group`, `Day` and
`Amount`, the words with which the messages name the fields. In a new form these fields are empty: no day and no amount is suggested.

- **New ids**: the GET of a form with `fund_id` or `movement_id` makes the id, the lower-case hex of
  `randomBytes(INVESTMENT_ID_BYTES)`, so 32 characters. The user never sees or types an id. A refused form keeps its id.
- **`revision`** is the number of stored documents when the form was opened, as digits. Entries are only added, so the documents
  after that number are exactly those that were saved since. A refused form keeps the `revision` that was posted, never a newer one.
- **`day`** is an `input type="date"`, which sends `YYYY-MM-DD`; in a browser without it the user types that form. The server removes
  white space at both ends and accepts only a valid calendar date `YYYY-MM-DD` that is not before `EARLIEST_ENTRY_DAY`. A browser can
  send the year `0030` when only two digits are typed [L], and that must not be saved unseen. This is a rule of the forms, not of the
  entries.
- **A valid calendar date** is the same for the forms as in rule 6 of `src/investments/SPEC.md` § Entry rules. That module exports no check
  for it and stays unchanged, so this module has a small one of its own, which the plan designs. The approved tests stay as they are:
  only `run.ts` imports `day.ts`, no file but the entry files has `new Date`, and no number in the code equals a value in `data/` (W1), which
  today also rules out a leap-year rule with the number 4. Comparing `Date.UTC` of the day with that of the first day of the next month
  needs none of these.
- **`amount`** is in kroner, in an `input type="text"` with `inputmode="decimal"`. The server removes white space at both ends, and the
  rest must match `^(?:[0-9]{1,12}|[0-9]{1,3}(?:[ \u00A0\u202F][0-9]{3}){1,3})(?:[.,][0-9]{1,2})?$`. Then `parseMoneyInput`, which is
  unchanged, reads it. So a comma and a point both stand before decimals, and a space stands only between groups of three digits. What
  can be read in two ways is refused and never guessed: `1.000`, `1,000`, `1.000,00` and `12 34`. There is no sign and no currency.
- **An empty amount** of an opening means that what was paid in is not known. In every other form it is refused, and never read as 0.
- **`name`** and **`group`** go to `createInvestmentDocument` as typed. A group that is empty after `trim` means no group.

Each form has one note with exactly this text:

| Form | Note |
|---|---|
| new fund | "Funds with the same group are added up together. The group can be empty." |
| opening | "What was paid in for the holding as it was at the end of the day. Leave the amount empty if it is not known." |
| purchase | "What was paid, with the fee. Use the day from which the provider shows it in the holding." |
| sale | "What was received, after the fee. Use the day from which the provider shows it in the holding." |
| sale in full | "Use this when nothing is left of the fund. It saves the sale and a value of 0 on the same day." |
| payout | "Money that was paid out from the fund. What stayed in the fund is no payout." |
| value | "The value of the whole holding at the end of the day." |

- **Titles**: "Add a fund"; "Add: <link text of the kind>", with the texts of **Links** above.
- The form of an entry has a line `Fund: <name>` and ends with the link "Back to the fund". That of a new fund ends with "All investments".
- **Button**: "Save".

**GET of a form** calls `list` once and never `add`. An error of `list` and `stored-invalid` are answered as in § Investment routes.
It is 404, as for an unknown path and with the logout form, when the fund in the path does not count. Otherwise it is 200 with the
form, for an opening also when one counts already. The event is null for both.

#### What each form saves

| Form | Documents, added with one call of `add` |
|---|---|
| new fund | the `fund` with the name and the group |
| opening | the `opening` |
| purchase, sale, payout | the `movement` with that type and the `movement_id` |
| sale in full | the `movement` of type `sale`, then the `value` 0 of the same fund and day |
| value | the `value` |

The **keys** of a form are those of its documents (`src/investments/SPEC.md` § Stored documents).

**A sale in full** is a sale after which nothing is left. The app does not check whether a later value or purchase is there; the fund
page shows which value is the newest. When another value than 0 counts for that day, the form is refused, because entering never
replaces an entry. The sale can then be entered as a sale, and the value is corrected with the form of § Correction routes.

#### Saving

After the checks of § Request pipeline (host, route, session, body, CSRF), a POST goes through these steps. The first one that holds
gives the answer. `list` is called once, and `add` only when none of steps 1 to 9 holds.

| Step | Case | Status | Event | Answer |
|---|---|---|---|---|
| 1 | `list` gives an error | 500 | `storage-error` | as in § Investment routes |
| 2 | `readInvestments` gives `stored-invalid` | 500 | `investments-error` | as in § Investment routes |
| 3 | The path has a fund that does not count | 404 | null | as for an unknown path, with the logout form |
| 4 | `revision` does not match `^(?:0\|[1-9][0-9]{0,8})$`, or `fund_id` or `movement_id` does not match `^[0-9a-f]{32}$` | 422 | null | Page "Not saved": "The form was not complete, so nothing was saved. Open it again." |
| 5 | A day or an amount cannot be read | 422 | null | The form again, with a message for each such field |
| 6 | `createInvestmentDocument` refuses a document, checked in their order | 422 | null | The form again, with the message for the first failure |
| 7 | What the form would save counts already (below) | 303 | null | as after saving |
| 8 | The entry was changed since the form was opened (below) | 409 | null | Page "Not saved": "This entry was changed after the form was opened, so nothing was saved. Look at what counts now, and open the form again." |
| 9 | Another entry counts where the form enters one (below) | 422 | null | The form again, with its message |
| 10 | `add` gives an error | 500 | `storage-error` | Page "Error": "The entry could not be saved. Nothing was stored. Go back and send the form again." |
| 11 | `add` is `ok` | 303 | null | `location` below |

- **Step 6** uses the same `current` for both documents of a form: the rules use only its funds, and neither document changes one.
- **Step 7** compares the documents of step 6 with what counts. A document counts already when what counts for its key is equal in
  every field. The step holds when this is so for every document of the form. It is the answer when the same form is sent twice.
- **Step 8** holds when one of these is true: `revision` is above the number of stored documents; a document after the first
  `revision` ones has one of the keys of the form; any stored document has the new `fund_id` or `movement_id`. So sending an old page
  again never brings back a withdrawn entry or an older content.
- **Step 9** is for an opening, a value and a sale in full. It holds when something else than the form would save counts for the key of
  the `opening` or of the `value`.
- **Two requests at the same moment** can both read before either adds. Both are then saved: the later one counts for an equal key,
  and two funds can have one name (`src/investments/SPEC.md` § Entry rules). Nothing stored is lost. The same
  form sent twice at the same moment gives the same documents twice, which count once.
- The pages "Not saved" and "Error" have no form but the logout form. "Not saved" has the link "Back to the fund" when the fund in the
  path counts, else "All investments". "Error" of step 10 has "All investments".

**`location`** is the page of the fund, also for a new one.

**Messages.** A refused form has "Nothing was saved." and one `li` per message, in the box that the other forms use (`errorList` in
`pages.ts`). The typed text stands in the fields again, escaped. A message names the field and the rule, never what was typed:

| Case | Message |
|---|---|
| an amount that cannot be read, or is empty where it may not be | `Amount: use kroner with at most two decimals, like 1234,50, and only spaces between thousands` |
| `invalid-input` `amount` of a movement | `Amount: it must be above 0 and at most 1 000 000 000,00 kr` |
| `invalid-input` `amount` of an opening or a value | `Amount: it must be at most 1 000 000 000,00 kr` |
| a day that cannot be read or is before `EARLIEST_ENTRY_DAY`; `invalid-input` `day` | `Day: use a day that exists, as YYYY-MM-DD, from 1900-01-01` |
| `day-in-future` | `Day: it must not be after today` |
| `invalid-input` `name` | `Name: use 1 to 100 characters, without line breaks or invisible characters` |
| `name-taken` | `Name: another fund has this name` |
| `invalid-input` `group` | `Group: use at most 100 characters, without line breaks or invisible characters` |
| step 9, an opening | `Opening holding: one is entered already` |
| step 9, a value or a sale in full | `Day: another value is entered for this day` |

`unknown-fund`, and `invalid-input` with the field `id` or `type`, cannot occur in these forms: step 3 has checked the fund, step 4 the
new id, and the path gives the type. The largest amount is `formatMoney(MAX_AMOUNT_ORE)`, so with U+00A0, and is no number of its own in
the code.

**Reading the stored documents**: the page looks at the documents themselves only after `readInvestments` was `ok`, when each one is an
`InvestmentDocument`. It uses only their number and their keys. What counts always comes from `readInvestments`.

#### Existing rules that change

- In § Investments, "The pages only show" still holds for its two pages, which get links. "No other route calls
  `investmentEntries`" now means no route outside § Investments and this section. "`runPlannerWeb` never adds an entry" means not by
  itself: a form does.
- W10 and "GET requests never call `create`, `update` or `remove`" hold for `add` too. W118 and the T141 invariant about `add`
  hold for every request but a POST to a route of § Form routes. W118 says that `list` is called for the two pages of § Investments and
  "for no other" request: each request that reaches the handler of a form route now calls it once too.

<a id="correcting-investments"></a>

### Correcting and withdrawing investments (T217)

With these forms the user of the app corrects or withdraws an entry: an opening, a movement or a value (ADR 0023). T217 writes no code;
T218 builds this section (W162 to W171). Renaming, withdrawing and bringing back a fund is not part of it: that has a section of its own
(§ Renaming, withdrawing and bringing back a fund, T219). The entries do not need it. No page can withdraw a fund before that is built, but
a stored list can hold a withdrawn fund, and the rules below cover it.

The section builds on § Investment forms, and its rules hold here too unless this section says otherwise. A correction or a withdrawal is a
new document that counts instead of the older one (`src/investments/SPEC.md` § Stored documents). Nothing stored is deleted or changed.
ADR 0010, ADR 0013 and ADR 0023 hold unchanged.
There is no new port, host, secret, dependency, config option or field of `PlannerWebDeps`. `index.ts` exports nothing new, `LogEvent` gets
nothing, and `RouteName` gets the names below. The pages need no script, and none of them calls `investmentOverview`, so they also work
when amounts are too large to calculate.

#### Correction routes

| Routes (GET, POST) | Path | Form |
|---|---|---|
| `investment-entry-edit-form`, `investment-entry-edit` | `<entry path>` | Correct an entry |
| `investment-entry-withdraw-form`, `investment-entry-withdraw` | `<entry path>/withdraw` | Withdraw an entry |

- `<entry path>` is `/investments/funds/<fund id>/` and then `opening`, `movements/<movement id>` or `values/<day>`. Both ids have
  the form of § Investment routes, and `<day>` matches `^[0-9]{4}-[0-9]{2}-[0-9]{2}$`. Any other shape is an unknown path: 404,
  `unmatched`. A day of that shape that does not exist, such as `2030-02-30`, is a known path, and no entry can have it: 404 with the route.
- **The key of the path** is the key of the entry that the path names (`src/investments/SPEC.md` § Stored documents). That of a movement
  is its id alone, so the fund in the path is not part of it.
- **An entry counts there** when it is among the entries that `readInvestments` gives for the fund in the path. A movement that was
  corrected to another fund no longer counts there, but at its new fund.
- Another method gives 405 with `Allow: GET, POST` and the GET route. The query string has no meaning. A log entry has the route name
  only.

**Links**: on the fund page each of the three tables gets the last column "Change", with the links "Correct" and "Withdraw" of the entry and
a space between them, also when amounts are too large. The overview page gets nothing new.

#### Correction fields

| Form | Fields that the user fills in, in this order | Hidden fields |
|---|---|---|
| correct an opening | `day`, `amount` | `revision` |
| correct a movement | `fund`, `type`, `day`, `amount` | `revision` |
| correct a value | `fund`, `day`, `amount` | `revision` |
| each withdrawal | none | `revision` |

Each form also has `csrf`. The labels are `Fund`, `Type`, `Day` and `Amount`. `revision`, `day` and `amount` are made and read as in § Form
fields. An empty amount means "not known" for an opening, and is refused for a movement and a value.

- **Filled in**: the fields of a correction hold what counts now, an amount as `formatAmount` gives it, and nothing for an opening whose
  amount is not known.
- **`fund`** is a `select` with the funds that count, in their order. The value of an option is the id and its text the name. **`type`** is
  a `select` with `purchase`, `sale` and `payout`, shown as `Purchase`, `Sale` and `Payout`. In an opened form what counts now is selected.
- When a posted fund or type is not one of the options, the form that comes back has one more option, the first, with an empty value and
  the text "Choose a fund" or "Choose a type", and that one is selected. So no other fund or type is chosen unseen, and the posted
  text is not shown.
- Each field has `autocomplete="off"`, a `select` too: otherwise a browser can keep an older choice when the page is loaded again [L].
- **Titles**: "Correct: <kind>" and "Withdraw: <kind>", where `<kind>` is `Opening holding`, `Purchase`, `Sale`, `Payout` or `Value` and is
  that of the entry that counts now, also when another type was typed.
- **Notes**: a correction has the note of its kind in § Form fields, for a movement that of the type that counts now. The form of an
  opening also has the line `Fund: <name>`.
- **Button**: "Save"; "Withdraw" on a withdrawal.
- **Last link**: "Back to the fund".

**GET of a form** calls `list` once and never `add` or `today`. An error of `list` and `stored-invalid` are answered as in § Investment
routes. It is 200 with the form, event null, when the fund counts and the entry counts there. Else it is 404 as for an unknown path, with
the logout form.

#### What each correction saves

| Form | Documents, added with one call of `add` |
|---|---|
| correct an opening | the `opening` |
| correct a movement | the `movement` with the same `movementId` |
| correct a value, same fund and day | the `value` |
| correct a value, another fund or another day | first null for the fund and the day in the path, then the `value` where it belongs |
| each withdrawal | the key of the path with null |

An opening has no field for the fund: when it was entered for the wrong one, it is withdrawn there and entered for the other.

#### Saving a correction

After the checks of § Request pipeline (host, route, session, body, CSRF), a POST goes through these steps. They take the place of the
table in § Saving for these forms. The first one that holds gives the answer. `list` is called once, `add` only when none of steps 1 to 10
holds, and `today` once in each POST that reaches step 7 and in no other.

| Step | Case | Status | Event | Answer |
|---|---|---|---|---|
| 1 | `list` gives an error | 500 | `storage-error` | as in § Investment routes |
| 2 | `readInvestments` gives `stored-invalid` | 500 | `investments-error` | as in § Investment routes |
| 3 | What the path names is not there (below) | 404 | null | as for an unknown path, with the logout form |
| 4 | `revision` does not match `^(?:0\|[1-9][0-9]{0,8})$` | 422 | null | Page "Not saved": "The form was not complete, so nothing was saved. Open it again." |
| 5 | The form is a withdrawal, and the newest stored document with the key of the path has null | 303 | null | as after saving |
| 6 | A day or an amount cannot be read | 422 | null | The form again, with a message for each such field (below) |
| 7 | `createInvestmentDocument` refuses a document, checked in their order | 422 | null | The form again, with the message for the first failure (below) |
| 8 | What the form would save counts already (below) | 303 | null | as after saving |
| 9 | The entry was changed since the form was opened (below) | 409 | null | Page "Not saved", with the text of step 8 of § Saving |
| 10 | A value is moved to a fund and day for which another value counts | 422 | null | The form again, with `Day: another value is entered for this day` |
| 11 | `add` gives an error | 500 | `storage-error` | Page "Error", as in step 10 of § Saving |
| 12 | `add` is `ok` | 303 | null | `location` below |

- **Step 3** holds when the fund in the path does not count, or no stored document has the key of the path. So a form that is sent twice
  is not answered with 404, although the entry no longer counts there.
- **Steps 5 and 8, null.** A document with null counts already when the newest stored document with its key has null. It is not enough that
  nothing counts for the key: a movement can belong to a withdrawn fund. It was not withdrawn itself and comes back with that fund, so
  the page must not answer as if it was withdrawn.
- **Step 8, content.** As step 7 of § Saving. The step holds when each document of the form counts already. So a correction that changes
  nothing gives 303 and adds nothing.
- **Step 9** holds when one of these is true:
  - a. `revision` is above the number of stored documents;
  - b. a document after the first `revision` ones has one of the keys of the form's documents;
  - c. the entry of the path does not count there.

  So sending an old page again never brings back a withdrawn entry or an older content. The rule of § Saving about a new id is not used:
  these forms have none.
- **Steps 6 and 7 show the form again only when it can still be saved.** When a or c holds, or b for the key of the path, the answer is that
  of step 9. Otherwise the page would show a form for an entry that is gone, or ask the user to repair text that can no longer be saved.
- **Step 10** is only for the second document of a value that is moved, and holds when something else than the form would save counts
  for its key. Correcting replaces what counts for the key of the path, so it is never refused for that key.
- **A withdrawal that is refused.** A value with a day after today can neither be withdrawn nor corrected before that day: step 7 refuses
  its null too (`src/investments/SPEC.md` § Entry rules, rule 7). The page comes back with `Day: it must not be after today`. This
  needs a clock that was ahead when the value was entered. Movements and openings have no such rule for null.
- **Two requests at the same moment** can both read before either adds. Both are then saved, and for an equal key the later one counts. A
  value that is moved to two different days in this way counts on both. Nothing stored is lost, and the user can correct it.

**`location`**: for a correction the page of the fund to which the entry belongs after it; for a withdrawal the page of the fund in the path.

The page "Not saved" has the link "Back to the fund" when the fund in the path counts, else "All investments". "Error" of step 11 has "All
investments".

**Messages** are those of § Saving, and two more. With "Nothing was saved." they stand in the same box, and the typed text stands in the fields
again. `revision` is the one that was posted.

| Case | Message |
|---|---|
| `unknown-fund`, and `invalid-input` `id` | `Fund: choose a fund from the list` |
| `invalid-input` `type` | `Type: choose a type from the list` |

**Reading the stored documents**: besides their number and their keys, these forms use whether the newest document for a key has null. What
counts always comes from `readInvestments`.

#### Withdrawing an entry

A withdrawal is saved only from a page of its own, which shows what will no longer count:
- the lines `Fund: <name>`, `Day: <day>` and `Amount: <amount>`, with `formatMoney`, or `Amount: not entered` for an opening whose amount is
  not known. The kind is in the title;
- the note "It will no longer count, and the figures change. It stays stored and is not deleted. To undo this, enter it again."

**A sale with a value of 0 on the same day**: when a value of 0 counts for the fund in the path and the day of the sale, the pages that
correct and that withdraw the sale also have the note "A value of 0 is entered for the same day. If the fund was not sold in full, correct or
withdraw that value too." The app does not do it by itself. A purchase and a payout have no such note.

**An entry that was withdrawn** is not brought back but entered again. A movement then gets a new id. Correcting several entries at once is
not planned.

#### Existing rules that change (T217)

- § Fund page: the three tables get the column "Change", the last one. The note "Corrected and withdrawn entries are not shown." stays.
- § Investment forms: "`today` once in each POST that reaches step 6, and in no other request" is for the forms of that section. Here it
  is step 7.
- What § Investment forms says under **Existing rules that change** about `add` and `list` holds for the routes of § Correction routes too.

<a id="withdrawing-funds"></a>

### Renaming, withdrawing and bringing back a fund (T219)

With these forms the user of the app changes the name or the group of a fund, withdraws a fund, and brings a withdrawn fund back (ADR 0023).
T219 writes no code; a follow-up task builds this section (W172 to W182, § Out of scope).

The section builds on § Investment forms and § Correcting and withdrawing investments, and their rules hold here too unless this section
says otherwise. Each of the three is one new `fund` document that counts instead of the older one (`src/investments/SPEC.md` § Stored
documents). Nothing stored is deleted or changed, and the entries of the fund are not written again. ADR 0010, ADR 0013 and ADR 0023 hold
unchanged. There is no new port, host, secret, dependency, config option or field of `PlannerWebDeps`. `index.ts` exports nothing new,
`LogEvent` gets nothing, and `RouteName` gets the names below. The pages of the forms need no script, and none of them calls
`investmentOverview`, so they also work when amounts are too large to calculate.

#### Fund routes

| Routes (GET, POST) | Path | Form |
|---|---|---|
| `investment-fund-edit-form`, `investment-fund-edit` | `/investments/funds/<fund id>/edit` | The name and the group of a fund; it also brings back a withdrawn fund |
| `investment-fund-withdraw-form`, `investment-fund-withdraw` | `/investments/funds/<fund id>/withdraw` | Withdraw a fund |

- `<fund id>` has the form of § Investment routes. Any other shape is an unknown path: 404, `unmatched`.
- Another method gives 405 with `Allow: GET, POST` and the GET route. The query string has no meaning. A log entry has the route name only.
- **The key of the path** is that of the `fund` document with this id.
- **A withdrawn fund** is one whose newest stored `fund` document has null. An id without a stored `fund` document is no fund at all. In a list
  that `readInvestments` accepts, each withdrawn fund has an older `fund` document with content.
- The page of a fund (§ Fund page) is 404 for a withdrawn fund, as before. Only its `edit` page can be opened.

**Links on the fund page**: "Change name or group" to `edit` and "Withdraw fund" to `withdraw`, in this order and with a space between them, in
one paragraph right after the line with the group, also when amounts are too large.

**Withdrawn funds on the overview page**: when at least one fund is withdrawn, the heading "Withdrawn funds" stands right before "Add a fund".
- Below it stand the note "These funds do not count. Open one to bring it back with its entries." and a list with one link per withdrawn fund
  to its `edit` page. The text of the link is the name in the newest `fund` document of the fund that has content.
- The funds stand in the order in which their ids were first added. Two withdrawn funds can have the same name; each has its own link.
- The part is there also when no fund counts and when amounts are too large. "No funds are entered yet." stays the text when no fund counts.
- It is a list and no table, and has no figure, mark or bar. Without a withdrawn fund neither the heading nor the note is there.

#### Fund fields

| Form | Fields that the user fills in, in this order | Hidden fields | The GET gives 200 when |
|---|---|---|---|
| `edit` | `name`, `group` | `revision` | a stored `fund` document has the id: a fund that counts, or a withdrawn one |
| `withdraw` | none | `revision` | the fund counts |

Each form also has `csrf`. `revision`, `name` and `group` are made and read as in § Form fields, with the labels `Name` and `Group`. A group
that is empty after `trim` means no group.

- **Filled in**: `name` and `group` hold what counts now. For a withdrawn fund they hold what its newest `fund` document with content holds. A
  group that is null is an empty field.
- **Titles**: "Change name or group", also for a withdrawn fund; "Withdraw fund".
- **Note of `edit`**: that of a new fund in § Form fields.
- **Line of `edit`, only for a withdrawn fund**, right before the note: "This fund is withdrawn. Saving brings it back with its entries."
- **Lines of `withdraw`**: § Withdrawing a fund.
- **Button**: "Save"; "Bring back" on the `edit` page of a withdrawn fund; "Withdraw" on a withdrawal.
- **Last link**: "Back to the fund"; "All investments" on the `edit` page of a withdrawn fund.

**GET of a form** calls `list` once and never `add` or `today`. An error of `list` and `stored-invalid` are answered as in § Investment
routes. When the last column of the table does not hold, it is 404 as for an unknown path, with the logout form. The event is null for
200 and 404.

#### Saving a fund

| Form | Document, added with one call of `add` |
|---|---|
| `edit` | the `fund` with the id of the path, the name and the group |
| `withdraw` | the `fund` with the id of the path and null |

After the checks of § Request pipeline (host, route, session, body, CSRF), a POST goes through these steps. They take the place of the
table in § Saving a correction for these forms. The first one that holds gives the answer. `list` is called once, `add` only when none of
steps 1 to 8 holds, and `today` once in each POST that reaches step 6 and in no other: a fund has no day, but
`createInvestmentDocument` asks for it.

| Step | Case | Status | Event | Answer |
|---|---|---|---|---|
| 1 | `list` gives an error | 500 | `storage-error` | as in § Investment routes |
| 2 | `readInvestments` gives `stored-invalid` | 500 | `investments-error` | as in § Investment routes |
| 3 | No stored `fund` document has the id of the path | 404 | null | as for an unknown path, with the logout form |
| 4 | `revision` does not match `^(?:0\|[1-9][0-9]{0,8})$` | 422 | null | Page "Not saved": "The form was not complete, so nothing was saved. Open it again." |
| 5 | The form is `withdraw`, and the fund is withdrawn | 303 | null | as after saving |
| 6 | `createInvestmentDocument` refuses the document | 422 | null | The form again, with the message (below) |
| 7 | The form is `edit`, and the fund counts with the same name and the same group | 303 | null | as after saving |
| 8 | The fund was changed since the form was opened (below) | 409 | null | Page "Not saved", with the text of step 8 of § Saving |
| 9 | `add` gives an error | 500 | `storage-error` | Page "Error", as in step 10 of § Saving |
| 10 | `add` is `ok` | 303 | null | `location` below |

- **Step 3** does not ask whether the fund counts. So a withdrawal that is sent twice, and a form that brings a fund back, are not answered
  with 404.
- **Step 6** can hold for `edit` only, for its name or its group. For `withdraw` the fund counts once step 5 is passed, and no rule refuses it then. So the
  page of `withdraw` never comes back with a message.
- **Step 6 shows the form again only when it can still be saved.** When step 8 would hold, the answer is that of step 8.
- **Step 7** compares the document of step 6, whose name and group have no white space at the ends, with what counts.
- **Step 8** holds when `revision` is above the number of stored documents, or when a `fund` document with the id of the path stands after the
  first `revision` ones. So sending an old page again never brings back a withdrawn fund or an older name, and never withdraws a fund that was
  brought back since. That the fund does not count is no reason of its own: the `edit` form of a withdrawn fund must be saved.
- **Two requests at the same moment** can both read before either adds. Both are then saved, and the later one counts. Two funds can then have
  one name (`src/investments/SPEC.md` § Entry rules). Nothing stored is lost. While two funds that count have one name, `edit` of either is refused with
  the message for the name until the user types another one, also when only the group was changed.

**`location`** is the page of the fund after `edit`, and `/investments` after `withdraw`.

The page "Not saved" has the link "Back to the fund" when the fund counts, else "All investments". "Error" of step 9 has "All investments".

**Messages** are the three of § Saving for the name and the group: `invalid-input` `name`, `name-taken` and `invalid-input` `group`. With
"Nothing was saved." the message stands in the same box. The typed text stands in the fields again, escaped, `revision` is the one that
was posted, and the title, lines, note, button and last link are those of the form as it was opened.

**Reading the stored documents**: besides their number and their keys, these forms and the part "Withdrawn funds" use whether the newest `fund`
document of an id has null, and the name and the group in its newest one with content. What counts always comes from
`readInvestments`.

#### Withdrawing a fund

A withdrawal is saved only from its page, which shows, in this order:
- the line `Fund: <name>`;
- the line `<n entries> will no longer count with it.`, where `<n entries>` is `1 entry` or, for example, `2 entries`. It is the number of the
  entries that count for the fund now: its opening, its movements and its values. Without any, the line is "It has no entries." instead;
- the note "The fund and its entries stay stored and are not deleted. To undo this, open it under Withdrawn funds on the overview."

An entry that is saved for the fund after this page was opened does not stop the withdrawal: step 8 looks only at the fund itself. The
entry stays stored and comes back with the fund.

#### Bringing back a fund

The user opens the fund under "Withdrawn funds" and sends its `edit` form, unchanged or with another name or group.
- Every entry of the fund that was not withdrawn itself counts again, and the fund has its old place among the funds.
- An entry that was withdrawn itself stays withdrawn. A movement that was corrected to another fund stays there.
- When another fund that counts has the name by now, the form is refused with `Name: another fund has this name`, and the user types
  another name. The name of a fund that is withdrawn can be given to another fund.

#### Existing rules that change (T219)

- § Overview page: the part "Withdrawn funds" stands between its part 4, or what stands in place of the parts 2 to 4, and the link "Add a fund".
- § Fund page: the paragraph with the two links stands at the end of its part 1, after the line with the group.
- § Investments: "Every figure comes from `readInvestments` and `investmentOverview`" still holds. The names under "Withdrawn funds" are no
  figures, and come from the stored documents.
- § Correcting and withdrawing investments: "Reading the stored documents" there is for the forms of that section.
- What § Investment forms says under **Existing rules that change** about `add` and `list` holds for the routes of § Fund routes too.

<a id="baseline-from-stored-data"></a>

### Baseline from stored data (T132)

Specified in T132, built by T174. The page can use the baseline that `src/planner-baseline` builds from the
stored records, the entered loan balances, the rules in the config and the **baseline file** (§ Baseline
document). It shows where each number comes from, which day or months it is from, and what is missing. "Item"
means one entry of a list of the `Plan`.

**Which baseline is used** [U: decision]:

| Config | Baseline |
|---|---|
| no `planner_web.stored_baseline` | the baseline file alone. Pages, answers, log and startup are exactly as before T132, also when the config has the section `planner_baseline` |
| with `planner_web.stored_baseline`, also as `{}` | stored data together with the baseline file |

- `planner_web.baseline_path_ref` stays required, and the document stays version 1. With stored data the file
  holds what the records cannot give (`src/planner-baseline/SPEC.md` § Where each part comes from). It can be
  five empty lists.
- With stored data a missing or broken file is still an error, never read as "nothing entered": the budget
  could otherwise look better because a cost entered by hand is gone.
- When the stored data cannot be used, the page shows the error. It never goes on with the file alone.

#### Port and types (T132)

The page gets the stored part as a function, so only `run.ts` imports `src/planner-baseline`. The types stand
in `types.ts` and are not exported from `index.ts`. `BaselineMonths`, `RecordTotals`, `BaselineNote`,
`BaselineItem`, `AbsentItem` and `BaselineRest` are declared there again with the shape they have in
`src/planner-baseline/SPEC.md` § Public API, as store's ports are. So are the types they use: `Month`, `BaselineList`,
`NoDebtReason` and `RecordSum`. The rate of a loan in `BaselineItem` is written out
there too (the shape of `ResolvedRate` of `src/loans`), because this module does not import `loans`. Its label is written
as `"V" | "L" | "U" | "?"`, because only `run.ts` imports `facts`.

```ts
/** Why there is no baseline although the file was fine. `id` is an id from the config or the baseline file. */
export type StoredBaselineProblem =
  // `BaselineDataError`, the error of `readBaselineData`
  | {
      readonly kind: "storage" | "stored-invalid";
      readonly part: "imported-day" | "records" | "loan-balances" | "card-balance";
      readonly id: string;
    }
  // `BaselineBuildError`
  | { readonly kind: "reserved-id" }
  | { readonly kind: "manual-history-empty"; readonly id: string }
  | { readonly kind: "amount-out-of-range" };

/** The answer of `buildBaseline`, with what the page needs to show it. Financial data: never logged. */
export type StoredBaselineView = {
  readonly plan: Plan;
  readonly months: BaselineMonths;
  readonly items: readonly BaselineItem[];
  /** `label` is the rule's label, or the loan's nickname. */
  readonly absent: readonly (AbsentItem & { readonly label: string })[];
  readonly historyMonths: number | null;
  readonly rest: BaselineRest | null;
  /** `days` is `old_after_days`. A day before `oldBefore` (`YYYY-MM-DD`, today minus `days`) is old. */
  readonly age: { readonly days: number; readonly oldBefore: string };
  /** (T175) One per configured credit card, in config order; empty without one. For show only, never in `plan` (§ Card balances). */
  readonly cards: readonly ShownCard[];
};

/** Builds the baseline from the stored data and the parsed baseline file. Only reads. */
export type StoredBaselineSource = (
  manual: Plan,
) => Promise<MoneyResult<StoredBaselineView, StoredBaselineProblem>>;

// PlannerWebDeps gains one optional field:
//   /** Absent: the baseline file is the whole baseline. */
//   readonly stored?: StoredBaselineSource;
```

`readBaselineData`, `baselineDebts` and the kinds and parts of the read error are those of
`src/planner-baseline/SPEC.md` § Reading and debts (T171).

#### Startup and reading (T132)

Only step 8 of § Startup changes, and only with `stored_baseline`: `run.ts` also gives `createPlannerWeb`
the function `stored`. `settingsFromConfig` keeps its result; `run.ts` reads the option itself, as it does
`access_link_file`. No stored data is read during the start, so a problem with it never stops the start.

Each call of `stored` does this, in order:
1. `today` is `dayIn(now(), sync.timezone)`, and `oldBefore` is `daysBefore(today, old_after_days)` (below).
2. `readBaselineData(store, config)`. An error ends the call. Its `cards` go to the view only (§ Card balances).
3. `baselineDebts(config.loans, data.loans, facts, today)`, with the facts that step 5 of § Startup loaded.
4. `buildBaseline` with these, the config and `manual`. An error ends the call.

What one of these functions throws is not caught here: it is an exception from `stored` (§ Errors and log). An example is a
clock outside the years 1970 to 9999 (`dayIn`, below). A booked record without a booking day is no such example:
`readBaselineData` refuses the stored record first, so the page shows the `stored-invalid` line (`records`).

**The day** is worked out in a new internal file, `day.ts`, which only `run.ts` and tests import. No index file that
`run.ts` may import gives such a function, and this module may not import `alerts` or `ingest`, which have one of their
own [V: read in the code].

```ts
// day.ts

/** The calendar day in `timezone` at `now`, in milliseconds since the epoch. Reads no clock. */
export function dayIn(now: number, timezone: string): IsoDate;

/** The day that is `days` calendar days before `day`. */
export function daysBefore(day: IsoDate, days: number): IsoDate;
```

- Both use `Intl.DateTimeFormat` with the Gregorian calendar and Latin digits, on a number of milliseconds. `daysBefore`
  gets that number from `Date.UTC` and formats it in UTC, so a change of the clock has no effect. Neither needs `new Date`,
  which stays forbidden outside the entry files, or `Temporal`, which has no types here (`tsconfig.json`) [V: tried in the
  pinned Node.js on 2026-12-28].
- `day.ts` is the only file of the module with `Intl`. Amounts are still never formatted with it.
- `dayIn` throws `RangeError`, with a message that holds no value, when the day is not in the years 1970 to 9999. The page
  then answers 500, as for any exception from `stored`. Config has checked the time zone already.

Per request that needs the baseline (the same requests as today):
- The file is read and parsed first. Only when `parseBaseline` accepts it, `stored` is called, once.
- The plan of the answer is used everywhere the file's plan is used today: the evaluation, the change forms and their
  targets, the ids for added items, the edits, the previews and the fingerprint.
- Where an older section of this SPEC speaks of the baseline, the parsed baseline or a baseline that `parseBaseline`
  accepts, it means the plan of this answer, and a baseline error is also one of § Errors and log below.
- Nothing is kept between requests. A new import, a new loan balance and a changed file show at the next page
  load, without a restart. A change to the config needs a restart, as today.
- The repairs of § Routes call neither the file nor `stored`.
- Nothing is written to the store, also on a GET.

**While an import writes to the same store**: a store call waits at most `STORE_BUSY_TIMEOUT_MS` for the lock and
then gives `storage`. The page does not try again by itself. The scenarios are in the same store and are read
first: `list` on the list page, `get` on every other route that needs the baseline (§ Routes, Order of checks).
The baseline file and `stored` come after that. So the answer depends on which call meets the lock:

| The lock stops | Answer |
|---|---|
| the scenario read | as before T132: 500 with the event `storage-error`, "The scenarios are not available." on a page, and `refused` `internal` from a JSON route. The baseline file is not read and `stored` is not called |
| a read in `stored`, because the lock began after the scenario read | the `storage` line of § Errors and log, with its statuses and the event `baseline-error` |
| the write of `edits` or `change-add`, after both reads | as before T132: 500 with the event `storage-error`, and nothing is written |

When the lock is gone, the next load works. The reads of one request are not one transaction, so an import between two of them can give a page that has the new records of
one account but not yet those of another; one side of a transfer can then count as spending until the next page load.
`src/planner-baseline` reads the imported day before the records, so no month counts as complete too early.

#### Errors and log (T132)

These are the problems that `stored` gives. A `storage` error of the scenario repository is not one of them: it
keeps its 500 and `storage-error` (§ Routes). The problems are baseline errors like those of § Pages: the same statuses (200 on the list, compare and
change-form pages, 422 where a write or a preview needs the baseline), the same event `baseline-error`, and in
the JSON routes `baseline-error` with the same line. Repairs work. No new event, key or status is added.

| Problem | Line |
|---|---|
| `storage` | `Stored data could not be read (<part> of <id>). Reload the page to try again.` |
| `stored-invalid` | `Stored data is not valid (<part> of <id>)` |
| `reserved-id` | `Baseline file: the category id unsorted is reserved` |
| `manual-history-empty` | `Baseline file: the category <id> has no past months` |
| `amount-out-of-range` | `Amounts are too large to calculate` |

`<part>` is `imported day`, `records`, `loan balances` or `card balance`. An exception from `stored` gives 500
with the event `internal-error`, as any other.

#### What the pages show (T132)

Everything here is there only with a `StoredBaselineView`. It is HTML from the server, without a script. All
amounts are `formatMoney`, that of a card balance without its `-` (T175, § Card balances), and all rates `formatPercent`. Days are shown as `YYYY-MM-DD` and months as `YYYY-MM`.
The page compares days and months as texts to find what is old. It adds up nothing. No text of a bank is there, because the view has none.

**The source block** is `<div data-baseline-sources>` with these parts, in this order:

1. **Months**, one paragraph:

   | `months` | Text |
   |---|---|
   | `counted` | `Months used: <months, joined by ", "> (<number of months> of <wanted> wanted).` |
   | `none`, `no-account` | `No months used: no account is on budget.` |
   | `none`, `not-imported` | `No months used: an account on budget has not been imported.` |
   | `none`, `no-whole-month` | `No months used: no whole month has been imported.` |

   When the newest month is old, ` The newest month is older than <days> days.` follows. When `historyMonths` is
   smaller than the number of months, ` Past spending uses only the newest <historyMonths>, because a category
   entered by hand has no more.` follows.
2. **Items**, a table in a `<div class="table-scroll">`, with the columns Item, Amount, Source, Day or months
   and Notes. It has one row per entry of `items`, in that order, with `data-item="<list>.<id>"`. Each cell is
   described below. A row with the label `Spending without a rule` is the spending that fits no rule.
3. **Not in the baseline**, a list with one line per entry of `absent`: `<label>: <reason>`. Left out when
   `absent` is empty.
4. **Stored money that is in no item**, a list. Left out when `rest` is null.
5. **Card balances** (T175), a list. Left out when `cards` is empty (§ Card balances).

Cells of an item. The label and the amount are those of the plan's item at the same place, since `items` has the order of the
plan. They are not looked up by id: `parseBaseline` accepts a file with the same id twice, and the list page then shows both
rows, while the planner refuses the plan on the compare page.

| Item in list | Text of Amount |
|---|---|
| `incomes` | the net amount and ` a month`, or the gross amount and ` a month before tax` |
| `debts` | the balance |
| `fixedCosts` | the monthly amount and ` a month` |
| `categories` | each amount of `pastMonthly`, joined by `; ` |
| `borrowers` | `<gross yearly income> a year, other debt <other debt>` |

The Item cell is `Income`, `Debt`, `Fixed cost`, `Category` or `Borrower`, then `: ` and the label; for a
borrower, which has no label, the id.

| Origin | Source | Day or months |
|---|---|---|
| `manual` | `Entered by hand` | `no day` |
| `records`, `average` | `Stored records, average` | the months of `stored` |
| `records`, `newest` | `Stored records, newest month` | the month of `stored` |
| `records`, `each-month` | `Stored records, each month` | the newest `historyMonths` months of `stored`, so one per amount |
| `loan`, rate from the config | `Entered loan balance, rate <rate> from the config` | `balanceDay` |
| `loan`, rate from a fact | `Entered loan balance, rate <rate> from <fact id> [<label>]` | `balanceDay` |

- Months are joined by `, `. The label of a rate is shown as it is stored, never as another one.
- An old `balanceDay` is followed by `, older than <days> days`.

Notes has these texts, joined by `; `, and is empty without any:

| When | Text |
|---|---|
| `manual` with `stored` | `stored records of the rule with this id: ` and per month `<month> <total>`, joined by `, ` |
| `no-records` | `no record fits the rule` |
| `none-in-newest-month` | `no record in the newest month` |
| `raised-to-zero` | `a month where more came back than was paid counts as 0` |
| `fits-several` | `some records also fit another rule` |

| Reason in `absent` | Text |
|---|---|
| `no-balance` | `no loan balance is entered` |
| `paid-off` | `paid off` |
| `no-rate` | `no rate is known for today` |
| `term-ended` | `the term has ended` |
| `no-schedule` | `the balance, rate and payment give no payment plan` |
| `no-months` | `no months to use` |
| `only-special-months` | `only holiday-pay and half-tax months` |

Lines of part 4, in this order. `<n>` and `<sum>` are `records` and `amount`, and `1 records` is written `1 record`:
- `Money in without a rule or in doubt, not counted as income: ` and per month of `months` `<month> <amount>`, joined by `, `;
- `Transfers between accounts: <n> records, <sum>`, and when `fitsRule` is above 0 `; <fitsRule> of them also fit a rule`;
- `Payments on loans: <n> records, <sum>`;
- per entry of `doubtful`: `In doubt, ` and the reason, then `: <n> records, <sum>`. The reasons are `may be loan
  payments` (`unclear-loan`), `payments on a loan that is not in the baseline` (`loan-without-debt`) and `may be transfers`
  (`ambiguous-transfer`). After the last one, a paragraph: `Money out in doubt counts as spending. Money in in doubt counts nowhere.`

**What is old** [U: decision]: a loan balance is old when its day is before `oldBefore`. The newest counted
month is old when its last day is before `oldBefore`, which is when it is before the month of `oldBefore`.
Items from records are not marked one by one, since the months line covers them. An item entered by hand has no day, so the page
cannot tell its age, and says `no day`. For a card balance (T175), see § Card balances.

**Places**:

- **List page**: the status is `Baseline loaded from stored data and the baseline file` instead of `Baseline
  loaded`. Right after it comes the source block, under the heading "Where the baseline comes from".
- **Compare page**, on every compare page whose baseline has no error, so also with a planner error and after a
  refused write:
  - Right after the disclaimer, `<p class="note" data-baseline-note>` with `The baseline is built from stored data and
    the baseline file.` When something needs a look, ` Some of it is old, missing or in doubt. See "Where the baseline comes
    from" below.` follows. That is when a loan balance or the newest month is old, `months` is `none` or has fewer months than wanted,
    `absent` has a reason other than `paid-off`, or `doubtful` is not empty.
  - Between "Interest deduction" and "Rename", a section with the heading "Where the baseline comes from" and one closed
    `details` with the `summary` "Sources of the baseline" that holds the source block.
- No other page and no answer of the JSON routes shows it.

No element of this section has a `data-value`, `data-summary` or `data-live`, so the rules for these stay as they are.

<a id="card-balances"></a>

#### Card balances (T175)

Specified in T175, to be built by T176. With a baseline from stored data, the source block also says for each configured
credit card what the bank says is owed and on which day that was fetched, or why it is not known. The user of the app can compare it
with a credit line entered by hand; the app compares nothing and makes no debt from it.

**Types.** `types.ts` declares `CardBalance` again, with the shape it has in `src/planner-baseline/SPEC.md` § Reading and debts, and
adds `ShownCard`. Neither is exported from `index.ts`.

```ts
/** What the bank says is owed on a card. `day` is the day on which it was fetched. `owed` below 0: the bank owes the user of the app. */
export type CardBalance =
  | { readonly kind: "balance"; readonly accountId: string; readonly day: IsoDate; readonly owed: Money }
  | {
      readonly kind: "unknown";
      readonly accountId: string;
      readonly reason: "not-configured" | "balance-includes-pending" | "no-balance";
    };

/** A card balance as the page shows it. `label` is the `nickname` of the account, `onBudget` its `on_budget`. */
export type ShownCard = CardBalance & { readonly label: string; readonly onBudget: boolean };
```

`run.ts` makes `cards` of the view from `cards` of `readBaselineData`: the same entries in the same order, each with the
`nickname` and `on_budget` of the account with that id in the config. An id that is not in the config cannot come from
`readBaselineData`; it would be an exception from `stored`. `cards` is an argument of neither `baselineDebts` nor `buildBaseline`.

`cards` is a required field, so that `run.ts` cannot leave it out unnoticed. Until `run.ts` fills it in, a required field would fail the type check, so in the
interface stub of the tests phase of T176 the field is optional (`cards?:`). The implement phase makes it required, and W149 checks that (T176).

**The part** is the last one of the source block, on the list page and the compare page alike:
`<div data-baseline-cards>` with the heading `Card balances`, at the level of the headings of parts 3 and 4, then the paragraph below, and
then a list with one `<li data-card="<accountId>">` per entry of `cards`, in that order. With an empty `cards` the whole `div` is left out.

> What the bank says is owed on each credit card. No card balance is in the plan, because the purchases on a card that is on budget
> count as spending already.

The line of a card is `<label>: ` and then these texts, one directly after the other:

| # | When | Text |
|---|---|---|
| 1 | `owed` above 0 | `you owe <amount>, balance fetched <day>` |
| | `owed` is 0 | `nothing is owed (<amount>), balance fetched <day>` |
| | `owed` below 0 | `the bank owes you <amount>, balance fetched <day>` |
| | `not-configured` | `balance not known, because the config does not say how to read it` |
| | `balance-includes-pending` | `balance not known, because what the bank gives includes items that are not booked yet` |
| | `no-balance` | `balance not known, because no balance that can be used is stored` |
| 2 | `balance`, and `day` is before `oldBefore` | `, older than <days> days` |
| 3 | `onBudget` is false | `; this card is not on budget, so its purchases do not count as spending` |

- `<amount>` is `formatMoney(owed)` without its `-`. The words say who owes whom, so no line has a sign. This is work on the text, as in
  `formatKroner`; nothing is calculated.
- A balance that is not known never has an amount or a day, also not 0 or `-`.
- **Old** is the same rule as for a loan balance, with the same option `old_after_days` [U: decision]. A balance that is not known is never marked old.
- Text 3 is there because the reason in the paragraph does not hold for such a card: only records of accounts on budget are counted
  (`src/planner-baseline/SPEC.md` § Months that count). Without it the user of the app could think that the purchases are in the plan [U: decision].
- The nickname is shown whole and escaped, as that of a loan. Two cards with the same nickname are told apart only by their order and `data-card`.

**The note on the compare page** does not change. An old or unknown card balance, or a card that is off budget, does not give its second
sentence, because the note is about the numbers that are calculated with [U: decision].

**What the cards never change**:
- The plan, the results, the forms, the fingerprint and the JSON answers. When an import changes only a card balance, `live.baseline` stays the same, and
  the new balance shows at the next page load.
- The errors: a card balance that cannot be read, or is not valid, is a problem of the whole baseline with its line in § Errors and log, as
  before. No card is shown then. A balance that is not known is no error.
- The log: no label, id, day or amount of a card is in it.
- A page without `stored`: it has no source block and so no cards, whatever the config says.

**Existing rules and approved tests that change (T175).** Found by searching the SPECs, the `CLAUDE.md` files, the tests and the helpers for
`StoredBaselineView`, the source block, the cards, `old_after_days`, `formatMoney` and the rules on signs. The rules in the SPECs are amended in T175
already. The tests phase of T176 changes the helper file as the first two rows say, and nothing else in it:

| What | Why it is wrong then | Amendment |
|---|---|---|
| `viewOf` and `viewOfPlan` in `tests/helpers/planner-web-stored.ts` | their views have no `cards` | `cards: []`; the views made from them get it too |
| `sourceBlock` in the same file | `lines` has every `li` of the block, and `after` every later paragraph | both leave out what is in `data-baseline-cards`, and a new field `cards` has the text of each `data-card` |
| the comment of `old_after_days` in `src/config/types.ts`, and the same one twice in `src/config/SPEC.md` | it names only a loan balance and the newest month | `A loan balance, a card balance on the planner page, or the newest month used, …`; the SPEC is amended in T175, the comment in the code in the implement phase of T176 |
| § Scenario page, the table "Where each form is used" | the source block has only `formatMoney` | a row of its own for a card balance |
| § Scenario page, the rule on signs below that table | a negative amount that is not a difference has `-` | a card balance is an exception |
| § What the pages show, the first paragraph | all amounts are `formatMoney` | that of a card balance is without its `-` |
| § What the pages show, What is old | it names only a loan balance and the newest month | it refers to this section for a card balance |
| § What the pages show, Places, the note | "a balance" that is old could also be that of a card | "a loan balance" |
| § Invariants, the one on every money value | an amount in the source block is `formatMoney` | that of a card is without its `-` |

No approved test changes. These were looked at, all in `src/planner-web`:
- `planner-web.stored-sources.test.ts` (W133 to W135) and `planner-web.stored-compare.test.ts` (W136 to W138): their views have no card, so every row, line and note
  is as before. "The block is the one of the list page" compares the block of two pages and also holds with cards.
- `planner-web.stored-properties.test.ts`: the number of lines in the first invariant holds with `cards: []`. The list of types that are mutually
  assignable stays as it is; W149 checks `CardBalance` in a test of its own.
- `planner-web.stored-errors.test.ts` has the two lines with `card balance` already. The invariant on writes in `planner-web.stored-startup.test.ts`
  allows `imports.balances` already. The accounts of its setup have no credit card.
- `planner-web.exports.test.ts`: no new import, no new export and no new name from `core`.
- `planner-web.formatting.test.ts`: `formatMoney` itself does not change.

#### Saved scenarios and live updates (T132)

- A scenario holds ids and its own amounts, never an amount of the baseline. When a baseline **amount** changes,
  the scenario is calculated from the new one, with no message.
- When a change names an **item that is no longer there**, the planner gives `unknown-reference`, and for a locked amount
  of a category that is gone `invalid-edit`. The compare page shows this as any planner error, together with the source
  block, where "Not in the baseline" can say why. The app never changes or deletes anything in the scenario by itself. The user
  of the app removes the change, or saves the edits, which drops amounts of categories that are gone (§ Routes). When the
  item comes back, the unchanged scenario works again.
- **Previews and live updates** build the baseline again for each request. The fingerprint is that of the built plan, so after an
  import that changes the plan, the compare page says "The baseline has changed. Save the amounts or reload the
  page." The preview panel of the change form shows both sides from the same, new baseline, so it is never mixed.
- When an import changes only what the source block says and not the plan, the fingerprint is the same: the results are still
  right, and the block is brought up to date at the next page load.
- `wire.ts`, `client/` and `client-files.ts` do not change.

#### Demo (T132)

The demo keeps showing the baseline file alone. `config/example.json` does not get `stored_baseline`, since the demo
runs on it and its store has no imported data (only the invented entries of § Demo with investments). A demo with synthetic stored data is a follow-up task (§ Out of scope).

#### Existing rules and approved tests that change (T132)

Found by searching the SPECs, the `CLAUDE.md` files, the tests and the helpers for the config type, the clock, the time
zone and the baseline. The tests phase of the named follow-up task (§ Out of scope) amends each test below, and changes
nothing else in it.

**With the config option** (`src/config`), all done by T172:

| Test or rule | Why it is wrong then | Amendment |
|---|---|---|
| `config.planner-types.test.ts` (PL14): "PlannerWebConfig has exactly the five required readonly fields (…) and the optional access_link_file (T032)" | it compares the exact type | the type and the title also have the optional `stored_baseline` |
| `src/config/SPEC.md`, type `PlannerWebConfig`, and its comment "config fills in a default for every field but `baseline_path_ref` and `access_link_file`" (also in `types.ts`) | the field is not there, and an absent `stored_baseline` is not filled in either | the field is added, and the comment names it as the third exception |
| the same SPEC, § Validation rules, Planner options | the field has no rules | those of § Config options here |
| the same SPEC, § Baseline rules: `planner_baseline` is "optional", and "A config without the section stays valid" | it is required with `stored_baseline` | "required when `planner_web.stored_baseline` is present, else optional" |
| the same SPEC, § Invariants (T131): "Removing `planner_baseline` from a valid config keeps it valid" | not with `stored_baseline` | "a valid config without `planner_web.stored_baseline`" |
| the same SPEC, § Config options, the rows of `planner_web` and `planner_baseline` | the fields and the condition are not there | both are added |

`src/planner-baseline/SPEC.md` § Config options has the same condition; it is amended there already (T132): the section
`planner_baseline` is optional only without `stored_baseline`, and the list of what the config refuses has that case.

The field has the inline type `{ readonly old_after_days: number }`, so config exports no new name and its export tests
hold. BL1 to BL12 and the property test of the invariant (`config.baseline-rules.properties.test.ts`) hold unchanged: none
of their configs has `stored_baseline`.

**With the page** (`src/planner-web`, T174), both in `planner-web.exports.test.ts` (W1):

| Test | Why it is wrong then | Amendment |
|---|---|---|
| "every import is an own file, …, with the exceptions for the startup files" | `run.ts` imports one more module | `planner-baseline` is added to the modules of `run.ts` |
| "no floating-point helpers (…)", which forbids `Intl` in every file | `day.ts` uses it | `Intl` is allowed in `day.ts` only; the rest of the test also holds for `day.ts` |

- "no computed import, …; process and the clock only in the two entry files" holds unchanged, since `day.ts` has no
  `new Date` and no `Date.now`. So does the test on literals that equal a value in `data/`.
- The older rules of this SPEC that change are amended where they stand, marked T132: § Purpose, § Used from other modules,
  § Routes (Writes) and W15 (both now only say that their `storage` error is that of the scenario repository), § Pages (list page), the table of display forms in § Scenario page, § Layout, W1, W23, W72, W78, and the invariant on
  money values. Apart from those of W1, their tests hold unchanged, because their pages have no `stored`.
- Shared helpers and fixtures: `setUp` in `tests/helpers/planner-web.ts` gets an optional `stored`; without it, it does the
  same as before. `fixtures/config/valid.json` and `setUpStartup` do not change: a startup test adds `planner_baseline`,
  `reconcile` and `stored_baseline` with `editConfig`. `start` in `tests/helpers/startup.ts` always uses its own fixed clock,
  also when a test gives `now`; W130 needs another day, so `start` uses the given `now` (T174). No test gives one today.
- `scenarios.exports.test.ts` of `src/store` and `secret-refs.boundaries.test.ts` hold unchanged: the five port types stay
  as they are, and `run.ts` may import `secret-refs` already. No approved test limits who imports `src/planner-baseline`.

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
      rate, limit or tax literal. Amended by T039: `build-client.ts` may also import `node:fs`,
      `node:path`, `node:url` and the tool the plan chooses (`node:module` or `typescript`), and no other
      file imports it. `client-files.ts` imports nothing. Files in `client/` import values only from
      `./<name>.js` in `client/` and types only from `../wire.js`. Only `client/planner.ts` refers to the
      browser globals listed in § Interactive pages, `fetch` included. Amended by T132 (built by T174, W139): `run.ts` may
      also import the index file of `planner-baseline`, and `Intl` is in `day.ts` and in no other file.
      Amended by § Investments (W116): the
      exports, the index file of `investments`, and the index file of `store` in `demo.ts`.

Network and headers
- [ ] W2 `startServer` with port 0 reports address `127.0.0.1` and serves a request sent there. A body
      over `MAX_BODY_BYTES` sent to the running server gets 413.
- [ ] W3 Host check: no header, another host, an allowed host on the wrong port and a name that
      resolves to loopback but is not listed each give 421 with no `set-cookie` and no planner data.
      The two loopback defaults and every configured host pass, in any letter case.
- [ ] W4 Every response, including 3xx, 4xx and 5xx, carries exactly the header values in the
      security table and never a `server` or `x-powered-by` header. Amended by T039: this means the
      T039 CSP, and it holds for the script and JSON routes too.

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
      failures the response is 500. A `storage` error of the scenario repository gives 500 with the event
      `storage-error` (T132: one of `stored` is a baseline error, W132).

Pages
- [ ] W16 No HTML response body of any route, error pages included, contains `<style`, a
      `style=` attribute, an `on…=` attribute or a URL with a scheme or a leading `//`. Every `href`,
      `src` and `action` starts with a single `/`. Amended by T039: the only `<script` is
      `<script type="module" src="/client/planner.js"></script>`, at most once, on the pages that
      W49 names.
- [ ] W17 A baseline label, a scenario name and a typed field containing `<>&"'` each appear only as
      entities.
- [ ] W18 (amended by T043) The compare page shows every money value of `ScenarioEvaluation` in its
      `data-value` element with the text `formatMoney(value)`, or `formatMoneyDifference(value)` for a
      `difference`, or `formatKroner(value)` for the deduction (or `-` for null). It marks edited lines, shows every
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
      for a config without `planner_web`. Amended by T132: apart from `access_link_file` and `stored_baseline`,
      which `run.ts` reads itself.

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
- [ ] W36 (amended by T063) The command itself, run as a child process with `--disable-sigusr1`, a valid
      setup and a link file, starts from another working directory, stops on `SIGTERM` and on `SIGINT` with
      exit code 0, and exits with code 1 when `FINANCE_CONFIG` is not set.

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
- [ ] W45 (amended by T063) `runDemo` writes `Demo with synthetic data` to stderr and one link to stdout, and the link
      works. While it runs, `tempRoot` has one new directory, with the stated modes, and its config and
      baseline carry `"_synthetic": true`. After the stop the result is 0 and `tempRoot` is empty. With
      the port in use the result is 1, and `tempRoot` is empty too. Two runs use different keys. The
      demo reads neither `FINANCE_CONFIG` nor `FINANCE_SECRETS_DIR`. `package.json` has the two commands
      exactly as in the table of § Startup, with `--disable-sigusr1`, and no new dependency. The demo's
      entry file, run as a child process with the flag, works as before.

Check of the start (T063). Tests run the entry files as child processes.
- [ ] W104 `main.ts` with the valid setup and a link file, but without `--disable-sigusr1`, gives exit code 1,
      an empty stdout, and on stderr exactly the line `finance: start Node.js with --disable-sigusr1`. There
      is then no link file and no store file. The same holds with the flag only in `NODE_OPTIONS`. Without
      `FINANCE_CONFIG` the output is the same, so this check comes first.
- [ ] W105 `demo-main.ts` without the flag, and with the flag only in `NODE_OPTIONS`, gives the same exit code
      and output as in W104, and its temporary root stays empty.
- [ ] W106 While the page of `main.ts` runs with the flag, SIGUSR1 opens no inspector: stderr has no `Debugger
      listening`, and the process listens on the page's port only. The page still answers a request after
      it, and SIGTERM then ends it with exit code 0. The same check on a small test program without the flag
      does see an inspector, so the test can fail. Both use a free inspector port, so that tests at the same
      time do not disturb each other.

### Interactive pages (T039)

Server tests use the handler as before. Client tests call `startPlannerClient` with a small fake DOM,
a fake `fetch` and a fake clock written in the test files, with no browser and no new dependency.

Script files and build
- [ ] W46 GET `/client/planner.js` without a session gives 200, `text/javascript; charset=utf-8`, and
      exactly `CLIENT_FILES["planner.js"]`, with the route `client-script`. Every name in `CLIENT_FILES`
      is served. `/client/other.js`, `/client/Planner.js`, `/client/../x.js` and `/client/planner.js/`
      give 404, and a POST gives 405.
- [ ] W47 Running the generator in memory gives exactly the committed `client-files.ts`, and two runs
      give the same text. `CLIENT_FILES` has one entry for each file in `client/`, and every entry
      parses as an ES module. `package.json` has `build:client` as stated, and no new dependency.
- [ ] W48 No client source file and no `CLIENT_FILES` entry contains `innerHTML`, `outerHTML`,
      `insertAdjacentHTML`, `document.write`, `eval`, the identifier `Function`, `.style`, `"style"`, an
      assignment to an `on…` property, `localStorage`, `sessionStorage`, `indexedDB`, `XMLHttpRequest`,
      `WebSocket`, `sendBeacon`, `postMessage`, `import(`, `location`, `.submit(`, `https:`, or a
      string that starts with `//`. The one `http:` is the SVG namespace
      `http://www.w3.org/2000/svg`, in `client/dom.ts` only.

Pages
- [ ] W49 (amended by T046) The compare page (with an evaluation) and the change-form page (when it shows
      a form) each have the script element once, in `<head>`, and their forms have the stated
      `data-preview`. Only the change-form page has the panel, with `hidden` and its
      `data-preview-source`. The list page, the confirmation page, 401 and error pages, a compare page
      with a baseline error, with a planner error or for an unreadable scenario, and a change-form page
      without a form have neither script nor panel.

JSON routes
- [ ] W50 For each JSON route, the answer is JSON with the stated status and `refused` reason in each
      of these cases: no session (401); for POST, a valid `csrf` field but no `x-csrf-token`, a wrong
      header, a refused `origin`, `sec-fetch-site` `cross-site` (403, event `csrf-refused`), another
      content type (415) and a body over the limit (413). On `evaluation`, `sec-fetch-site:
      cross-site` gives 403. A bad Host still gives the HTML 421.
- [ ] W51 No request to a route of § Interactive pages calls `create`, `update` or `remove`
      (repository spy), and the stored revision and document are unchanged afterwards.
- [ ] W52 Each row of the handler table gives its status and body. An unknown id with a bad `revision`
      gives 404, and a stale `revision` with a bad field gives 409.
- [ ] W53 (amended by T043 and T044) For the same scenario and the same fields, take every `ore` in a
      `preview-edits` result. `formatMoney(ore)`, or `formatMoneyDifference(ore)` for a difference, or
      `formatKroner(ore)` for the deduction, equals the compare page's `data-value` text for the same value after `edits` is posted with those fields
      (`-` for null). The same holds for `preview-change` against `change-add`, including the new item's
      id. The rows come in the stated order with the stated headings and `inBudgetChart`. No row has a
      null difference, and `edited` matches `data-edited`.
- [ ] W54 The messages in `field-errors` equal the messages the form shows for the same input, one
      per bad field, and none of them contains the typed value.
- [ ] W55 Each request to a route of this section gives one log entry with its route name, status and
      event. Values injected into the path, headers, body, baseline and scenarios never appear in it.

Client
- [ ] W56 (amended by T046) Without `#preview` and without the live updates' form, the client sends no
      request. With `#preview`, the client removes `hidden` and
      sends one GET to `data-preview-source`. A source or `data-preview` value that does not start with
      a single `/` (`//x.example`, `http://x.example`, `x`) gives no request.
- [ ] W57 Input events at 0, 100 and 200 ms give exactly one POST, at 500 ms, to the form's
      `data-preview`. Its body is the form's fields, form-encoded, and `x-csrf-token` is the value
      of the `csrf` field. The options are `credentials: "same-origin"`, `cache: "no-store"` and
      `redirect: "error"`.
- [ ] W58 When two answers arrive in reverse order, the panel shows the later request's answer and
      ignores the earlier one.
- [ ] W59 A `result` gives one table row per `WireRow`, with exactly its texts, an "edited" note where
      `edited` is true, and the deduction line ("unknown" when null). Every text node in the panel is
      a string from the response or one of the fixed texts of § Interactive pages. Every attribute the
      client sets is in the stated list.
- [ ] W60 `field-errors` gives a message only after the inputs the user has typed in or changed,
      and the next answer removes them. Each `refused` reason, `planner-error`, `baseline-error`, an
      answer that is not JSON, and a rejected `fetch` each show the stated text and remove the table
      and the charts.
- [ ] W61 The budget chart has one group per row with `inBudgetChart`, with two bars that carry
      `data-key`, `data-side` and the stated `<title>`. The lending chart has groups in the stated order,
      bars and `limit` lines only where `actual` and `limit` are both non-null, and the status texts.
      Each `svg` has `role="img"` and its `aria-label`. Bar `x` and `width` follow § Charts, Scale
      (examples Z13 to Z15).

Without scripts
- [ ] W62 Every other acceptance criterion of § Local server and § Startup still passes, as amended
      here. In particular, every form of W11 works by a plain form post.

### Scenario page (T043)

Needs the planner's P37 and P38 (`src/planner/SPEC.md`), which are part of the same task.

Formatting
- [ ] W63 `formatKroner`, `formatMoneyDifference` and `formatKronerDifference` are exported from
      `index.ts` and give every result in the T043 formatting table, exactly, U+00A0 included. W1's list
      of names imported from `core` is unchanged.
- [ ] W64 For every Money `m` where core's `roundTo(m, 100, "half-away-from-zero")` does not throw,
      `formatKroner(m)` is `formatMoney` of that rounded amount without its `,00`. For the largest and the
      smallest safe integer it gives the text in the table and does not throw.
- [ ] W65 For every Money `m`: both difference functions give `No change` exactly when `m` is 0;
      `formatKronerDifference(m)` is `Under 1 kr` exactly when `m` is from 1 to 49 or from −49 to −1 øre;
      every other text starts with `+` when `m` is positive and with `-` when it is negative.

Pages
- [ ] W66 On the compare page, every `data-value` element of the sides `baseline` and `scenario` has the
      text `formatMoney(value)`, and every one of `difference` has `formatMoneyDifference(value)`; a
      difference of 30 øre shows `+0,30 kr`, not `Under 1 kr`. A scenario with no changes and no edits shows `No change`
      in every `difference` element.
- [ ] W67 The rows "Available" and "Not allocated" have the elements `difference.available` and
      `difference.unallocated` with the planner's values. Rows of single incomes and debts, past
      averages, limits and actuals still have an empty difference cell.
- [ ] W68 In the edits form, "In the scenario" and "Past average" show `formatKroner`, while a locked
      amount with øre fills its input with the øre. Posting the form with the values the page filled in
      leaves the stored edits unchanged.
- [ ] W69 The descriptions of the changes show the typed amounts with øre, as before T043.

Preview
- [ ] W70 In a `result`, every `ore` is the planner's exact value, and every `text` is `formatKroner(ore)`,
      or `formatKronerDifference(ore)` for a row's `difference`, or `-` for null. This holds for the rows,
      the lending limits and actuals, and the deduction.
- [ ] W71 Given such a `result`, the preview table and the chart titles show those texts unchanged,
      `No change` and `Under 1 kr` included, and the bars are drawn from the exact `ore`.

### Scenario page layout (T044)

Page
- [ ] W72 (order amended by T045) With an evaluation, the parts of the compare page come in the order of
      § Layout. W18 still holds: each `data-value` path is on the page at most once, with the same text
      as before. W136 checks the two parts of T132.
- [ ] W73 The band has the five figures in the stated order, each with its heading, caption and two
      `data-summary` elements. The amounts have the text `formatKroner(value)` and the differences
      `formatKronerDifference(value)` of the planner's exact values, a negative `available` included.
      A scenario with no changes and no edits shows `No change` five times.
- [ ] W74 Each of the six rows of the table for the second figure gives its heading, amount, difference
      and caption (examples V1 and V3 to V7).
- [ ] W75 The band's elements and attributes, apart from `data-summary`, are the same for a rise, a fall
      and no change. With a baseline error, a planner error or amounts too large, the page has no
      `data-summary`, and the error stands before "Changes". A refused write (422) shows the stored
      scenario's band.
- [ ] W76 In the edits form, an input has the stated `placeholder` exactly when the page has an evaluation
      and the line is not edited. The `value` of an unlocked line is empty, apart from typed text after a
      refused write (W77). With a planner error, no input has a `placeholder`.
- [ ] W77 Posting the edits form as the page rendered it leaves the stored edits unchanged, also when
      every field is empty. After a refused `edits` post, each input has the typed text as `value`, and a
      locked line that was emptied has no `placeholder` (example V9).
- [ ] W78 The three full tables each stand in a `details` with the stated `summary` and `aria-label`. No
      `details` on the page has `open`, and none contains a `form`, an `input` or an element with class
      `errors`. This also holds for the `details` of T132 (W136).
- [ ] W79 (status words amended by T045) Each lending check has one `details` with the stated `summary`,
      for each of the four statuses and for a check that only one side has. Inside are the status,
      reason, limit, actual and sources as before (W18).

Stylesheet
- [ ] W80 Every `table` on the compare page is inside a `.table-scroll` element. The stylesheet gives
      `.table-scroll` and `[data-preview-body]` `overflow-x: auto`, and no rule has a `width` or
      `min-width` in `px`.
- [ ] W81 (amended by T045) The stylesheet defines the ten colour properties for light and dark mode, and
      uses no literal colour anywhere else. The stated contrast ratios hold, calculated in the test from
      those values.

Unchanged
- [ ] W82 (amended by T046) The compare page has the same forms as before, with the same actions and field
      names. The CSP and the exports of `index.ts` do not change. The script element, the preview panel and
      `CLIENT_FILES` are as § Live updates says.

### Bars and badges (T045)

Budget bars
- [ ] W83 With an evaluation, the section "Baseline and scenario" stands between the summary band and
      "Changes", with its note. With a baseline error, a planner error or amounts too large, the page has
      no `data-bar`. A refused write (422) shows the stored scenario's bars.
- [ ] W84 The section has the rows of § Bars and badges in the stated order, with their headings, and for
      each side one `data-bar` element with the stated text from the planner's exact value. "Not allocated"
      and "Shortfall" are each left out exactly when they are 0 øre on both sides; 1 øre on one side keeps
      the row.
- [ ] W85 Every bar of the section has the `x` and `width` that the scale gives over all amounts shown in
      the section (examples U1 to U3).

Lending badges and bars
- [ ] W86 Each status in a check's `summary` is one badge with the stated classes, symbol and word, for each
      of the four statuses and for a check that only one side has. The symbol is in an `aria-hidden` element,
      the text without it is as stated, and the "Status" row has the same words.
- [ ] W87 Each side of each check has one `data-bar` element with the stated text, for every row of the text
      table. It comes after the check's `details` and before the next check, and is not inside a `details`.
- [ ] W88 Exactly the sides with `pass` or `fail` have a bar and a limit line. Their positions follow the
      scale over that check's amounts on both sides, a negative `actual` and the limit 0 included
      (examples U4 to U8).

Drawing
- [ ] W89 Every `svg` in the compare page as the server sends it stands in a `data-bar` element and has
      `aria-hidden="true"`, no text and no `title`. Its parts, classes and order are as stated, every
      horizontal position is per cent with at most one decimal, and no element has a `style` attribute.
- [ ] W90 In the stylesheet, each badge class takes the stated colour property for its text and border, and
      only `badge-unknown` is dashed. `--limit` has a contrast of at least 3 against `--baseline` and
      `--scenario` in both modes, calculated in the test. The server's `svg` elements have `width: 100%` and
      `overflow: visible`.

Unchanged
- [ ] W91 (amended by T046) The `data-value` and `data-summary` elements and their texts, the forms, the
      planner's status words in the wire format, the CSP and the exports of `index.ts` do not change. Each
      `data-bar` value is on the page at most once.

### Live updates (T046)

"The page after saving" is the compare page the server sends after `edits` is posted with the same fields.
Client tests use a fake DOM made from a page of the handler, and answers of the handler. Two parts of a page
are "equal" when their elements, attributes and texts are, with white space ignored.

Page and answers
- [ ] W92 With an evaluation, also after a refused write (422), the compare page has the markup of § Live
      updates, Markup from the server, each element as often as stated, with every mark and the bar
      `hidden` and the message and the bar's text empty. Without an evaluation it has none of it and no
      script element. The page has no `#preview` in either case.
- [ ] W93 `data-baseline` is 64 lower-case hex digits. It is the same for two requests with equal baselines
      and for two scenarios, and differs after a change to one amount, label or id, or to the order of the
      categories. It is in no log entry.
- [ ] W94 A `preview-edits` result has `live`, and `evaluation` and `preview-change` results do not. The
      texts, paths, positions, headings, order and `edited` values in `live` are those of the live parts of
      the page after saving, and `live.baseline` is its `data-baseline` (examples T1 to T3).
- [ ] W95 `live.saved` is true exactly when saving the same fields would leave the stored edits unchanged: the
      same amount written in another way gives true, and a suggestion typed as an amount, or a locked line
      that was emptied, gives false (examples T4 to T6).
- [ ] W96 Outside the live parts, the edits form's input values and the revision fields, the page before and
      the page after saving any valid edits are equal, lending checks and deduction included.

Client
- [ ] W97 When it starts, the client sends exactly one POST, with the form's fields and the options of W57,
      and no GET. Until the answer comes, no mark, bar or message is shown. With an answer `saved`, the page
      stays equal to what the server sent.
- [ ] W98 The first event that changes a field shows "updating" at once. One POST follows 300 ms after the
      last such event. An event that changes no field since the one before sends nothing and shows nothing.
      An answer that arrives after a later change or a later request is ignored (example T7).
- [ ] W99 After an unsaved answer, the four live parts equal those of the page after saving, apart from marks
      and input values, also when the rows "Not allocated" or "Shortfall" come or go. Marks, bar and message
      have the stated texts.
- [ ] W100 After a `saved` answer, and after each answer in the table of § Live updates that gives no new
      results, the live parts equal those the server sent, also after unsaved results were shown. Marks, bar
      and message have the stated texts, a changed baseline and an answer that does not fit the page included.
      Each field error stands after its input, and the next shown answer removes it (examples T6, T8, T9).
- [ ] W101 In every state, the inputs are the same elements with the values the user typed, each `details`
      has its `open` as the user left it, and everything outside the live parts, marks, bar, message and
      field messages is as the server sent it. Every text the client sets is from the answer or a fixed text
      of § Live updates, and every attribute it sets is in the list of § Client scripts.

Stylesheet and the other pages
- [ ] W102 The stylesheet has the stated rules for `.live-bar`, `.live-mark` and `html`, and no rule gives a
      mark or the bar a `display` that would show it while it has `hidden`.
- [ ] W103 The change-form page has the same markup as before, and the client's behaviour there is unchanged
      (W56 to W61). Every form still works by a plain form post (W62), and no request of the live updates
      writes (W51).

### Unsaved amounts (T110)

Client tests as for T046, with a fake `addLeaveListener`. A "leaving" is one call of its listener with a fake
event. It "asks" when the client called `preventDefault()` and set `returnValue` to `true`, and "does not ask"
when it did neither. "Shown" and "ignored" answers are those of § Live updates.

- [ ] W107 On a compare page with live updates the client calls `addLeaveListener` exactly once, when it starts.
      On the change-form page, on a compare page without an evaluation, and where W56 says that no request is
      sent, it never does.
- [ ] W108 A page that nobody typed in does not ask before the first answer, nor after a first answer with
      `live.saved` true.
- [ ] W109 From the first event that changes a field, a leaving asks: before the request is sent, while an answer
      is awaited, and after an ignored answer, also one with `live.saved` true. An event that changes no field
      leaves the warning as it was.
- [ ] W110 After a shown `result` with `live.saved` true, a leaving does not ask, also when `live.baseline` is
      another one or `live` names an element the page does not have. After one with `live.saved` false it asks,
      in the same three cases.
- [ ] W111 After each other shown answer in the table of § Live updates, a leaving asks: `field-errors`,
      `planner-error`, `baseline-error`, each `refused` reason, an answer that is not JSON, a failed request and
      a `result` without a valid `live`. This also holds when it is the first answer.
- [ ] W112 On the page of a refused `edits` post (422), and on a page where the browser left other text in the
      form, a leaving asks after the first answer, without any event in the form.
- [ ] W113 After a `submit` event of the edits form the next leaving does not ask, in each state of § Live
      updates. The leaving after that one asks when the warning is on. A field change between the `submit` and
      the leaving makes that leaving ask. A `submit` event of any other form of the page changes nothing.
- [ ] W114 Two leavings in a row with the warning on both ask. A leaving, asked or not, sends no request and
      changes nothing on the page, and an answer that arrives after it is shown as usual.
- [ ] W115 `beforeunload` is in `client/planner.ts` and in no other client file. The compare page's markup, the
      security headers, the routes, the wire format and the exports of `index.ts` are as before T110, and
      W46 to W48 and W92 to W103 still hold.

### Investments (T141)

T141 writes no code. T214 builds § Investments and meets W116 to W127. Tests use the handler with an
in-memory `InvestmentEntryRepository`. In its tests phase T214 changes these approved tests, and no other (compared
with the tests on 2027-01-02, after T174 and T176: every name and number below still fits):

- `planner-web.exports.test.ts`: "with types included, the exports are exactly the 11 functions and the 15 SPEC
  types" (one type more); "the ports have the same shape as store's, so main.ts can pass store's values on
  (checked by the type checker)" (one port more); "every import is an own file, ../{core,config,planner}/index.js,
  node:http or node:crypto, with the exceptions for the startup files" (`investments`, and `store` in `demo.ts`).
- `planner-web.logging.test.ts`: "the tour covers every route name and every event" (18 and 11 in place of 16 and
  10), with the two routes and the new event in `tour` of `tests/helpers/planner-web.ts`. The harness in that file
  gets the new port.
- `planner-web.demo.test.ts`: `setUpDemo` copies the third source file, and the test `without "_synthetic": true in
  %s the result is 1, stdout gets nothing, and tempRoot is empty` runs for it too.
- `planner-web.startup-command.test.ts`: "shows a link that works, and SIGINT stops it with exit code 0 and an
  empty temporary directory" copies the third source file.

Criteria:
- [ ] W116 `index.ts` also exports the type `InvestmentEntryRepository`, with exactly the shape of store's, and
      nothing else new. The import rules of § Investments hold. From `core` nothing more than W1 allows is imported.
- [ ] W117 Routes: each case of J8 gives the stated status, route and event. Each answer has the security headers,
      and a 401 has no name, amount or day in it.
- [ ] W118 Independence: over every route, `add` is never called, and `list` is called once for each request that
      reaches the handler of `investments` or `investment-fund`, and for no other. With a `list` that fails, the
      list page and the compare page are as before. With each baseline error, with a `stored` that fails, and with
      `scenarios` that fail, both investment pages are as before and log no `baseline-error`. Neither page calls
      `baseline`, `stored` or `scenarios`. A document added between two requests is on the second page.
- [ ] W119 Overview: J1 and J2 give the stated texts of the total and of each fund, in the stated order, and each
      name is a link to its page.
- [ ] W120 Not known: for each row of the table of reasons, a fund or total with that reason has exactly the
      stated text, in each place where the figure stands (J1 to J7).
- [ ] W121 Marks: each mark of a fund and of the total is there exactly under its condition and with the stated
      text, for 1 and for 2 movements (J1 to J7). A fund without a mark has `None` in the table of funds.
- [ ] W122 Shares: J1 to J5 give the stated texts and widths by fund and by group. An element has a bar exactly when
      its share is known. "By group" is not there when no fund has a group. The drawing is as stated, `.bar.share`
      has the colour `--scenario`, and no element has a `style` attribute.
- [ ] W123 Fund page: J6 and J7 give the stated figures, marks and tables, with the stated text in place of an empty
      table, and "How it counts" for each movement and value. The figures equal those of the overview page for the
      same fund.
- [ ] W124 Nothing to show: no funds, `list` with each kind of `RepositoryError`, `stored-invalid`, and a `RangeError`
      from `investmentOverview` (J9) give the stated status, event, text and parts on both pages. A `RangeError`
      that `list` rejects with gives 500 `internal-error`.
- [ ] W125 Text and markup: the three notes are on both pages. A name and a group with `<>&"'` appear only as
      entities, in the title too. Each `data-figure` and `data-mark` path is there at most once, each table is in its
      own `div.table-scroll`, W16 holds, and neither page has a `script`. The list page has the link to
      `/investments`. No log entry holds an id, a name, an amount or a day.
- [ ] W126 Start and demo: with `runPlannerWeb`, entries that were added to the store before the start are on the page.
      In a demo run, `/investments` shows three funds with the amounts of J1, no entry has a day after 2025-12-31, and
      the demo's own directory has no copy of the third file. An error of `openStore` or of `add` in the demo gives
      `finance: store: <kind>`, the result 1 and an empty `tempRoot`.
- [ ] W127 Property tests (fast-check) check every invariant marked T141 in § Invariants, over lists of 0 to 40
      documents for 1 to 5 funds, with corrections, withdrawals and groups.

### Investment forms (T215)

T215 writes no code. T216 builds § Investment forms and meets W151 to W161. Tests use the handler with an in-memory
`InvestmentEntryRepository` and a fixed `today`. W162 to W171 below are for correcting and withdrawing.

In its tests phase T216 changes these approved tests and helpers, and no other (compared with the code and the tests on 2027-01-02, after
T214: every name and number below fits). New test files and new helper files are allowed.
- `tests/helpers/planner-web.ts`: the harness gets `today`, and `tour` the four new routes. So in `planner-web.logging.test.ts` "the
  tour covers every route name and every event" has 22 route names in place of 18, and still 11 events. `MemoryInvestments` can also
  give an error for `add` alone, and keeps the documents of each call of `add`.
- `planner-web.investments-routes.test.ts`: "PlannerWebDeps requires investmentEntries, and RouteName and LogEvent have exactly the names
  of the SPEC" (`today` and four names); "over every route: add is never called, and list once for each request that reaches one of the
  two handlers" (the new routes of `tour`); "nothing is kept: a document added between two requests is on the second page" (the link
  "Add a fund").
- `planner-web.investments-errors.test.ts`: "90 072 purchases: the overview has the text and a list of the funds with their links, and no
  figure, mark or bar" (the link "Add a fund").
- The two tests "whatever its method, path, query and body, with and without a session", in `planner-web.investments-routes.test.ts` and
  `planner-web.investments-properties.test.ts`, stay as they are: none of their paths is a form route. Only their `describe` may say so.

Criteria:
- [ ] W151 `PlannerWebDeps` requires `today`, `RouteName` has the four names, and `index.ts` exports nothing new. The handler calls `today`
      once for each POST that reaches step 6, and never otherwise. With `runPlannerWeb` and `io.now` at 2030-06-30T21:59:59.999Z and
      `sync.timezone` `Europe/Oslo`, an entry for 2030-07-01 is refused, and 1 ms later it is saved and is there after a new start. With
      a `today` that throws, the answer is 500 `internal-error` and `add` is not called.
- [ ] W152 Routes: each case of K1 gives the stated status, route and event, with the security headers. For none of them is `add` called, and a
      401 has no name, amount or day in it.
- [ ] W153 Forms: the GET of each of the seven forms has exactly the stated fields, empty, with the note, title, button and link, and
      `revision` is the number of stored documents. Two GETs give two different ids of 32 hex characters, from `randomBytes(16)`. No GET
      calls `add`.
- [ ] W154 Saving: K2 to K9 give one call of `add` with exactly the stated documents, 303 and the stated `location`.
- [ ] W155 Reading: each text of the tables "Amounts in a form" and "Days in a form" is saved as stated or gives 422 with the stated message.
- [ ] W156 Refusals: K10 to K17 give 422 with exactly the stated messages. The form comes back with the typed text, and `revision` and the id
      as posted. `add` is not called, and no message holds what was typed.
- [ ] W157 A sale in full: K9 saves both documents with one call of `add`, and the fund page then has the value `0,00 kr` of that day. With
      another value than 0 for the day nothing is saved (K16), and with 0 for the day both documents are saved.
- [ ] W158 Twice and changed: K18 to K22 give the stated status, and the stated documents are added.
- [ ] W159 Order and errors: a POST for which several steps hold gets the answer of the first one (K23). Each kind of `RepositoryError` from
      `list` and from `add`, and `stored-invalid`, gives the stated status, event and text. A POST calls `list` at most once.
- [ ] W160 Links and markup: the overview and the fund page have exactly the stated links in the stated places, also without a fund and with
      amounts that are too large, and "Opening holding" only when no opening counts. W16 holds for every new page, and none has a `script`.
      A name, a group, a day and an amount with `<>&"'` appear only as entities. No log entry holds an id, a kind, a name, an amount or a day.
- [ ] W161 Property tests (fast-check) check every invariant marked T215 in § Invariants, over lists of 0 to 40 documents for 1 to 5 funds,
      with corrections and withdrawals among the stored documents.

### Correcting and withdrawing investments (T217)

T217 writes no code. T218 builds § Correcting and withdrawing investments and meets W162 to W171. Tests use the handler with an
in-memory `InvestmentEntryRepository` and a fixed `today`. The examples are L1 to L24.

**Approved tests that change.** In its tests phase T218 changes these tests and helpers, and no other (compared with the code and the
tests on 2027-01-02, after T216, and again at the start of T218: every name and number below fits). New test files and new helper files are allowed, and so are new functions in
`tests/helpers/planner-web-forms.ts` and `tests/helpers/planner-web-investments.ts`.
- `tests/helpers/planner-web.ts`: `LoggedRoute` and `tour` get the four new routes. So in `planner-web.logging.test.ts` "the tour covers
  every route name and every event" has 26 route names in place of 22. It still has 11 events.
- `planner-web.investments-routes.test.ts`: "PlannerWebDeps requires investmentEntries, and RouteName and LogEvent have exactly the names of
  the SPEC" (four names), and "over every route: add is called only by a form that saves, and list once for each request that reaches an
  investment page or form" (the new routes of `tour`).
- `planner-web.forms-pages.test.ts`: "fund page: after the tables the heading 'Add an entry' with the links, and 'Opening holding' only
  when no opening counts" and "with amounts that are too large to calculate, both pages still have their links" (the new links of the fund
  page, which stand above "Add an entry").

The next ones read the columns, the last cell or all cells of a table of the fund page:
- `planner-web.investments-fund.test.ts`: every case of `describe` "W123 the figures, marks and entries of a fund (J6 and J7)"; and of
  "W123 how each entry counts" the tests "one fund has all three kinds of movement: part of the opening, counted, and after the day of the
  value", "without a value no movement is after it, with and without an opening" and "a corrected and a withdrawn entry are not shown, and
  movements of one day stand as they were added". With them change the constant `COLUMNS` and the function `expectEntries` of that file.
- `planner-web.investments-errors.test.ts`: "90 072 purchases: the page of each fund has the text in place of its figures, and its tables
  without How it counts".
- `planner-web.investments-properties.test.ts`: "up to the day of the opening: part of it; of the others, after the day of the newest value:
  after it; else counted".
- `planner-web.forms-saving.test.ts`: "K9: both documents are saved with one call of add, and the fund page has the value 0 of that day".

The two tests "whatever its method, path, query and body, with and without a session" stay as they are: none of their paths is a route of
this section.

- [ ] W162 Routes: each case of L1 to L3 gives the stated status, route and event, with the security headers. For none of them is `add` called,
      and a 401 has no name, amount or day in it. `RouteName` has the four new names, and `index.ts` exports nothing new.
- [ ] W163 Forms: the GET of each correction has exactly the stated fields in their order, filled in as L4 says, with the options, note,
      title, button and link, and `revision` is the number of stored documents. No GET calls `add` or `today`.
- [ ] W164 Saving: L5 to L9 give one call of `add` with exactly the stated documents, 303 and the stated `location`, and the pages of the funds
      then have the stated figures.
- [ ] W165 A value that is moved: L10 and L11 save both documents with one call of `add`, or nothing with the stated message.
- [ ] W166 Withdrawing: the pages of L12 and L13 have exactly the stated lines and notes, and no field but the hidden ones. L14 saves the key
      of the path with null, and the page of the fund then has the stated figures and does not show the entry.
- [ ] W167 Refusals: L15 and L16 give 422 with exactly the stated messages. The form comes back with the typed text and choices, or with
      "Choose a fund" or "Choose a type", and with `revision` as posted. `add` is not called, and the page holds no posted fund or type
      that is no option.
- [ ] W168 Twice and changed: L17 to L23 give the stated status, and only the stated documents are added.
- [ ] W169 Order and errors: a POST for which several steps hold gets the answer of the first one (L24). Each kind of `RepositoryError` from
      `list` and from `add`, and `stored-invalid`, gives the stated status, event and text. A POST calls `list` at most once, and `today` once
      exactly when it reaches step 7. With a `today` that throws, the answer is 500 `internal-error` and `add` is not called.
- [ ] W170 Links and markup: each row of the three tables has the two links in its last column, to the paths of its own entry, also with amounts
      that are too large. W16 holds for every new page, and none has a `script`. A name, a day and an amount with `<>&"'` appear only as
      entities, in an option too. No log entry holds an id, a kind, a name, an amount or a day.
- [ ] W171 Property tests (fast-check) check every invariant marked T217 in § Invariants, over lists of 0 to 40 documents for 1 to 5 funds,
      with corrections and withdrawals, also of funds, among the stored documents.

### Renaming, withdrawing and bringing back a fund (T219)

T219 writes no code. A follow-up task builds § Renaming, withdrawing and bringing back a fund and meets W172 to W182. Tests use the handler
with an in-memory `InvestmentEntryRepository` and a fixed `today`. The examples are L25 to L40.

**Approved tests that change.** In its tests phase the task that builds the section changes these tests and helpers, and no other (compared
with the code and the tests on 2027-01-02, after T218). New test files and new helper files are allowed, and so are new functions in
`tests/helpers/planner-web-forms.ts`, `tests/helpers/planner-web-corrections.ts` and `tests/helpers/planner-web-investments.ts`.
- `tests/helpers/planner-web.ts`: `LoggedRoute` and `tour` get the four new routes. So in `planner-web.logging.test.ts` "the tour covers
  every route name and every event" has 30 route names in place of 26. It still has 11 events.
- `planner-web.investments-routes.test.ts`: "PlannerWebDeps requires investmentEntries, and RouteName and LogEvent have exactly the names of
  the SPEC" (four names), and "over every route: add is called only by a form that saves, and list once for each request that reaches an
  investment page or form" (the new routes of `tour`).
- `planner-web.forms-pages.test.ts`: "overview with %s: 'Add a fund' right before 'All scenarios'", only for its case "only a fund that was
  withdrawn" (the new link); "fund page: after the tables the heading 'Add an entry' with the links, and 'Opening holding' only when no
  opening counts" and "with amounts that are too large to calculate, both pages still have their links" (the two new links of the fund
  page, which stand above all others).

These stay as they are, although they are about the same pages:
- The tests that T218 wrote in the five `planner-web.corrections-*.test.ts` files. Those of W170 read only the cells of the tables and the links with
  exactly the text "Correct" or "Withdraw", and their overview has no withdrawn fund.
- "%s: the overview has the notes, the text and the link, and none of the parts 2 to 4" in `planner-web.investments-errors.test.ts`, also for
  its case "the only fund was withdrawn".
- The two tests "whatever its method, path, query and body, with and without a session": none of their paths is a route of this section.

Criteria:
- [ ] W172 Routes: each case of L25 gives the stated status, route and event, with the security headers. For none of them is `add` called, and a
      401 has no name, group, amount or day in it. `RouteName` has the four new names, and `index.ts` exports nothing new.
- [ ] W173 The forms: each GET of L26 and L28 has exactly the stated fields in their order, filled in as stated, with the title, lines, note,
      button and last link, and `revision` is the number of stored documents. No GET calls `add` or `today`.
- [ ] W174 Renaming: L27 gives one call of `add` with exactly the stated document, 303 and the stated `location`, and both pages then have the
      new name and group and the same figures of the fund as before.
- [ ] W175 Withdrawing: the pages of L28 have the stated number of entries. L29 saves the fund with null, and the overview and the page of the fund are
      then as stated.
- [ ] W176 Withdrawn funds: the part is on the overview exactly when a fund is withdrawn, in the stated place, with the note and the stated
      links in their order (L29 to L31), also when no fund counts and when amounts are too large. A fund that was renamed before it was
      withdrawn has its newest name there.
- [ ] W177 Bringing back: L31, L33 and L39 give the stated documents, entries and figures, and the fund has its old place among the funds.
- [ ] W178 Refusals: L32 and L34 give 422 with exactly the stated message. The form comes back with the typed text, with `revision` as posted
      and with the button and last link that it had. `add` is not called, and no message holds what was typed.
- [ ] W179 Twice and changed: L35 to L39 give the stated status and link, and only the stated documents are added.
- [ ] W180 Order and errors: a POST for which several steps hold gets the answer of the first one (L40). Each kind of `RepositoryError` from
      `list` and from `add`, and `stored-invalid`, gives the stated status, event and text. A POST calls `list` at most once, and `today` once
      exactly when it reaches step 6. With a `today` that throws, the answer is 500 `internal-error` and `add` is not called.
- [ ] W181 Links and markup: the fund page has the two links in the stated place, also with amounts that are too large. W16 holds for every new
      page, and none has a `script`. A name and a group with `<>&"'` appear only as entities, under "Withdrawn funds" too. No log entry
      holds an id, a name or a group.
- [ ] W182 Property tests (fast-check) check every invariant marked T219 in § Invariants, over lists of 0 to 40 documents for 1 to 5 funds,
      with funds that were renamed, withdrawn and brought back among the stored documents.

### Baseline from stored data (T132)

Page tests pass a fake `stored`. Startup tests use a synthetic store that the test fills. "View V" is that of
§ Synthetic examples, Baseline from stored data.

- [ ] W128 Without `stored_baseline`, also with a `planner_baseline` section, `run.ts` gives no `stored`, reads no imported record or
      loan balance, and no page has `data-baseline-sources` or `data-baseline-note`. The list says exactly `Baseline loaded`.
- [ ] W129 With `stored_baseline` `{}` and a filled store, `runPlannerWeb` starts, and the list page shows the amounts that the
      records, the loan balance and the file give. A record stored during the run is in the next page load, without a restart. With a store that
      has nothing imported the start succeeds too, and the page says `an account on budget has not been imported`.
- [ ] W130 `today` is the day in `sync.timezone` (a clock just before and at midnight there, in winter and in summer), and
      `oldBefore` is `old_after_days` days earlier, also over the end of a month and of a year and over 29 February; without
      the field it is 45 days (example S8). A clock before 1970 or after 9999 gives 500 with `internal-error`.
- [ ] W131 A request that needs the baseline reads the file once and then calls `stored` once, with exactly the plan of `parseBaseline`. With each file
      error `stored` is not called. Create, rename, duplicate, delete, change-delete and change-move succeed without a call to either.
      Over every route, the page calls no writing method of the store for the baseline.
- [ ] W132 Each problem in the table gives its line on the list, compare and change-form pages with 200, 422 for `edits` and
      `change-add` with nothing written, and the JSON routes' `baseline-error` with that line. The event is `baseline-error`. No page
      then has a `data-value` element. A `storage` error of the scenario repository still gives 500 with `storage-error`, and then
      neither the baseline file nor `stored` is called (example S9). With `runPlannerWeb`: a stored loan balance that is not valid
      gives the `stored-invalid` line, and while another connection holds an exclusive lock from before the request, the list page
      is that 500 page. After the lock is gone the next load works.
- [ ] W133 The list page with view V has the status, the months line and exactly the rows, cells and lines of example S1, in that order.
- [ ] W134 Each origin, note, `absent` reason, `months` kind, `doubtful` reason and rate source gives its text, with every rate label `V`, `L`, `U`
      and `?` shown unchanged. Fewer months than wanted, and `historyMonths` below the number of months, give their texts, and a category row has
      as many months as amounts (examples S2 to S6).
- [ ] W135 A loan balance and the newest month are marked old exactly from the first day before `oldBefore` (example S7). An item by hand
      always says `no day`.
- [ ] W136 The compare page has the note, and the section as a closed `details` between "Interest deduction" and "Rename", with an evaluation, with a
      planner error and after a refused write (422). It has neither with a baseline error or for an unreadable scenario. The second sentence of the note is there
      exactly in the stated cases, each tried alone, and not for a loan that is only paid off.
- [ ] W137 Baseline values, change forms, ids of added items, edits and previews use the plan of the view, not that of the file. Every label and id in the
      block is escaped (`<>&"'`). The set of `data-value`, `data-summary` and `data-live` elements is that of a page with the same plan from a file.
- [ ] W138 A saved scenario whose changed item is gone shows `unknown-reference`, one with a locked category that is gone shows `invalid-edit`, and both
      show the source block. Removing the change, or saving the edits, repairs it, and the stored document is unchanged until then. When the item is
      back, the scenario is evaluated again. When only an amount changed, it is evaluated from the new amount. After a change of the plan, `live.baseline` differs
      from the page's `data-baseline`; after a change of only the origins it does not.
- [ ] W139 `index.ts` exports the same names as before. Only `run.ts` and tests import `src/planner-baseline`, only through its index file, and the
      types declared again are mutually assignable with its own. Only `run.ts` and tests import `day.ts`, and `Intl` is in no other file of
      the module. Labels, ids, days, amounts and fact ids of a view are in no log entry and on no stderr
      line. `wire.ts`, `client-files.ts`, `config/example.json` and `package.json` are unchanged.

### Card balances (T175)

Page tests pass a fake `stored`, and startup tests use a synthetic store. View V and the examples S10 to S13 are in § Synthetic
examples. "The part" is `data-baseline-cards`.

- [ ] W140 With view V, whose `cards` is empty, neither the list page nor the compare page has a `data-baseline-cards` or `data-card` element or the
      text `Card balances`. Without `stored`, no page has them.
- [ ] W141 With the cards of example S10, the list page has the part once, as the last part of the source block: the heading, the paragraph word for word, and
      exactly the lines of S10 with their `data-card`, in that order. The other parts are those of example S1.
- [ ] W142 A known balance gives the words for its sign and the amount without `-`: above 0, 0 and below 0, 1 øre on each side of 0, and the largest and
      smallest safe integer (examples S10 and S11).
- [ ] W143 Each of the three reasons for `unknown` gives its text, and the line then has no `kr`, no day and no mark for old, also when `oldBefore` is
      far in the future.
- [ ] W144 A card balance is marked old exactly from the first day before `oldBefore`, with the `days` of the view (example S11).
- [ ] W145 A card that is off budget has text 3 at the end of its line: with a known balance, with an old one (after the mark) and with each
      reason for `unknown`. A card that is on budget never has it.
- [ ] W146 The compare page has the same part inside the closed `details` "Sources of the baseline": with an evaluation, with a planner error and after
      a refused write (422). With a baseline error, one with the part `card-balance` included, no page has it.
- [ ] W147 The note on the compare page has only its first sentence when a card balance is old, not known for each reason, or of a card off budget, each tried
      alone on view V. With example S2 and the same cards it has both sentences (example S12).
- [ ] W148 With `runPlannerWeb` and example S13: the line of the card is on the list page, with the nickname, `on_budget` and the balance from the config and the store, and the
      rows are those of S1. A balance that is stored during the run is in the next page load, without a restart. The change of the profile and that of
      `on_budget` in S13 give their lines. A stored balance that is not valid gives `Stored data is not valid (card balance of acc-002)`, and no part.
- [ ] W149 A nickname and an id with `<>&"'` are escaped on both pages. No nickname, id, day or amount of a card is in a log entry or on a stderr line, after the list page was seen to
      show them. `CardBalance` of `types.ts` and that of `src/planner-baseline` are mutually assignable, and `cards` is a required field of `StoredBaselineView`. `index.ts` exports
      the same names as before, and still only `run.ts` imports `src/planner-baseline`.
- [ ] W150 Property tests (fast-check) check both invariants marked T175 in § Invariants, over lists of 0 to 6 cards of every kind.

## Invariants

Property tests over generated synthetic requests, baselines, scenarios and clocks:

- No request without an accepted Host, a valid session and, for POST, a valid CSRF token and origin
  causes a repository write.
- No GET request causes a repository write. Nothing ever writes the baseline.
- Every response carries the security headers. No response body contains an inline script, an inline
  style, an event attribute or a URL to another origin. The only script element is the one of
  § Interactive pages (T039).
- (T039) No request to the script or JSON routes causes a repository write. A JSON route never answers
  a request without a valid session, or a POST without a matching `x-csrf-token`, with planner data.
- (T039, amended by T043) Every `WireAmount` has `ore` as a safe integer or null. Its `text` is
  `formatKronerDifference(ore)` for a row's difference and `formatKroner(ore)` elsewhere, or "-" when `ore`
  is null. A preview's `ore` values are those the compare page shows after the same input is saved.
- (T043) `formatKroner` is monotonic: a larger amount never shows fewer kroner. The shown krone amount
  is at most 50 øre from the exact amount. `formatKroner(−m)` is `formatKroner(m)` with the other sign,
  except that 0 has none.
- (T043) No page, preview or form post changes a stored amount because of display rounding.
- (T044) For any baseline and scenario that the planner evaluates, every amount in the band is the
  whole-krone form of one planner field, and equals the text for the same field in the `evaluation` rows.
- (T044) A suggestion is never a field's value: for any scenario, posting the edits form as rendered
  leaves the stored edits unchanged.
- (T044, words amended by T045) For any evaluation, the word for each lending check's status on each side is
  in the text of a `summary`.
- (T045) For any evaluation, every amount in the text of a bar is `formatKroner` of one planner field, and
  no text on the page depends on the geometry.
- (T045) For any evaluation, every bar's `x` and `x + width` lie from 0 to 100 per cent. On one scale, a
  larger value never gives a bar that ends further left, and two equal values give equal bars.
- (T045) For any evaluation, a lending check on one side has a bar exactly when its planner `limit` and
  `actual` are not null. A status `unknown` never gets the badge or the word of another status.
- (T046) For any baseline, scenario and typed edits that the planner evaluates: after a live update, the live
  parts equal those of the page after saving the same edits.
- (T046) For any sequence of field changes, answers and failures, in any order: unsaved results are on the
  page only with a mark "Not saved yet" or "Updating…", and "Not saved yet" is shown only when the results
  are those of the fields as they are now. The four live parts always come from one answer or all from the
  server's page, never mixed.
- (T046) For any such sequence that ends with an answer that gives the state "saved" or "no new results", the
  live parts equal those the server sent.
- (T110) For any sequence of field changes, answers, failures, `submit` events and leavings, in any order: when a
  field has changed or an answer has been shown, a leaving does not ask exactly in two cases: the last shown
  answer has `live.saved` true and no field has changed since its request was sent, or it is the first leaving
  after a `submit` event of the edits form with no field change in between.
- (T110) Leavings never change what the page shows or which requests are sent: the same sequence without them
  gives the same page and the same requests.
- (T141) For any list of documents that `readInvestments` accepts, and any fund in it: each figure on both
  investment pages is the stated text of one field of `investmentOverview`, and the text of a figure that is not
  known holds no digit.
- (T141) A fund has the mark `before-opening` or `later` exactly when its value is `outdated`. A total whose
  `without` is not empty always has the names of those funds, or the text "Unknown for every fund".
- (T141) On a fund page, exactly the movements with a day up to that of the opening are `Part of the opening
  holding`, and of the others exactly those with a day after that of the newest value are `After the day of the
  value`.
- (T141) The width of each bar, read as hundredths of a per cent, is the share of the overview. When the total value
  is above 0, the widths by fund add up to 100 %. When at least one fund also has a group, the widths by group add
  up to 100 % too; without one there is no bar by group.
- (T141) No request, whatever its method, path, query and body, causes a call of `add`. Amended by T215: apart from a POST to a route
  of § Investment forms. Amended by T217: or to a route of § Correction routes. Amended by T219: or to a route of § Fund routes.
- (T215) For any stored list that `readInvestments` accepts, and any POST to a form route: `add` is called at most once. When the
  answer is not 303, the stored documents are as before. After a 303 the stored list begins with the older documents, unchanged, and
  `readInvestments` accepts it.
- (T215) Any POST that gives 303, sent again right after, gives 303 with the same `location` and adds nothing.
- (T215) Entering never changes what counted: every fund, opening, movement and value that counted before still counts, with the same
  content.
- (T215) A saved amount is what `parseMoney` gives for the typed text without its spaces and with a point in place of a comma. For any
  Money from 0 to `MAX_AMOUNT_ORE`, the text of `formatAmount` is read as that amount.
- (T215) No message and no log entry holds a text that was typed, apart from what the fixed texts hold.
- (T217) For any stored list that `readInvestments` accepts, and any POST to a route of § Correction routes: `add` is called at
  most once. When the answer is not 303, the stored documents are as before. After a 303 the stored list begins with the older
  documents, unchanged, and `readInvestments` accepts it. A POST that gives 303, sent again right after, gives 303 with the same `location`
  and adds nothing. No message and no log entry holds a text that was typed, apart from what the fixed texts hold.
- (T217) After any POST that corrects or withdraws an entry, what counts for every key that is not one of the form's documents is the
  same as before, with the same content.
- (T217) A POST that corrects or withdraws an entry adds nothing when a document with one of its keys was stored after its form was opened.
- (T217) In a list that `createInvestmentDocument` made, for each entry that counts with a day from `EARLIEST_ENTRY_DAY` up to `today`: the
  form that corrects it, sent as it was opened, gives 303 and adds nothing.
- (T217) After a withdrawal that gives 303, the newest stored document with the key of the path has null.
- (T219) For any stored list that `readInvestments` accepts, and any POST to a route of § Fund routes: `add` is called at most once, with
  one `fund` document that has the id of the path. When the answer is not 303, the stored documents are as before. After a 303 the
  stored list begins with the older documents, unchanged, and `readInvestments` accepts it. A POST that gives 303, sent again right after, gives
  303 with the same `location` and adds nothing. No message and no log entry holds a text that was typed, apart from what the fixed texts hold.
- (T219) After any such POST, every other fund counts exactly when it did before, with the same name, group and entries and in the same order
  among the others. A fund that counts before and after it has the same entries.
- (T219) A POST to a route of § Fund routes adds nothing when a `fund` document with the id of the path was stored after its form was opened.
- (T219) In a list that `createInvestmentDocument` made, for each fund that counts and whose name no other fund that counts has: its `edit` form,
  sent as it was opened, gives 303 and adds nothing.
- (T219) After a withdrawal that gives 303, the newest stored `fund` document with the id of the path has null. When nothing was stored between
  opening its page and sending it, the number of entries that count in all funds together is then lower by exactly the number on that page.
- (T219) In a list that `createInvestmentDocument` made: withdrawing a fund, and then opening its `edit` form and sending it as it was opened,
  gives, when the last answer is 303, a list for which `readInvestments` has the same result as before the withdrawal.
- (T219) Every fund with a stored `fund` document is either among the funds of the overview or under "Withdrawn funds", and never in both.
- (T039) Whatever order the answers arrive in, the panel shows the answer to the latest request.
- (T039) The client requests only same-origin paths from the page's `data-preview-source` and
  `data-preview`. Every text it shows comes from a response or from its fixed texts. It sets no
  attribute outside the stated list.
- (T039) Chart geometry: every bar's `x` and `x + width` lie in `0..CHART_UNITS`. Within one domain, a
  larger value never gives a bar that ends further left. 0 is at `x(0)`, and the largest value at
  `CHART_UNITS` when it is positive.
- Text from the baseline, scenarios and requests appears in pages only escaped.
- No log entry contains any value from a request, the baseline or a scenario. The access token and
  session ids appear only in `announce` and in `set-cookie`.
- After a successful write the stored revision is exactly one higher. After a refused write, storage
  is unchanged.
- Every money value on the compare page is one of the module's display forms of the planner's exact value
  (§ Scenario page, T043). The module never computes money itself; rounding to whole kroner is for
  display only. Amended by T132: an amount in the source block is `formatMoney` of an exact value of the
  `StoredBaselineView`. Amended by T175: that of a card is without its `-`, and the words next to it say who owes whom.
- `formatMoney` round trip: removing the U+00A0 characters and the `kr` suffix and replacing `,` with
  `.` gives `toDecimalString(m)`.
- Session expiry is monotonic: once a session is refused as idle, it is never accepted again.
- No real data. Synthetic fixtures only, each with `"_synthetic": true`. Money is integer øre.
- Startup (T032): for any subset of the three secrets that is missing or malformed, the result is 1,
  stderr names exactly that subset, and neither output contains a secret's value.
- stdout only ever gets access links, and only when it is a terminal or the demo runs.
- (T132) For any view, the source block has exactly one row per item of the plan, in its order, and one line per
  absent item. Each row names a source, and a day, months or `no day`.
- (T132) For any plan, the money values, checks and fingerprint of a page are the same whether the plan comes from the file alone
  or from `stored`.
- (T132) A page never shows a baseline made from only a part of its sources: the file and `stored` both succeed, or the
  page shows an error and no result.
- (T132) No request writes a baseline, a record, a loan balance or an imported day.
- (T175) For any view, the source block has exactly one `data-card` line per entry of `cards`, in its order, and the part is there
  exactly when `cards` is not empty. A line has an amount and a day when the balance is known, and otherwise the text of its reason and neither.
- (T175) For any view and any two lists of cards, the list page and the compare page are the same outside `data-baseline-cards`, and the answers of
  `evaluation`, `preview-edits` and `preview-change` are the same.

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

Whole kroner and differences (T043; amounts in øre; every space in a result that contains `kr` before
the `kr` or between digits is U+00A0, the space in `Under 1` is U+0020):

| `m` | `formatKroner(m)` | `formatMoneyDifference(m)` | `formatKronerDifference(m)` |
|---|---|---|---|
| 0 | `0 kr` | `No change` | `No change` |
| 49 | `0 kr` | `+0,49 kr` | `Under 1 kr` |
| 50 | `1 kr` | `+0,50 kr` | `+1 kr` |
| −49 | `0 kr` | `-0,49 kr` | `Under 1 kr` |
| −50 | `-1 kr` | `-0,50 kr` | `-1 kr` |
| 120 | `1 kr` | `+1,20 kr` | `+1 kr` |
| 99950 | `1 000 kr` | `+999,50 kr` | `+1 000 kr` |
| 123456 | `1 235 kr` | `+1 234,56 kr` | `+1 235 kr` |
| 1260000 | `12 600 kr` | `+12 600,00 kr` | `+12 600 kr` |
| −1260050 | `-12 601 kr` | `-12 600,50 kr` | `-12 601 kr` |
| 9007199254740991 | `90 071 992 547 410 kr` | `+90 071 992 547 409,91 kr` | `+90 071 992 547 410 kr` |
| −9007199254740991 | `-90 071 992 547 410 kr` | `-90 071 992 547 409,91 kr` | `-90 071 992 547 410 kr` |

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
| X9 | GET show after X8 | `scenario.budget.categories.cat-food.amount` is `12 600,00 kr`; `difference.debtCostsTotal` is `+2 000,00 kr`, `difference.available` is `-2 000,00 kr`, `difference.netIncome` is `No change` (T043); disclaimer present (planner E2) |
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
| X31 (T043) | After X8, POST edits `category.cat-food=10000,50`, others empty; GET show | stored food edit 1000050 øre. `scenario.budget.categories.cat-food.amount` is `10 000,50 kr` and `difference.categories.cat-food.amount` is `-3 799,50 kr`. In the edits form, the input holds `10 000,50` and "In the scenario" shows `10 001 kr` |
| X32 (T043) | X6's scenario: GET show | every `difference` element has the text `No change` |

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
| Y11 (T063) | `node src/planner-web/main.ts`, without the flag | 1; only `finance: start Node.js with --disable-sigusr1`; no link |
| Y12 (T063) | as Y11, with `NODE_OPTIONS=--disable-sigusr1` | as Y11 |
| Y13 (T063) | `node src/planner-web/demo-main.ts`, without the flag | as Y11; no temporary directory is made |

Interactive pages (T039). The scenario after X8 has revision 2, and X6's scenario has no changes and
revision 1. "Header" means `x-csrf-token` with the session's CSRF token.

| # | Request or input | Expected |
|---|---|---|
| Z1 | GET `/client/planner.js`, no cookie | 200, `text/javascript; charset=utf-8`, body `CLIENT_FILES["planner.js"]`, route `client-script` |
| Z2 | GET `/client/nope.js` | 404 |
| Z3 | GET `/scenarios/<id>/evaluation` after X8 | 200 `result`, revision 2. Row `budget.categories.cat-food.amount`: scenario `{ ore: 1260000, text: "12 600 kr" }`. Row `debtCostsTotal`: difference `{ ore: 200000, text: "+2 000 kr" }`. Row `budget.available`: difference `{ ore: -200000, text: "-2 000 kr" }`. Row `netIncome`: difference `{ ore: 0, text: "No change" }`. `lending.scenario` has the key `loan-to-value.new-loan-1` with actual `{ ore: 60000000, text: "600 000 kr" }`; `lending.baseline` does not (texts amended by T043) |
| Z4 | POST `/scenarios/<id>/preview/edits` after X8, `category.cat-food=10000`, others empty, `revision=2`, header | 200 `result`. Food: scenario `{ ore: 1000000, text: "10 000 kr" }`, `edited` true. Transport: `5 500 kr` (planner E3; texts amended by T043). No write; stored revision still 2 |
| Z5 | Z4 with the `csrf` field and no header | 403 `refused` `csrf`, event `csrf-refused`, no write |
| Z6 | Z4 with `revision=1` | 409 `refused` `conflict` |
| Z7 | POST `/scenarios/<id>/preview/changes` on X6's scenario with X8's fields, `revision=1`, header | 200 `result`, `lending.scenario` has `loan-to-value.new-loan-1`. The stored scenario still has no changes |
| Z8 | POST preview/changes, `kind=set-rate`, `target=debt-001`, `rate=-1`, header | 422 `field-errors` with one error for `rate`, whose message does not contain `-1` |
| Z9 | Baseline source answers `missing`: GET evaluation, then POST preview/edits | 200 `baseline-error` with `["Baseline file not found"]`, then 422 with the same; event `baseline-error` both times |
| Z10 | GET evaluation without a cookie | 401 `refused` `session`, `application/json; charset=utf-8` |
| Z11 | X28's scenario: GET evaluation | 200 `planner-error` with `["Amounts are too large to calculate"]` |
| Z12 | GET evaluation with `sec-fetch-site: cross-site` | 403 `refused` `csrf` |
| Z13 | Budget chart with the values 0, 50 000 and 100 000 øre | `x(0)` = 0; widths 0, 500 and 1 000 |
| Z14 | Lending group: baseline actual −100 000, scenario actual 300 000, limit 0 on both | `x(0)` = 250. Baseline bar `x` 0, width 250. Scenario bar `x` 250, width 750. Both limit lines at 250 |
| Z15 | A chart where every value is 0 | Every bar has `x` 0 and width 0 |
| Z16 | Input events at 0, 100 and 200 ms, then at 600 ms; the second answer arrives before the first | POSTs at 500 and 900 ms. The panel shows the second answer, and the first is ignored when it arrives |
| Z17 (T043) | Z4 with `category.cat-food=10000,50` | Food: baseline `{ ore: 1380000, text: "13 800 kr" }`, scenario `{ ore: 1000050, text: "10 001 kr" }`, difference `{ ore: -379950, text: "-3 800 kr" }`. The row looks 1 kr off, as intended |
| Z18 (T043) | Z4 with `category.cat-food=13800,30` on X6's scenario, `revision=1` | Food: difference `{ ore: 30, text: "Under 1 kr" }` |

Scenario page layout (T044). Baseline B and the planner's options; amounts in the second column are whole
NOK, and the spaces in the expected amounts are U+00A0 (U+0020 in `No change` and `Under 1`). "Second
figure" is the one that shows not allocated or a shortfall.

| # | Baseline and scenario | Expected on the compare page |
|---|---|---|
| V1 | B; change A (X8) | Available `25 000 kr`, `-2 000 kr`. Second figure: Not allocated `0 kr`, `No change`. Income after tax `40 000 kr`, `No change`. Fixed costs `12 000 kr`, `No change`. Debt costs `3 000 kr`, `+2 000 kr`. Placeholders: savings `4 000 kr`, food `12 600 kr`, transport and other `4 200 kr` |
| V2 | V1 with food locked at 10 000,50 (X31) | Food: value `10 000,50`, no placeholder. Transport and other: empty value, placeholder `5 500 kr` |
| V3 | B; A and `add-fixed-cost` 30 000 (planner E6) | Available `-5 000 kr`, `-32 000 kr`. Second figure: Shortfall `5 000 kr`, `+5 000 kr`. Fixed costs `42 000 kr`, `+30 000 kr`. Every placeholder is `0 kr` |
| V4 | B without categories; A (planner E33) | Second figure: Not allocated `21 000 kr`, `-2 000 kr` |
| V5 | B without categories; V3's changes | Second figure: Shortfall `5 000 kr`, `-32 000 kr`, caption "Change in available money" |
| V6 | B without categories, with a fixed cost `fc-extra` 30 000; `remove-fixed-cost` `fc-extra` | Second figure: Not allocated `23 000 kr`, `+30 000 kr`, caption "Change in available money" |
| V7 | B with a fixed cost `fc-extra` 30 000; `remove-fixed-cost` `fc-extra` | Second figure: Shortfall `0 kr`, `-3 000 kr`, caption "Difference" |
| V8 | B; `set-fixed-cost` `fc-insurance` 2 000,30 | Fixed costs `12 000 kr`, `Under 1 kr`. Available `27 000 kr`, `Under 1 kr`. The full table shows `+0,30 kr` and `-0,30 kr` |
| V9 | B; food locked at 10 000. POST edits with `savings=x` and the rest empty | 422, nothing written. Savings: value `x`, placeholder `4 000 kr`. Food: empty value, no placeholder. The band shows the stored scenario |
| V10 | X17's scenario (planner error) | No band, no `details`, no placeholder. The edits form is there, and the error stands before "Changes" |
| V11 (words amended by T045) | B; A and `add-fixed-cost` 20 000 (planner E15, synthetic facts) | Summaries, without the symbols: `stress-test. Baseline: Pass. Scenario: Fail.` and `loan-to-value: new-loan-1. Scenario: Pass.` No `details` is open |

Bars and badges (T045). Baseline B, the planner's options and its synthetic lending facts; amounts in the
second column are whole NOK. A bar is given as `x` + `width`, and "limit" is the position of the limit line.
The spaces inside the amounts of the texts are U+00A0.

| # | Baseline and scenario | Expected on the compare page |
|---|---|---|
| U1 | B; change A (X8) | Largest amount 13 800. Every `x` is `0%`. Widths, baseline then scenario: fixed costs `87%`, `87%`; debt costs `7.2%`, `21.7%`; savings `29%`, `29%`; food `100%`, `91.3%`; transport and other `33.3%`, `30.4%`. No rows "Not allocated" and "Shortfall". Text of `scenario.debtCostsTotal`: `Scenario: 3 000 kr` |
| U2 | B; A and `add-fixed-cost` 30 000 (planner E6) | Largest amount 42 000. Fixed costs `28.6%`, `100%`; debt costs `2.4%`, `7.1%`; savings `9.5%`, `0%`. Shortfall `0%`, `11.9%`, with the texts `Baseline: 0 kr` and `Scenario: 5 000 kr`. No row "Not allocated" |
| U3 | B without categories; A (planner E33) | Largest amount 23 000. Not allocated `100%`, `91.3%`. No row "Shortfall" |
| U4 | B; A and `add-fixed-cost` 20 000 (planner E15) | Stress test: baseline `Baseline: 16 200 kr left, limit: at least 0 kr`, bar `37.7%` + `62.3%`; scenario `Scenario: -9 800 kr left, limit: at least 0 kr`, bar `0%` + `37.7%`. Both limits and both axis lines at `37.7%`. Badges Pass and Fail |
| U5 | B; A (X8) | Debt to income: baseline `0%` + `3%`, scenario `0%` + `18%`, limits at `100%`, text `Scenario: 720 000 kr, limit: at most 4 000 000 kr`. Loan to value, scenario only: `0%` + `100%`, limit at `100%`, badge Pass |
| U6 | B; A with other secured debt 100 000 (planner E25) | Loan to value: `Scenario: 700 000 kr, limit: at most 600 000 kr`, bar `0%` + `100%`, limit at `85.7%`, badge Fail |
| U7 | B; A with no property value, and change O (planner E22) | Stress test, scenario: badge Unknown, text `Scenario: no amounts, the monthly cost of other debt is unknown`, no `svg`. Its baseline side has the bar `0%` + `100%` and the limit at `0%`. Loan to value: badge Not applicable, text `Scenario: no amounts, no property value is entered`, no `svg` |
| U8 | B; A, with every lending fact `?` (planner E21) | Every badge is Unknown, every text of a check ends with `no amounts, a value from the lending rules is unknown`, and no check has an `svg`. The budget bars are as in U1 |
| U9 | B with no borrowers; no changes (planner E20) | Debt to income: two badges Not applicable, texts `Baseline: no amounts, no borrower is entered` and the same for `Scenario` |
| U10 | X17's scenario (planner error) | No `data-bar`, no badge and no `svg` in the server's page |

Live updates (T046). The scenario after X8 (baseline B and change A) unless stated; amounts typed are whole
NOK unless they have decimals, and fields not named are empty. Bars are widths, baseline then scenario. The
spaces inside the amounts are U+00A0.

| # | Typed | Expected |
|---|---|---|
| T1 | food `10000` | `saved` false. Second figure: Not allocated `0 kr`, `No change`. Lines: savings `4 000 kr`, food `10 000 kr` edited, transport and other `5 500 kr`. Table: `scenario.budget.categories.cat-food.amount` `10 000,00 kr` edited, `difference.categories.cat-food.amount` `-3 800,00 kr`, `difference.categories.cat-transport.amount` `+900,00 kr`. Largest amount 13 800: food `100%`, `72.5%`; transport `33.3%`, `39.9%`. Message `Not saved yet. Not allocated: 0 kr` |
| T2 | food `30000` | Second figure: Shortfall `9 000 kr`, `+9 000 kr`, caption "Difference". Transport and other `0 kr`. Largest amount 30 000: fixed costs `40%`, `40%`; debt costs `3.3%`, `10%`; savings `13.3%`, `13.3%`; food `46%`, `100%`; transport `15.3%`, `0%`. A new last row "Shortfall" `0%`, `30%`. Message `Not saved yet. Shortfall: 9 000 kr` |
| T3 | savings `4000`, food `12000`, transport `4000`, other `4000` | Every line is edited. Second figure: Not allocated `1 000 kr`, `+1 000 kr`. A new last row "Not allocated" and no row "Shortfall" |
| T4 | stored food edit 10 000,50; typed `10000.5` | `saved` true: no mark |
| T5 | stored food edit 10 000,50; typed nothing | `saved` false. Food `12 600 kr`, not edited, with that placeholder |
| T6 | food `12600`, the same as its suggestion; then nothing | First `saved` false: the amounts are the same, and food is edited. Then `saved` true, the server's content again, message `Same as the saved amounts.` |
| T7 | changes at 1 000, 1 100 and 1 200 ms; a `change` event without a new value at 1 250 ms; a change at 1 600 ms; the answer to the first POST at 1 650 ms | "Updating…" from 1 000 ms. POSTs at 1 500 and 1 900 ms. The first answer is ignored, and the mark stays "Updating…" until the second |
| T8 | T1, then food `x` | The saved results again, marks "Saved amounts", the form's rule text after the food input, message `The results are for the saved amounts. Fix the marked fields.` |
| T9 | savings and food both `90071992547409,91` | `planner-error`: message `The results are for the saved amounts. The typed amounts give no result: Amounts are too large to calculate` |
| T10 | T1, after the baseline's fixed cost changed since the page was loaded | The saved results, message `The results are for the saved amounts. The baseline has changed. Save the amounts or reload the page.` |

Unsaved amounts (T110). The same scenario and conventions as T1 to T10; the first answer has been shown unless
stated.

| # | Steps | Expected |
|---|---|---|
| R1 | nothing typed; leave | does not ask |
| R2 | food `10000`; leave at once, after the request is sent, and after its answer | asks three times |
| R3 | T1, then food emptied; leave before the answer and after it | asks, then does not ask: `live.saved` is true |
| R4 | stored food edit 10 000,50; typed `10000.5`; leave after the answer | does not ask (T4) |
| R5 | food `x`; leave after the answer | asks, with the message of T8 |
| R6 | T1; `submit` of the edits form; leave; leave again | does not ask, then asks |
| R7 | T1; `submit` of the "Rename" form; leave | asks |
| R8 | T1; `submit` of the edits form; food `11000`; leave | asks |
| R9 | the page of a refused post with savings `x`; leave before the first answer and after it | does not ask, then asks |
| R10 | T10, with food emptied again after the baseline changed; leave after the answer | does not ask: the baseline is another one, but `live.saved` is true |

Investments (T141). Funds, amounts and days are invented. IO1 to IO16 are the entries of `src/investments/SPEC.md`
§ Synthetic examples, "One fund". A, B and C are "Example fund A", "Example fund B" and "Example fund C" with the ids
`fund-a`, `fund-b` and `fund-c`, added in that order. Amounts in the second column are in øre, and a day without a year
is in 2030. The space before `kr` and `%` and between digits is U+00A0. "No value" stands for `Unknown: no value is
entered`.

| # | Funds | Total: paid in, received, value, gain | Marks of the total |
|---|---|---|---|
| J1 | A as IO8 and B as IO3, both in "Stocks"; C as IO13, without a group | `8 500,00 kr`, `0,00 kr`, `7 600,00 kr`, `+600,00 kr` | value and gain: `Without: Example fund C.` Value: `Values from 2030-01-31 to 2030-02-28, added up as they are.` and `Outdated: Example fund B.` |
| J2 | A as IO1 and B as IO6, both without a group; C as IO10 in "Bonds" | `2 000,00 kr`, `1 200,00 kr`, `7 600,00 kr`, `+300,00 kr` | paid in and gain: `Without: Example fund C.` Value: `Value on 2030-02-28.` |
| J3 | A as IO6, without a group | `1 000,00 kr`, `1 200,00 kr`, `0,00 kr`, `+200,00 kr` | none |
| J4 | Each with a purchase on 01-10 and a value on 01-31, without a group: A 1 000 000 000 and 1 000 000 000, B 100 and 100, C 100 and 0 | `10 000 002,00 kr`, `0,00 kr`, `10 000 001,00 kr`, `-1,00 kr` | value: `Value on 2030-01-31.` |
| J5 | A as IO13, without a group | `1 000,00 kr`, `0,00 kr`, `Unknown for every fund`, `Unknown for every fund` | none |

The funds of these examples:

| # | Fund | Paid in | Received | Value and its day | Gain or loss | Share and width | Marks |
|---|---|---|---|---|---|---|---|
| J1 | A | `6 000,00 kr` | `0,00 kr` | `6 500,00 kr`, `2030-02-28` | `+500,00 kr` | `85,53 %`, `85.53%` | `None` |
| J1 | B | `1 500,00 kr` | `0,00 kr` | `1 100,00 kr`, `2030-01-31` | `+100,00 kr` | `14,47 %`, `14.47%` | `Outdated value. 1 movement after its day: paid in 500,00 kr, received 0,00 kr. The value and the gain or loss do not include this.` |
| J1 | C | `1 000,00 kr` | `0,00 kr` | No value, for both | No value | No value; no bar | `None` |
| J2 | A | `1 000,00 kr` | `0,00 kr` | `1 100,00 kr`, `2030-02-28` | `+100,00 kr` | `14,47 %`, `14.47%` | `None` |
| J2 | B | `1 000,00 kr` | `1 200,00 kr` | `0,00 kr`, `2030-05-10` | `+200,00 kr` | `0,00 %`, `0%` | `None` |
| J2 | C | `Unknown: what was paid in for the opening holding is not entered` | `0,00 kr` | `6 500,00 kr`, `2030-02-28` | the same text as paid in | `85,53 %`, `85.53%` | `None` |
| J3 | A | `1 000,00 kr` | `1 200,00 kr` | `0,00 kr`, `2030-05-10` | `+200,00 kr` | `No share: the total value is zero`; no bar | `None` |
| J4 | A | `10 000 000,00 kr` | `0,00 kr` | `10 000 000,00 kr`, `2030-01-31` | `0,00 kr` | `100,00 %`, `100%` | `None` |
| J4 | B | `1,00 kr` | `0,00 kr` | `1,00 kr`, `2030-01-31` | `0,00 kr` | `less than 0,01 %`, `0%` | `None` |
| J4 | C | `1,00 kr` | `0,00 kr` | `0,00 kr`, `2030-01-31` | `-1,00 kr` | `0,00 %`, `0%` | `None` |
| J5 | A | `1 000,00 kr` | `0,00 kr` | No value, for both | No value | No value; no bar | `None` |

By group:
- J1: `Stocks: 100,00 %, value 7 600,00 kr`, width `100%`; then `Funds without a group: Unknown: no value is
  entered`, no bar. With C in "Stocks" too there is one group, `Stocks: 100,00 %, value 7 600,00 kr, without Example
  fund C`.
- J2: `Funds without a group: 14,47 %, value 1 100,00 kr`, width `14.47%`; then `Bonds: 85,53 %, value 6 500,00 kr`,
  width `85.53%`.
- J3 to J5: no "By group".

Pages of one fund, which is the only fund:

| # | Fund | Expected |
|---|---|---|
| J6 | A as IO9 | Paid in `5 000,00 kr`, received `0,00 kr`, value `5 200,00 kr` on `2029-12-31`, gain `+200,00 kr`. Mark: `2 movements on or before the day of the opening holding: part of it, and not counted again.` Opening holding: `2029-12-31`, `5 000,00 kr`. Movements: `2029-06-01`, `Sale`, `50,00 kr`, then `2029-12-31`, `Purchase`, `1 000,00 kr`, both `Part of the opening holding`. Values: `2029-12-31`, `5 200,00 kr`, `Newest` |
| J6 | A as IO11 | Gain `Unknown: the newest value is from before the day of the opening holding`. Mark: `Outdated value. It is from before the day of the opening holding.` "No movements are entered." |
| J6 | A as IO11, with a purchase of 10 000 on 01-10 and a sale of 5 000 on 01-20 | The mark of the row above, then `Outdated value. 2 movements after its day: paid in 100,00 kr, received 50,00 kr. The value and the gain or loss do not include this.` Both movements: `After the day of the value` |
| J7 | A as IO1 | Movements: `2030-01-10`, `Purchase`, `1 000,00 kr`, `Counted`. Values: `2030-01-31`, `900,00 kr`, `Not used, a newer one is entered`, then `2030-02-28`, `1 100,00 kr`, `Newest`. "No opening holding is entered." |
| J7 | A as IO5 | Received `30,00 kr`, gain `+40,00 kr`. The second movement: `2030-04-10`, `Payout`, `30,00 kr`, `Counted` |
| J7 | A as IO10 | Opening holding: `2029-12-31`, `Unknown: not entered` |
| J7 | A as IO15 | Paid in `1 000,00 kr`. Gain `Unknown: no purchase or opening holding up to the day of the value is entered`. The mark `later`, for 1 movement |
| J7 | A as IO16, without a group | Paid in `Unknown: no purchase and no opening holding is entered`. The text without a row for all three tables. "No group" |

Requests, with the funds of J1 unless stated:

| # | Request | Expected |
|---|---|---|
| J8 | GET `/investments`, GET `/investments/funds/fund-a`, and the same with `?x=1` | 200, route `investments` or `investment-fund`, event null |
| J8 | The same without a session | 401, the same routes, event null |
| J8 | The same with an unknown host | 421, `unmatched`, `host-refused` |
| J8 | POST, PUT or HEAD to either path | 405, `Allow: GET`, the same routes, event null |
| J8 | GET `/investments/`, `/investments/fund-a`, `/investments/funds`, `/investments/funds/`, `/investments/funds/Fund-A`, `/investments/funds/-a`, `/investments/funds/%66und-a`, `/investments/funds/fund-a/`, or an id of 65 letters `a` | 404, `unmatched`, event null |
| J8 | GET `/investments/funds/fund-d`; GET `/investments/funds/fund-a` after fund A was withdrawn | 404, `investment-fund`, event null |
| J9 | Only A, with 90 072 purchases of `MAX_AMOUNT_ORE` each; both pages | 200, event null, "Amounts are too large to calculate", no `data-figure`, `data-mark` or `data-bar`. The overview has the link to A, and the fund page has the movements without "How it counts" |

Investment forms (T215). `today` is 2030-06-30. Stored are A as IO1 in "Stocks" and B as IO8 without a group, unless the table says
otherwise. `<new>` is the id that the form got. A day without a year is in 2030, and an amount in "Expected" is in øre. "Saved" means 303, one
call of `add`, and the page of the fund as `location`.

| # | Request or form, and what is typed | Expected |
|---|---|---|
| K1 | GET of `/investments/new-fund` and of `/investments/funds/fund-a/enter/<kind>` for the six kinds; the same with `?x=1` | 200, `investment-fund-form` or `investment-entry-form`, event null |
| K1 | GET and POST to each of them without a session; with an unknown host | 401, the route of the method; 421, `unmatched`, `host-refused` |
| K1 | PUT, HEAD and DELETE to each of them | 405, `Allow: GET, POST`, the GET route |
| K1 | POST with another content type; with `MAX_BODY_BYTES` + 1 bytes; without `csrf`, with a wrong one, with `origin` `null`, with `sec-fetch-site` `cross-site` | 415; 413; 403 with `csrf-refused` |
| K1 | `/investments/funds/fund-a/enter`, `.../enter/`, `.../enter/fee`, `.../enter/Sale`, `.../enter/sale/`, `/investments/new-fund/`, `/investments/funds/Fund-A/enter/sale` | 404, `unmatched` |
| K1 | GET and POST of `/investments/funds/fund-d/enter/sale`; the same for A after it was withdrawn | 404, the route of the method, event null |
| K2 | new fund: `"  Example fund C "`, group `" Bonds "` | Saved: fund `<new>`, "Example fund C", "Bonds" |
| K3 | new fund: "Example fund C", group of two spaces | Saved: fund `<new>`, "Example fund C", group null |
| K4 | opening of A: `2029-12-31`, `5 000` | Saved: opening of A, 2029-12-31, 500 000 |
| K5 | opening of A: `2029-12-31`, no amount; the same with `0` | Saved: `paidIn` null; `paidIn` 0 |
| K6 | purchase of A: `2030-06-30`, `500,50` | Saved: movement `<new>`, purchase, A, 06-30, 50 050 |
| K7 | payout of A: `2030-04-10`, `30.00` | Saved: movement `<new>`, payout, A, 04-10, 3 000 |
| K8 | value of A: `2030-04-30`, `1200`; a sale of A: `2030-04-30`, `200` | Saved: value of A, 04-30, 120 000; movement `<new>`, sale, A, 04-30, 20 000 |
| K9 | sale in full of A: `2030-05-10`, `1 200` | Saved: movement `<new>`, sale, A, 05-10, 120 000, then value of A, 05-10, 0 |
| K10 | purchase of A: no day, no amount | 422, the message for a day that cannot be read, then that for the amount |
| K11 | purchase, sale, sale in full and payout of A: 06-01, `0`; `1000000000,01` | 422, `Amount: it must be above 0 and at most 1 000 000 000,00 kr` |
| K12 | value of A: 06-01, `1000000000,01` | 422, `Amount: it must be at most 1 000 000 000,00 kr` |
| K13 | each form with a day: `2030-07-01` | 422, `Day: it must not be after today` |
| K14 | new fund: name of two spaces; 101 letters `a`; "Example fund B" | 422, the message for `name`; the same; `Name: another fund has this name` |
| K15 | opening of B, which has one: another day or another amount | 422, `Opening holding: one is entered already` |
| K16 | value of A on 01-31: `950`; sale in full of A on 01-31 | 422, `Day: another value is entered for this day` |
| K17 | new fund: "Example fund C", group of 101 letters `a` | 422, the message for `group` |
| K18 | each form sent twice; K6 twice, with K7 saved between | The second time 303 to the same `location`, and nothing is added |
| K19 | K6 sent, then the same form with the amount `600` | 409, nothing is added |
| K20 | K6 sent; the movement is then withdrawn in the store; K6 sent again | 409, nothing is added |
| K21 | the form of K8 for the value is opened; a value of A on 04-30 with 130 000 is added; the form is sent | 409. With 120 000 added: 303, nothing is added |
| K22 | the form of K6 is opened; fund B gets a value, and A another name; the form is sent | Saved as in K6 |
| K23 | purchase of A: no `revision`, no day; `movement_id` `fund-a`; `revision` `01`; `revision` above the number of stored documents | 422 "The form was not complete"; the same; the same; 409 |

Amounts in a form, for a purchase and a value:

| Typed | Expected |
|---|---|
| `500`; ` 500 `; `500,00`; `500.0`; `0500` | 50 000 |
| `1 000`; `1000`; `1` U+00A0 `000,00`; `1` U+202F `000.00` | 100 000 |
| `12 345 678,90` | 1 234 567 890 |
| `0,01`; `1 000 000 000` | 1; 100 000 000 000 |
| `1.000`; `1,000`; `1.000,00`; `1,000.00`; `12 34`; `1 0000`; `1  000`; `5,`; `,5`; `-500`; `+500`; `500 kr`; `5e2`; `x`; nothing; 13 digits `0` | the message for an amount that cannot be read |
| `0` | a purchase: the message of K11; a value: 0 |

Days in a form, for a purchase:

| Typed | Expected |
|---|---|
| `2030-06-30`; ` 2028-02-29 `; `1900-01-01` | saved with that day |
| `2030-02-30`; `30.06.2030`; `2030-6-30`; `0030-06-30`; `1899-12-31`; nothing | the message for a day that cannot be read |

Correcting and withdrawing investments (T217). As for K1 to K23, with A's purchase `m1` and B's purchase `m2`. These two
names stand for the ids of the movements, and a test can use other ids, such as those of its helpers. So 8 documents are stored, and a
form that is opened has `revision` 8. "Saved" means 303, one call of `add`, and the page of the fund in the path as `location`, unless the
table says otherwise. A field that is not named is sent as it was filled in. Each row, and each case in it, starts from the same 8 documents.
Where a fund is withdrawn or renamed, the test adds that document itself.

| # | Request or form, and what is changed or typed | Expected |
|---|---|---|
| L1 | GET of `movements/m1`, `values/2030-01-31` and their `/withdraw` under A, and of `opening` and `opening/withdraw` under B; the same with `?x=1` | 200, `investment-entry-edit-form` or `investment-entry-withdraw-form`, event null. The cases of K1 for session, host, method, content type, size and CSRF hold for these paths too |
| L2 | GET under A of `opening`, `movements/m2`, `movements/m9`, `values/2030-01-30` and `values/2030-02-30`, each also with `/withdraw`; `movements/m1` under `fund-d`; `movements/m1` under A after A was withdrawn | 404, the stated route, event null |
| L3 | `values/2030-1-31`, `values/`, `movements/`, `movements/M1`, `movements/m1/`, `movements/m1/edit` and `opening/` under A | 404, `unmatched` |
| L4 | GET of the corrections of `m1`, of A's value on 01-31 and of B's opening; of an opening whose amount is not known | "Example fund A", `Purchase`, `2030-01-10`, `1 000,00`; "Example fund A", `2030-01-31`, `900,00`; `2029-12-31`, `5 000,00`; the day, and an empty amount. The options of `fund` are A and B |
| L5 | `m1`: `900` | Saved: movement `m1`, purchase, A, 01-10, 90 000. A then has paid in `900,00 kr` and gain `+200,00 kr` |
| L6 | `m1`: type `sale`, day `2030-01-11`, `900` | Saved: movement `m1`, sale, A, 01-11, 90 000 |
| L7 | `m1`: fund B | Saved: movement `m1`, purchase, B, 01-10, 100 000; `location` is the page of B. B then has paid in `7 000,00 kr` and gain `-500,00 kr`, and A has paid in `Unknown: no purchase and no opening holding is entered` |
| L8 | B's opening: `2029-11-30`, no amount | Saved: opening of B, 2029-11-30, null |
| L9 | A's value on 01-31: `950` | Saved: value of A, 01-31, 95 000 |
| L10 | A's value on 01-31: day `2030-02-01`; fund B | Saved: value of A, 01-31, null, then value of A, 02-01, 90 000. Saved: the same null, then value of B, 01-31, 90 000; `location` is the page of B |
| L11 | A's value on 01-31: day `2030-02-28`; the same with the amount `1100` | 422, `Day: another value is entered for this day`. Saved: value of A, 01-31, null, then value of A, 02-28, 110 000 |
| L12 | GET `withdraw` of `m1`; of A's value on 01-31; of B's opening; of an opening whose amount is not known | "Withdraw: Purchase", `Fund: Example fund A`, `Day: 2030-01-10`, `Amount: 1 000,00 kr`; "Withdraw: Value", A, 2030-01-31, `900,00 kr`; "Withdraw: Opening holding", B, 2029-12-31, `5 000,00 kr`; `Amount: not entered`. Each has the note for an entry |
| L13 | A also has a sale on 05-10 and a value of 0 on that day: GET of both pages of the sale. The same with a value of 1 øre; with the 0 on another day, or for that day in B; with a payout in place of the sale | The note about the value of 0. No such note in the other cases |
| L14 | Withdraw `m1`; A's value on 02-28; B's opening | Saved: the key with null. A then has the text of L7 for paid in. A has the value `900,00 kr` on `2030-01-31` and the gain `-100,00 kr`. B has paid in `1 000,00 kr`, and its page has the link "Opening holding" |
| L15 | `m1`: fund `fund-d`; no fund; type `fee`; no type; no day and no amount; `0`; `2030-07-01`. A's value on 01-31: no amount; `1000000000,01` | 422: `Fund: choose a fund from the list`; the same; `Type: choose a type from the list`; the same; the message for a day that cannot be read, then that for the amount; the message of K11; that of K13. The message for an amount that cannot be read; that of K12 |
| L16 | A also has a value on 2030-07-01: it is withdrawn; its day is corrected to `2030-06-30`. The same two with `today` 2030-07-01 | 422, `Day: it must not be after today`, for both. Both saved |
| L17 | Each form of L5 to L10 and L14 sent twice | The second time 303 to the same `location`, and nothing is added |
| L18 | The corrections of `m1`, of A's value on 01-31 and of B's opening sent without a change | 303, nothing is added |
| L19 | The correction and the withdrawal of `m1` are opened; `m1` gets the amount 110 000; each form is sent, the correction also without a day | 409 each time, nothing is added |
| L20 | The correction and the withdrawal of `m1` are opened; `m1` is withdrawn; the correction is sent, also without a day; the withdrawal is sent | 409 for both; 303; nothing is added |
| L21 | The withdrawal of `m1` is opened; `m1` is corrected to fund B; the form is sent. The same when B is withdrawn after that | 409, nothing is added, both times |
| L22 | The form of L10 for 02-01 is opened; a value of A on 02-01 with 80 000 is added; the form is sent. The withdrawal of A's value on 01-31 is opened and sent, the value is entered again, and the same page is sent again | 409, nothing is added. 409 for the second sending |
| L23 | The correction of `m1` is opened; B is withdrawn; the form is sent with fund B | 422, `Fund: choose a fund from the list`, with "Choose a fund" selected |
| L24 | POST to the correction `movements/m9` under A without `revision`; to that of `m1` without `revision` and without a day; with `revision` 9 and no day; with fund `fund-d` and no day; to `movements/m2` under A with the content of `m2` but 110 000 | 404; 422 "The form was not complete"; 409; 422 with the message for the day only; 409 |

Renaming, withdrawing and bringing back a fund (T219). As for L1 to L24, and five more documents are stored, in this order: fund C, "Example
fund C", without a group; its purchase `m3` on 03-01 of 50 000; its purchase `m4` on 03-02 of 60 000; `m4` with null; C with null. So
13 documents are stored, and a form that is opened has `revision` 13. "Saved" means 303, one call of `add`, and as `location` the page of
the fund, or `/investments` after a withdrawal. Each row, and each case in it, starts from the same 13 documents. Where the table
says that something is renamed, withdrawn, corrected or added by another page, the test adds that document itself.

| # | Request or form, and what is changed or typed | Expected |
|---|---|---|
| L25 | GET of `edit` and `withdraw` of A, and of `edit` of C; the same with `?x=1`. GET of `withdraw` of C, and of `edit` and `withdraw` of `fund-d`. GET of `edit/`, `Edit` and `withdraw/` of A, and of `edit` of `Fund-A` | 200, `investment-fund-edit-form` or `investment-fund-withdraw-form`, event null. 404, the stated route, event null. 404, `unmatched`. The cases of K1 for session, host, method, content type, size and CSRF hold for the paths of the first group too |
| L26 | GET of `edit` of A; of C | "Example fund A" and `Stocks`, button "Save", link "Back to the fund", no line about a withdrawn fund. "Example fund C" and an empty group, the line for a withdrawn fund, button "Bring back", link "All investments" |
| L27 | `edit` of A: `" Example fund D "`, group of two spaces | Saved: fund A, "Example fund D", null. The page of A then has the title "Example fund D", "No group" and still paid in `1 000,00 kr`. A is the first fund of the overview, and "By group" is gone |
| L28 | GET `withdraw` of A; of C without the document that withdraws it; of a fund D that was just added | `Fund: Example fund A` and `3 entries will no longer count with it.`; `1 entry will no longer count with it.`; "It has no entries." Each has the note of § Withdrawing a fund |
| L29 | Withdraw A | Saved: fund A with null. The overview then has B only, with the total paid in `6 000,00 kr` (before: `7 000,00 kr`), and "Withdrawn funds" with the links "Example fund A" and "Example fund C", in that order. The page of A is 404 |
| L30 | The overview; the same without the document that withdraws C | "Withdrawn funds" with the note and the one link "Example fund C" to its `edit` page, right before "Add a fund". No such heading and note |
| L31 | `edit` of C sent unchanged | Saved: fund C, "Example fund C", null. Its page has `m3`, with paid in `500,00 kr`, and not `m4`. It is the third fund of the overview, the total paid in is `7 500,00 kr`, and "Withdrawn funds" is gone |
| L32 | A was renamed to "Example fund C"; `edit` of C is opened and sent unchanged; then with the name "Example fund E" | 422, `Name: another fund has this name`, button "Bring back", link "All investments". Saved: fund C, "Example fund E", null |
| L33 | C counts again, `m3` is corrected to A, and C is withdrawn again; then `edit` of C is opened and sent unchanged | Saved: fund C, "Example fund C", null. `m3` counts for A, which has paid in `1 500,00 kr`, and C has no entry |
| L34 | `edit` of A: name of two spaces; 101 letters `a`; "Example fund B"; group of 101 letters `a`; name of two spaces and that group | 422: the message for `name`; the same; `Name: another fund has this name`; the message for `group`; only the message for `name` |
| L35 | The forms of L27, L29 and L31 sent twice. `edit` of A sent unchanged | The second time 303 to the same `location`, and nothing is added. 303 to the page of A, nothing is added |
| L36 | `edit` and `withdraw` of A are opened; A gets another name; each form is sent | 409 with the link "Back to the fund", nothing is added |
| L37 | `edit` of A is opened; A is withdrawn; the form is sent; the same with a name of two spaces | 409 with the link "All investments", nothing is added, both times |
| L38 | `edit` of C is opened and sent; C is withdrawn again; the same page is sent again. `withdraw` of A is opened and sent; A is brought back; the same page is sent again | 409 for the second sending, nothing is added, both times |
| L39 | `withdraw` of A is opened; a value of A on 04-30 of 120 000 is added; the form is sent; then `edit` of A is opened and sent unchanged | Saved: fund A with null. Saved: fund A, "Example fund A", "Stocks". A then has the value `1 200,00 kr` on `2030-04-30` and the gain `+200,00 kr` |
| L40 | POST to `edit` of `fund-d` without `revision`; to `edit` of A without `revision` and with a name of two spaces; with `revision` 14 and that name; with `revision` 14 and unchanged; to `withdraw` of C with `revision` `x`; with `revision` 14; to `withdraw` of A with `revision` 14 | 404; 422 "The form was not complete"; 409; 303, nothing is added; 422 "The form was not complete"; 303 to `/investments`, nothing is added; 409 |

Manual check for T219 (not a test): with `pnpm finance:demo` in a current browser, at 360 CSS pixels and at full width, with and without
scripts: change the name and the group of a fund, withdraw it, find it under "Withdrawn funds" and bring it back. It is clear before the
withdrawal what will no longer count, and the figures afterwards are those from before.

Manual check for T217 (not a test): with `pnpm finance:demo` in a current browser, at 360 CSS pixels and at full width, with and without
scripts: correct and withdraw an entry of each kind, and load a correction again after another fund was chosen: what counts now is
selected again. The tables with the new column scroll in their own box, and it is clear what will no longer count before a withdrawal is
saved.

Manual check for T215 (not a test): with `pnpm finance:demo` in a current browser, at 360 CSS pixels and at full width, with and without scripts: add a fund
and each kind of entry, and send one form twice with the back button. The day field is easy to use, a year of two digits is refused, and the browser suggests no earlier amounts.

Manual check for T141 (not a test): with `pnpm finance:demo` in a current browser, at 360 CSS pixels and at full
width, in light and dark mode: the figures, marks and bars of both pages are easy to read, the table of funds scrolls
in its own box, and the page does not scroll sideways.

Manual check for T110 (not a test): with `pnpm finance:demo` in a current browser: type an amount, then follow a
link, use another form, reload, go back and close the tab. The browser asks each time, and after "stay" the
page is as it was. Save the amount: it does not ask, also with the Enter key. Save a text that is not an amount: it
does not ask, and on the page that comes back a link asks. A page without typed text never asks. Go back to the page
after a saving, and note whether the browser loads it again.

Manual check for T046 (not a test): with `pnpm finance:demo` in a current browser, at 360 CSS pixels and at
full width, in light and dark mode: while typing, the field being typed in does not jump, also when a row of
the bars comes or goes above it; the bar at the bottom covers neither that field nor the end of the page;
opened sections stay open; reloading the page with typed text left in the form never shows it next to saved
results without a message; the console shows no CSP or Trusted Types errors. With scripts turned off, no mark,
bar or panel is seen, and saving works.

Manual check for T045 (not a test): with `pnpm finance:demo` in a current browser, at 360 CSS pixels and at
full width, in light and dark mode, with and without scripts: bars, limit lines and badges are easy to see
and tell apart, a limit line at either edge is visible, and the page does not scroll sideways.

Manual check for T044 (not a test): with `pnpm finance:demo` in a current browser, at 360 CSS pixels and at
full width, in light and dark mode, with and without scripts: the page does not scroll sideways, wide
tables scroll in their own box, and the text, placeholders, charts and sections are readable and usable.

Manual check (not a test): with `pnpm finance:demo` in a current browser, the panel and charts appear,
the browser console shows no CSP or Trusted Types errors, and with scripts turned off the pages behave
as before.

Baseline from stored data (T132). View V is the result of `src/planner-baseline/SPEC.md` § Synthetic examples, E2,
with `age` `{ days: 45, oldBefore: "2026-03-26" }`, so today is 2026-05-10, and an empty `cards` (T175). Spaces in amounts (before `kr` too) and before `%` are U+00A0.

**S1**, the source block of V. The months line is `Months used: 2026-02, 2026-03, 2026-04 (3 of 3 wanted).`

| `data-item` | Item | Amount | Source | Day or months | Notes |
|---|---|---|---|---|---|
| `incomes.inc-pay` | Income: pay | 30 333,33 kr a month | Stored records, average | 2026-02, 2026-03, 2026-04 | |
| `debts.loan-001` | Debt: example loan | 120 000,00 kr | Entered loan balance, rate 6 % from the config | 2026-04-30 | |
| `fixedCosts.fc-club` | Fixed cost: club | 200,00 kr a month | Entered by hand | no day | |
| `fixedCosts.fc-rent` | Fixed cost: rent | 10 000,00 kr a month | Stored records, average | 2026-02, 2026-03, 2026-04 | no record in the newest month |
| `categories.cat-food` | Category: food | 4 000,00 kr; 4 500,00 kr; 4 500,00 kr | Stored records, each month | 2026-02, 2026-03, 2026-04 | |
| `categories.unsorted` | Category: Spending without a rule | 0,00 kr; 0,00 kr; 700,00 kr | Stored records, each month | 2026-02, 2026-03, 2026-04 | |
| `borrowers.b1` | Borrower: b1 | 600 000,00 kr a year, other debt 0,00 kr | Entered by hand | no day | |

There is no "Not in the baseline". The lines of part 4 are `Money in without a rule or in doubt, not counted as income: 2026-02 0,00 kr,
2026-03 0,00 kr, 2026-04 300,00 kr`, `Transfers between accounts: 1 record, -2 000,00 kr` and `Payments on loans: 3 records, -7 500,00 kr`.
On the compare page the note has only its first sentence.

Each of these is applied to V alone. S2 to S4 are rows of E3 there:

| # | Change | Shown |
|---|---|---|
| S2 | `loan-001` absent, `no-balance` | `example loan: no loan balance is entered`; `In doubt, payments on a loan that is not in the baseline: 3 records, -7 500,00 kr`; the note's second sentence |
| S3 | a fixed cost by hand `fc-rent` of 1100000, label `rent` | 11 000,00 kr a month; Entered by hand; no day; `stored records of the rule with this id: 2026-02 10 000,00 kr, 2026-03 20 000,00 kr, 2026-04 0,00 kr` |
| S4 | a category by hand with the months 100000, 90000 | the sentence `Past spending uses only the newest 2, …`; `cat-food` has 4 500,00 kr; 4 500,00 kr and 2026-03, 2026-04 |
| S5 | `loan-001` with the rate 5.25 from the fact `synthetic.rate`, label `U` | `Entered loan balance, rate 5,25 % from synthetic.rate [U]` |
| S6 | `months` `none`, `not-imported`; `items` without those from records; every rule absent with `no-months`; `rest` and `historyMonths` null | `No months used: an account on budget has not been imported.`; `pay: no months to use` and the same for `rent` and `food`; no part 4; the note's second sentence |
| S7 | `balanceDay` 2026-03-26, then 2026-03-25; newest month 2026-03, then 2026-02 | the first of each pair is not marked; the second is `2026-03-25, older than 45 days`, and ` The newest month is older than 45 days.` |

**S8**, the day, with `sync.timezone` `Europe/Oslo` and 45 days:

| `now` | `today` | `oldBefore` |
|---|---|---|
| 2030-01-14T22:59:59.999Z | 2030-01-14 | 2029-11-30 |
| 2030-01-14T23:00:00.000Z | 2030-01-15 | 2029-12-01 |
| 2030-07-14T21:59:59.999Z | 2030-07-14 | 2030-05-30 |
| 2030-07-14T22:00:00.000Z | 2030-07-15 | 2030-05-31 |

`daysBefore("2028-03-01", 1)` is `2028-02-29`, and `daysBefore("2030-03-01", 1)` is `2030-02-28`.

**S9**, a store that cannot be read, for GET `/`:

| Case | Status and event | Text | Calls |
|---|---|---|---|
| `scenarios.list` gives `storage` | 500, `storage-error` | `The scenarios are not available.` | neither the baseline file nor `stored` |
| `scenarios.list` succeeds; `stored` gives `storage`, part `records`, id `acc-001` | 200, `baseline-error` | `Stored data could not be read (records of acc-001). Reload the page to try again.`, and the list of scenarios | the file once, then `stored` once |
| the next request, where all succeed | 200, null | `Baseline loaded from stored data and the baseline file` | the same |

Card balances (T175), worked out by hand and not run. "Off budget" below is `; this card is not on budget, so its purchases do not count as spending`.

**S10**, view V with six cards. The first five are on budget, and the last one is not:

| `accountId`, `label` | Balance | Line |
|---|---|---|
| `acc-101`, `first card` | 2026-05-09, `owed` 250000 | `first card: you owe 2 500,00 kr, balance fetched 2026-05-09` |
| `acc-102`, `second card` | 2026-05-09, `owed` 0 | `second card: nothing is owed (0,00 kr), balance fetched 2026-05-09` |
| `acc-103`, `third card` | 2026-05-09, `owed` -3000 | `third card: the bank owes you 30,00 kr, balance fetched 2026-05-09` |
| `acc-104`, `fourth card` | `not-configured` | `fourth card: balance not known, because the config does not say how to read it` |
| `acc-105`, `fifth card` | `balance-includes-pending` | `fifth card: balance not known, because what the bank gives includes items that are not booked yet` |
| `acc-106`, `sixth card` | `no-balance` | `sixth card: balance not known, because no balance that can be used is stored`, then "off budget" |

**S11**, view V with only the first card of S10, changed as stated:

| Change | After `first card: ` |
|---|---|
| `day` 2026-03-26 | `you owe 2 500,00 kr, balance fetched 2026-03-26` |
| `day` 2026-03-25 | `you owe 2 500,00 kr, balance fetched 2026-03-25, older than 45 days` |
| `day` 2026-03-25, and not on budget | the same, then "off budget" |
| `owed` 1 | `you owe 0,01 kr, balance fetched 2026-05-09` |
| `owed` -1 | `the bank owes you 0,01 kr, balance fetched 2026-05-09` |
| `owed` 9007199254740991 | `you owe 90 071 992 547 409,91 kr, balance fetched 2026-05-09` |
| `owed` -9007199254740991 | `the bank owes you 90 071 992 547 409,91 kr, balance fetched 2026-05-09` |

**S12**, the note on the compare page:

| View | Note |
|---|---|
| V with the first card of S10 from 2026-03-25; V with only the fourth, the fifth or the sixth card; V with the first card, not on budget | only the first sentence |
| example S2 with each of these cards | both sentences |

**S13**, through `runPlannerWeb` on 2026-05-10. The config, the file and the store are those of E2, but `acc-002` is at `bank-b` and has the kind `credit_card` and the nickname
`example card`. It stays off budget. The profile of `bank-b` has `balance_type` `ITAV` and `balance_check` `{ "includes_pending": false, "sign": "owed_negative" }`.

| Stored balances of `acc-002` (number, day, type, amount) | Change to the config | Line |
|---|---|---|
| 1, 2026-05-08, ITAV, -250000 | – | `example card: you owe 2 500,00 kr, balance fetched 2026-05-08`, then "off budget" |
| the same, and then during the run 2, 2026-05-09, ITAV, 3000 | – | `example card: the bank owes you 30,00 kr, balance fetched 2026-05-09`, then "off budget" |
| none | – | `example card: balance not known, because no balance that can be used is stored`, then "off budget" |
| 1, 2026-05-08, ITAV, -250000 | the profile has no `balance_check` | `example card: balance not known, because the config does not say how to read it`, then "off budget" |
| 1, 2026-05-08, ITAV, -250000 | `acc-002` has `on_budget` true | `example card: you owe 2 500,00 kr, balance fetched 2026-05-08`. Its records count then, so the rows can be others than those of S1 |

## Config options

In the instance-config schema since T014, apart from `access_link_file` (T032) and `stored_baseline` (T132, brought
in by T172, `src/config/SPEC.md` § Stored baseline option). Real values live in the private instance config. The values below are synthetic.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `planner_web` | object | optional | Absent means the page is not configured, and `pnpm finance:web` exits with an error | see below |
| `planner_web.port` | integer 1024–65535 | `8790` | Loopback port | `8790` |
| `planner_web.allowed_hosts` | list of lower-case `host` or `host:port` strings, no scheme or path | `[]` | Extra Host values, for access through a proxy set up outside the app | `["planner.example"]` |
| `planner_web.session_idle_minutes` | integer 1–1440 | `30` | Idle time before a session ends | `30` |
| `planner_web.cookie_secure` | boolean | `false` | Add `Secure` to the cookie (HTTPS through a proxy) | `false` |
| `planner_web.baseline_path_ref` | `secret:<name>` | required | Reference to the baseline file's path | `"secret:planner-baseline-path"` |
| `planner_web.access_link_file` (T032) | absolute path | absent | Private file for the access link; needed when stdout is not a terminal, for example under a service manager | `"/run/example-app/access-link"` |
| `planner_web.stored_baseline` (T132) | object | absent | Present: the baseline is built from stored data and the baseline file. Absent: the baseline file alone. The key is not filled in when absent. When the key is present, whatever its value, the section `planner_baseline` is required; a missing one is one `invalid-schema` issue at `planner_baseline`. A value that is no object, `null` included, and an unknown key are `invalid-schema` at their own path | `{ "old_after_days": 45 }` |
| `planner_web.stored_baseline.old_after_days` (T132) | integer 1–3650 | `45` | The page marks a loan balance, a card balance (T175) or the newest month used that is more days old than this. 45 leaves about two weeks to enter the next month-end balance | `45` |
| `store.path_ref`, `store.key_ref`, `store.tables_dir` (existing) | | | Store path, store key (64 hex digits) and tables directory, used at startup | see config SPEC |
| `FINANCE_CONFIG`, `FINANCE_SECRETS_DIR` (env) | path | required | The config file and the secrets directory | see config and secret-refs SPECs |
| `planner.*` (T006, T014) | | | Savings target and past months; mapped to `PlannerOptions` | see planner SPEC |
| `tax.income_year`, `tax.finnmark_zone` (existing) | | | Mapped to `PlannerOptions` | see config SPEC |

T039 adds no config option. The preview is always on, and the forms work the same without scripts.
T043 adds none either: the rounding and the sign rules are fixed. T044 adds none: the sections always
start closed, the colours are fixed, and light or dark mode follows the browser. T045 adds none. T046 adds
none: live updates are always on where scripts run. T063 adds none: the check of the start cannot be turned off.
T215, T217 and T219 add none: the forms use `sync.timezone`, which exists.
T110 adds none: the warning is always on where the live updates run. T141 adds none: the funds are private and are kept
in the store, and the pages are there for everyone who uses the planner page.

`hosting.access` stays `"vpn-only"`. The app never listens beyond loopback, and how the VPN reaches
the port is part of the private instance setup (ADR 0010).

## Out of scope

- Building the baseline from stored data: that is `src/planner-baseline`, which `run.ts` calls (T132).
- T132, follow-up tasks in the order in which they must be built. The building, the reading and the debts of
  `src/planner-baseline` (§ Out of scope there, built by T170 and T173) come before the second one:
  - Config: let the planner page use a baseline from stored data (T172, built). The two fields `planner_web.stored_baseline`
    of § Config options, and the rules and the test of `src/config` in § Existing rules and approved tests that change. The fields
    do not go into `config/example.json` yet (§ Demo).
  - Planner page: show a baseline from stored data (built by T174). W128 to W139, and the two tests of `src/planner-web` named there.
  - Follow-up task: Planner page: show the card balances next to the baseline (T176). § Card balances, W140 to W150. Its spec is T175.
  - Follow-up task: Planner demo: synthetic stored data (spec). The demo fills its own temporary store, and the example config gets the option.
    It does not need the card balances, but can show them when it comes after them.
- T175 also leaves out: a card balance in the plan or a debt made from one; a comparison by the app with a credit line entered by hand; the balances of
  accounts that are no credit card, which are not read; the amount of a balance that includes pending items; the days between the balance and
  the newest record.
- T132 also leaves out: editing the baseline, a rule or a loan balance on the page; a switch on the page between the two baselines; an age
  for items entered by hand (the document has no day); a mark on the scenario when a baseline amount changed; the names of payees or
  single records; keeping a built baseline in memory.
- Comparing several scenarios with each other, export and printing.
- T141: later pieces of the investment pages, in the order in which they must be built:
  - Planner web: the page for the investment overview (built by T214: § Investments, W116 to W127). It adds routes to
    the server, so it needs the security pass of ADR 0023.
  - Planner web: forms for investment entries (T215, spec only: § Investment forms). It settles how each entry is made.
  - Planner web: enter investments by hand (built by T216: W151 to W161). The forms write, so it needs the security
    pass of ADR 0023.
  - Planner web: correct and withdraw investments (T217, spec only: § Correcting and withdrawing investments). It settles how entries
    are corrected and withdrawn.
  - Planner web: correct and withdraw investment entries (built by T218: W162 to W171). The forms write, so it needs the security
    pass of ADR 0023.
  - Planner web: rename, withdraw and bring back funds (T219, spec only: § Renaming, withdrawing and bringing back a fund). It settles how a
    fund is renamed, withdrawn and brought back.
  - Follow-up task: Planner web: rename, withdraw and bring back funds (code): W172 to W182. The forms write, so it needs the security
    pass of ADR 0023.
  - Follow-up task: Planner web: bring in a file with investment entries.
  - Follow-up task: Runbook: enter investments by hand and from a file.
- T215, not planned: a list of corrected or withdrawn entries; suggestions for a group, a day or an amount; a warning for two equal entries on one day, which can both be right; a
  check that nothing comes after a sale in full.
- T217, not planned: a list of corrected or withdrawn entries; bringing back a single withdrawn entry; correcting several entries at once; a
  field that moves an opening to another fund; withdrawing a value with a day after today.
- T219, not planned: joining two funds, or moving all entries of a fund to another one at once; a page that shows the entries of a withdrawn
  fund; earlier names of a fund; renaming a group in all its funds at once; deleting a fund for good.
- T141, not planned: prices from outside, charts over time, a target for how the value is divided, tax, sorting the
  funds, showing corrected or withdrawn entries, and figures about investments on the list page.
- T039: charts over time (the planner gives one month, not a series); charts drawn by the server for
  pages without scripts (added in T045 as bars); saving from the script (autosave); updating the compare page's own tables in
  place (added in T046 for the results an edit can change); previews of rename, duplicate, delete or moving changes; sources in the preview panel (they
  stay on the compare page); the loans, tax and status pages of ADR 0013; renaming or splitting
  `src/planner-web`; a UI framework, a bundler or any new dependency; tests in a real browser.
- T046: redrawing the parts an edit cannot change (available money, incomes, fixed and debt costs, debts,
  lending checks, deduction); live updates on a page without an evaluation; saving from the bar or by itself
  [V: decision, owner, T046]; any change to the change forms and their preview panel. The warning about unsaved
  amounts, left out in T046, is added by T110 (§ Live updates).
- T110: keeping typed amounts in browser storage, or bringing them back after a saving that was refused with a
  page without the form; a warning on the change forms, on other pages, or on a page without scripts or without
  live updates; a text of the app's own in the browser's dialog; checking again when the browser shows a page
  from its memory.
- T045: bars for income, available money, single incomes and debts, and past averages; differences in the
  bars; new names for the rules and subjects of the checks; badges in the preview panel.
- T044: remembering which sections are open, a switch for light and dark mode, stacked table rows on narrow
  screens, a suggestion for a locked line (the planner does not give one), and the layout of the list,
  change-form and confirmation pages.
- T043: colours for differences, new row headings, results on the list page, whole kroner in the tables
  with øre, and a config option for rounding.
- TLS in the app, the VPN, and any proxy or port forward (private instance setup).
- More than one user, accounts or roles. Rate limiting (the token is 256 random bits and single-use).
- Listening on IPv6 loopback or any non-loopback address.
- A service file, running in the background, restarting, and reloading the config while running (T032).
- Checking for `--inspect` and similar options, also in `NODE_OPTIONS`, or for a later option that turns
  `--disable-sigusr1` off again (T063; § Startup states the requirement). The repository's other Node.js
  commands, which hold no secrets. A shared file for the hook and signal handling of the entry files.
- Creating the store key or any other secret, and a first-run assistant (T032).
- Downloading the withholding tables at startup or with a command (T032). The command is a module of its
  own (`src/tables-command/SPEC.md`).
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
- `pnpm` passes `SIGTERM` on to the command and waits for it, but then ends by the signal, so the exit code
  is lost [L, tried on 2026-12-21 with pnpm 12.24.0 and `finance:demo`]. A service manager can run
  `node --disable-sigusr1 src/planner-web/main.ts` directly instead. W36 tests the node command, so this
  does not block.
- T063: a service that runs `node` without `--disable-sigusr1` stops starting after the upgrade, until the
  flag is added. The message says so. This is intended [V: decision, owner].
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
- T039: whether `node:module` `stripTypeScriptTypes` is stable enough in the pinned Node version, or
  whether the build should use the pinned `typescript` [U]. The plan chooses, and W47's drift test
  covers either choice.
- T039: which browsers enforce `require-trusted-types-for` [U]. Where a browser ignores it, the
  static rules (W48) and the DOM-rule tests (W59) still hold, so this does not block the task.
- T039: whether every current browser accepts `redirect: "error"` and `cache: "no-store"` on a
  same-origin `fetch` as the spec expects [L]. The manual check covers this.
- T043: an amount below half a krone that is not a difference shows as `0 kr`, for example a small
  shortfall in the preview [U: decision]. The table on the compare page shows its øre.
- T043: the badge for the lending status `unknown` is settled in § Bars and badges (T045), and the "not
  allocated or shortfall" figure in § Layout (T044).
- T046: whether browsers put typed text back into the form before or after the script starts when the page
  is reloaded [U]. If after, that text stays without a message until the next change. The inputs have
  `autocomplete="off"`, which should prevent it [L]. The manual check covers this, so it does not block.
- T110: browsers show the dialog only after the user has clicked or typed in the page [L]. So a page with text
  left by a refused write may close without a question when nothing on it was touched. The app cannot change
  that.
- T110: whether every current browser asks after `preventDefault()` alone [L]. `returnValue` is set too, for
  browsers that need it, so this does not block the task.
- T110: whether `beforeunload` comes right after the `submit` event and once for each saving, in every current
  browser [L]. The manual check covers this. If it came twice, the browser would ask once too often; no amount
  would be lost without a question.
- T046: whether every current browser keeps the scroll position steady when a row of the bars comes or goes
  above the form [L]. The manual check covers this.
- T046: the wording of the marks and messages, and "Same as the saved amounts." when the typed amounts are the
  stored ones again [U: decision].
- T045: whether screen readers read a `summary` with badges, and the texts of the bars, in a useful way [U].
  They are normal page text, so this does not block the task.
- T045: whether every current browser draws `svg` lines and bars with positions in per cent and no
  `viewBox` as expected [L]. The manual check covers this.
- T141, none blocks the task that builds it: whether the table of funds with eight columns is comfortable on a narrow
  screen [U]; it scrolls in its own box, the fund page has the same figures below each other, and the manual check
  covers it. Whether the wording of the reasons and marks is clear to the user of the app [U]. How long a page with
  some thousands of entries takes, since each request opens every entry [U] (`src/store/SPEC.md` § Open questions).
- T215, none blocks the task that builds entering: whether a browser sends the year `0030` when two digits are typed in a day
  field [L]; the server refuses it in any case. Whether 1900 is early enough as the first year [U: decision]. Whether the
  notes and messages are clear to the user of the app [U]; the manual check covers it. The page of a 409 does not show the
  typed text again [U: decision]: a form that can be sent at once would hide that something changed.
- T217, none blocks the task that builds it: whether a browser keeps an older choice of a `select` with `autocomplete="off"` when
  the page is loaded again [L: no]; the manual check covers it, and the page always shows which fund is selected. Whether the texts of
  the withdrawals are clear to the user of the app [U]; the manual check covers it. A value with a day after today can only be
  withdrawn when that day has come [U: decision]: the rules for entries stay as they are, and it needs a clock that was ahead.
- T219, none blocks the task that builds it: whether an entry that is saved after the page of a withdrawal was opened should stop the withdrawal
  of its fund [U: decision: no]; nothing is lost, because the entry comes back with the fund. Whether "No funds are entered yet." is clear when
  there are only withdrawn funds [U]; the part "Withdrawn funds" stands right below it. Whether the title "Change name or group" is clear on the page that brings a fund
  back [U]; its line and its button say what it does. The manual check covers the last two.
- T044: whether every current browser lets the keyboard scroll a `.table-scroll` box with nothing to focus
  in it [U]. The manual check covers this, so it does not block the task.
- T132: how long it takes to read all stored records for each page and each live update [U]. The store's SPEC expects
  ten years to be fast enough [L], but it is not measured there. Not blocking: a slow answer shows "Updating…". The implement phase of
  T174 measures it once and writes the result in its task file: a synthetic store with 3 accounts, 100 records a month in each
  for 10 years, and one loan; the list page, the compare page and `preview-edits`, five times each, with the middle time and
  the longest. It is no test and has no limit to pass. If it is too slow, a cache needs a task of its own.
- T132: whether 45 days is a good default for "old" [U: decision]. It is a config option.
- T175: whether a balance that a bank gives for a card is right as it is shown, with the sign that the profile says [U]. It is checked with the user's own data,
  outside this repository, before first use (`src/planner-baseline/SPEC.md` § Open questions of the second part). Not blocking: it is never in the plan.
- T175: whether 45 days also suits a card balance, which each import can renew, or whether it needs a shorter limit of its own [U: decision, the same option].
  Not blocking: the day is always shown.
- T039: whether a module script on a page under this CSP also needs a `nonce` or hash [L: no;
  `script-src 'self'` allows same-origin module scripts and their static imports]. The manual check
  covers this.
