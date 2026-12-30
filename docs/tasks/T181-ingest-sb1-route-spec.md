---
id: T181
title: "Ingest: route for the SB1 adapter (spec)"
module: ingest
type: spec-only
risk: security
spec: src/ingest/SPEC.md#sb1-route
allow_deps: false
depends_on: [T177, T178, T179]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Specify in `src/ingest/SPEC.md` how an import run uses a bank on the SB1 route: a `BankRoute` on `Sb1Reader`, and what the run does with an answer that is not complete. `src/adapters/sb1/SPEC.md` § Out of scope lists
what this spec has to settle, and `src/consent-command/SPEC.md` § Getting an access token says how a run gets its access token. No code.

The spec has two parts, each with its own anchor and at most 12 acceptance criteria, because each is built by its own task:

1. **Incomplete answer** (anchor `incomplete-answer`, built by T182). It can be merged without the route:
   - How `BankRoute.parseTransactions` says that an answer is not complete, and how the outcome of the run shows it, with kinds and counts only.
   - Its items are imported, `importedTo` stays where it is, and the next window asks for the same days again. Also for a first import, a response left from an earlier run and a late response.
   - What `pendingTransactions` is afterwards, and what §Imported day, §Import progress and the alert for an import that stops then say.
   - The exception to the promise of `FetchBatch.window`, in the comment in `src/core/SPEC.md` § Adapter output types and in `src/core/types.ts`. The shape of the type does not change.
   - Nothing changes for the aggregator route. The approved text and tests that change are named one by one, also those in other modules that use the types.
2. **SB1 route** (anchor `sb1-route`, a later task):
   - The function that makes the route from the reader, the effective profile, the links, the parse rules and a function that gives the access token; and its wiring errors, as for the aggregator route.
   - When the access token is asked for: only when a request is to be sent, once per bank and run, and again only when it has ended or the bank refuses it. What follows when the bank refuses the new one too.
   - Each `Sb1ReadError` and each reason for having no access token as a `RouteError`. Which of them mean that a new login is needed, and which are tried again at the next run.
   - The consent id: a refresh can give another one than the run started with, and the stored `expiredConsent` must not block a valid access.
   - The quota: how many fetches a day the fact `sb1.personal_client.api.request_limits` allows, with the retries of § Number of requests of the adapter. `ImportRunInput` has one daily limit and one pause after a
     rate limit for all banks, both from facts about the aggregator; the spec says where the values for this route come from.
   - Which `overlap_days` this route needs (§ The day of a transaction of the adapter's SPEC), and what happens when the config has fewer.
   - What is stored of an answer, how `leftOut` counts skipped items, and that no token, account key or text from the bank is in an outcome or an error.

Also in scope:
- The invariants and synthetic examples of both parts, § Config options, § Out of scope with a `Follow-up task:` line for the code of the second part, and `src/ingest/CLAUDE.md`.
- The lines in `src/adapters/sb1/SPEC.md` and `src/consent-command/SPEC.md` that name this spec as still to be written.

Not in this task:
- Code and tests.
- The import command: how it builds the route, reads consents and shows an incomplete answer (`src/import-command`). Its follow-up task may get notes from this spec.
- The balance check on this route, credit cards, and the runbook.
- Any change to the adapter, to the functions of the consent command, or to what ADR 0019 or ADR 0024 decides.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The two parts are split because an incomplete answer changes approved text of the import itself, for every route, while the SB1 route only adds a function. Each stays small enough for one task. [U]
- The spec needs only approved sections of the adapter and the consent command, so it does not wait for the code of T180. [V] (read in `src/adapters/sb1/SPEC.md` § Out of scope)
- `src/ingest` may not import the consent command: only the import and alert commands may. So the access token comes in as a function whose type ingest declares itself. [V] (read in `src/consent-command/CLAUDE.md`)
- Recommended for the outcome of an incomplete answer: an addition that leaves the present outcome of a complete one as it is, so that as few approved tests as possible change. [U]
- The number of requests is about 60 an hour for each API [L] (fact `sb1.personal_client.api.request_limits`). Whether calls without the user are allowed is unknown [?]. Recommended: the spec takes the lower of what
  the quota allows and what the aggregator route may do, and leaves the question about automatic calls to a check by hand of the agreement before the first use. [U]
- If the spec phase finds that a needed rule contradicts an accepted ADR, it stops with an `OWNER:` line and does not change the ADR. [U]
- The risk is security, because this part handles the access token and what may be stored or shown. The rules for amounts hold too. [U]
- No new dependency is needed. [L]

## Before first use
- By the user of the app, outside this repository: read in the agreement for the API whether automatic calls without the user are allowed. Only the rule is reported.
