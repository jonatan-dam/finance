# Plan: T112 Docs: bring two runbooks and the finished follow-up lines in line with the app

Source: the task file (its criteria are the source for this chore), `src/tax/SPEC.md` § Tax-card gap, `src/check-command/SPEC.md` § Output,
`src/consent-command/SPEC.md` § Give and renew and § Output, `src/alerts/SPEC.md` § Tax-card gap. Documentation only, no tests to write.

State at plan time [V] (local, 2026-12-27): `pnpm public:check` passes, `pnpm facts:due` reports nothing due. `git log` shows the merge
of every task that a line is going to name: T060 (#157), T065 (#169), T066 (#171), T067 (#173), T068 (#175), T069 (#177), T070 (#180),
T071 (#183), T072 (#185), T073 (#190), T074 (#191), T075 (#194), T077 (#197), T078 (#207), T079 (#203), T080 (#204), T081 (#205) and
T082 (#210, which changes the consent command as well as the import command).

## Steps (at most 7)
1. Tax-card runbook: `docs/runbooks/tax-card-check.md`. Done when "Steps" has the four steps below and nothing in the file names a tax
   projection, an app UI or a reminder when rates change.
   - Leave the title, the intro with its two factors and labels, "When" and "Never do this on the development machine" as they are.
   - Replace the list under "Steps (production machine)" by:
     - (1) Log in to Skatteetaten, open the new tax card and read its estimate of interest costs.
     - (2) In the private instance config, enter `tax.income_year` (the year of the card), `tax.card_interest_ore` (the interest on the
       card) and `tax.expected_interest_ore` (the interest expected for that whole year). The two amounts are in øre: kroner times 100.
       The three values belong together: for a new income year change all three, because the app cannot see that an amount is still that
       of the year before. 0 means no interest; `null` means unknown.
     - (3) Run `pnpm finance:check --show-amounts` in a terminal and read the last line, `tax card: …`. It shows the gap in yearly tax
       and whether too much or too little is withheld. The gap is an estimate of the tax for the whole year; it does not count what has
       already been withheld.
     - (4) Compare the gap, in either direction, with `alerts.tax_card_gap_ore`. The line is in kroner, the option in øre. If the gap is
       larger, decide whether to change the tax card at Skatteetaten. The app never does this.
   - Add a section "If there is no gap to read" after the steps. `unknown` never means that there is no gap:
     - `tax card: unknown, no-card-interest` or `no-expected-interest`: enter that amount (step 2) and run the command again.
     - `unknown, missing-year`: `data/` has no tax file for `tax.income_year`. Check the year; if it is right, wait for a version of the
       app that has the file.
     - `unknown, proposal-year`: the tax values of that year are still a proposal. Wait until they are adopted in the app's data.
     - `unknown, unknown-value, <source>`: the named value is not known in the app's data. Wait until it has been checked; never fill in
       a guess.
     - `tax card: error, data-not-loaded`: run `pnpm facts:due`, which names each problem in the files of `data/`.
   - Add a section "Alert": no command sends alerts yet, so do this check by hand. Once one does, the alert for the gap comes again only
     after one of the three entered values changes.
2. Consent runbook: `docs/runbooks/consent-renewal.md`. Done when "Steps" starts with `status`, ends with the three checks, and nothing in
   the file says that the app sends an alert today.
   - Leave the title, "Facts" with its numbers and labels, "Never do this on the development machine" and "If it fails" as they are.
   - Replace the text of "When" by: a consent ends soon or has ended. Renew before the end, so that no fetch is missed. No command sends
     the alert before the end yet, so look up the end with `pnpm finance:consent status`.
   - Replace the list under "Steps (production machine)" by:
     - (1) Run `pnpm finance:consent status`. It shows for each bank until when its consent is usable (`usable until …`, `expired on …` or
       `no consent`).
     - (2) In a terminal, run `pnpm finance:consent give <bank>`, with the bank's id from the config. Finish the renewal once it has
       started: at some banks the approval ends the earlier consent at once.
     - (3) Open the shown address in a browser and approve at the bank.
     - (4) Paste the address of the page that the bank sends the user back to. The paste is not shown. Paste it nowhere else.
     - (5) Answer which account of the bank belongs to which configured account, read the overview and confirm. When a link has changed,
       the command asks for the word `yes`: give it only when the change is meant.
     - (6) Run `pnpm finance:consent status`: it shows the new end.
     - (7) The next `pnpm finance:import` succeeds. An account that is not due yet says `skipped, not-due`; look again after the next run
       that fetches. After a gap, that run also asks for the days that were missed.
     - (8) Run `pnpm finance:check`: it shows no new difference, so no account is `mismatch` that was not before.
3. Runbook index: `docs/runbooks/README.md`. Done when `git diff` of the file shows one changed line.
   - The "When" of `consent-renewal.md` becomes "A consent ends soon or has ended".
4. Docs lines in three specs: `src/tax/SPEC.md`, `src/alerts/SPEC.md`, `src/check-command/SPEC.md`, each only in § Out of scope. Done when
   neither `Follow-up task: Docs:` line is left and the check-command line no longer names a follow-up task.
   - Tax: the five lines of the entry become "- T112: Docs: the runbook `docs/runbooks/tax-card-check.md`, by §What uses the gap."
   - Alerts: the two lines become "- T112: Docs: the runbook `docs/runbooks/consent-renewal.md`. It starts with
     `pnpm finance:consent status`." The six other `Follow-up task:` lines there stay, letter for letter.
   - Check command: end the sentence after the path of the runbook, and drop ", which has its own follow-up task
     (`src/tax/SPEC.md` §Out of scope)".
5. Finished lines of the import and of Actual: `src/ingest/SPEC.md` and `src/actual-sync/SPEC.md`, each only in § Out of scope. Done when the
   grep of step 6 finds no line in either file.
   - First run `git log --format='%h %s' | grep -E ' T0(60|6[5-9]|7[0-5]|7[7-9]|8[0-2]):'`. A commit that says only "add task" is no merge
     of the work. A line whose tasks are not all there stays as it is.
   - Ingest: replace the words "Follow-up task" at the start of each of the seven lines by the task ids, and keep the rest of the text:
     `T065: Store: …`, `T066: Config: …`, `T067: Ingest: due rule …`, `T068: Ingest: aggregator route …`, `T069: Ingest: import run …`,
     `T070 to T075, T077, T078 and T082: Consent command, …`, `T079 to T081: Import command: …`.
   - Drop only "This is T067.", "This is T068." and "This is T069.", which then repeat the id. Keep the sentence of the import command line
     about `src/import-command/SPEC.md`, T080 and T081.
   - Actual sync: `T060: Config: Actual account mapping and run settings. It adds all the fields above.`
   - Leave the sentence above the seven lines, the lines below them, and every other mention of "follow-up task" in the two files.
6. Checks: no further files. Done when all of these hold.
   - `grep -rn "Follow-up task:" src --include=SPEC.md` finds eight lines: six in `src/alerts/SPEC.md` (712 to 719: the e-mail and the
     alert command) and two in `src/push-command/SPEC.md`. `src/reconcile/SPEC.md` has none (see Risks).
   - `git diff --stat main` names only the files of `paths:`, `docs/STATUS.md` and the files of this task.
   - `git diff main -- src` shows changes in § Out of scope only.
   - `grep -n -i "projection\|app UI\|reminds" docs/runbooks/tax-card-check.md` finds nothing.
   - `pnpm check` passes, except B11 and B14 of `src/actual-sync`, which fail in the AI sandbox only. If they stop it at `pnpm test`, run
     the later parts one by one (`test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each.
7. Status: `docs/STATUS.md`, at `/end-session`. Done when it says that T112 is built, "Next 3 tasks" no longer lists T112 or the runbook
   `tax-card-check.md` as open, and the file has at most 60 lines.

## Files to touch
- `docs/runbooks/tax-card-check.md`: the steps, and two short new sections.
- `docs/runbooks/consent-renewal.md`: "When" and the steps.
- `docs/runbooks/README.md`: one cell of the table.
- `src/tax/SPEC.md`, `src/alerts/SPEC.md`, `src/check-command/SPEC.md`: one entry each in § Out of scope.
- `src/ingest/SPEC.md`: seven lines in § Out of scope. `src/actual-sync/SPEC.md`: one line there.
- `docs/STATUS.md` and the task file at `/end-session`.

## Acceptance criteria
- [ ] Tax-card runbook, order of the steps: met by step 1, checked by reading it against `src/check-command/SPEC.md` § Output, Tax card.
- [ ] Tax-card runbook, values that belong together, estimate, `unknown` and `error`, nothing about a projection, app UI or reminder: met by
      step 1, checked by the grep of step 6 and by reading it against `src/tax/SPEC.md` § When the gap is unknown.
- [ ] Tax-card runbook, when the alert comes again, and no command sends alerts yet: met by step 1 ("Alert"), checked by reading it against
      `src/alerts/SPEC.md` § Tax-card gap, Key.
- [ ] Consent runbook, `status` first, then `give` with the hidden paste: met by step 2, checked by reading it against
      `src/consent-command/SPEC.md` § Give and renew.
- [ ] Consent runbook, the three last steps, and no alert before the end yet: met by step 2, checked by reading.
- [ ] Numbers, facts, labels and the two fixed parts unchanged, nothing personal: met by steps 1 and 2, checked by
      `git diff main -- docs/runbooks` and `pnpm public:check`.
- [ ] README: met by step 3, checked by `git diff main -- docs/runbooks/README.md`.
- [ ] The two Docs lines and the words in the check-command spec: met by step 4, checked by the grep of step 6 and
      `git diff main -- src/tax src/alerts src/check-command`.
- [ ] The seven lines of ingest, after the check in `git log`: met by step 5, checked by that `git log` and `git diff main -- src/ingest`.
- [ ] The line of actual-sync: met by step 5, checked by the same `git log` and `git diff main -- src/actual-sync`.
- [ ] The grep for `Follow-up task:`: met by steps 4 and 5, checked by step 6.
- [ ] Only the listed files change and `pnpm check` passes: met by steps 6 and 7, checked by `git diff --stat main` and `pnpm check`.

## Risks
- The last grep criterion names `src/reconcile/SPEC.md`, but that file has no `Follow-up task:` line today [V] (grep, 2026-12-27). The line
  "Follow-up task: Reconcile: …" of T111 is in `src/push-command/SPEC.md`. The criterion says where lines may be, so none there still meets
  it [U]. Do not add one.
- Kroner and øre are easy to mix up: the command prints kroner, the config takes øre. A mistake is a factor of 100 in a money decision, so
  steps 2 and 4 of the runbook both name the unit.
- `docs/runbooks/enable-banking-app.md` also says that alerts warn before a consent expires, which no command does yet [V]. It is not in
  `paths:`, so do not change it; name it in Progress as follow-up work.
- What the runbooks say about the commands comes from the specs, not from a run with real banks. The checks by hand of those commands
  still wait on the user of the app (`docs/STATUS.md`).
- The sandbox can put empty placeholder files in the root of the repository. Stage changed files by name, never with `git add -A`.

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm public:check` after steps 1 to 3.
- `pnpm check` before `/end-session`.
