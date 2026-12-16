# Planner web: specification

Status: Local server approved at the T007 spec gate (PR #31); T026 amendment (credit limit, other
secured debt, check reason, to match `src/planner/SPEC.md`): approved at the T026 spec gate and merged
(PR #65). T029 amendment (names and labels are trimmed, then counted in the planner's unit): approved
at the T029 spec gate and merged (PR #77). Not yet implemented.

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

// ---- Ports (store implements them in follow-up task T015; tests use in-memory fakes) ----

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
  /** TCP port on 127.0.0.1. `startServer` also accepts 0 (any free port, for tests). */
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
  /** Raw body; empty for GET. */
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
  handle(request: WebRequest): Promise<WebResponse>;
};

export type ServerStartError = { readonly kind: "listen-failed"; readonly code: string };

export type BaselineIssue = { readonly path: string; readonly message: string };

// ---- Functions ----

/** Builds the handler. Pure apart from the injected dependencies. */
export function createPlannerWeb(deps: PlannerWebDeps): PlannerWeb;

/** Listens on 127.0.0.1 only, reads bodies up to MAX_BODY_BYTES and passes each request to `web.handle`. */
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

/** Maps the instance config to planner options, page settings and the baseline path reference. */
export function settingsFromConfig(config: InstanceConfig): {
  readonly options: PlannerOptions;
  readonly settings: PlannerWebSettings;
  readonly baselinePathRef: string;
};
```

`main.ts` is the composition root and is not exported. It loads the config, facts and withholding
rules the way the running app does (T009). If the rules cannot be loaded, `withholdingRules` is null
and the planner reports `no-withholding-rules` on the page for each gross income. It builds the
ports from store's T015 functions, calls `start()` and then `startServer`.

#### Needed from other modules

- **`src/store`** (follow-up task T015, after store's Encryption spec): functions that give a
  `ScenarioRepository`, with documents encrypted at rest like other store data, and a `BaselineSource`
  for a plain JSON file at a resolved path. The baseline reader never writes or creates the file.
  Store may not import `planner`, so the types are structural: store returns objects of this shape.
- **`src/core`** (T013): the canonical percent string of a `Rate`, for `formatPercent`. Its name is
  decided in T013 [U].
- **`src/config`** (T014, scope widened by this task): the `planner_web` section below.
- **`src/planner`**: `parseScenario`, `serialiseScenario`, `applyChanges`, `evaluateScenario` and
  their types (T006).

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

#### Request pipeline

Every request passes these checks in order. The first one that fails gives the response, and the
later checks do not run:

1. **Host**. The `host` header, lower-cased, must equal `127.0.0.1:<port>`, `localhost:<port>` or an
   entry of `allowedHosts`. Otherwise the response is **421**, the event is `host-refused` and no cookie
   is set. A missing header is refused too.
2. **Route**. A path that is not in the route table gives **404**. A known path with another method
   gives **405** with an `Allow` header. The query string matters only for `login` and `change-form`.
3. **Session**. Every route except `login` and `style` needs a valid session. Otherwise the
   response is **401**: a page that says to open the access link printed on the server console, and
   shows no planner data.
4. **Body** (POST only). If the `content-type` is not `application/x-www-form-urlencoded` (a
   `charset` parameter is allowed), the response is **415**. A body over `MAX_BODY_BYTES` gives
   **413**; `startServer` stops reading at that size and answers 413 itself.
5. **CSRF** (POST only). The form field `csrf` must equal the session's CSRF token, compared in
   constant time. If an `origin` header is present, it must be `http://` or `https://` followed by an
   accepted Host value (`null` is refused). If a `sec-fetch-site` header is present, it must be
   `same-origin` or `none`. Any failure gives **403** with the event `csrf-refused`.
6. **Handler**. The route's own work runs.

Whatever the status, every response carries these headers:

| Header | Value |
|---|---|
| `content-security-policy` | `default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'` |
| `x-content-type-options` | `nosniff` |
| `referrer-policy` | `no-referrer` |
| `cache-control` | `no-store` |
| `x-frame-options` | `DENY` |
| `cross-origin-opener-policy` | `same-origin` |
| `cross-origin-resource-policy` | `same-origin` |

It also sets `content-type` (`text/html; charset=utf-8`, or `text/css; charset=utf-8` for `style`).
No `server` or `x-powered-by` header is ever sent.

#### Access token and sessions

- There is at most one **pending access token**. `start()` makes it from `TOKEN_BYTES` random bytes,
  base64url-encoded, and calls `announce("http://127.0.0.1:<port>/login?token=<token>")`.
- `GET /login?token=<t>` with the pending token, compared in constant time, consumes the token. It
  creates a session with a new session id and a new CSRF token, each made from `TOKEN_BYTES` random
  bytes. It then makes and announces a new pending token, so the next device or the next expired
  session can log in. The response is **303** to `/` with
  `Set-Cookie: planner_session=<id>; HttpOnly; SameSite=Strict; Path=/`, plus `; Secure` exactly when
  `cookieSecure`. There is no `Max-Age` or `Expires`. The event is `login`. An existing session
  cookie on the request is replaced.
- A wrong, already used or missing token gives **401** with the event `login-refused`. No cookie is
  set and no new token is made.
- Sessions live in memory only and end when the process stops. A request whose session was last seen
  more than `sessionIdleMinutes × 60 000` ms before `now()` ends that session and gets **401**, with
  the event `session-expired`. A request at exactly the limit still passes. Every request that passes
  the session check updates the last-seen time.
- `POST /logout` ends the session and gives **303** to `/`, with
  `Set-Cookie: planner_session=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/`.

#### Routes

`<id>` is a scenario id (`scn-` plus 16 lower-case hex digits) and `<n>` a 0-based change index, both
in decimal. Any other shape is **404**. Every POST form carries `csrf`. Each write also carries
`revision`, the revision the page was rendered from.

| Route | Method and path | Fields | Effect | Success |
|---|---|---|---|---|
| login | GET `/login?token=` | | See above | 303 `/` |
| logout | POST `/logout` | | Ends the session | 303 `/` |
| style | GET `/style.css` | | The one stylesheet, a fixed file in the module | 200 |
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
  a new id is drawn, up to `SCENARIO_ID_ATTEMPTS` tries in all. After that the response is **500**.
- **Names and labels**: the handler trims the ends of a posted `name` (create, rename, duplicate) and of
  a posted `label` (change forms) with `String.prototype.trim`, and passes the trimmed text on. The
  planner's label rule then applies: 1 to 100 UTF-16 code units (`src/planner/SPEC.md` § Rules, plan
  validation rule 1). Text of only spaces is therefore refused as empty. The planner itself does not
  trim, so labels in the baseline document count as given.
