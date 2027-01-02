---
id: T215
title: "Planner web: forms for investment entries (spec)"
module: planner-web
type: spec-only
risk: money
spec: src/planner-web/SPEC.md#investment-forms
allow_deps: false
depends_on: [T137, T138, T141, T214]
paths: []
created: 2027-01-02
source: roadmap G12
---
## Goal
Add a section § Investment forms to `src/planner-web/SPEC.md`: the forms with which the user of the app enters holdings, purchases, sales, payouts and current values by hand, and corrects or withdraws them. Roadmap G12
asks for entry by hand, and § Out of scope of `src/planner-web/SPEC.md` and of `src/investments/SPEC.md` both name this spec as the next piece after the overview page (T214). Each entry is checked by
`createInvestmentDocument` (`src/investments/SPEC.md` § Entry rules, T138) and saved with `add` of `investmentEntries` (`src/store/SPEC.md` § Investment entries, T137). ADR 0010, ADR 0013 and ADR 0023 hold unchanged. No code.

In scope:
- The routes of the forms, with their own paths below `/investments` that no fund id can equal, their names in the log, and the links to them from the two pages of § Investments.
- A form for each entry: a new fund with its name and group, an opening with or without an amount, a purchase, a sale, a payout and a value.
- A sale in full: one form that saves the sale and the value of 0 on the same day, in one step.
- Correcting and withdrawing each kind of entry by the table in `src/investments/SPEC.md` § Stored documents, also a wrong day or fund of a value, which needs two documents. What the user sees before a withdrawal is saved, and how
  a withdrawn fund can be brought back or why it cannot.
- The order of the checks on a POST, with those for the body and CSRF (§ Request pipeline), and the status, the event and the text of each failure: every `InvestmentInputError`, stored entries that are not valid, and a store
  that gives an error. A refused form comes back with the typed text, and a message names the field and the rule, never the value.
- How amounts and days are typed and read. An amount that is not clear is refused, never guessed.
- Who makes the random ids, and why the same form sent twice changes nothing, as `src/investments/SPEC.md` § What an entry is asks. Also what happens when the entries changed between showing a form and saving it.
- Where the current day in `sync.timezone` comes from for the rule on a day in the future, and how a test sets it.
- The approved tests that must change, by name, and the rules in `src/planner-web/CLAUDE.md` that change, among them the one that the investment pages only show.
- Acceptance criteria, invariants and synthetic examples. With more than 12 criteria the section divides the building into tasks of at most 12 each: entering first, then correcting and withdrawing.
- § Out of scope, with a `Follow-up task:` line for each later piece in the order in which they must be built, and the matching lines in `src/investments/SPEC.md`.

Not in this task:
- Code, and any change to the rules for entries, to what counts or to how a figure is computed.
- Bringing in a file, a larger request body, and the runbook: these are later pieces.
- Deleting or rewriting a stored entry. A correction or a withdrawal is a new entry (ADR 0023).
- Prices or names from outside, advice, tax and units.
- Any write to Actual Budget, and any change to the access token, the sessions, the security headers or the address on which the page listens.

## Acceptance criteria (copied from the approved SPEC section)
These are the criteria of the first part, entering. A follow-up task builds it; this task itself has no code. K1 to K23 are in `src/planner-web/SPEC.md` § Synthetic examples. Correcting and withdrawing
has no criteria here: it is a draft in that file, for a follow-up spec task (see Decisions).

- [ ] W151 `PlannerWebDeps` requires `today`, `RouteName` has the four names, and `index.ts` exports nothing new. The handler calls `today`
      once for each POST that reaches step 6, and never otherwise. With `runPlannerWeb` and `io.now` at 2030-06-30T21:59:59.999Z and
      `sync.timezone` `Europe/Oslo`, an entry for 2030-07-01 is refused, and 1 ms later it is saved and is there after a new start. With
      a `today` that throws, the answer is 500 `internal-error` and `add` is not called.
- [ ] W152 Routes: each case of K1 gives the stated status, route and event, with the security headers. For none of them is `add` called, and a
      401 has no name, amount or day in it.
- [ ] W153 Forms: the GET of each of the seven forms has exactly the stated fields, empty, with the note, title, button and link, and
      `revision` is the number of stored documents. Two GETs give two different ids of 32 hex characters, from `randomBytes(16)`. No GET
      calls `add`.
- [ ] W154 Saving: K2 to K9 give one call of `add` with exactly the stated documents, 303 and the stated `location`.
- [ ] W155 Reading: each text of the tables "Amounts in a form" and "Days in a form" is saved as stated or gives 422 with the stated message.
- [ ] W156 Refusals: K10 to K17 give 422 with exactly the stated messages. The form comes back with the typed text, and `revision` and the id
      as posted. `add` is not called, and no message holds what was typed.
