---
id: T096
title: "Alerts: consent that ends soon and balance that does not match (spec)"
module: alerts
type: spec-only
risk: security
spec: src/alerts/SPEC.md#alert-conditions
allow_deps: false
depends_on: [T073, T089]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
Write `src/alerts/SPEC.md` § Alert conditions in place of the "TBD" lines for consent expiry and balance mismatch. The app decides
which alerts are due from the stored consents and the balance check, gives each one a text without amounts, and reports each condition
once and not at every run. `src/reconcile/SPEC.md` § What alerts read, `src/consent-command/SPEC.md` § Out of scope and
`src/ingest/SPEC.md` § Out of scope leave this work to alerts. It builds on `readBankConsent` (T073), `checkBalances` (T089) and
`alerts.consent_warn_days` of the config, all merged. No code.

In scope:
- The types and the pure functions that turn a bank's consent end, and the result of the balance check, into alerts that are due: the
  rules, the limits of each rule, the key that names one condition, the fixed texts and the wrong input. At most 12 acceptance
  criteria, with invariants and synthetic examples.
- How the app remembers which alerts were sent: what is kept, when an alert counts as sent, and what a failed sending or a stop halfway
  does. The spec describes what the store must offer; a follow-up task of the module `store` specifies and builds it.
- Which module reads the config, the secrets and the store and calls these functions, and what it needs from the part that sends.
- `src/alerts/CLAUDE.md` § Imports: the rule about `src/reconcile`, as § What alerts read there asks. Small matching changes in other
  specs and `CLAUDE.md` files, only where they list who may import a module or what is still to be built.
- § Config options, § Out of scope and § Open questions. Each piece of later work gets its own `Follow-up task:` line, in the order in
  which the pieces must be built.

Not in this task:
- Code.
- § Tax-card gap: T097 specifies it. Its "TBD" lines stay until then.
- How an alert is sent: the mail server, its secret and the way to speak to it. A new outside host, a new dependency and how secrets
  are stored are reserved for the owner. The spec only says what the sending part gets and must answer, and names the open choice in
  § Open questions, so that a later planning session can put it to the owner.
- A change to the rules or the results of the balance check, or to the stored consents.
- Alerts for failed imports, stored events or problems of a push, and a page that shows alerts (ADR 0013).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Spec first, because the SPEC of this module is a draft. The tax-card gap is a separate spec task, so that each stays within 12
  criteria. The tasks that build them are written after the specs are approved. [U]
- The risk is security: the alerts will leave the machine, so what their text can hold matters. [U]

Read from the specs and the code, to keep:
- `readBankConsent` gives a consent's random id and `validUntil`, also when that has passed, and never a session id. The id changes at
  every renewal. Today only the import command may import that module (`src/consent-command/CLAUDE.md` § Imports). [V]
- From the balance check, alerts use only `mismatch`, and in it only gaps with `confirmed: true`. The account and the `to` of a gap name
  one condition. `unconfirmed` is never an alert. What alerts do with `error`, and with an account that stays `unknown`, is decided in
  this spec (`src/reconcile/SPEC.md` § What alerts read). [V]
- `alerts.channel` can only be `email`, and `alerts.to` is one address. The config has no mail server and no secret for one. [V]
- `alerts.consent_warn_days` is a list of different integers ≥ 1, without a fixed order. [V]
- Network I/O in `src/alerts` is allowed for the alert channel only, and only `src/store` writes to disk (ADR 0003). [V]

Proposed for the spec phase:
- Consent: one alert per consent id and warning day. When several warning days have passed at once, only the nearest one is sent. A
  consent that has ended without a renewal gives one alert of its own. A renewal has a new id, so it starts again. [U]
- Days left are counted in calendar days in `sync.timezone`, with examples on both sides of midnight and of a clock change. [U]
- Balance: one alert per account and `to` of a confirmed gap. An `error` gives one alert per account until the account can be checked
  again. A long `unknown` gives no alert, because it is often a setting; the spec records that choice. [U]
- The text names the condition, the configured bank or account id and the command to run. It has no amount, no balance, no nickname and
  no text from a bank. Whether an id may stand in a mail is decided in the spec. [U]
- An alert is recorded as sent only after the sending part has said so. A stop between the two can send it twice, which is better than
  never. [U]
- The functions stay pure, with the current time as an argument. A separate small command module reads config, secrets and store, as
  for the balance check. [U]