- **Writes**: the handler builds the new `Scenario` and checks
  `parseScenario(serialiseScenario(s))`. Any issue gives **422**, and nothing is written. Otherwise it
  calls the repository. A `revision-conflict` gives **409**: a page saying the scenario changed
  elsewhere, with a link to reload it. A `not-found` gives **404**. A `storage` error gives **500**
  with the event `storage-error`. A missing or non-integer `revision` gives **422**.
- **Change forms** offer only targets that exist in the plan after the scenario's current changes
  (debts, incomes, fixed costs and borrowers, in plan order). A posted target that is not there
  gives **422**. An unknown `kind` gives **404** on the form and **422** on the post.
- **Change fields**: money in kroner (`parseMoneyInput`), rates in percent (`parsePercentInput`),
  `term_months` a decimal integer, `amortisation` `annuity` or `serial`, `card_method` `table` or
  `percent`. `property_value` may be empty, which means null. `other_secured_debt` may be empty, which
  means 0. `set-borrower` takes an existing
  borrower id or `new`.
- **Ids for added items** are `new-loan-<k>`, `new-income-<k>`, `new-cost-<k>` and `new-borrower-<k>`.
  `k` is the smallest integer ≥ 1 for which the id is used neither in that collection of the baseline
  nor by any change of the scenario.
