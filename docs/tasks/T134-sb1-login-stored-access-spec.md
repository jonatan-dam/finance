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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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
