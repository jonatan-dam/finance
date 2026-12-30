---
id: T181
title: "Ingest: route for the SB1 adapter (spec)"
module: ingest
type: spec-only
risk: security
spec: src/ingest/SPEC.md#incomplete-answer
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
From `src/ingest/SPEC.md` § Incomplete answer, which has the full rules and the examples PX1 to PX8. They are built by T182. The second part of the goal, the SB1 route, is split
off: a draft without approval in the same file, for a spec task of its own (see Decisions).

- [ ] PA1 **Types.** `incomplete` is an optional `readonly string[]` in the result of `BankRoute.parseTransactions` and in the kind `imported` of `ImportOutcome`.
      `createEnableBankingRoute` still gives exactly the keys `batch` and `leftOut`, and the outcome of a complete answer has exactly the keys it had. `index.ts` exports
      no new name.
- [ ] PA2 **Import.** After `importStored` of an incomplete answer, the records equal `applyPlan` of the earlier records and the plan of the batch with
      `pendingComplete` false; the events are those of that plan, each with `today`; the balance is saved; both pointers are null; `importedTo` and every other field
      of the state are unchanged; the raw response is still stored. The outcome has the four counts and the reasons in the order of the route. All of it is one commit.
- [ ] PA3 **Nothing vanishes.** A stored pending record inside the window that matches no item of an incomplete batch stays `pending` without an event
      `pending-vanished`, also when the batch has `pendingComplete` true. With the same batch, `pendingComplete` true and no reason, it becomes `vanished`.
- [ ] PA4 **Empty list.** With `incomplete` `[]` the import does the same as without the key: `importedTo` moves, `pendingComplete` counts, and the outcome has no
      key `incomplete`.
- [ ] PA5 **First import.** With `importedTo` null an incomplete answer leaves it null: `storedImportedTo` gives null, and `storedImportProgress` gives `never-imported` with
      the day of the attempt. A complete answer after it gives `imported` with its `window.to`.
- [ ] PA6 **Failures.** An incomplete answer whose plan gives an `IngestError`, whose batch is for another account, or whose commit fails with `storage` or with three
      conflicts, has the same outcome and leaves the same stored data as without the reasons: `failed`, no key `incomplete`, and the pointer stays. After one
      conflict it is imported as in PA2.
- [ ] PA7 **Leftover.** When the process ends between the raw commit and the import of an incomplete answer, the next run imports it without a request: `retried` has
      the reasons, `importedTo` stays, and the pointer is null. In the run after that, `retried` is null.
- [ ] PA8 **Next window.** The clock is not put back here. In a run, the fetch after an incomplete answer has the same `from` as the one before it when `importedTo` is
      not null, also after several of them on different days, and `to` is its own day. When `importedTo` is null, `from` is `firstFetchDays` before the day of the fetch.
- [ ] PA9 **Complete after incomplete.** A complete answer with the items of the incomplete ones and more adds only the missing ones and moves `importedTo` to its
      `window.to`, also with look-alikes on one day (PX4). The balance of each response is saved for its own day.
- [ ] PA10 **Late response.** A late incomplete response is stored and not imported. When the newer response was incomplete and the late one is complete, the late one is
      not imported either, and `importedTo` stays. When it is not null, the next fetch covers the days of both; when it is null, the next fetch has the `from` of PA8.
- [ ] PA11 **Secrecy.** With markers in the amounts, texts, ids and raw response of an incomplete answer, no outcome holds one. Of the parser's result only the
      reasons and `leftOut` are in the outcome, beside the counts of the plan.
- [ ] PA12 **Examples and invariants.** PX1 to PX8 pass as tests, property tests check the invariants below, and every fixture carries `"_synthetic": true`. The
      comment on `FetchBatch.window` in `src/core/types.ts` is that of `src/core/SPEC.md`, and nothing else in that file changes.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done, repaired after rounds 1 and 2 of the spec gate; waits for that gate again.
- **Done:** S6 of round 2 is repaired; the criteria and the behaviour are the same. § Incomplete answer has a new part, "What it means for the readers": the two causes (days before the first complete window,
  and a balance of an incomplete answer) and a table with each approved rule that they affect, the effect and what holds. The bullet on the imported day, the reason in the table of approved tests
  and the line in the draft now agree with it. Each affected rule says it at its own place, with the mark T182. A follow-up spec task is named for a rule without settings.
  Commit: "T181: hand-off spec". (Round 1, S5, was repaired in the session before.)
- **To approve:** § Incomplete answer of `src/ingest/SPEC.md` (PA1 to PA12, PX1 to PX8) and the lines with the mark T182. § Draft: SB1 route is not approved with it.
- **Next step:** the spec gate. After the merge T182, and a new task "Ingest: route for the SB1 adapter (spec)", which starts from the draft; then its code.
- **Failing checks:** `pnpm test`: 9 tests of B11 and B14 in `src/actual-sync`, known to fail in the AI sandbox only; the other 18574 pass. `pnpm format:check` was not run on the
  root, where the sandbox puts placeholder files; the same check passes on `src`, `docs`, `data`, `config`, `tests` and `scripts`. Types, lint, `test:tools`, `test:golden`,
  `fixtures:check`, `public:check` and `secrets:scan` pass.
