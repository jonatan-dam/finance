---
id: T070
title: "Ingest: consent command with stored sessions and account links (spec)"
module: consent-command
type: spec-only
risk: security
spec: src/consent-command/SPEC.md#consent-command
allow_deps: false
paths: []
created: 2026-12-24
---
## Goal
Create `src/consent-command/SPEC.md` and `src/consent-command/CLAUDE.md` for a terminal command with which the user of
the app gives, renews, checks and revokes a bank consent at the aggregator, and links the accounts of a consent to
configured accounts. Specify in `src/store/SPEC.md` how sessions, consent ids and account links are stored encrypted.
The import run then gets each bank's consent and links from the store, in the form `src/ingest/SPEC.md` already takes
as input. No code.

In scope:
- Give a consent: open the bank URL by hand, paste the redirect URL into the terminal, check `state`, exchange the code,
  link the accounts and store the result.
- Renew: replace an expiring or expired consent and link the new account uids to the same account ids, so that the
  import history stays.
- Status: per bank, whether the consent is usable, until when, and which configured accounts are linked.
- Revoke: end the session at the aggregator and remove it from the store.

Not in this task:
- Code: follow-up implementation tasks, probably one for the store and one or more for the command.
- The import command, and reading stored records in the push command.
- Alerts for an expiring consent, and the balance check (reconcile).
- Changes to the approved import run, due rule, dedup and pending-to-booked rules.
- A local listener or web page that receives the redirect, and consents for the SB1 adapter.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
Decided by the owner when the task was created [U: decision]:
- Spec-only; the code is split into follow-up tasks that are tested and merged one by one.
- A new module `src/consent-command`, a composition root like `src/push-command`. Ingest keeps getting consents and
  links as input.
- The redirect URL is pasted into the terminal. The command opens no listening port.
- The command covers giving, renewing, showing and revoking a consent.

Assumptions:
- Risk is `security`: the task covers session ids, one-time codes and the signing key of the aggregator app. [U]
- `allow_deps: false`: nothing found so far needs a new dependency. [U]
- The store part goes in `src/store/SPEC.md`, because only the store touches the database. [L]

Already fixed by approved specs, to keep:
- The session id is secret: stored encrypted and never logged (`src/adapters/enable-banking/SPEC.md`).
- The consent id that ingest gets is not the session id, is not secret, and changes at every renewal
  (`src/ingest/SPEC.md` § Schedule).
- The consent length comes from the profile's `consent_days`, limited by the fact `psd2.consent.max_days`, never from a
  literal.

To settle in the spec phase:
- How the user tells the accounts of a consent apart when linking. The adapter returns only `uid` and `currency`, so two
  accounts in the same currency look the same. Showing more may need an amendment to the adapter spec. [?]
- Whether an account keeps its uid under a new consent, or must be linked again at each renewal. [?]
- What happens to the old session at a renewal, and after a crash or a failed store write once the code has been
  exchanged: a session must not be left open at the aggregator without the user being told. [?]
- What revoke does when the aggregator cannot be reached or says that the session has already ended. [?]
- How the pasted URL is kept out of the terminal output, the shell history and error messages. [U]
- What happens when the import run and the consent command use the store at the same time. [U]
