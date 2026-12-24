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
- **Phase and state:** spec phase in progress. The interview has started: round 1 is asked but not answered. No SPEC text
  is written.
- **Done:** read the specs of the adapter, ingest (§ Schedule), store, push command and secret references, and ADRs 0003,
  0012 and 0019. Prepared round 1 (below).
- **Next step:** ask the owner round 1 again, since the answers are not recorded anywhere. Then ask round 2, including the
  proposed split, and write the SPEC sections.
- **Failing checks:** none known; no check was run, since only this file and `docs/STATUS.md` changed.
- **Files changed:** `docs/tasks/T070-consent-command-spec.md`, `docs/STATUS.md`.

Round 1, not answered. "Proposed" is the session's suggestion, not a decision:
1. Telling accounts apart when linking. Proposed: amend the adapter to return the account's name and number; the terminal
   shows the name and the last 4 characters while linking, and neither is logged. If the aggregator has an identifier that
   stays the same across consents [?], it is stored sealed, and a renewal suggests the earlier link for confirmation. Else:
   the same display, nothing more stored, and linking by hand at each renewal.
2. The old session at a renewal. Proposed: approve, link and save the new consent first, then end the old session. If that
   fails, keep it as "still to be ended", show it in the status, and try again in the next consent command. Else: end the
   old one first.
3. Revoke when the aggregator cannot be reached. Proposed: imports stop using the consent at once, the sealed session id is
   kept for another try, the command says that the session may still be open, and `--forget` removes it locally without a
   request. Else: change nothing until the aggregator confirms, or always remove it locally with a warning. An answer
   that the session has already ended counts as success.
4. Whether the status contacts the aggregator. Proposed: only with `--check`; without it, only the store is read. Else:
   always ask, with stored data as the fallback.
5. Accounts that do not match the config. Proposed: partial linking is allowed, configured accounts that are missing are
   shown as "not linked", and a renewal that drops an earlier link needs an extra confirmation. Else: refuse the consent
   and end its session unless every configured account of the bank is linked.

Assumptions shown to the owner with round 1, not confirmed:
- The pasted URL is read only from an interactive terminal with echo off, never as an argument, and is never repeated.
- The session is saved sealed right after the code exchange, before linking, so that linking can be resumed.
- A marker is saved just before the exchange, so after a crash the next command says that a session may be open.
- Each configured bank has at most one current consent, and one command both gives and renews it.

Not asked yet, for round 2:
- The form of the secret behind `credentials_ref`: the adapter spec says that it holds both the app id and the key.
- What happens when the store write fails after the exchange (for example: end the new session at once and tell the user).
- The split of the code into follow-up tasks: store, adapter amendment, giving and renewing, status and revoking, entry
  file. If the SPEC gets more than about 12 criteria, the owner decides whether to split it too.

Facts to check. Add them as placeholders (label `?`) when the SPEC needs them; the owner then runs `pnpm task facts <id>`:
- Whether an account has an identifier that stays the same across sessions, and whether its `uid` changes [?].
- Which name and number fields an account has in the answer of `POST /sessions` [?].
- Which query parameters the redirect URL carries after approval and after a refusal [?].
- Whether ending an old session can affect a newer consent at the same bank [?].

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
