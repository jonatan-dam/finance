---
id: T202
title: "Docs: the SB1 runbook without the row limit"
module: adapters/sb1
type: chore
risk: security
spec: src/adapters/sb1/SPEC.md#cut-lists
allow_deps: false
depends_on: [T201]
paths:
  - docs/runbooks/sb1-personal-client.md
created: 2027-01-01
source: roadmap G10
---
## Goal
`docs/runbooks/sb1-personal-client.md` says that the app starts no login while two facts are unknown. The login scope has a value since 2026-12-31, and from T201 on the row limit is not needed. This task corrects the runbook by
`src/adapters/sb1/SPEC.md` § Cut lists, whose table "Approved text that changes" names the places, and explains the reason `not-shown`. Documentation only: no rule, code, fact or SPEC changes.

Not in this task:
- The other runbooks, `README.md` and any SPEC.
- The checks by hand themselves. The user of the app does them.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] The status lines and § Before you start no longer say that two facts are unknown, that no login starts, or that the row limit is needed. The heading § Before you start stays, because `docs/runbooks/install-linux.md` links to it.
- [ ] § Before you start says what a fact that is needed and unknown does to `give` and to the import, by `src/consent-command/SPEC.md` and `src/import-command/SPEC.md` as they are after T201, and that no setting replaces a fact.
- [ ] The runbook says what the value `none` of `sb1.personal_client.api.login_scope` means: the login takes no scope, and the access is not read-only at the bank; only the app is. The label is the one in `data/facts.json`.
- [ ] § The first import names the reasons `errors`, `not-shown` and `skipped`, and no longer `row-limit`. It says that `not-shown` means that the list was not shown to be whole, not that an item is known to be missing.
- [ ] It says what follows from `not-shown`: what arrived is stored, the imported day stays, the exit code is 2, a later fetch tries again, a quiet account can have it for long, and the alert "import stopped" can follow although nothing
      is missing.
- [ ] It advises an `adapters.sb1.max_retries` of at least 2, with the reason from the SPEC: this leaves room for one retry and the extra request.
- [ ] § Checks by hand no longer has the question about the login scope or the one about the row limit. It has the comparison of one month of a busy account with the bank, and says that no request is sent by hand with a token.
- [ ] No text in the file still says or implies that the app reads a row limit. Every command, option, file name, link and anchor in the new and changed text exists in the repository.
- [ ] No label is raised, and what the SPEC assumes about the bank's limit is called an assumption [U].
- [ ] The text holds placeholders and synthetic values only. Only the file in `paths:`, `docs/STATUS.md` and this task's files change, and `pnpm check` passes, apart from the tests that `docs/STATUS.md` lists as failing in the AI
      sandbox only.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement, done. Ready for the merge gate.
- **Done:** steps 1 to 5 of the plan (commit "T202: SB1 runbook without the row limit, and the reason not-shown").
- **Next step:** the merge gate.
- **Failing checks:** `pnpm check`: 9 tests fail, all in the B11 and B14 files (`src/actual-sync`), which `docs/STATUS.md` lists as failing in the AI sandbox only. The parts after `test` were run one by one and pass.
- **Files changed:** `docs/runbooks/sb1-personal-client.md`, this file, `docs/STATUS.md`.

## Before first use
- The checks by hand in `docs/runbooks/sb1-personal-client.md` § Checks by hand, by the user of the app.

## Decisions and assumptions (with labels)
- A task of its own, because a feature task cannot write `docs/runbooks/`. It waits for T201, so that the runbook never promises what the app cannot do yet. [U]
- The SPECs are followed as they are when this task runs. When a SPEC and this file differ, the SPEC holds, and the difference is recorded here. [U]
- The risk is security, because the text is about a login and an access that the bank does not limit to reading. The task changes text only. [U]
- The login scope has the value `none` with the label [L]. [V] (read in `data/facts.json` on 2027-01-01)
- Difference: the table in `src/consent-command/SPEC.md` § Options of the login still shows that fact with [?]. The runbook uses [L], as the criteria say. The next spec phase of that module corrects the table. [V] (read on 2027-01-01)
- The comparison of one month with the bank is listed after the first push, because no command of the app lists transactions; they can be seen in Actual. [U]
