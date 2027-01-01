---
id: T201
title: "SB1 adapter: lists of transactions without the row limit"
module: adapters/sb1
type: feature
risk: security
spec: src/adapters/sb1/SPEC.md#cut-lists
allow_deps: false
depends_on: [T189, T190]
paths: []
created: 2027-01-01
source: roadmap G10
---
## Goal
Build `src/adapters/sb1/SPEC.md` § Cut lists, as T190 specified it. Today `give` starts no login and the import sends nothing for a bank with the adapter `sb1`, because the fact `sb1.personal_client.api.row_limit` is unknown [?].
Afterwards neither reads that fact: the reader sends no `rowLimit`, asks at most once more for a longer period, and the parser says `not-shown` for a list that was not shown to be whole. Such a list is incomplete, so its items are
imported and the imported day stays.

In scope:
- The code in `src/adapters/sb1`, and in `src/consent-command` where `sb1ReaderOptions` reads the facts.
- CL1 to CL10, the examples C1 to C8, and a property test for each invariant of the section.
- The approved tests, helpers and fixtures in the table "Approved tests that change", and no others. What the section lists under "These stay as they are" has to pass unchanged.
- The places in the table "Approved text that changes", in every SPEC and `CLAUDE.md` that it names, and the notes marked T190 that point to this task. The spec phase does this, because the later phases may not write them.

Not in this task:
- `docs/runbooks/sb1-personal-client.md`. T202 changes it.
- Any change to the code of `src/ingest` or `src/import-command`. The route passes no `othersMost` and does not use `requests` yet; T203 specifies that.
- Dividing a window, and an item that can never be read.
- The facts in `data/facts.json`.
- Any request to the bank.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] CL1 **Options and request.** `Sb1ReaderOptions` has no `rowLimit`, and no request has a parameter of that name; a `transactionsRequest` with one is still refused. With an `othersMost` of −1, 1.5 or `NaN`, `fetchAccount` rejects with a `RangeError` and sends nothing, also with an empty token.
- [ ] CL2 **Order.** `fetchAccount` sends the first list, the balance, and then at most the longer period, from 366 days before `from` to `to`.
- [ ] CL3 **No extra request** is sent for an empty list; a close list below `othersMost`; a list with errors; a body without a list `transactions`; a first list that failed; a balance with `access-refused` or `rate-limited`; a `from` before `0001-01-01`; and when the first list needed as many requests as one call may send (C7).
- [ ] CL4 **Faults.** For each error of a `GET`, and for an answer that is not JSON, has no list or has errors, the longer period is sent once, the first list and the balance stay as they were, `longer` is null, and `stoppedBy` is as in § Requests (null after a `client-error`).
- [ ] CL5 **Stored text.** `pages` has exactly the one text of § What is stored for a cut list, with the body unchanged. No item of the longer period is in the result. `requests` has the right numbers.
- [ ] CL6 **Parser, shape.** Each other form named in § What the parser gives, and a text of the old form, gives "shape". For any text the parser gives a result and never throws.
- [ ] CL7 **Parser, complete or not.** C1 to C8 give the named `incomplete`. An answer has `not-shown` exactly when it has no errors and its list is not whole. `pendingComplete` is false for every incomplete answer.
- [ ] CL8 **Facts.** With `api.row_limit` unknown, missing or of a wrong form, `sb1ReaderOptions` gives the options (Q5 and Q6, as changed below), `give` shows an address, and the import sends its requests. Each of the four facts that are still needed gives an error as before (SL14, as changed below).
- [ ] CL9 **Secrecy and wiring.** SF11 holds for the extra request, whose `op` is "transactions". `index.ts` also exports the type `Sb1RequestCount` and no other new name.
- [ ] CL10 **Invariants.** Property tests check all invariants below. Every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, done. Ready for the spec gate.
- **Done:** every row of the table "Approved text that changes" is carried out, except the runbook in the last row (T202). The first session ("T201: hand-off spec") changed the SPECs of `src/adapters/sb1`, `src/consent-command` and
  `src/reconcile`. This one ("T201: hand-off spec, second part") changed those of `src/import-command` and `src/ingest`, copied CL1 to CL10 above, and corrected `docs/STATUS.md`. A search of all SPECs and `CLAUDE.md` files finds the
  row limit only where it is meant: as a fact that is not read, as a parameter that is refused, as the old form, and in PX4.
- **Next step:** the spec gate. Then the tests phase changes the tests, helpers and fixtures in the table "Approved tests that change" and writes those for CL1 to CL10.
- **Failing checks:** `pnpm check` stops at `pnpm test`: 9 tests of B11 and B14 in `src/actual-sync` fail, which `docs/STATUS.md` lists as failing in the AI sandbox only; the other 19968 pass. Types, lint and format pass. The steps
  after it were run one by one and pass: `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`.
- **Files changed:** `src/adapters/sb1/SPEC.md`, `src/adapters/sb1/CLAUDE.md`, `src/consent-command/SPEC.md`, `src/reconcile/SPEC.md`, `src/import-command/SPEC.md`, `src/ingest/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- Gap closed: a wrong `othersMost` makes `fetchAccount` reject with a `RangeError` before its other checks, and the error holds no value of the call. The section said only "gives `RangeError`". [U]
- Gap closed: no longer period is asked for when `from` is before `0001-01-01`, because the day 366 days earlier could not be written as `YYYY-MM-DD`. The list then stays `not-shown`. [U]
- `longer` and `others` are safe integers, as the row limit was in the old form. [U]
- The criteria are CL1 to CL10 of the section. The spec phase writes no new rule, unless the section has a gap. [U]
- The SPEC says that the runbook is in the `paths` of this task. Only a chore can have paths, so the runbook is T202, and the spec phase corrects that line. [V] (rules for new task files, read on 2027-01-01)
- The section names tests of T189 as tests that stay. When one of them fails, this task stops and reports it, as the section says. [V] (read there on 2027-01-01)
- `src/import-command/SPEC.md` has a new open question in place of the one about the two facts: an account that stays `not-shown` gives exit code 2 at every fetch. That follows from the approved rules, so it is accepted and no new rule. [U]
- The time in DP9 of `src/deployment/SPEC.md` is unchanged, because its test reads the example config, where `max_retries` is 2. Only with 0 is one `request_timeout_ms` added. [V] (read there on 2027-01-01)
- The server's single limit for all requests, and a cut by number only (A1 and A2), stay assumptions. No test can show them for the bank. [U]
- The risk is security, because the task changes requests to the bank and the form of stored answers. The rules for money hold too. [U]
- No new dependency, outside host, config option or stored field is expected. [L]

## Before first use
- By the user of the app, with their own access and outside this repository: compare one month of a busy account with the bank by hand, to see that no item is missing from a list that counted as complete. Only the rule is
  reported, never the data.
