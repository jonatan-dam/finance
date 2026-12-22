---
id: T064
title: "Ingest: scheduled fetch and storing records and import plans (spec)"
module: ingest
type: spec-only
risk: security
spec: src/ingest/SPEC.md#schedule
allow_deps: false
paths: []
created: 2026-12-22
---
## Goal
Write the spec for the part of ingest that runs an import: decide when an account may be fetched and for which dates,
fetch through the adapter, store the raw response encrypted before it is parsed, run `planImport`, and store the plan
and its records in one step. Replace the "TBD" in `src/ingest/SPEC.md` § Schedule with testable criteria, and specify
in `src/store/SPEC.md` what the store must offer for this. Stored records then replace the synthetic records file as
the source of the push command. No code.

Not in this task:
- Code: follow-up implementation tasks, probably one for the store and one or more for ingest.
- Changes to the approved dedup and pending-to-booked rules (T004, T019, T024).
- The daily balance check (reconcile) and sending events anywhere (alerts).
- New adapter behaviour, and the SB1 adapter's own spec.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, in progress. Interview round 1 of at most 3 was asked; no answer yet. No SPEC text written.
- **Done:** read the ingest, store, aggregator adapter, push-command and config specs, the ADRs and the facts. Wrote the
  round 1 questions and the proposals below. No SPEC, ADR or fact was changed.
- **Next step:** ask the owner the round 1 questions again (table below), then round 2 (list below). After that, propose
  a split, write `src/ingest/SPEC.md` § Schedule and the store part of `src/store/SPEC.md`, and copy the criteria here.
- **Reading for the next session:** the specs are long, and reading them whole used up most of this session. Enough to
  start with: `src/ingest/SPEC.md` lines 1 to 131 and from § Invariants; `src/store/SPEC.md` § Schema, § Encryption and
  § Pushed lists (the pattern to copy); in the adapter spec, the types, § Fetching and § Errors.
- **Failing checks:** none known; no check was run in this session.
- **Files changed:** `docs/tasks/T064-ingest-fetch-store-spec.md`, `docs/STATUS.md`.

Round 1 questions. Option a is the proposed default. None is approved.

| # | Question | Options |
|---|---|---|
| 1 | What starts a run | a: an outside scheduler starts a short command often, and an account is due once a time in `sync.times` has passed since its last attempt, so a missed time is caught up with one fetch. b: the command is started at the exact times and always fetches. c: a long-running process with a timer |
| 2 | How fetches count against the daily limit | a: one attempt for one account counts as one (transactions, pages, balance and retries together), per calendar day in `sync.timezone`, saved before the first request. b: the same over a rolling 24 hours; fetch times drift later. c: every HTTP request counts |
| 3 | A failed fetch | a: rate limit: pause the account for the time given, else about 6 hours; expired consent: no more requests to that bank until consent is renewed; other errors: try at the next sync time; if only transactions or only the balance fails, keep the other part. b: as a, but a rate limit pauses the whole bank |
| 4 | Which dates | a: from the end of the last imported window minus an overlap, to today; overlap and first-fetch depth are config options. b: as a, with the first-fetch depth also per account |
| 5 | Raw responses | a: kept for a configured number of days; the next run first retries the newest stored response that was not imported, without a fetch. b: the same retention, no retry. c: kept forever |

Round 2, not asked yet: whether the events of a plan are stored in the same step as the records; whether parsed balances
are stored for reconcile; whether the synthetic records file stays as a test input; the split of the work (more than 12
criteria are expected).

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the task covers access tokens, bank connections and stored bank data. It also stores amounts,
  which must stay unchanged as integer øre. [U]
- `allow_deps: false`: this task writes no code, and nothing found so far needs a new dependency. [U]
- The spec anchor is ingest's § Schedule. The store part goes in `src/store/SPEC.md`, because only the store touches
  the database. [L]
- `planImport`, `applyPlan`, their types and ADR 0009 are the starting point and are not reopened. [U]

Already fixed by approved specs, to keep:
- Every raw response is stored, encrypted, before it is parsed (`src/ingest/SPEC.md` § Invariants).
- Ingest, not the adapter, enforces the fetch limit. It also owns the choice of window, the overlap and the depth of
  the first fetch (`src/adapters/enable-banking/SPEC.md` § Out of scope).
- The default limit comes from the fact `enable_banking.background_fetches_per_day`, never from a literal.

Proposals from the first spec session (design ideas, not approved by the owner):
- The store saves an attempt in one write transaction that also checks the count, with the limit passed in by the caller.
  Then a crash or two runs at once cannot exceed the limit. [U]
- The store saves a plan only if the account's stored records have not changed since they were read (a revision per
  account, as scenarios have). Then two runs cannot both save a plan made from the same records. [U]
- Ingest calls `fetchAccounts` with one account at a time, because each account has its own window and attempt. It then
  has to stop the bank's other accounts itself after `consent-expired`. [U]
- The run gets the store, the adapter and the clock injected. The command that resolves secrets and wires them is a
  separate module, like `src/push-command`. [U]
- Out of scope, as follow-up tasks: the consent command, and storing sessions and the links between aggregator and
  configured accounts. The run gets the links as input. [U]
- The pause after a rate limit needs a fact with a number. About 6 hours is only in the text of the fact
  `enable_banking.api.error_responses` [V], so a new placeholder fact is needed if the owner agrees to the pause. [U]
- `sync.times` and `sync.timezone` are in the config schema already. Checking the number of times against the daily limit
  is not done in `src/config`, so it belongs to this spec. [U]

Open questions for the interview:
- What counts as one fetch against the daily limit: a request, a page, an endpoint per account or an account. The fact
  `enable_banking.access_limit_unit` is [?]; until it is known, the spec needs a safe choice.
- What starts a run: a timer inside a long-running process, or a command started by an outside scheduler. Where the
  composition root lives is also open. [?]
- How attempts are counted so that a restart, a crash or two runs at once cannot exceed the limit. [?]
- How a run handles a rate limit, an expired consent, a partial fetch and a crash between storing the raw response and
  storing the plan. [?]
- How long raw responses are kept, and whether a stored one can be parsed again. [?]
- Whether events of a plan are stored for later review and alerts, and in what form. [?]
- Whether the synthetic records file of the push command stays as a test input. [U]
- Whether the task should be split, for example into store and schedule, if the criteria become too many. [U]