- **Move**: `up` on change 0, `down` on the last change, or an index out of range gives **422**.
- **Edits**: only the fields for savings and the categories in the current plan are read. An empty
  field means not edited (unlocked); a value locks it. Edits for categories no longer in the plan are
  dropped on this write.
- **Form errors** (422) render the same form again with the typed text (escaped) and one message per
  bad field, naming the field and the rule, never the value. Nothing is written.
- **Evaluation errors** are not write errors. A saved scenario that the planner rejects, for example
  after a change is deleted or the baseline file changes, is shown with the planner error in place of
  the results.
- **GET requests never call `create`, `update` or `remove`.**

#### Pages

- Every page is a complete `<!doctype html>` document with `<html lang="en">`, one stylesheet link
  `/style.css`, and a logout form once a session exists. The text is English.
- No page contains a `script` or `style` element, a `style` attribute, an `on…` event attribute, or
  a URL with a scheme or a leading `//`. Every `href`, `src` and `action` is a path that starts with a
  single `/`.
- Every piece of text from the baseline, the scenarios or form input is HTML-escaped (`&`, `<`, `>`,
  `"`, `'`) in text and attribute values.
- The **list** page shows the baseline status: "Baseline loaded", or the baseline error below. It
  lists every scenario by name, sorted by name and then id, and shows the create form. A scenario
  whose stored document fails `parseScenario` is listed as "Unreadable scenario" with its id and a
  delete link.
