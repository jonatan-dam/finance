---
id: T023
title: Move shared bank adapter types to core
module: core
type: feature
risk: security
spec: src/core/SPEC.md#adapter-types
allow_deps: false
paths: []
created: 2026-12-13
---
## Goal
Move the adapter types that all bank adapters share from the enable-banking adapter into core.
Also settle the open T021 SPEC questions: blank strings, field contents, balance error index, shape
checks, other HTTP statuses.

## Acceptance criteria (copied from the approved SPEC section)

Two SPEC sections: `src/core/SPEC.md` §Acceptance criteria → "Adapter output types (T023)" (C1–C7)
and `src/adapters/enable-banking/SPEC.md` §Acceptance criteria → "T023 amendment" (A29–A41, with
examples X31–X40 under A28). Draft, awaiting the spec gate. A29–A41 describe behaviour T021 already
implemented: a failing test means a SPEC/code mismatch to raise, not a silent code change.

Core (types):

- [ ] C1 `src/core/index.ts` exports the types `IsoDate`, `FetchedTransaction`, `FetchBatch` and `AccountBalance` (a type-only import of all four from `src/core/index.ts` compiles).
- [ ] C2 Each of the four core types is equal, at type level, to the shape in §Adapter output types: `IsoDate` equals `string`, and the three object types equal literal copies of their SPEC shapes written in the test (same keys, `readonly` modifiers, nullability and member types, with `Money` from core).
- [ ] C3 The re-exports are the same types: `IsoDate` from `src/config/index.ts`, `FetchedTransaction` and `FetchBatch` from `src/ingest/index.ts`, and `FetchedTransaction`, `FetchBatch` and `AccountBalance` from `src/adapters/enable-banking/index.ts` are each type-equal to the core type of the same name.
- [ ] C4 One definition: in non-test source under `src/`, a declaration `type IsoDate =`, `type FetchedTransaction =`, `type FetchBatch =` or `type AccountBalance =` (with or without `export`, comments stripped) appears only in files under `src/core/`, and each name is declared exactly once.
- [ ] C5 `src/config`, `src/ingest` and `src/adapters/enable-banking` get these four types only through `src/core/index.ts` (directly or by re-export); none of them imports a type of that name from another non-core module (static import check).
- [ ] C6 The runtime exports of `src/core/index.ts` are unchanged: `Object.keys` of the module equals the list before T023 (the existing exports test passes unchanged), and core still imports no other module.
- [ ] C7 No behaviour change: every approved test file in `src/core`, `src/config`, `src/ingest` and `src/adapters/enable-banking` passes without being edited.

Enable Banking (T021 SPEC-QUESTIONs settled as implemented):

