# Roadmap

The goals of this project, in order. Only the owner changes this file. `pnpm task plan` takes the first
goal that is not done and has task files written for it; it never invents a goal.

Format, read by `scripts/new-tasks.mjs`: a heading `## G<n>: <title>`, one line `Done when: ...`, and
`Status: done` when the owner closes a goal by hand. Numbers are never reused.

## G1: Consent command, entry file
Done when: the user of the app can start the consent command from a terminal, with a hidden prompt for
what must not be shown or stored in the shell history, and the criteria of `src/consent-command/SPEC.md`
that are not checks by hand are met.

## G2: Import command
Done when: one command reads config, facts and secrets, runs the import of every configured bank and
prints the outcome for each account, without amounts or tokens in its output.

## G3: Push command reads stored records
Done when: the push command sends the records in the store, and no longer needs the synthetic file.

## G4: Reconcile
Done when: the SPEC is approved, the balance check compares stored records with the bank's balance, and
transfers between the user's own accounts are matched.

## G5: Alerts
Done when: the SPEC is approved, and the user of the app is warned about a consent that ends soon, a
balance that does not match, a gap in the tax card, and an account whose import fails or brings no new
data for too long.

## G6: Small follow-ups
Done when: the scenario page warns about unsaved amounts, and every `Follow-up task:` line in the specs
that needs no decision by the owner is built or dropped with a reason.
