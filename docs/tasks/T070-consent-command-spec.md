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
These criteria are for the follow-up code tasks listed in `src/consent-command/SPEC.md` § Out of scope. T070 itself writes
no code. The line after each id is a short form; the full text is in the SPEC.

`src/store/SPEC.md` § Consents:
- [ ] CO1 The new types are exported, and an open store has `consents`.
- [ ] CO2 Migration 4: new stores, and stores at versions 1 to 3, end at version 4 with their data unchanged.
- [ ] CO3 `get`, `save` and `bankIds` behave as in the examples, also after reopening.
- [ ] CO4 Of two saves with the same revision, one succeeds; a failed save changes nothing.
- [ ] CO5 No part of a document or key is readable in the file; moved or changed blobs give `storage`.
- [ ] CO6 Wrong arguments reject without a write and without their value in the message.
- [ ] CO7 Every Consents example passes as a test.

`src/adapters/enable-banking/SPEC.md` § T070 amendment:
- [ ] A42 A new session's accounts carry name, number end and match key; a detail that cannot be used is null.
- [ ] A43 None of these details is logged or put in an error, and the full number is never returned.
- [ ] A44 `createSigner` reads the id line and an RSA key, and signs as RS256.
- [ ] A45 `createSigner` refuses every other form without repeating any of the text.
- [ ] A46 `createHttpClient` never rejects, follows no redirect, and limits time and size.

`src/consent-command/SPEC.md`, give and renew:
- [ ] CC1 Exports, imports and dependencies are as specified.
- [ ] CC2 Each refusal at the start gives 1, without a request, a change or a repeated value.
- [ ] CC3 `aggregatorOptions` builds the options from facts and config, or names the fact that is wrong.
- [ ] CC4 A first consent is requested, exchanged, linked and stored as in G1.
- [ ] CC5 The pasted address is checked by the rules and read hidden, at most 3 times.
- [ ] CC6 Linking follows its rules; names and number ends occur only in prompts.
- [ ] CC7 A renewal suggests the earlier links, keeps the account ids, and leaves the earlier consent in use until saved.
- [ ] CC8 A dropped or changed link is saved only after the full word `yes`.
- [ ] CC9 After each kind of failed exchange, the app knows whether a session may be open.
- [ ] CC10 A stop or failed save after the exchange ends the new session and keeps the earlier consent.
- [ ] CC11 An old session that could not be ended is kept, shown and tried again; the new consent is checked.
- [ ] CC12 Of two runs at the same time, one wins, and no other session stays open.
- [ ] CC13 `readBankConsent` gives the consent and links without a session id, or a typed error.
- [ ] CC14 No output line or file holds a secret or personal detail.

`src/consent-command/SPEC.md`, status, revoke and entry file:
- [ ] CC15 `status` reads the store only and shows each bank, account and session still to be ended.
- [ ] CC16 `status --check` asks the aggregator per bank and ends leftover sessions; it never changes the consent in use.
- [ ] CC17 `revoke` stops imports at once and keeps a session that could not be ended for another try.
- [ ] CC18 `revoke --forget` empties the document without a request, also when it is not valid.
- [ ] CC19 The entry file starts only with its flag and works as a child process.
- [ ] CC20 The hidden prompt shows nothing and always puts the terminal back.
- [ ] CC21 Every example passes as a test in the task that builds it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the owner at the spec gate.
- **Done:** interview in two rounds, all questions answered. Wrote `src/consent-command/SPEC.md` (CC1 to CC21) and its
  `CLAUDE.md`, `src/store/SPEC.md` § Consents (CO1 to CO7), the T070 amendment of `src/adapters/enable-banking/SPEC.md`
  (A42 to A46), ADR 0020 (proposed) and eight placeholder facts. Small matching changes in the specs of ingest and
  secret-refs.
- **Next step:** the owner approves or rejects the spec and ADR 0020, runs `pnpm task facts` on the facts below, and creates
  the four follow-up tasks listed in `src/consent-command/SPEC.md` § Out of scope, the store task first.
- **Failing checks:** `pnpm test`: B11 and B14 (9 tests) fail in the AI sandbox only, as known before this task. Types,
  lint, format, tools tests, golden, fixtures, secrets and the public check pass.
- **Files changed:** `src/consent-command/SPEC.md`, `src/consent-command/CLAUDE.md`, `src/store/SPEC.md`,
  `src/store/CLAUDE.md`, `src/adapters/enable-banking/SPEC.md`, `src/adapters/enable-banking/CLAUDE.md`,
  `src/ingest/SPEC.md`, `src/secret-refs/SPEC.md`, `docs/adr/0020-consent-sessions.md`, `data/facts.json`,
  `docs/tasks/T070-consent-command-spec.md`, `docs/STATUS.md`.

Facts to check, all [?] and all under `enable_banking.api`; the store task needs none of them:
- Before the adapter task: `session_account_fields`.
- Before the task for give and renew: `redirect_parameters` and `session_end_effect`. If ending an old session always ends
  the new one too, the order of a renewal goes back to the owner.
- Before first use: `jwt_issuer`, `jwt_audience`, `jwt_max_lifetime_seconds`, `rate_limited_codes` and
  `consent_expired_codes`.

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

Decided by the owner in the interview [U: decision]:
- Linking shows an account's name and the last 4 characters of its number. If the aggregator has an id that stays the same
  across consents [?], it is stored encrypted, and a renewal suggests the earlier link for confirmation.
- At a renewal the new consent is approved, linked and saved first; then the old session is ended. If that fails, it is
  kept, shown in the status and tried again.
- Revoke stops imports at once, also when the aggregator cannot be reached, and keeps the session id for another try.
  `--forget` removes it without a request.
- Partial links are allowed. A renewal that drops an earlier link needs an extra confirmation.
- The status reads only the store; `--check` also asks the aggregator.
- When linking is interrupted, the new session is ended and the user starts over. Names are never stored.
- The secret behind `credentials_ref` is one text file: the application id on the first line, then the key as PEM.
- The spec is not split: it has 33 criteria (7 store, 5 adapter, 21 command), because the store, the adapter additions and
  the command must fit together. The code is split into four follow-up tasks that are tested and merged one by one.

Decided in the spec session, for the owner to check at the gate:
- ADR 0020 (proposed): a session is in the store before each next step, first as one to be ended, and only as the consent
  in use once its accounts are linked. [U]
- `status --check` also ends leftover sessions. Otherwise the next try could be months away, at the next renewal. [U]
- A link that moves to an account with another stable id needs the same extra confirmation as a dropped link. [U]
- After ending an old session, the command asks whether the new one is still active. [U]
- The pasted address is read from a terminal only, with nothing shown, and at most 3 times. [U]
- Consents of banks that are no longer in the config are shown, and only `--forget` removes them. [U]
- The adapter module gets the signer and the HTTP client, because network access belongs there (ADR 0003) and the import
  command needs both too. The import command may import `readBankConsent` and `aggregatorOptions`. [U]
- Five values that are already [V] inside longer fact texts get facts of their own, so that code can read them. [U]
- Two commands for one bank at the same time are safe except for one short moment, which `status --check` shows. [L]