- The **compare** (show) page:
  - Shows the disclaimer "Estimates for planning, not financial advice." near the top.
  - Has three columns, baseline, scenario and difference, for every money value of `Evaluation` and
    `Difference`. Each value sits in an element with `data-value="<side>.<path>"`, where `<side>` is
    `baseline`, `scenario` or `difference`. `<path>` uses the planner's field names, with list items
    by id, for example `scenario.budget.categories.cat-food.amount`,
    `baseline.debts.debt-001.monthlyCost` and `difference.debtCostsTotal`. The element's text is
    `formatMoney(value)`, or `-` for a null value.
  - Marks an edited budget line with the text "edited" (`data-edited="true"`).
  - Shows each lending check with its rule, subject, status (`pass`, `fail`, `unknown`,
    `not-applicable`), `reason` when it is not null (`unknown-fact` or `other-debt`), `limit` and
    `actual` (as `formatMoney`, or `-` when null), and its sources as `<ref> [<label>]`.
  - Shows the interest deduction as `data-value="interestDeduction.yearly"`, or the text "unknown",
    with its sources.
  - Lists the changes in order with a short description, using `formatMoney` and `formatPercent` and
    escaped labels, plus delete, up and down buttons. Up is left out for the first change and down
    for the last.
  - Has links to the change form of each of the 10 kinds, the edits form (pre-filled with the
    current edits, with each category's suggested amount and past average shown), and rename,
    duplicate and delete.
- **Baseline errors**: `missing` shows "Baseline file not found", `unreadable` shows "Baseline file
  could not be read", and `invalid-json` shows "Baseline file is not valid JSON". `parseBaseline`
  issues are listed as `<path>: <message>`. The list page still works. The show page returns 200 with
  the error and no results, and logs the event `baseline-error`. The server keeps running.
- **Planner errors** are shown as their kind plus the ids, paths, rules or indexes they carry.

#### Logging

Each request gives exactly one `log` call with `LogEntry`. A `GET` or `POST` method is logged as is;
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
  that names the rule and never contains a value from the input.

#### Display formatting and form input

- `formatMoney(m)`: start from `toDecimalString(m)`. Split off the sign and the two decimals, group
  the integer digits in threes from the right with U+00A0, replace `.` with `,` and append
  U+00A0 `kr`. Negative values start with `-` (U+002D). This is string work only.
- `formatPercent(r)`: start from core's percent string (T013). Group nothing, replace `.` with `,`
  and append U+00A0 `%`.
- `parseMoneyInput(s)` and `parsePercentInput(s)`: trim the ends, remove every U+0020, U+00A0 and
  U+202F, replace each `,` with `.`, then call `parseMoney` or `parsePercent` and return its result
  unchanged.

## Acceptance criteria

### Local server (T007)

Exports and boundaries
- [ ] W1 `src/planner-web/index.ts` exports exactly the names in § Local server. The boundary test
      sees imports only from the index files of `core`, `config`, `facts`, `tax`, `planner` and
      `store`, plus `node:http` and `node:crypto`. `node:http` appears only in `server.ts`, and
      `store`, `facts` and `tax` only in `main.ts`. From `core` only types, `parseMoney`, `toDecimalString`,
      `parsePercent` and T013's percent string are imported, so there is no money arithmetic. No
      `node:fs`, `node:net`, `node:https` or `node:child_process`, no global `fetch`, no `Math.random`,
      and no rate, limit or tax literal.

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
- [ ] W20 Every example in "Formatting and input" below passes. For every Money `m`,
      `parseMoneyInput(formatMoney(m)` with the trailing U+00A0 `kr` removed`)` returns `m`.
- [ ] W21 The baseline example parses with `ok: true` to the matching `Plan`. A missing required key,
      an unknown key at each level, a `version` other than 1, both or neither of net and gross, a bad
      `term`, a negative, fractional or unsafe `_ore` value, a bad id, an empty label, a bad rate
      string and `_synthetic: false` each give an issue at its path. A document with three problems
      gives three issues. No message contains a value injected into any field.

Logging and config
- [ ] W22 Each request gives exactly one log entry with the method, route name, status and the event
      stated for that case. Distinctive values injected into the path, query, headers, cookie, body,
      baseline and scenarios never appear in any entry. An exception in a handler gives 500 and the
      event `internal-error` with no message.
- [ ] W23 `settingsFromConfig` maps every row of § Config options, defaults included.

General
- [ ] W24 Every synthetic example below passes as a test. Every fixture carries `"_synthetic": true`.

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

## Config options

Added to the instance-config schema by T014 (widened by this task). Owner values live in the private
instance config. The values below are synthetic.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `planner_web` | object | optional | Absent means the page is not configured, and `main.ts` exits with an error | see below |
| `planner_web.port` | integer 1024–65535 | `8790` | Loopback port | `8790` |
| `planner_web.allowed_hosts` | list of lower-case `host` or `host:port` strings, no scheme or path | `[]` | Extra Host values, for access through a proxy set up outside the app | `["planner.example"]` |
| `planner_web.session_idle_minutes` | integer 1–1440 | `30` | Idle time before a session ends | `30` |
| `planner_web.cookie_secure` | boolean | `false` | Add `Secure` to the cookie (HTTPS through a proxy) | `false` |
| `planner_web.baseline_path_ref` | `secret:<name>` | required | Reference to the baseline file's path | `"secret:planner-baseline-path"` |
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
- The store side of the ports (T015) and the config schema change (T014).
- Any write to Actual Budget or to real transactions. Any AI (ADR 0005). The optimiser (ADR 0007).
- Locale choice: the UI is English with Norwegian number formatting only.

## Open questions

- The baseline file is plain JSON like the instance config, while store data is encrypted at rest.
  Is that acceptable, or should the baseline also be encrypted (it then cannot be edited by hand)
  [U: decision, plain]?
- The access link goes to stdout. If the host's service manager keeps stdout in a system log, anyone
  who can read that log can use the pending token until it is consumed [U]. A later option could
  write it to a file with mode 0600 instead.
- The name of core's canonical percent string for a `Rate` is decided in T013 [U].
- Scenario encryption: settled in store's Encryption section, approved and merged in T015 (PR #39).
- Whether the protocol limits (body size, timeouts) should become config options rather than
  constants [U: decision, constants].
- Whether a browser reaching the page through a proxy sends `origin` and `sec-fetch-site` as this
  spec expects [L]; the CSRF token is the main protection and does not depend on them.
