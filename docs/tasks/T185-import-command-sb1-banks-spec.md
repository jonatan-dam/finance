---
id: T185
title: "Import command: banks on the SB1 route (spec)"
module: import-command
type: spec-only
risk: security
spec: src/import-command/SPEC.md#sb1-banks
allow_deps: false
depends_on: [T178, T182, T183]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Specify in `src/import-command/SPEC.md` how `pnpm finance:import` imports the banks with the adapter `sb1` in the same run as the banks at the aggregator. Today their accounts get `skipped, no-route`. The follow-up
line "Import command: banks on the SB1 route" in `src/adapters/sb1/SPEC.md` § Out of scope asks for it, and § Notes for the import command in `src/ingest/SPEC.md` says what the route needs. The new part gets the
anchor `sb1-banks`. No code.

In scope:
- The steps for one SB1 bank, in the form of § One bank: the profile (`checkBank`), the settings `adapters.sb1`, the facts (`sb1LoginOptions`, `sb1ReaderOptions`, the rules of the parser), the client from
  `credentials_ref`, the consent and links (`readSb1Consent`), the access function (`refreshSb1Access`) and `createSb1Route`.
- Which failure is a problem of that bank only and which refuses the whole command. A fact, setting or secret that only SB1 banks need must not stop a bank at the aggregator. With the facts of today, where the login
  scope and the row limit are unknown, the spec says which line an SB1 bank gives.
- A response left from an earlier run is still imported when the access, the secret or a fact is missing, and nothing is sent then.
- `overlap-too-short`: the line that names the settings, and what the accounts of the bank get.
- The line of an account whose answer was not complete, for the leftover and for the import, with the reasons as kind names; the codes of the SB1 route; and when a line names `give`. The exit code of each.
- How the HTTP client of the SB1 adapter gets into `ImportCommandIo` and `main.ts`, since the adapters have separate clients, and the log line of a request on this route.
- The longest time after a stop signal with an account on this route, and whether `TimeoutStopSec=` of the import in `src/deployment/SPEC.md` still fits. If it does not, a `Follow-up task:` line names the change.
- A config with banks on one route only, on both, and on none, and which facts and secrets are read in each case.
- The approved text and tests that become wrong, each named with its file: § Accounts without a route, IC3, IE3, N7, the lists of allowed imports and names in the SPEC and in `src/import-command/CLAUDE.md`, and
  the check by hand H9 in `src/check-command/SPEC.md`.
- At most 12 acceptance criteria for each code task, with invariants and synthetic examples. When one task is not enough, the command and the entry file are two parts with an anchor each.
- § Config options, § Out of scope with a `Follow-up task:` line for the code, and the lines in `src/adapters/sb1/SPEC.md` and `src/consent-command/SPEC.md` that name this spec as still to be written.

Not in this task:
- Code and tests.
- Any change to the route, the order of a run, the adapter or the functions of the consent command.
- What the command does for a bank at the aggregator: its lines, exit codes and requests stay as they are.
- The balance check on this route, credit cards and the runbook, which keep their own follow-up lines.
- A new config option, argument, dependency, outside host or schedule. The address of the bank's API is the one of the fact `sb1.personal_client.api.base_url`, which `src/adapters/sb1/SPEC.md` already uses.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- It is a spec task of its own, because it touches the command, its entry file, its output and approved results; the code then follows from an approved section. The follow-up line names one task, so this splits it. [U]
- It builds on the types and errors that T183 approves, not on the code of T184. It can run while T184 is being built. [U]
- Recommended: an SB1 bank with an unknown fact is a problem of that bank, with a line that names the fact id, and its accounts are `bank-problem`. This differs from the aggregator's facts, whose absence refuses the
  command, and keeps a bank on one route from stopping the other. [U]
- Recommended: an answer that is not complete gives exit code 2, because transactions can be missing. [U] (from § Notes for the import command)
- No accepted ADR has to change: ADR 0024 already says how the access is stored and refreshed. If the spec phase finds otherwise, it stops with an `OWNER:` line. [L]
- The risk is security, because the command reads the client secret and gives out access tokens within the process. [U]
- No new dependency is needed. [L]
