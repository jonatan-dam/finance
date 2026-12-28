---
id: T134
title: "Consent command: login and stored access for the SB1 route (spec)"
module: consent-command
type: spec-only
risk: security
spec: src/consent-command/SPEC.md#login-on-the-sb1-route
allow_deps: false
depends_on: [T133]
paths: []
created: 2026-12-28
source: roadmap G10
---
## Goal
Add a section § Login on the SB1 route to `src/consent-command/SPEC.md`: with the same command as for the aggregator, the user of the app connects a bank that has the adapter
`sb1`, links its accounts, sees until when the access lasts, and ends it. The section builds on the adapter's SPEC (T133) and on § Consents of `src/store/SPEC.md`, and says how
an import run gets a valid access token. Roadmap G10 asks that such a bank can be connected like one at the aggregator, and that the user is warned before a new login is needed. No code.

In scope:
- What `give`, `status`, `status --check`, `revoke` and `revoke --forget` do for such a bank, and what differs from a bank at the aggregator. The user opens the address by hand and pastes the
  redirect address hidden, by the rules that exist (§ Out of scope there: no listener and no opened browser).
- The stored document of such a bank: the refresh token and its end, the links to configured accounts, and what is needed to recognise an account at the next login. It is a
  sealed document per bank in the table that exists. How a reader tells the two kinds of document apart, also after the adapter of a bank was changed in the config.
- The order of a refresh: a new refresh token is saved before the access token is used. What happens when the answer is lost, the save fails, the process is stopped in between, or two
  processes refresh at the same time (the import run and `status --check`), so that a usable token is never replaced by an older one.
- Whether the access token is stored at all. Recommended: never, since a run gets a new one.
- What the import command gets for such a bank, beside the links and the random id, without a token in any output or error. Which kinds of failure mean that a new login is needed.
- The end of the access as `readBankConsent` gives it to the alerts (`src/alerts/SPEC.md` § Alert conditions, § Import that fails or stops), so that `consentAlerts` can warn. It must be right when a refresh gives
  a new period and when it does not. The id of the access decides which alerts were sent already: the section says when it stays the same and when it changes.
- Ending the access: what the app can do at the bank, by the checked facts, and what the user must do there by hand.
- At most 12 acceptance criteria, with invariants and synthetic examples. If they need more, the section divides them over follow-up tasks with at most 12 each.
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built. Small matching changes in other specs and `CLAUDE.md` files, only where they
  say who may import a module or that this route is still to come.

Not in this task:
- Code, and any change to the rules for a bank at the aggregator.
- Calls to the bank and the form of its answers (T133, T135).
- The route in `src/ingest` and the changes to the import command: only their follow-up lines.
- Sending an alert, and the alert command (roadmap G5).

## Acceptance criteria (copied from the approved SPEC section)
From `src/consent-command/SPEC.md` § Login on the SB1 route, "Acceptance criteria of this section". The names A, D, V, P, F, T, R and W are its synthetic examples.

- [ ] SL1 **Document.** The document `A` is read by `readSb1Consent` and `readBankConsent`. Each change of it that breaks one rule of "Check on read" gives
      `stored-invalid` from both: each key missing, one more key in each object, a wrong type, `route` `"SB1"`, an id of 31 digits, an empty token, one with
      a space and one of 8193 characters, no links, an account id or account key twice, an instant without milliseconds, and `refreshing` with `current`
      null. A token of 8192 characters is valid.
- [ ] SL2 **Reading.** V1 to V6 give the stated results. No call changes a row, and no result holds a refresh token, a match key or a claim.
- [ ] SL3 **Options.** `sb1LoginOptions` gives P1 to P9. For each of the first eight facts, "unknown" and a missing fact give `fact-unknown` and a wrong unit
      gives `fact-invalid`, each with the full id. With two failing facts the first in the order of the table is reported. No error holds a part of a value.
- [ ] SL4 **Refresh.** F1 to F3 give the stated document and result. At the moment of the request the stored document has the claim and still the token that
      is sent; when the function resolves it has the new token and no claim. Exactly one request is sent, and the access token is in no stored document.
