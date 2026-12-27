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

## G7: Deployment and backups
Done when: the repository has systemd service and timer files and an install guide for Linux that start the
import, push, check and alert commands in the right order without a person, one command writes an encrypted backup of the store to
a directory from the config, and another command restores it, with a test that restores a synthetic store. The
backup key is a secret file of its own, apart from the store key. Copying backups to another place and the
install itself are left to the user of the app.

## G8: Loan tracking
Done when: the SPEC sections are approved, the user of the app can enter the balance of each loan once a month,
payments on a loan are recognised in the stored records by rules in the config, the forecast is compared with
the entered balance, and the year's interest and the debt at the end of the year can be compared with the
pre-filled tax return.

## G9: Planner uses stored data
Done when: the planner's baseline can be built from the stored records, balances and loan balances, the page
shows which day each number is from and what was entered by hand, and a baseline file by hand still works.

## G10: SpareBank 1 adapter
Done when: the SPEC is approved, a bank with the adapter `sb1` can be connected, imported and checked like one
at the aggregator, access is read-only, and the user of the app is warned before a new login is needed.
Whether pending items are delivered and whether the access can be renewed without a login are checked by hand
with the user's own access, because no test environment is known.

## G11: Yearly tax projection
Done when: the SPEC section is approved, the year's tax and withholding are projected from the config, the
stored loan interest and the rules in `data/tax/`, the result is shown as an estimate, and one command
downloads the withholding tables with a pinned checksum.

## G12: Investment overview
Done when: an ADR and a SPEC are approved, the user of the app can enter holdings, purchases, sales and current
values by hand or from a file, and a page shows for each fund and in total what was paid in, the value, its day
and the gain or loss, and how the value is divided. The first version fetches no prices, gives no advice and
places no orders.
