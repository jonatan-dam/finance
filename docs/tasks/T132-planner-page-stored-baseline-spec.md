---
id: T132
title: "Planner page: show a baseline from stored data (spec)"
module: planner-web
type: spec-only
risk: money
spec: src/planner-web/SPEC.md#baseline-from-stored-data
allow_deps: false
depends_on: [T130]
paths: []
created: 2026-12-28
source: roadmap G9
---
## Goal
Add a section § Baseline from stored data to `src/planner-web/SPEC.md`: the page can use the baseline that `src/planner-baseline` builds (T130), and shows for each number which day
or months it is from and what was entered by hand. A baseline file by hand works as before, also without any stored data. Roadmap G9 asks for all three. The
section builds on § Startup, § Baseline document and § Scenario page. No code.

In scope:
- How the page knows which baseline to use: the file by hand alone, or stored data together with what is entered by hand. What happens with a config from before this
  task, and whether `planner_web.baseline_path_ref` stays required. A new config field is named here with its form and default, and gets a follow-up line.
- The steps of § Startup that change: what `run.ts` gives to the page, which stored data is read at each request, and what the page does while an import writes to the
  same store.
- What the list page and the compare page show: the source and the day or months of each income, debt, fixed cost and category, the label of a rate, what is missing
  with the reason, and spending that fits no rule. The place of it on the page, and the words for each case.
- An old number: whether the page marks one, and from which age. The age would be a config value and not a literal.
- The errors of the module next to the baseline errors that exist, the statuses, and the log events. A scenario can still be renamed, copied and deleted when the baseline fails.
- What a saved scenario does when an item it names is no longer in the baseline, or has another amount than before. `unknown-reference` of the planner exists for the first.
- The previews and the live updates: they use the same baseline as the page, or say that it has changed. Which of the fixed parts of the wire format change.
- What the demo shows (`pnpm finance:demo`), with synthetic data only.
- The change of the import rules in `src/planner-web/CLAUDE.md`: `src/planner-baseline/index.ts` only in `run.ts` and in tests.
- At most 12 acceptance criteria, with invariants and synthetic examples, and the approved tests that must change, by name.
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built. The line there about building the baseline is brought in line.

Not in this task:
- Code, and any change to how the baseline is built (T130) or to its rules in the config (T131).
- Editing the baseline, a rule or a loan balance on the page.
- Pages for loans, tax, status or alerts (ADR 0013), and charts over time.
- Any change to the access token, the sessions, the security headers or the address on which the page listens.

## Acceptance criteria (copied from the approved SPEC section)
From `src/planner-web/SPEC.md` § Acceptance criteria, Baseline from stored data. A follow-up code task builds them. "View V" is that of § Synthetic examples there.

- [ ] W128 Without `stored_baseline`, also with a `planner_baseline` section, `run.ts` gives no `stored`, reads no imported record or
      loan balance, and no page has `data-baseline-sources` or `data-baseline-note`. The list says exactly `Baseline loaded`.
- [ ] W129 With `stored_baseline` `{}` and a filled store, `runPlannerWeb` starts, and the list page shows the amounts that the
      records, the loan balance and the file give. A record stored during the run is in the next page load, without a restart. With a store that
      has nothing imported the start succeeds too, and the page says `an account on budget has not been imported`.
- [ ] W130 `today` is the day in `sync.timezone` (a clock just before and at midnight there, in winter and in summer), and
      `oldBefore` is `old_after_days` days earlier, also over the end of a month and of a year and over 29 February; without
      the field it is 45 days (example S8). A clock before 1970 or after 9999 gives 500 with `internal-error`.
- [ ] W131 A request that needs the baseline reads the file once and then calls `stored` once, with exactly the plan of `parseBaseline`. With each file
      error `stored` is not called. Create, rename, duplicate, delete, change-delete and change-move succeed without a call to either.
      Over every route, the page calls no writing method of the store for the baseline.
- [ ] W132 Each problem in the table gives its line on the list, compare and change-form pages with 200, 422 for `edits` and
      `change-add` with nothing written, and the JSON routes' `baseline-error` with that line. The event is `baseline-error`. No page
      then has a `data-value` element. A `storage` error of the scenario repository still gives 500 with `storage-error`, and then
      neither the baseline file nor `stored` is called (example S9). With `runPlannerWeb`: a stored loan balance that is not valid
      gives the `stored-invalid` line, and while another connection holds an exclusive lock from before the request, the list page
      is that 500 page. After the lock is gone the next load works.
- [ ] W133 The list page with view V has the status, the months line and exactly the rows, cells and lines of example S1, in that order.
- [ ] W134 Each origin, note, `absent` reason, `months` kind, `doubtful` reason and rate source gives its text, with every rate label `V`, `L`, `U`
      and `?` shown unchanged. Fewer months than wanted, and `historyMonths` below the number of months, give their texts, and a category row has
      as many months as amounts (examples S2 to S6).
