---
id: T186
title: "Import command: import the banks on the SB1 route"
module: import-command
type: feature
risk: security
spec: src/import-command/SPEC.md#sb1-banks
allow_deps: false
depends_on: [T178, T180, T182, T184, T185]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Build § Banks on the SB1 route of `src/import-command/SPEC.md`, as T185 approved it (IB1 to IB12, IX1 to IX15). Afterwards `pnpm finance:import` imports the banks with the adapter `sb1` in the same run as the
banks at the aggregator, and no account is `no-route` any more. It uses `createSb1Route` (T184), the reader, the parsers and `checkBank` of `src/adapters/sb1` (T177, T180), and `readSb1Consent`, `refreshSb1Access`,
`sb1LoginOptions` and `sb1ReaderOptions` of the consent command (T155, T178). An answer that is not complete is shown in the line of its account and gives exit code 2.

In scope:
- The steps of § One SB1 bank, the facts and secrets of § Which banks, facts and secrets, and the lines and exit codes of § Lines and exit codes of the SB1 route.
- The field `randomBytes` of `ImportCommandIo`, and its value in `main.ts`.
- Everything in § Approved text and tests that change: the text of the SPECs and of `src/import-command/CLAUDE.md` in the spec phase, the named tests in the tests phase, and no other approved test.
- The `Follow-up task:` lines for this task in `src/import-command/SPEC.md`, `src/adapters/sb1/SPEC.md` and `src/consent-command/SPEC.md`, and the notes in `src/ingest/SPEC.md` that say that the command is not built yet.

Not in this task:
- Any change to the route, the order of a run, the adapter, or the functions of the consent command.
- What the command does for a bank at the aggregator: its lines, exit codes, requests, facts and secrets stay as they are.
- The balance check on this route (T187), the runbook (T188) and credit cards.
- A new config option, argument, fact, dependency or schedule.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- It is one task, as § Out of scope of this section says: the entry file gets one field, and without it the program does not compile. The section has 12 criteria, the most that one task may have. [V] (read on 2026-12-30)
- The spec phase changes no rule and no criterion of the approved section. It brings the older text up to date, by the table in § Approved text and tests that change. [U]
- With the facts of today the login scope and the row limit are unknown, so each SB1 bank with an account gets one line about a fact, and nothing is sent (IX3). The tests use a synthetic facts file, so this does not hold
  up the code. [V] (read in the SPEC on 2026-12-30)
- No request is sent outside the machine by a test. Every token, id, key and answer is invented. [U]
- The risk is security, because the command reads the client secret and has access tokens in memory. The rules for amounts hold too. [U]
- No new dependency, outside host or listening port is needed: the addresses are those of the facts that `src/adapters/sb1` already uses. [L]

## Before first use
- By the user of the app, on the production machine and outside this repository, once the login scope and the row limit are known facts and a login was given: one import of an SB1 bank, and a second one at once. T188 puts
  the steps in the runbook.
