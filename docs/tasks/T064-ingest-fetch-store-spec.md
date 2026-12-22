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
These criteria are for the follow-up code tasks listed in `src/ingest/SPEC.md` § Out of scope. T064 itself writes no
code. The line after each id is a short form; the full text is in the SPEC.

`src/ingest/SPEC.md` § Schedule (T064):
- [ ] F1 `decideFetch` applies its rules in order; the first reason that applies is returned.
- [ ] F2 An account without an attempt is due at once; else once per sync time, and missed times give one fetch.
- [ ] F3 Yesterday's last sync time counts only when there are fewer sync times than `maxPerDay`.
- [ ] F4 `daily-limit` at exactly `maxPerDay` attempts; the count starts again on a new local day.
- [ ] F5 On both clock-change days, a sync time in the skipped or repeated hour gives exactly one fetch.
- [ ] F6 `fetchWindow` gives the windows of examples W1 to W4.
- [ ] F7 Limit and argument errors come before any call to the store or a route.
- [ ] F8 The attempt is committed before the request; a crash still counts; no commit, no request.
- [ ] F9 The raw response is committed before any parser is called.
- [ ] F10 After a successful fetch, records, events, balance, `importedTo` and counts are as planned.
- [ ] F11 The same data again adds nothing; the latest balance of a day replaces an earlier one.
- [ ] F12 When one part of a fetch fails, the other is kept; when both fail, no stored data changes.
- [ ] F13 A rate limit pauses only that account, for the time given or the default.
- [ ] F14 An expired consent stops all requests to that bank until the consent id changes.
- [ ] F15 After any other error the account waits for its next sync time.
- [ ] F16 A stored response that was not imported is imported by the next run without a request.
- [ ] F17 A failed parse or plan of the transactions does not stop the balance, and the reverse.
- [ ] F18 Two runs at the same time make one attempt per sync time and lose no response.
- [ ] F19 Raw responses are deleted after `rawRetentionDays`, on the exact day boundary.
- [ ] F20 A store error or invalid stored data stops that account only, without a request or an overwrite.
- [ ] F21 Accounts run in order, one at a time; one outcome each; a stop finishes the started account.
- [ ] F22 No outcome, error or message contains financial data, ids of links or consents, or thrown text.
- [ ] F23 `createEnableBankingRoute` maps every `EbError` kind and fetches one link per call.
- [ ] F24 `storedRecords` returns checked records, or `stored-invalid`, or the store's error.
- [ ] F25 Every Schedule example passes as a test; the boundary test still passes.

`src/store/SPEC.md` § Import data (T064):
- [ ] IM1 The new types are exported, and an open store has `imports`.
- [ ] IM2 Migration 3: new stores, and stores at version 1 and 2, end at version 3 with their data unchanged.
- [ ] IM3 `commit` and the reads behave as in the examples, also after reopening.
- [ ] IM4 A failed `commit` changes nothing; of two commits with the same revision, one succeeds.
- [ ] IM5 No document, record id or key byte is readable in the file; moved or changed blobs give `storage`.
- [ ] IM6 Wrong arguments reject without a write and without their value in the message.
- [ ] IM7 Every Import data example passes as a test.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** interview in two rounds, all questions answered. Wrote `src/ingest/SPEC.md` § Schedule with criteria F1 to
  F25, `src/store/SPEC.md` § Import data with IM1 to IM7, ADR 0019 (proposed) and two placeholder facts.
- **Next step:** the owner approves or rejects the spec and ADR 0019, runs `pnpm task facts` on the two new facts, and
  creates the follow-up tasks listed in `src/ingest/SPEC.md` § Out of scope, the store task first.
- **Failing checks:** `pnpm test`: B11 and B14 (9 tests) fail in the AI sandbox only, as known before this task.
  PE5 (stop signals of the push command) failed once in a full run beside four other checks; it passed in the other
  full run and 3 of 3 times alone, so it is sensitive to load [L]. Types, lint, format, tools tests, golden,
  fixtures, secrets and the public check pass.
- **Files changed:** `src/ingest/SPEC.md`, `src/store/SPEC.md`, `docs/adr/0019-import-state-per-account.md`,
  `data/facts.json`, `docs/tasks/T064-ingest-fetch-store-spec.md`, `docs/STATUS.md`.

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

Decided by the owner in the interview [U: decision]:
- An outside scheduler starts a short command often; stored state decides whether an account is due, and a missed sync
  time is caught up with one fetch.
- One attempt for one account counts as one against the daily limit, per calendar day in `sync.timezone`, saved before
  the first request.
- A rate limit pauses only the account. An expired consent stops the bank until renewal. Other errors wait for the next
  sync time. When one part of a fetch fails, the other is kept.
- Raw responses are kept for a configured number of days, and one that was not imported is tried again without a fetch.
- Each window starts at the end of the last imported one, minus an overlap; the first fetch goes back a configured number
  of days, the same for all accounts.
- Events are stored in the same step as the records. The balance is stored too, the latest one per day.
- The spec is not split: it has 32 criteria (25 ingest, 7 store), because the store part and the run must fit together.
  The code is split into follow-up tasks that are tested and merged one by one.

Decided in the spec session, for the owner to check at the gate:
- One revision per account covers everything the import keeps (ADR 0019, proposed). [U]
- After midnight, yesterday's last sync time is caught up only when there are fewer sync times than the daily limit. With
  as many times as the limit, a late fetch would otherwise take the attempt of the new day's last sync time. [U]
- More sync times than the daily limit, or a configured limit above the fact, stops the run before any request. [U]
- `ingest.fetch` is optional in the config, so existing configs stay valid. Its three fields have no default, because the
  usable history per bank is unknown [?]. [U]
- A consent is known to the run only by an id that changes at renewal, never by the session id. [U]
- The push command keeps its synthetic records file until its own follow-up task changes the source. [U]