- [ ] W135 A loan balance and the newest month are marked old exactly from the first day before `oldBefore` (example S7). An item by hand
      always says `no day`.
- [ ] W136 The compare page has the note, and the section as a closed `details` between "Interest deduction" and "Rename", with an evaluation, with a
      planner error and after a refused write (422). It has neither with a baseline error or for an unreadable scenario. The second sentence of the note is there
      exactly in the stated cases, each tried alone, and not for a loan that is only paid off.
- [ ] W137 Baseline values, change forms, ids of added items, edits and previews use the plan of the view, not that of the file. Every label and id in the
      block is escaped (`<>&"'`). The set of `data-value`, `data-summary` and `data-live` elements is that of a page with the same plan from a file.
- [ ] W138 A saved scenario whose changed item is gone shows `unknown-reference`, one with a locked category that is gone shows `invalid-edit`, and both
      show the source block. Removing the change, or saving the edits, repairs it, and the stored document is unchanged until then. When the item is
      back, the scenario is evaluated again. When only an amount changed, it is evaluated from the new amount. After a change of the plan, `live.baseline` differs
      from the page's `data-baseline`; after a change of only the origins it does not.
- [ ] W139 `index.ts` exports the same names as before. Only `run.ts` and tests import `src/planner-baseline`, only through its index file, and the
      types declared again are mutually assignable with its own. Only `run.ts` and tests import `day.ts`, and `Intl` is in no other file of
      the module. Labels, ids, days, amounts and fact ids of a view are in no log entry and on no stderr
      line. `wire.ts`, `client-files.ts`, `config/example.json` and `package.json` are unchanged.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; repaired again after a no of the spec gate, and waits for it.
- **Repaired last (S6, when `planner_baseline` is required):** `src/planner-baseline/SPEC.md` § Config options said that the section is optional without a condition. It now says that the section is
  required when `planner_web.stored_baseline` is present, and that the section alone changes nothing on the page. Its list of what the config refuses has that case. § Existing rules and approved
  tests that change in `src/planner-web/SPEC.md` names this amendment. The SPECs, `CLAUDE.md` files, tests and docs were searched again for the same statement: the other places, all in
  `src/config/SPEC.md`, are named there already. No criterion and no approved test changes by this. Commit: `T132: hand-off spec`.
- **Repaired before that (S5, W132 on a locked store):** the scenarios are in the same store and are read first, so a lock from before the request gives today's 500 page with `storage-error`, not the
  `storage` line. § Startup and reading (T132) has a table of which read meets the lock. § Errors and log, § Routes (Writes) and W15 say whose `storage` error they mean. W132 has cases that can occur,
  with the new example S9. No approved test changes by this. Only `src/planner-web/SPEC.md`, this file and `docs/STATUS.md` changed. Commit: `T132: hand-off spec`.
- **Repaired after round 1:** the SPEC now says where the current day is worked out (`day.ts`, W130, example S8), and § Existing rules and approved tests that change names
  the three approved tests, the rules of `src/config/SPEC.md` and the shared helper that the change touches. The older rules of the page's own SPEC are amended where they stand.
- **Done:** `src/planner-web/SPEC.md` has the section Baseline from stored data (types, startup, errors, what the pages show, saved scenarios, demo), W128 to W139, four invariants, examples S1 to S9,
  two config fields, the follow-up tasks and three open questions. `src/planner-web/CLAUDE.md` has the import rule and one invariant. The lines about the page in `src/planner-baseline/SPEC.md` § Out of
  scope agree with it. No new fact was needed. Commit: `T132: hand-off spec`.
- **Merged with `main` on 2026-12-29:** the investment pages (T141) already use W116 to W127, so the criteria here moved from those ids to W128 to W139, with the same text. Both sections are in the
  SPEC. Commits from before the merge use the old ids. Commit: `T132: merge main, and new ids W128 to W139 for its criteria`.
- **Next step:** the spec gate. Then the follow-up tasks of `src/planner-web/SPEC.md` § Out of scope, in that order: the config option first, and the page's code only after the building, reading and debts of
  `src/planner-baseline` are built.
- **Failing checks:** none from the last repair. Every part of `pnpm check` was run after it, the test suite in two halves. All pass but `pnpm test`, where only the 9 tests of B11 and B14 fail, as before
  (known in the AI sandbox only; not run outside it here). `format:check` over the whole folder names an empty placeholder file of the sandbox, which is not in the repository; the repository's own folders pass.
- **Checks before the last repair:** after the merge every part of `pnpm check` was run. All pass but `pnpm test`, where only the 9 tests of B11 and B14 in `src/actual-sync` fail, which
  `docs/STATUS.md` lists as failing inside the AI sandbox only; they were not run outside it here.
