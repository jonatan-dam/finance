---
id: T156
title: "Consent command: status and revoke for the SB1 route"
module: consent-command
type: feature
risk: security
spec: src/consent-command/SPEC.md#the-commands-for-an-sb1-bank
allow_deps: false
depends_on: [T134, T155]
paths: []
created: 2026-12-29
source: roadmap G10
---
## Goal
Build the second code task of `src/consent-command/SPEC.md` § Login on the SB1 route (T134): SL7 to SL9, and SL12 for this part. Afterwards `pnpm finance:consent status` shows an SB1 bank between the others, `status --check`
asks the bank with one refresh whether the access still works, and `revoke` and `revoke --forget` take the access out of the store and say until when it may last at the bank. It builds on the stored document and
`refreshSb1Access` of T155.

In scope:
- `status`, `status --check`, `revoke` and `revoke --forget` for an SB1 bank, as § The commands for an SB1 bank says: the start, the requests, the lines, the exit codes and the stored document.
- The refusal, or the line of `status`, when what is stored is for the other route, for banks of both routes.
- The new lines on `out` and `err` that these commands need (**Output** there).
- The existing rules, criteria and approved tests that the table § Existing rules and tests that change gives to "Status and revoke", with the helpers and entry tests named there. No other approved test changes.
- The property tests of § Invariants of this section that are about these commands.

Not in this task:
- `give` for an SB1 bank: it needs the adapter's list of accounts, which is still a draft. Until then `give` refuses such a bank as it does today.
- Any change to what these commands do for an aggregator bank with a document of its own route.
- A request that ends the access at the bank: none is known [?] (fact `sb1.personal_client.api.revocation`).
- The import, an alert, and the runbook.
- Any call to the real API, also not to try something out.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The section is approved and gives this task SL7 to SL9 and SL12, so it has 4 criteria. [V] (read in `src/consent-command/SPEC.md`)
- It comes after T155, because `status --check` refreshes with the functions of that task. Only this command also refreshes after the counted end. [V] (read there)
- Recommended by the section for the shared test config: `bank-a` leaves the config in `tests/helpers/consent-give.ts`, and only the tests that need an SB1 bank add one. The tests phase does this. [V] (read in § Existing rules
  and tests that change)
- As long as `give` refuses an SB1 bank, no real store holds a document of this route, so the tests write one through the store. [L]
- `main.ts` does not change. [V] (read in § The commands for an SB1 bank)

## Before first use
- These checks can only be done after `give` works for an SB1 bank, with the user's own access and outside this repository: whether `status --check` still says that the access is active after the counted end (T4 of the
  section), and how the access is ended at the bank after a `revoke`. The runbook task writes them down.