- **Files changed:** `src/ingest/SPEC.md`, `src/ingest/CLAUDE.md`, `src/core/SPEC.md`, `src/adapters/sb1/SPEC.md`, `src/consent-command/SPEC.md`, `src/alerts/SPEC.md`, `src/import-command/SPEC.md`,
  `src/reconcile/SPEC.md`, `src/push-command/SPEC.md`, `src/loan-command/SPEC.md`, `src/loans/SPEC.md`, `src/planner-baseline/SPEC.md`, `src/check-command/SPEC.md`, `src/config/SPEC.md`,
  `docs/STATUS.md`, this file.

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

Decided in the spec phase, in an unattended run; each choice is the recommended option:
- Split after the runner's check of the size (24 criteria, at most 12 in one task). This task keeps § Incomplete answer (PA1 to PA12); the route goes to the follow-up task
  "Ingest: route for the SB1 adapter (spec)", then its code. This differs from the goal, which asks for both parts: the points of the goal about the route are worked out, but only
  as a draft, and are not approved with this task. T182 needs only the first part, so nothing is held up. [U]
- The former criteria SX1 to SX12 were never approved. They stay in § Draft: SB1 route as a proposal, so that the follow-up spec task can check them and does not start again. No
  approved text relies on the draft: the lines about it in § Config options, `src/ingest/CLAUDE.md` and the SPECs of the adapter and the consent command are taken back. [U]
- `spec:` of this task now names `#incomplete-answer`, the section to approve. The draft keeps the anchor `sb1-route`. [U]
- Incomplete answer: one optional key `incomplete` with kind names, in the result of the parser and in the outcome. No approved test changes. [V] (looked up in the tests that use the types)
- `pendingTransactions` becomes null after an incomplete answer: the response is used up, and only a new fetch can bring what is missing. The stored state keeps its form. [U]
- `importStored` treats `pendingComplete` as false for an incomplete answer, also when a route says true, so that a mistake in a route cannot make items vanish. [U]
- First import: while `importedTo` is null, the start of the window moves with the day of the fetch, so the oldest days can fall off, and days between two windows can be left out. Accepted, because a
  fix needs a new field in the stored state; a higher `ingest.fetch.first_fetch_days` is the way out. [U]
- After round 1 of the spec gate: each promise that a later fetch covers the days again is limited to an `importedTo` that is not null, and "no day uncovered" to the complete answers from the first one on.
  The invariants on the stored records and on crashes say how they hold for incomplete answers. The behaviour does not change, only what is promised. [U]
- After round 2 of the spec gate: § Incomplete answer, What it means for the readers, names each approved rule of another module that gives a wrong result after an incomplete first import. Besides the two rules
  that the gate named (the balance check and the payments command), these are the comparison with Actual, the year-end check, the whole months of the planner's baseline, and the line `never imported`. [V] (read in the
  SPECs of these modules)
- These rules stay, and T182 changes no code for them. For the balance check, the comparison with Actual and the baseline, settings that exist are the way out (`accounts[].balance_check_from`,
  `accounts[].actual.start_date`, `planner_baseline.from`). For the loan command there is none: a known limit. [U]
- Not chosen: leaving out the balance of an incomplete answer while `importedTo` is null. It would avoid the false gap, but a right balance would be lost, and the loan command would gain nothing. [U]
- A rule without settings needs a new field in the stored fetch state (the first day from which the records are complete). It is a follow-up spec task, on which the user of the app decides. [U]
- When `importedTo` is not null, an item that can never be read keeps every later answer incomplete, because the first day of the window does not move. This follows from approved rules. [V] (read in § Which dates and in
  `src/adapters/sb1/SPEC.md` § What the parser says of an incomplete answer) It is written down as a limit with a follow-up spec task, not solved here. [U]
- No new fact: the open points are covered by `sb1.personal_client.api.request_limits` or are checked by hand. No ADR is changed or needed. [U]

Decided for the draft, so only a proposal, which the follow-up spec task can still change:
- The overlap must be at least 1 and at least the match window of the bank. A lower one refuses the bank for the run and does not only warn, because bookings would be left out for good. [U]
- A refused access token gets one new token and one more try for each account. When the new one is refused too, the outcome is `failed` and not `consent-expired`, which would block a valid access until a
  new login. [U]
- After an error of the access, a second refusal or a rate limit the route sends nothing more for that bank in that run. [U]
- One daily limit and one pause for all banks, from the facts about the aggregator. A limit of its own for this route would have no effect, because the sync times are shared. `ImportRunInput` does not change. [U]
- `busy` can cost an account one sync time when two runs overlap, because the attempt is saved before the route is called (ADR 0019). Accepted. [U]

## Before first use
- By the user of the app, outside this repository: read in the agreement for the API whether automatic calls without the user are allowed. Only the rule is reported.
- By the user of the app, once a bank on the SB1 route is imported: when the first complete answer came on a later day than the first attempt, set the settings that `src/ingest/SPEC.md` § Incomplete answer,
  What it means for the readers, names.