- [ ] SL5 **Failures.** F4 to F9 and F12 give the stated result, document and number of requests. A document that is not valid gives `stored-invalid`, and a
      closed store `storage`, without a request. `JSON.stringify` and `util.inspect` of every result and error hold no token.
- [ ] SL6 **In between.** F10, F11 and F13 to F15 give the stated result and document, with two open stores that take turns. When the save after a grant
      fails four times and then succeeds, the result is the access token. When a process ends after the claim, another one gets `busy`, and once the claim has
      run out it sends a request with the stored token.
- [ ] SL7 **Status.** T1, T2 and T8 to T10 give the stated lines and exit codes. `status` sends no request and changes no row, also without `adapters.sb1`,
      the facts file and the credentials.
- [ ] SL8 **Status with check.** T3 to T7 give the stated lines, exit codes and documents. A failure of an SB1 bank before or during its request does not stop
      the check of the next bank. After a stop signal no further SB1 bank is refreshed. A bank without `current`, or with a refresh token that is null, gets no
      request, and its credentials are not read.
- [ ] SL9 **Revoke and forget.** R6 to R11 give the stated lines, exit codes and documents, and send no request, also when the facts file and the credentials
      are missing. When the change of `revoke` fails, `readSb1Consent` still gives the consent, and the exit code is 2.
- [ ] SL10 **Login.** W1 to W3 give the stated requests, lines and documents. The rules of § Give and renew for the address, the three pastes and the
      questions hold. When the list of accounts is asked for, `unlinked` already holds the refresh token. A refresh by another process during the linking of W2
      gives no `conflict`, and the new login is used.
- [ ] SL11 **Login that does not succeed.** Each refusal in the table of **Start** gives 1, no request and no change. W4 to W8 give the stated result. After a
      failed list of accounts, a failed save in step 4 or 6, and a stop at each question, `current` is unchanged, `unlinked` is null unless its own change
      failed, and the exit code is 2. A `revoke`, a `revoke --forget` or another `give` that is saved during the linking gives `not saved: conflict`, and what
      it saved stays.
