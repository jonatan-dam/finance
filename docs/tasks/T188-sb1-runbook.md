---
id: T188
title: "Docs: the runbook for the SB1 personal client"
module: adapters/sb1
type: chore
risk: security
spec: src/adapters/sb1/SPEC.md#out-of-scope
allow_deps: false
depends_on: [T186, T187]
paths:
  - docs/runbooks/sb1-personal-client.md
  - docs/runbooks/consent-renewal.md
  - docs/runbooks/README.md
  - src/adapters/sb1/SPEC.md
  - src/consent-command/SPEC.md
created: 2026-12-30
source: roadmap G10
---
## Goal
`docs/runbooks/sb1-personal-client.md` describes the whole way for a bank with the adapter `sb1`: the secret, the login, the first import, the balance check, a new login, and how the access is ended. It also holds the checks
by hand that the specs leave to the user of the app. The `Follow-up task:` lines for it in `src/adapters/sb1/SPEC.md` § Out of scope and `src/consent-command/SPEC.md` § Out of scope of § Login on the SB1 route say what it
gets; both specs then say that this is done. Documentation only: no rule, criterion, example, interface, fact or code changes.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] The status line of `docs/runbooks/sb1-personal-client.md` no longer says that the adapter is not built. The runbook says at the start which facts have to be known before a login is possible (the login scope) and before
      anything is fetched (the row limit), that the app refuses with the id of the fact until then, and that this is meant.
- [ ] The part on the secret gives its form from `src/adapters/sb1/SPEC.md` § Client id and secret: two lines, the client id and then the client secret, in the file that `banks[].credentials_ref` names. It shows no value,
      also no invented one that looks real.
- [ ] The steps of the login name `pnpm finance:consent give <bank>` in a terminal, the hidden paste, the linking of accounts, and `pnpm finance:consent status` afterwards. They say that `adapters.sb1` with its `redirect_url`
      has to be in the config, and what the lines about accounts that this route cannot import mean.
- [ ] The first import is a part of its own, before the import is scheduled: one `pnpm finance:import`, a second one at once that gives `skipped, not-due`, and what `incomplete` with its reasons and exit code 2 mean. It says
      that `ingest.fetch.overlap_days` has to be at least the match window.
- [ ] The part on the balance check follows `src/reconcile/SPEC.md` § Balance check and its part for this route (T187): what to look at by hand before `balance_check` is set, and that the result is `unknown` until then.
- [ ] The part on a new login says when one is needed, how `status` shows the end that the app counts, which line of the import asks for `give` and which one for `revoke --forget` first, and that `status --check` before a
      `revoke` shows whether the access still works after that end.
- [ ] The part on ending the access says that `revoke` only takes the access out of use in the app, that the app cannot end it at the bank, and that the user of the app ends it by deleting the client in the developer portal
      [L]. The part on a leaked token or secret stays.
- [ ] The checks by hand are one list, in the order in which they are needed: before the login, at the first login, before the first import, after some days, and at a renewal. It has every check of § Open questions, § Open
      questions of fetching and § Open questions of parsing in `src/adapters/sb1/SPEC.md`, and of § Open questions of this section in `src/consent-command/SPEC.md`, that a person can do. Each names its fact id, when it has one.
- [ ] That list says first whether pending items are delivered and whether the access can be renewed without a login, as roadmap G10 asks, and the sign of money out as the first check before the first import. It says that only
      the rule is reported, never the data, and never in this repository.
- [ ] Each statement about the bank or its API has the label that its fact has in `data/facts.json` when this task runs. No label is raised, and what is unknown is called unknown.
- [ ] `docs/runbooks/consent-renewal.md` gets one sentence that points at the part on a new login, for banks on this route. The row in `docs/runbooks/README.md` also names the login and the first import. In the two SPECs only
      the `Follow-up task:` lines about this runbook change, into entries that say it was done by T188.
- [ ] The part "Never do this on the development machine" stays. The new text holds no real amount, account, client id, address of an installation, date of a person or path of a machine. Only the files in `paths:`,
      `docs/STATUS.md` and this task's files change, and `pnpm check` passes, apart from the tests that `docs/STATUS.md` lists as failing in the AI sandbox only.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** all 7 steps of the plan, in one commit: "T188: write the runbook for the SB1 personal client".
- **Next step:** review of the branch.
- **Failing checks:** `pnpm test`: 9 tests of B11 and B14, which `docs/STATUS.md` lists as failing in the AI sandbox only. The other steps of `pnpm check` were run one by one and passed; `biome ci` also printed a permission message about a sandbox placeholder file and ended with code 0.
- **Files changed:** `docs/runbooks/sb1-personal-client.md`, `docs/runbooks/consent-renewal.md`, `docs/runbooks/README.md`, `src/adapters/sb1/SPEC.md`, `src/consent-command/SPEC.md`, `docs/STATUS.md`, `docs/tasks/T188-sb1-runbook.md`.

## Before first use
- The checks by hand in `docs/runbooks/sb1-personal-client.md` § Checks by hand, by the user of the app.

## Decisions and assumptions (with labels)
- It waits for T186, because the runbook describes only what the app has, and for T187, because the part on the balance check follows from that spec. [U]
- If T187 asks for a code task that is not built yet, the part on the balance check describes what the app does now, and says that the rest comes later. [U]
- The specs are followed as they are when this task runs. When a spec and this file differ, the spec holds, and the difference is recorded here. [U]
- The runbook may name the bank's API, as it does now. It never says or suggests that a certain person uses it. [U]
- The risk is security, because the text tells how a secret and a login are handled. The task changes text only. [U]
- No alert is sent before the end of an access yet: that needs the alert command of roadmap G5. The runbook says so in the same way as `docs/runbooks/consent-renewal.md` does, unless the command exists by then. [V] (read
  there on 2026-12-30)
- Difference from the criteria: the row limit is needed for a login too, not only before anything is fetched, because `give` reads the facts of the reader before it shows an address. The runbook follows the SPEC. [V]
  (`src/consent-command/SPEC.md` § Details of give, read on 2026-12-30)
- The sign of money out stays the first check before the first import. No command shows it, so the runbook also says what to do when it cannot be found: wait, or a trial with a backup before it and no push. [U] (plan, open question 1)
- The label of the statement that a customer registers a client and logs in with BankID is lowered from [V] to [L]: no fact and no dated entry in `docs/facts-log.md` was found for it. [U]
- "Never in this repository" is repeated as the criterion words it; the runbook adds that a fact changes only in a facts task with a dated public source. [U] (plan, open question 2)
- The checks by hand are not done in this task. The runbook lists them for the user of the app, before first use. [U]
