---
id: T183
title: "Ingest: route for the SB1 adapter, approve the draft (spec)"
module: ingest
type: spec-only
risk: security
spec: src/ingest/SPEC.md#sb1-route
allow_deps: false
depends_on: [T180, T181, T182]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Turn § Draft: SB1 route in `src/ingest/SPEC.md` into a section that can be approved and built. It says how an import run uses a bank on the SB1 route: `createSb1Route` makes a `BankRoute` from the reader and the
parsers of `src/adapters/sb1`. T181 left the draft without approval, and § Out of scope there has this task as a follow-up line. Roadmap G10 needs it, because a bank with the adapter `sb1` cannot be imported without
a route. No code.

In scope:
- Each rule of the draft is checked against the code that now exists (`createSb1Reader`, `parseTransactions`, `parseBalance` and `checkBank` of the adapter; `refreshSb1Access` and `readSb1Consent` of the consent
  command; `runImport` and § Incomplete answer of this module), against the facts `sb1.personal_client.*`, and against ADR 0019 and ADR 0024. It is changed where it does not fit. The word "draft" then goes, here and in
  `src/ingest/CLAUDE.md`. The anchor `sb1-route` stays.
- The access token: when it is asked for, how long it is used, what one refusal and a second refusal by the bank give, and when the route stops for the rest of the run.
- Each error of the access and each `Sb1ReadError` as a `RouteError`, with whether a new login is needed and when it is tried again.
- The consent id: a refresh can give another one, and the stored `expiredConsent` must never block a valid access.
- The quota (fact `sb1.personal_client.api.request_limits`), the daily limit and the pause after a rate limit, and which `overlap_days` the route needs.
- What is stored, what is shown, and how `leftOut` and `incomplete` follow from the adapter.
- The proposed criteria SX1 to SX12 with their invariants and the examples RX1 to RX8: checked, changed where needed, and made the acceptance criteria of T184, at most 12.
- The approved tests that T184 may change, named one by one with their file.
- What follows from the section in § Config options, § Out of scope, `src/ingest/CLAUDE.md`, the table "Which failures need a new login" in `src/consent-command/SPEC.md`, and the lines of `src/adapters/sb1/SPEC.md`
  and `src/import-command/SPEC.md` that call the route a draft.

Not in this task:
- Code and tests.
- § Incomplete answer (PA1 to PA12), the due rule, the order of a run, and the form of the stored fetch state.
- The import command. § Notes for the import command stays as notes for T185, corrected where a rule changes.
- The balance check on this route, credit cards and the runbook, which keep their own follow-up lines.
- Any change to the adapter, to the functions of the consent command, or to what ADR 0019 or ADR 0024 decides.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The draft of T181 is the starting point. What the check does not find wrong stays as it is, so that the design is not made twice. [U]
- The draft has 12 proposed criteria, the most that one task may have. If the check needs one more, two of them are joined or the section is split, never a rule left without a criterion. [U]
- The draft refuses a bank whose `overlap_days` is below its match window, and does not only warn, because bookings would be left out for good. Recommended: keep it. [U]
- A refused access token gives `failed` and not `consent-expired`, because the second would block a valid access until a new login. Recommended: keep it. [U]
- Whether automatic calls without the user are allowed is unknown [?] (fact `sb1.personal_client.api.request_limits`). It does not hold up the spec; it is a check by hand before the first use. [U]
- The facts `sb1.personal_client.api.login_scope` and `sb1.personal_client.api.row_limit` are unknown [?]. The route gets a reader and an access function from its caller, so the spec does not wait for them. [L]
- The risk is security, because the section handles the access token and what may be stored or shown. The rules for amounts hold too. [U]
- If a needed rule contradicts an accepted ADR, the task stops with an `OWNER:` line and does not change the ADR. [U]
- No new dependency is needed. [L]

## Before first use
- By the user of the app, outside this repository: read in the agreement for the API whether automatic calls without the user are allowed. Only the rule is reported.