- **Files changed:** `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md`, `src/planner-baseline/SPEC.md`, `docs/adr/0010-planner-page-access.md`, `docs/tasks/T132-planner-page-stored-baseline-spec.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Without a new setting the page uses the file by hand, exactly as today. So no existing config or file changes its meaning. [U]
- The baseline document stays version 1. A file with only the parts that stored data cannot give is valid already, because each of its lists may be empty. [V] (read in
  `src/planner-web/SPEC.md` § Baseline document)
- The page never writes the baseline, and a GET still writes nothing. [V] (`src/planner-web/CLAUDE.md`)
- All amounts and days come from `src/planner-baseline` and `src/planner`. The page formats them and computes nothing. [V] (`src/planner-web/CLAUDE.md`)
- The stored data is read again for each page, as the file is today, so the page shows a new import without a restart. [U]
- A text from a bank is not shown. The page shows the labels that the user of the app gave in the config or in the file. [U]
- The page holds the store open already, for the scenarios, so no new secret, port or host is needed. [V] (read in `src/planner-web/run.ts`)
- A log line gets no new key and holds no amount, day, id or label. [V] (`src/planner-web/CLAUDE.md`)

Taken in the spec phase, without an interview (unattended run); each is the recommended option:
- The switch is one new optional object, `planner_web.stored_baseline`. Its presence turns the stored data on, and its field `old_after_days` (default 45) says when a number is old. The section
  `planner_baseline` alone changes nothing, so a config from before this task keeps its meaning. [U]
- `planner_web.baseline_path_ref` stays required. With stored data the file holds what is entered by hand, and a missing file is an error and not an empty list, because the budget could otherwise
  look better than it is. [U]
- `src/planner-baseline/SPEC.md` § Config options is amended in this task and not in the config task, because it only repeats a condition decided here. It is marked as not built yet. The rules in
  `src/config/SPEC.md` are amended with the code of the config option. [U]
- An error in the stored data is shown. The page never goes on with the file alone. [U]
- A lock that stops the scenario read keeps today's 500 page, and only a failed read in `stored` is a baseline error. The order of the reads stays: without the scenarios there is nothing to show or
  repair. [U] That the scenarios are read first, and the 500, are today's behaviour. [V] (read in `src/planner-web/scenarios.ts`, `preview.ts` and the test of W15)
- The page gets the stored part as an optional injected function, and declares its types again with the same shape, as for the ports of the store. So only `run.ts` gets a new import. [U]
- The current day is worked out in a new internal file `src/planner-web/day.ts` with `Intl`, because no module that `run.ts` may import exports such a function, and `new Date` stays forbidden outside
  the entry files. A shared function in `src/core` would be a change to another module for a third copy of a few lines. [U]
- Three approved tests change: PL14 in `config.planner-types.test.ts` with the config option, and two tests of W1 in `planner-web.exports.test.ts` (imports, and `Intl`) with the page.
  The SPEC names them with the rules of other SPECs that change. [V] (searched in the SPECs, tests and helpers)
- The field `stored_baseline` has an inline type, so `src/config` exports no new name. [U]
- ADR 0010 gets a note and no change to its decision: the baseline file stays plain JSON that the user of the app maintains, and the app only reads it. [U]
- The source of each number is a table on the list page, and a closed section near the end of the compare page. A note near the top of the compare page says when something is old, missing or in doubt. [U]
- Old is marked for a loan balance and for the newest month used, not for each item from records: an income without its special months would be marked wrongly. An item by hand has no day in the
  document, so its age is unknown and the page says so. [U]
- The page compares days as texts to find what is old. `run.ts` works out the first day that is not old. This is the only thing the page does with a day besides showing it. [U]
- A scenario is not marked when a baseline amount changed, because it stores no baseline amounts to compare with. [U]
- The wire format and the client code do not change. The fingerprint is already taken from the plan, and there is a message for a changed baseline. [V] (read in `src/planner-web/SPEC.md` § Live updates)
- The demo keeps the file alone, and `config/example.json` does not get the option yet: the demo runs on that file and its store is empty. A demo with synthetic stored data is a follow-up task. [U]
- The balance of a card is not shown yet; it is a follow-up task. [U]
- From the draft in `src/planner-baseline/SPEC.md` the section uses `readBaselineData`, `baselineDebts` and the kinds and parts of the read error. The spec task that completes the draft brings this
  section in line if it changes one of them. [U]
- 12 criteria, so the task is not split. The config option is a follow-up task of its own, which comes before the page's code. [U]

## Before first use
Checks by hand for the code task, with synthetic data only:
- Read the source block on the list page and the compare page in a browser, also in a narrow window.
- With a synthetic store of several years, see that the live updates still answer quickly enough while typing.