- [ ] A29 `FetchedTransaction`, `FetchBatch` and `AccountBalance` exported from this module's `index.ts` are type-equal to the core types of the same name, and no source file of this module declares a type with one of these names or `IsoDate` (core criteria C3–C5).
- [ ] A30 `description` trims each `remittance_information` string, drops blank strings and non-strings, and joins the rest with one space, keeping inner spaces as delivered; it is "" when nothing is left or the value is not an array (X31).
- [ ] A31 `fields` holds the values in the §Parsing › Fields table: `status` is the delivered code (`"BOOK"`/`"PDNG"`), `remittance_information` is the description or null when it is "", `credit_debit_indicator` is the trimmed indicator or null, the account keys take `iban` before `other.identification`, `balance_after_transaction` is signed øre as delivered or null when absent, the exchange keys are as delivered, and a non-string value of any other key is null (X32).
- [ ] A32 A `balance_after_transaction.amount` that is present but not a valid amount returns `invalid-amount` with the item's index (X33).
- [ ] A33 A blank, absent, null or non-string `credit_debit_indicator` uses the `amount_sign` fallback; a trimmed indicator other than `DBIT` or `CRDT` returns `invalid-amount` with the item's index (X34).
- [ ] A34 A date value counts only when it is a trimmed `YYYY-MM-DD` real calendar date. An invalid one is treated as absent: a booked item's `bookingDate` gives `missing-date`, the `transactionDate` fallback moves to the next source, and `fields` dates and `referenceDate` are null (X35).
- [ ] A35 Parser shape checks: a page or balances body that is not JSON gives "json"; a page without a `transactions` array, a balances body without a `balances` array, an item whose `status` is not a string, and a transaction or chosen balance whose `currency` is not a string each give `invalid-response` "shape".
- [ ] A36 A balance `invalid-amount` carries the chosen entry's position in `balances` (from 0); entries other than the chosen one are not read; a profile without `balance_type` gives `missing-balance-type` with `balanceType` "" (X36).
- [ ] A37 Consent answer checks: `completeAuthorization` gives "shape" when `session_id` is not a non-empty string, when `access.valid_until` is not a string `Date.parse` accepts, or when an account with a uid has no string `currency`; a non-object `accounts` entry is counted in `accountsWithoutUid`. `sessionStatus` gives "shape" for a non-string `status` or an unparseable `access.valid_until`; `startAuthorization` gives "shape" for a non-string `url` (X37).
- [ ] A38 `revokeSession` returns ok `null` for any 2xx answer, including 204 with an empty body and a 200 with a non-JSON body.
- [ ] A39 `fetchAccounts([], window)` returns `[]`, calls `signer.sign` zero times and sends no request.
- [ ] A40 During `fetchAccounts`, a transactions page that is JSON but not an object, or whose `continuation_key` is neither a string, `null` nor absent, gives "shape". A page whose `transactions` array is missing still succeeds at fetch level, with its body kept in `pages`. A balances body that is JSON of any shape succeeds; a non-JSON one gives "json" (X40).
- [ ] A41 A status outside 2xx, 4xx and 5xx (for example 101, 302, 304, 600) gives `client-error` with that status and the body's `error` code (null when absent) after one request, with no sleep and no retry, also for GET. An error code in `rateLimitedCodes` or `consentExpiredCodes` does not change that, and it does not end the later accounts' fetches as `consent-expired` does (X38).

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- SCOPE: src/core/SPEC.md and src/adapters/enable-banking/SPEC.md are needed because their status
  lines still say draft; this role may not write them.
- **Done (implement session, 2026-12-14):** plan steps 1–5. Commits: "T023: config re-exports IsoDate
  from core", "T023: ingest takes FetchedTransaction, FetchBatch and IsoDate from core", "T023:
  enable-banking takes the shared adapter types from core", "T023: facts re-exports IsoDate from core".
  The four types are now declared only in `src/core/types.ts` (grep confirmed); no test, SPEC,
  fixture or core file changed in this phase. Deviation D1 is in Decisions.
- **Next step:** review (`/review-task T023`) and security pass; then the follow-up SPEC sync for
  facts' `IsoDate`.
- **Failing checks:** none (`pnpm check`: 90 files, 3532 tests pass; golden, fixtures, secrets,
  public:check pass).
- **Files changed (implement session):** src/config/{index,types}.ts,
  src/ingest/{dates,index,keys,plan,types,validate}.ts,
  src/adapters/enable-banking/{adapter,index,parse,types}.ts,
  src/facts/{due,index,lookup,types,units}.ts, docs/tasks/T023-move-adapter-types-core.md,
  docs/STATUS.md
- **Earlier (plan session, 2026-12-14; commit "T023: hand-off plan"):** `docs/tasks/T023-plan.md`, 5
  steps, type-only: config, ingest, enable-banking and facts drop their copies, import the four types
  from `src/core/index.ts`, and their `index.ts` re-exports them straight from core. No change to
  tests, SPECs, core or runtime code.
- **Next step:** owner plan gate; then the implement phase follows the plan steps 1–5.
- **Failing checks:** `pnpm test`: the 9 intended static failures from the tests phase (C4 ×4, C5 ×2,
  A29 ×3); nothing new. No code changed this session.
- **Files changed (plan session):** docs/tasks/T023-plan.md, docs/tasks/T023-move-adapter-types-core.md,
  docs/STATUS.md
