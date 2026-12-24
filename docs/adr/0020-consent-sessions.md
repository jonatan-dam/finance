# ADR 0020: Consent sessions: stored before use, one document per bank

- Status: accepted (2026-12-24, owner)
- Date: 2026-12-24

## Context

A bank consent at the aggregator is a session with a secret id. Whoever loses that id cannot end the session before it
expires [L]. The code from the bank can be exchanged only once, and the answer can be lost: a crash, a time-out, a failed
save, or a user who stops while linking accounts (T070). A renewal has two sessions for a while. Imports must go on with
the earlier consent until the new one is ready, and must keep the same account ids, so that the import history stays.

## Decision

- One sealed document per bank holds the consent in use with its links, the sessions still to be ended, and a note for each
  code exchange whose result is not known. It has its own revision, as import data have (ADR 0019).
- The note is saved before the exchange. The new session is first saved as one to be ended, and becomes the consent in use
  only when its accounts are linked. So stopping at any point needs no special clean-up: what is not in use gets ended.
- An interrupted linking is not resumed. The session is ended and the user starts over, so that names and numbers of
  accounts are never stored.
- A session that could not be ended stays in the store, is shown, and is tried again by the next command for that bank.
- The import gets a random consent id and the links, never the session id.
- The redirect address is pasted by hand into a terminal. The app opens no port for it.

## Consequences

- A session can be open without the app knowing its id only after a lost answer, and the user is then told until when.
- After an interruption the user has to approve at the bank again.
- Forgetting a bank's document keeps its row and revision, so an old revision is never valid again.
- The bank ids, and how often a bank's document was saved, are visible in the store file.
- If ending an old session also ends the new one at a bank [?], the order of a renewal has to change.

## Sources

- `src/consent-command/SPEC.md` and `src/store/SPEC.md` § Consents (T070).
- ADR 0003 (adapters), ADR 0011 (field encryption), ADR 0012 (secrets) and ADR 0019 (import data).
- Fact `enable_banking.api.auth_flow` [V]; fact `enable_banking.api.session_end_effect` [?].
