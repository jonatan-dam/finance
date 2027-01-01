---
id: T205
title: "Docs: the order of the accounts in the SB1 runbook"
module: adapters/sb1
type: chore
risk: security
spec: src/ingest/SPEC.md#sb1-others
allow_deps: false
depends_on: [T204]
paths:
  - docs/runbooks/sb1-personal-client.md
created: 2027-01-01
source: roadmap G10
---
## Goal
`docs/runbooks/sb1-personal-client.md` § The first import says that an account with few items and none older can have `not-shown` for long. From T204 on that depends on the order of the accounts in the config. This task adds the advice of
`src/ingest/SPEC.md` § Numbers of other accounts, and says which accounts can still stay `not-shown` and what a rate limit at the extra request does. Documentation only: no rule, code, fact or SPEC changes.

Not in this task:
- The other runbooks, `README.md`, `config/example.json` and any SPEC.
- The checks by hand themselves. The user of the app does them.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] § The first import advises to put the account with the most transactions first among the accounts of its bank in `accounts`, with the reason: the app compares a list only with the answers for accounts that came before it in the same run.
- [ ] It says that moving an account in the list loses nothing, because stored data is found by account id, and that the order counts within one bank only.
- [ ] It says when this helps: only for a list whose items are all within three days in a row, and only when an earlier account of the bank got an answer with more items in the same run.
- [ ] It says which accounts can still stay `not-shown`, when the longer period has no more items than the list: the only account of a bank, one that no busier account comes before, and one whose items are spread over more than three days
      in a row. What follows from `not-shown` stays as the runbook has it.
- [ ] It says what a 429 to the extra request does: the later accounts of the bank are not asked for in that run and show `rate-limited`, and the account itself keeps what arrived. They are tried again after the pause, at a later sync time.
- [ ] The assumption now also says that the bank has one limit for all accounts [U], and that, if this is wrong, a list with all its items within three days in a row can count as complete although it was cut.
- [ ] § Checks by hand asks for the comparison with the bank also for an account with few items whose line had no `incomplete`.
- [ ] No text in the file says or implies any more that a quiet account always stays `not-shown`. The heading § Before you start stays, and every command, option, file name, link and anchor in the new and changed text exists in the repository.
- [ ] No label is raised. The text holds placeholders and synthetic values only.
- [ ] Only the file in `paths:`, `docs/STATUS.md` and this task's files change, and `pnpm check` passes, apart from the tests that `docs/STATUS.md` lists as failing in the AI sandbox only.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** steps 1 to 5 of the plan, in "T205: runbook says how the order of the accounts matters". The texts of C1 to C4 are in the runbook, the two old texts of C3 are gone, and the heading of C5 stays.
- **Next step:** the review and the merge gate.
- **Failing checks:** `pnpm check` stops at `format:check` on a placeholder file of the sandbox; of the parts run after it, `test` fails only in B11 and B14 (9 tests, the known sandbox failures). `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check` pass.
- **Files changed:** `docs/runbooks/sb1-personal-client.md`, `docs/tasks/T205-plan.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- A task of its own, because a feature task cannot write `docs/runbooks/`. It waits for T204, so that the runbook never promises what the app cannot do yet. [U]
- The SPECs are followed as they are when this task runs. When a SPEC and this file differ, the SPEC holds, and the difference is recorded here. [U]
- The risk is security, as for T202: the text is about an access that the bank does not limit to reading. The task changes text only. [U]

Decided in the plan phase, which ran unattended:

- The advice on the order is an item of the numbered list, before the first `pnpm finance:import`, so that it is followed in time. When it helps and when not is in the text on `not-shown` below the list. [U]
- The task file and the SPEC do not differ. [V] (read on 2027-01-01)
- An item missing at an account with few items is described as a sign that the accounts can have limits of their own. The stop of the schedule, which the runbook already asks for, holds for it too. [U]

## Before first use
- The checks by hand in `docs/runbooks/sb1-personal-client.md` § Checks by hand, by the user of the app.
