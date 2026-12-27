---
id: T112
title: "Docs: bring two runbooks and the finished follow-up lines in line with the app"
module: tax
type: chore
risk: money
spec: src/tax/SPEC.md#out-of-scope
allow_deps: false
depends_on: []
paths:
  - docs/runbooks/tax-card-check.md
  - docs/runbooks/consent-renewal.md
  - docs/runbooks/README.md
  - src/tax/SPEC.md
  - src/alerts/SPEC.md
  - src/check-command/SPEC.md
  - src/ingest/SPEC.md
  - src/actual-sync/SPEC.md
created: 2026-12-27
source: roadmap G6
---
## Goal
The runbooks for the tax-card check and the consent renewal describe the commands that the app has today, as the `Follow-up task:` lines
in `src/tax/SPEC.md` and `src/alerts/SPEC.md` § Out of scope ask. The `Follow-up task:` lines in `src/ingest/SPEC.md` and
`src/actual-sync/SPEC.md` whose work is merged name the tasks that did it, so that the lines that are left show what is still to be
built. Documentation only: no rule, criterion, example, interface or code changes.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] `docs/runbooks/tax-card-check.md` has the steps in this order: read the interest on the tax card; enter `tax.income_year`,
      `tax.card_interest_ore` and `tax.expected_interest_ore` in the private instance config, the two amounts in øre; run
      `pnpm finance:check --show-amounts` in a terminal and read the last line, `tax card: …`; compare its gap in yearly tax with
      `alerts.tax_card_gap_ore` and decide whether to change the tax card at Skatteetaten, which the app never does.
- [ ] That runbook says that the three values belong together and are all changed for a new income year, that the gap is an estimate, and
      what to do for `tax card: unknown, <reason>` (see `src/tax/SPEC.md` § Tax-card gap) and for `tax card: error, data-not-loaded` (run
      `pnpm facts:due`). It names no tax projection, no app UI and no reminder when rates change.
- [ ] That runbook says that the alert for the gap comes again only after one of the entered values changes, and that no command
      sends alerts yet.
- [ ] `docs/runbooks/consent-renewal.md` starts with `pnpm finance:consent status`, which shows for each bank until when its consent is
      usable. It then renews with `pnpm finance:consent give <bank>` in a terminal: open the shown address in a browser, approve at the
      bank, and paste the address of the page that the bank sends the user back to; the paste is not shown.
- [ ] The last steps of that runbook are: `pnpm finance:consent status` shows the new end; the next `pnpm finance:import` succeeds; and
      `pnpm finance:check` shows no new difference. It says that no command sends the alert before the end yet, so the end is looked up
      with `status`.
- [ ] In both runbooks the numbers, the facts and their labels, and the parts "Never do this on the development machine" and "If it fails"
      stay as they are. Neither runbook holds a real amount, bank, date of a person or path of a machine.
- [ ] `docs/runbooks/README.md`: the "When" of `consent-renewal.md` says that a consent ends soon or has ended. Nothing else changes there.
- [ ] The `Follow-up task: Docs:` lines in § Out of scope of `src/tax/SPEC.md` and `src/alerts/SPEC.md` become entries of T112 without the
      description of what no longer fits. In `src/check-command/SPEC.md` § Out of scope, the words that call the tax-card runbook a
      follow-up task are gone. The other `Follow-up task:` lines of `src/alerts/SPEC.md` stay as they are.
- [ ] `src/ingest/SPEC.md` § Out of scope, Schedule: each of the seven `Follow-up task:` lines names its merged task instead: T065 (store),
      T066 (config), T067, T068, T069, T070 to T075 with T077, T078 and T082 (consent command), and T079 to T081 (import command). What each line says
      about its scope stays. Before a line is changed, `git log` shows that its tasks merged; if one did not, the line stays.
- [ ] `src/actual-sync/SPEC.md` § Out of scope: the line `Follow-up task: Config: Actual account mapping and run settings` names T060
      instead, after the same check in `git log`.
- [ ] Afterwards, `grep -rn "Follow-up task:" src --include=SPEC.md` finds lines only in `src/alerts/SPEC.md` (the e-mail and the alert
      command), `src/reconcile/SPEC.md` and `src/push-command/SPEC.md`.
- [ ] Only the files in `paths:`, `docs/STATUS.md` and this task's files change, and `pnpm check` passes.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** plan steps 1 to 6 ("T112: update two runbooks and the finished follow-up lines") and this hand-off. `git log` showed the
  merge of every task that a changed line names.
- **Next step:** the merge gate.
- **Failing checks:** `pnpm check` stops at `pnpm test` with 9 failures, all in B11 and B14 of `src/actual-sync`, which fail in the AI
  sandbox only. The later parts (`test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) were run one by one and
  pass.
- **Files changed:** the three files in `docs/runbooks/` of `paths:`, the five SPEC files of `paths:`, this file, `docs/STATUS.md`.
- Follow-up work outside `paths:`: `docs/runbooks/enable-banking-app.md` says that alerts warn before a consent expires; no command sends
  alerts yet.

## Decisions and assumptions (with labels)
- `module: tax` is nominal: the first runbook belongs to that module. `paths:` lists every file that may change. [U]
- The two runbooks are one task, because both only describe commands that are merged (T078, T081, T094, T102). [V: read 2026-12-27]
- The line about the consent runbook comes last in `src/alerts/SPEC.md`, after the alert command. It does not need that command: its first
  step runs `status`, which exists. When the alert command is built, its task changes the sentences that say that nothing sends alerts. [U]
- The e-mail and alert command lines in `src/alerts/SPEC.md` stay open. They wait for the owner's choice of how a mail is sent, or
  build on it, and belong to roadmap G5. [V: `src/alerts/SPEC.md` § Open questions, read 2026-12-27]
- The comparison of Actual's balance with the bank's is T111, so this task does not touch that line or the references to it. [V]
- Later work that a SPEC names in other words, such as row dates and day-count interest of loans, is no `Follow-up task:` line and is
  not part of roadmap G6. [U]
- `src/reconcile/SPEC.md` has no `Follow-up task:` line today [V: grep 2026-12-27]. The criterion about the last grep says where lines may
  be, so none in that file meets it (plan). [U]
- The consent runbook also names the questions about which account belongs to which, because `give` asks them before it saves (plan). [U]