- SPEC-QUESTION (plan gate): the plan follows the approved C4 test and moves facts to core's `IsoDate`
  too [V, test source]. That leaves SPEC drift (`src/facts/SPEC.md` still declares `IsoDate`; the core
  SPEC's re-export list omits facts), which needs a follow-up SPEC sync chore [L].
- **Earlier (tests session, 2026-12-13; commit "T023: hand-off tests"):**
  - Stubs: `src/core/types.ts` declares `IsoDate`, `FetchedTransaction`, `FetchBatch`, `AccountBalance`
    exactly as in SPEC §Adapter output types; `src/core/index.ts` re-exports them with `export type`.
    Nothing else changed: config, ingest and enable-banking still declare their own copies.
  - `src/core/adapter-types.test.ts`: C1 (type-only import), C2 (Equal against literal SPEC shapes, with
    a self-test that the helper tells readonly/null/optional/brand apart; the SPEC example values and its
    four `@ts-expect-error` cases), C3 (re-exports from config, ingest and enable-banking equal core's;
    values assignable both ways), C4 (one declaration per name in non-test `src/**`, under `src/core/`),
    C5 (config, ingest, enable-banking import or re-export the names only from core's index or their own
    files), C6 (runtime export list of core unchanged; core imports only its own files; the four names
    exported only by `export type`). C1–C3 and C6 pass (type checks run in `pnpm typecheck`). **Fails:**
    C4 ×4 (duplicates in config, ingest, enable-banking and facts) and C5 ×2 (ingest and enable-banking
    import `IsoDate` from config); right reason, wrong value.
  - `src/adapters/enable-banking/eb.amendment.types.test.ts`: A29 (type equality with core passes;
    **fails** ×3: `types.ts` still declares `FetchedTransaction`, `FetchBatch`, `AccountBalance`).
  - `src/adapters/enable-banking/eb.amendment.parse.test.ts`: A30 (X31 + property), A31 (X32 and the
    Fields table), A32 (X33), A33 (X34), A34 (X35 + two date properties), A35, A36 (X36). All pass at
    once on the T021 code, as the SPEC expects (1a: behaviour came first). No SPEC/code mismatch found.
  - `src/adapters/enable-banking/eb.amendment.io.test.ts`: A37 (X37), A38 (X39 revoke), A39 (X39 empty
    fetch), A40 (X40), A41 (X38, plus 304/600 and a POST). All pass at once on the T021 code.
  - C7 is the existing suite: all approved tests pass with the stubs (full run: only the 9 new static
    failures above).
  - No new fixtures (inline synthetic values, as in the T021 tests).
  - Tests-session files: src/core/types.ts, src/core/index.ts, src/core/adapter-types.test.ts and the
    three `src/adapters/enable-banking/eb.amendment.*.test.ts` files.

## Decisions and assumptions (with labels)
- Owner brief (2026-12-13): feature, module core, risk security, no new dependencies.
- The spec writer chooses the `src/core/SPEC.md` anchor (likely a new section next to §Dates and
  §Result) and fills in `spec:` at the spec phase [L].
- Candidate shared types, as named in T005 and T021: `FetchedTransaction`, `FetchBatch`,
  `AccountBalance`, `IsoDate` [L]. Today `FetchedTransaction` and `FetchBatch` are defined in both
  `src/adapters/enable-banking/types.ts` and `src/ingest/types.ts`; `IsoDate` comes from
  `src/config` [V, source files 2026-12-13]. The spec phase decides the final list.
- `src/ingest/SPEC.md` says ingest re-exports `FetchedTransaction` once it is in core; the
  enable-banking and ingest SPECs need matching changes [L].
- The T021 SPEC-QUESTIONs are answered in the code as [L]/[U] implementation decisions (see
  `docs/tasks/T021-enable-banking-adapter-implementation.md`); the spec phase writes them into
  `src/adapters/enable-banking/SPEC.md`, and the HTTP-status mapping stays [U] until checked [L].
- Behaviour must not change: existing approved tests keep passing; only import paths move [L].
- Spec phase (2026-12-13):
  - Anchor: new section `src/core/SPEC.md#adapter-types` ("Adapter output types (T023)"), placed
    before §Dates [V, this session].
  - Final list: `IsoDate`, `FetchedTransaction`, `FetchBatch`, `AccountBalance`. Adapter-specific
    types (`EbError`, `RawTransactions`, `RawBalances`, field lists) stay in the adapter.
  - `IsoDate` has to move: core may import no other module, and the moved types use it [V, core
    CLAUDE.md]. Owner decision: a plain `string` alias, no brand; branding waits for core §Dates.
  - Config, ingest and enable-banking re-export the types from core, because approved tests import
    them from those modules' `index.ts` [V, test sources 2026-12-13].
  - Shapes are copied unchanged; the doc comments use the ingest SPEC's fuller wording [L]. The
    ingest comment "applied the profile's `amount_sign`" becomes "sign rules", because with an
    indicator the profile is not used [V, enable-banking SPEC A19].
  - No new ADR: ADR 0003 already says adapters return the same normalised types from `src/core` [V].
  - Owner decisions on the T021 SPEC-QUESTIONs: write the implemented behaviour into the SPEC
    unchanged: blank remittance strings dropped, `fields.status` the raw code,
    `fields.remittance_information` the description or null, balance `invalid-amount` index = entry
    position, fetch shape checks = JSON and `continuation_key` only. Statuses outside 2xx/4xx/5xx stay
    `client-error`, not retried, with no rate-limit or consent mapping.
  - Owner decision: also write in the other T021 implement-phase details that no approved test covered
    (valid calendar dates, unknown indicator, non-string status/currency, DELETE without body read,
    account without currency, empty `links`). Criteria A29–A41, examples X31–X40.
  - Each new example was checked against the T021 code by reading it (`parse.ts`, `adapter.ts`,
    `transport.ts`, `json.ts`) [L: not run; the tests phase confirms].
  - The nested source paths of the creditor, debtor, balance-after and exchange fields stay [U].
  - Tests phase: these criteria describe merged code, so new tests are expected to pass at once. A
    failing one is a SPEC/code mismatch to report, not a reason to change code silently [L].
  - No new facts and no config options.
- Tests phase (2026-12-13):
  - Type-level criteria use a local `Equal<A, B>` identity helper and `@ts-expect-error`; `pnpm
    typecheck` compiles test files (tsconfig `include` has `src/**/*.ts`) [V, tsconfig 2026-12-13]. This
    settles the spec phase's `expectTypeOf` question.
  - C4 is tested literally over all non-test `src/**`, so `src/facts`' own `IsoDate` counts [V, source
    2026-12-13]; raised as a SPEC-QUESTION.
  - A30–A41 were run against the T021 code: all pass, so the SPEC matches the merged behaviour [V, test run].
- Plan phase (2026-12-14):
  - The tests gate approved the literal C4 test, so facts also re-exports core's `IsoDate` instead of
    declaring its own; facts may import core [V, `src/facts/CLAUDE.md`]. SPEC sync is a follow-up [L].
  - Each module's `index.ts` re-exports the names directly from core, and internal files import them
    from core, not via `./types.js` (matches the core SPEC wording) [L].
  - The change is type-only and erased at compile time; no runtime export changes [L].
- Implement phase (2026-12-14):
  - Deviation D1: the plan said `src/ingest/types.ts` and `src/adapters/enable-banking/types.ts` still
    use the moved names after the move; they do not, so they import only what they use (`IsoDate`,
    `Money` for ingest; `IsoDate` for enable-banking). Unused imports would fail lint [V, source].
  - `facts/units.ts` and `facts/due.ts` take `IsoDate` in a separate `import type` from core next to
    their existing core import; biome sorted the imports [V, `pnpm check`].
  - Biome reports "Permission denied" on `.mcp.json`, a sandbox placeholder outside the repo's
    tracked files; `pnpm check` still exits 0 [V, run 2026-12-14].