- [ ] W157 A sale in full: K9 saves both documents with one call of `add`, and the fund page then has the value `0,00 kr` of that day. With
      another value than 0 for the day nothing is saved (K16), and with 0 for the day both documents are saved.
- [ ] W158 Twice and changed: K18 to K22 give the stated status, and the stated documents are added.
- [ ] W159 Order and errors: a POST for which several steps hold gets the answer of the first one (K23). Each kind of `RepositoryError` from
      `list` and from `add`, and `stored-invalid`, gives the stated status, event and text. A POST calls `list` at most once.
- [ ] W160 Links and markup: the overview and the fund page have exactly the stated links in the stated places, also without a fund and with
      amounts that are too large, and "Opening holding" only when no opening counts. W16 holds for every new page, and none has a `script`.
      A name, a group, a day and an amount with `<>&"'` appear only as entities. No log entry holds an id, a kind, a name, an amount or a day.
- [ ] W161 Property tests (fast-check) check every invariant marked T215 in § Invariants, over lists of 0 to 40 documents for 1 to 5 funds,
      with corrections and withdrawals among the stored documents.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** the task is split after the runner's check of its size. § Investment forms of `src/planner-web/SPEC.md` now specifies only entering: 11 criteria (W151 to W161), K1 to K23, invariants, out of scope and open
  questions. Correcting and withdrawing is a draft at the end of that file, marked as not approved and without criteria. `src/investments/SPEC.md` and `src/planner-web/CLAUDE.md` agree with that. Commits: two with the
  subject "T215: hand-off spec".
- **Next step:** the spec gate. After the merge, task files for the follow-up tasks of § Out of scope, in their order: "Planner web: enter investments by hand" (W151 to W161), then the spec that completes the draft, then its code.
- **Failing checks:** none. `pnpm run public:check` passes. No tests were run, because only documents changed.
- **Files changed:** `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md`, `src/investments/SPEC.md`, `docs/STATUS.md`, this file.

## Before first use
- "Manual check for T215" in `src/planner-web/SPEC.md`, once the forms are built.
- Enter own figures only when correcting and withdrawing is built too.

## Decisions and assumptions (with labels)
- This spec waits for T214, because the forms stand on or are linked from its pages, and both change the same SPEC and the same approved tests. [U]
- The code of the forms gets its task files once this spec is approved, because the spec decides how many tasks it takes. [U]
- The forms work without scripts, as ADR 0013 asks of every page. No new script is planned. [U]
- No decision of the owner is needed: ADR 0023 already lets the page save these entries through the store, and there is no new host, port, secret or dependency. [V] (`docs/adr/0023-investment-overview-entered-data.md`)
- The risk is money, because amounts are read and stored. The forms also write, so the tasks that build them need the security pass that ADR 0023 asks for. [U]
- The run was unattended, so each choice below is the recommended one. [U]
- Split after the runner's check of the size (22 criteria, at most 12), in the same way as T210. This task keeps entering (W151 to W161), which can be built, tested and merged on its own. Correcting and withdrawing
  goes to a follow-up spec task. This differs from the goal, which asks for both in one section. [U]
- The criteria W162 to W172 of the last session were never approved, and are removed from the SPEC and from this file. Their rules, texts and examples (L1 to L22) stay in the SPEC as a draft marked as not approved,
  because the follow-up task starts from it. The lines below on correcting, withdrawing and bringing back are part of that draft. [U]
- The steps of a POST are 11 in place of 12: the step for a withdrawal is in the draft. No other rule for entering changed in the split. [U]
- Until correcting is built, a wrong entry cannot be corrected on a page. So the user of the app should enter own figures only after that; the runbook comes later too. [U]
- Each form has a page of its own, and the two existing pages only get links. They stay free of forms, and few approved tests change. [U]
- A hidden `revision`, the number of stored documents when the form was opened, shows what was saved since. Entries are only added, so nothing new is stored for it. [U]
- Entering never replaces an entry that counts: a second opening, or another value for the same day, is refused. Correcting has its own form. [U]
- The same form sent twice gives 303 and adds nothing. When the entry changed in between, the answer is 409 on a page without the form, so that nobody saves over a change unseen. [U]
- The server makes each id with the injected `randomBytes`, 16 bytes as hex, when it shows the form. [U]
- The current day is a new function `today` of `PlannerWebDeps`, made in `run.ts` with `dayIn`. Tests pass a fixed day. [U]
- An amount has spaces only between groups of three digits. This is stricter than `parseMoneyInput`, which takes out every space and stays unchanged. [U]
- The forms refuse a day before 1900-01-01, because a browser can send the year 0030 for two typed digits [L]. The rules for entries do not change. [U]
- An empty amount of an opening means that it is not known, as in the file format. [U]
- A withdrawn fund is brought back with its `edit` form, linked from the overview. An entry that was withdrawn itself is entered again. [U]
- A sale in full is refused when another value than 0 counts for its day. [U]
- No new public fact is needed, so `data/facts.json` does not change.
