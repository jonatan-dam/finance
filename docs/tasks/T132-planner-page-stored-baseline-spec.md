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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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
