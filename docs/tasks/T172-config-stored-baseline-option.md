---
id: T172
title: "Config: let the planner page use a baseline from stored data"
module: config
type: feature
risk: normal
spec: src/config/SPEC.md#stored-baseline-option
allow_deps: false
depends_on: [T131, T132]
paths: []
created: 2026-12-30
source: roadmap G9
---
## Goal
The instance config can hold the optional object `planner_web.stored_baseline` with its one field `old_after_days`. When the object is there, the planner page will build its baseline from stored data together with the
baseline file; when it is absent, the file alone is used, as today. `src/planner-web/SPEC.md` § Config options (T132) names both fields with their form, limits and default, and § Existing rules and approved tests that
change there lists the places in `src/config` that change with them. The spec phase brings them into `src/config/SPEC.md` first, as a section of its own, because that SPEC rejects unknown keys today.

In scope:
- `planner_web.stored_baseline`: an object, also `{}`; not filled in when absent; anything that is no object, and an unknown key, are refused at their own path.
- `old_after_days`: its limits and its default, as T132 gives them.
- The condition that the section `planner_baseline` is required when the key is present, whatever its value, and the issue when it is missing.
- The inline type of the field in `PlannerWebConfig`, and the comment there on which fields config does not fill in. No new exported name.
- The rows of the table "With the config option" of T132: the approved test PL14 in `config.planner-types.test.ts`, and the rules of `src/config/SPEC.md` that are wrong with the new option.
- No message and no line of `formatConfigIssues` holds a value from the file.

Not in this task:
- Code that reads the option: the page has its own task, after the reading and the debts of `src/planner-baseline`.
- `config/example.json`: it does not get the option yet, because the demo runs on it and its store is empty (T132, § Demo).
- Any change to `planner_baseline` and its rules, and to `planner_web.baseline_path_ref`, which stays required.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Names, types, limits and the default come from T132 and are not chosen again here. [V] (read in `src/planner-web/SPEC.md` § Config options)
- The limits and the default are choices of the app and not public facts, so no fact is needed. [U]
- The option is optional, so an existing config, `fixtures/config/valid.json` and `config/example.json` stay valid and mean the same as before. [V] (stated in T132)
- Only PL14 changes among the approved tests, as T132 found by searching. If another one fails, the phase stops and reports it. [L]
- Until the page's code is built, the option has no effect. The new section says so, so that nobody expects a change on the page. [U]
- The task does not wait for T170 or T171: it changes only `src/config` and its tests. [V] (the order in `src/planner-web/SPEC.md` § Out of scope puts the building, reading and debts before the page's code, not before this)
- The risk is normal: the option holds no amount, rate, path or secret, only a switch and an age in days. [U]