- [ ] SL12 **Secrecy and wiring.** With markers as tokens, code, state, client id and secret, claim, account keys, match keys, names, number ends and texts
      from the bank, no line holds one (the bank's address, with the client id and the state, aside), and no file in the store directory holds one as UTF-8.
      The module's index file exports only the names of § Public API and of "Functions for a run" that are built, and the module imports only what § Imports and
      disk allows. Every example that belongs to the task passes as a test, and fixtures carry `"_synthetic": true` where they have a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; it waits for the spec gate.
- **Done:** `src/consent-command/SPEC.md` has the section § Login on the SB1 route: the functions for a run, the stored document and how the two kinds are told apart, reading
  for the alerts, the order of a refresh and every failure in it, the options from facts, the four commands, SL1 to SL12, invariants, examples, the existing rules and tests that
  the code tasks change, and the follow-up tasks in order. ADR 0024 (proposed) has the lasting decisions. Small matching lines in the rest of that SPEC, in its `CLAUDE.md` and in
  `src/adapters/sb1/SPEC.md` § Out of scope. One new placeholder fact, `sb1.personal_client.api.new_login_effect` [?]. Commit: `T134: hand-off spec`.
- **Next step:** the spec gate. Then T135, the config task, and the first code task of the section (stored access and refresh, SL1 to SL6 and SL12).
- **Failing checks:** `pnpm test`: 9 tests of B11 and B14 (`src/actual-sync`) fail, as they do inside the AI sandbox (`docs/STATUS.md`); all others pass. Types, lint, format, golden,
  tool tests, fixtures, secrets and public check pass.
- **Files changed:** `src/consent-command/SPEC.md`, `src/consent-command/CLAUDE.md`, `src/adapters/sb1/SPEC.md`, `docs/adr/0024-sb1-stored-access.md`, `data/facts.json`,
  `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- It is a section of the consent command and not a module of its own: the alerts read every configured bank through `readBankConsent` and point the user to
  `pnpm finance:consent status`. [V] (read in `src/alerts/SPEC.md`) The command leaves out banks with another adapter today. [V] (read in `src/consent-command/start-steps.ts`)
- The refresh token is stored as the session id of the aggregator is: in the sealed document per bank of ADR 0020, with the encryption of ADR 0011. The store is already meant for tokens
  (`src/store/CLAUDE.md`), so how secrets and keys are stored does not change. [U]
- The client id and the client secret stay a secret file that the app only reads (ADR 0012). A refresh token is never written to the secrets directory. [V] (ADR 0012: the app never
  creates or changes a secret)
- The store keeps the document as opaque JSON, so no migration is needed. [V] (read in `src/store/SPEC.md` § Consents)
- If the spec phase finds that a refresh cannot be made safe with that document, or that another place for tokens is needed, that is a question for the owner and not a change to
  an accepted ADR. [U]
- The warning days of the config (`alerts.consent_warn_days`) also apply to this route. A period of 30 days [V] is longer than usual warning days. [U]
- Whether a refresh gives a new period is unknown [?] (fact `sb1.personal_client.refresh_rolls_forward`). While it is, the app counts from the last login, so that a warning comes too
  early rather than too late. [U]
- A lost answer to a refresh can make a new login necessary. Whether the old refresh token still works then is unknown [?]; the section names it as an open question.

Decided in the spec phase, without an interview:
- 12 criteria for the whole section, divided over three code tasks (SL1 to SL6, SL7 to SL9, SL10 and SL11; SL12 in each). `give` comes last, because it needs the adapter's list of
  accounts, which is still a draft. [U]
- A refresh can be made safe with the document of ADR 0020, so nothing is asked of the owner: the store's revisions are enough for a claim and for a save that never replaces a newer
  token. No table, key, secret file, host or port is new, and no stored document is rewritten. [V] (read in `src/store/SPEC.md` § Consents)
- ADR 0024 (`docs/adr/0024-sb1-stored-access.md`, proposed) records what lasts. No accepted ADR changes. [U]
- A document of this route has the key `route`; one of the aggregator stays as it is. The check of today refuses every extra key, so no old reader can take a new document for its own. [V]
  (read in `src/consent-command/stored-document.ts`)
- After a change of the adapter in the config, `give` and `revoke` refuse and point to `revoke --forget`. Replacing the document silently would lose sessions that are still to be ended. [U]
- `readBankConsent` keeps its signature and gives the end for both kinds, so the approved text of the alerts stays right. Its links are always empty for this route, because an account key
  is no `uid`. A second function gives the links. [U]
- One refresh at a time, by a claim of 11 minutes in the document. A second process gets `busy` and does not wait. Without a claim two processes could use the same token, which some banks
  treat as misuse [L]. [U]
- A save after a grant is tried 5 times, because the new token is only in memory. The access token is not given out when the save fails, also when the refresh token stayed the same. [U]
- When the bank refuses the token, it is removed, the links stay for the next login, and the end becomes that moment, so that the alert "consent ended" comes. [U]
- The id changes at a login and at a refresh that makes the end later. Else a warning that was sent for one period would silence that of the next. [U]
- `status --check` refreshes, also after the counted end. It is the only way to see by hand whether the access can be renewed without a login, which roadmap G10 asks for. [U]
- `revoke` removes the token and sends nothing: no request that ends the access is known [?] (fact `sb1.personal_client.api.revocation`). The latest possible end is kept and shown, and the
  user ends the access at the bank. A token that is given up is not kept for a request that may never exist. [U]
- After a login the new refresh token is saved before the accounts are asked for, as the adapter's `saveFirst` says, and removed when the linking does not finish. [U]
- The HTTP client of the entry file serves both adapters: its type takes every request of this one. [V] (read in `src/adapters/enable-banking/types.ts` and `src/adapters/sb1/SPEC.md`)
- New fact `sb1.personal_client.api.new_login_effect` [?]: not blocking. While it is unknown the user is told that the consent in use can end. [U]

Before first use (by the user of the app, on the machine where the app is installed): the checks by hand of these commands, which the runbook task writes down; above all T4, whether the access
outlives the counted end, and how the access is ended at the bank.
