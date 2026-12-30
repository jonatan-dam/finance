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
The *base* of every case is that of § Baseline rules (T131) above: `fixtures/config/valid.json` with `reconcile` and `planner_baseline`
`P` added. Its `planner_web` has the five T014 fields only. "The option" is `planner_web.stored_baseline`, and "the age" is
`planner_web.stored_baseline.old_after_days`. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`, at that
path. "Exactly" a number of issues at some paths means these and no others, all `invalid-schema`.

- [ ] OB1 Approved tests: one test changes, and nothing else in its file. In `config.planner-types.test.ts` (PL14), the check
      "PlannerWebConfig has exactly the five required readonly fields (…) and the optional access_link_file (T032)" also has
      `readonly stored_baseline?: { readonly old_after_days: number }` in its type, and its title ends in "and the optional
      access_link_file (T032) and stored_baseline (T172)". No other approved test, helper or fixture changes, and neither does
      `config/example.json`. If another approved test fails, the phase stops and reports it.
- [ ] OB2 Absent: the base loads, and so does the fixture as it is. In both, the returned `planner_web` has no `stored_baseline` key (`in`
      is false).
- [ ] OB3 Present: the base with the option `{}` loads, and the returned option deep-equals `{"old_after_days": 45}`. The rest of the
      returned config is the same as for the base. With the option `{"old_after_days": 45}` the whole returned config deep-equals that one.
- [ ] OB4 The age accepts `1`, `2`, `45`, `60`, `3649` and `3650`, each returned unchanged.
- [ ] OB5 The age rejects `0`, `-0`, `-1`, `3651`, `0.5`, `45.5`, `3650.5`, `9007199254740992`, `"45"`, `""`, `null`, `true`, `false`, `[]`,
      `[45]` and `{}` at `planner_web.stored_baseline.old_after_days`.
- [ ] OB6 The option rejects `null`, `[]`, `[{}]`, `"x"`, `""`, `3`, `0`, `true` and `false` at `planner_web.stored_baseline`.
- [ ] OB7 Keys: the options `{"note": 1}`, `{"_comment": "x"}` and `{"old_after_day": 30}` are each rejected at that key inside
      `planner_web.stored_baseline`. `planner_web.stored_baselines` `{}` is rejected there, in the base and also in the fixture, which has
      no `planner_baseline`. `stored_baseline` `{}` at the top level of the base is rejected at `stored_baseline`. The base with the
      option `{}` and without `planner_web.baseline_path_ref` is rejected at `planner_web.baseline_path_ref`.
- [ ] OB8 Without the section: the base without `planner_baseline` and with the option `{}` or `{"old_after_days": 60}` is rejected at
      `planner_baseline`, both with and without `reconcile`. With the option `null`, `[]`, `"x"`, `3` or `false` instead there are exactly
      two issues, at `planner_web.stored_baseline` and `planner_baseline`. With `{"old_after_days": 0}` there are exactly two, at the age
      and `planner_baseline`. With `{}`, and without `planner` too, there are exactly two, at `planner` and `planner_baseline`. With
      `planner_web` `null` or `"x"` and without `planner_baseline`, the config is rejected at `planner_web`.
- [ ] OB9 The section with a problem of its own, with the option `{}`: `planner_baseline` `null` is rejected at `planner_baseline`, and
      `{}` at `planner_baseline.from`. The base without `reconcile` is rejected at `reconcile`, and without `planner` at `planner`.
- [ ] OB10 No other rule; each of these loads, with the option returned unchanged: the age `1` and `3650` with `planner_baseline`
      `{"from": "2026-01-01"}` and `{"from": "2999-12-31"}`; the age `1` with `planner.past_spending_months` `100000` and
      `alerts.import_max_age_days` `3650`; the age `60` with `planner_web.access_link_file` `"/run/example-app/access-link"`, and with
      a `planner_web` that has only `baseline_path_ref` and the option.
- [ ] OB11 Together and without values: the base without `planner_baseline`, with `version` `2` and the age `987654.5`, gives exactly
      three issues, at `version`, the age and `planner_baseline`. With the age `"zz-distinct-age-zz"` the paths are the same. With the
      option `"zz-distinct-option-zz"` they are `version`, `planner_web.stored_baseline` and `planner_baseline`. No issue `message` and
      no `formatConfigIssues` line contains `987654.5` or `zz-distinct`.
- [ ] OB12 Types, freezing and properties. Type-level test: `Pick<PlannerWebConfig, "stored_baseline">` is exactly
      `{ readonly stored_baseline?: { readonly old_after_days: number } }`. The returned option is frozen (`Object.isFrozen`), both for
      `{}` and for `{"old_after_days": 60}`. Property tests (fast-check) check every T172 invariant below; the generators cover the option
      absent, `{}`, valid and invalid, integers inside, at and outside both limits, and `planner_baseline` absent and present.

"Below" in OB12 is `src/config/SPEC.md` § Invariants, "Property-test invariants (T172)". `P` is in § Acceptance criteria, Baseline rules (T131), there.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 3 steps of `docs/tasks/T172-plan.md` are built, without deviations.
- **Done:** the option in the schema (commit `T172: accept planner_web.stored_baseline in the config schema`) and the section it needs (commit `T172: require planner_baseline when stored_baseline is present`). All tests in `src/config` pass. Before it, in the tests phase (commit `T172: hand-off tests`), the tests below and the type of `PlannerWebConfig.stored_baseline` in `src/config/types.ts`, with its comments from the SPEC.
  - `src/config/config.stored-baseline.test.ts`: OB2 to OB11, and the freezing of OB12.
  - `src/config/config.stored-baseline.properties.test.ts`: the property tests of OB12, at least one for each T172 invariant.
  - `src/config/config.stored-baseline-types.test.ts`: the type-level test of OB12.
  - `src/config/config.planner-types.test.ts`: OB1; only the title and the type of the one PL14 check changed. No other approved test, helper or fixture changed.
- Proof: 96 tests in 4 files pass with the throwaway implementation. Shown to fail: 69 on the stubs, 20 on 13 deliberate faults, 0 by the type check only. Not checked (names that existed before): 7. Slow (over 1 s): none.
- **Next step:** the review of the branch.
- **Failing checks:** `pnpm test`: B11 and B14 only (9 tests in `src/actual-sync`), which fail in the AI sandbox and not because of this task. Every other part of `pnpm check` passes; the parts were run one by one, because the whole command stops at those tests in the sandbox.
- **Files changed:** in this phase `src/config/schema.ts`, `src/config/rules.ts`, this file and `docs/STATUS.md`; in the tests phase `src/config/types.ts`, `src/config/config.planner-types.test.ts` and the three new test files above.

## Decisions and assumptions (with labels)
- Names, types, limits and the default come from T132 and are not chosen again here. [V] (read in `src/planner-web/SPEC.md` § Config options)
- The limits and the default are choices of the app and not public facts, so no fact is needed. [U]
- The option is optional, so an existing config, `fixtures/config/valid.json` and `config/example.json` stay valid and mean the same as before. [V] (stated in T132)
- Only PL14 changes among the approved tests, as T132 found by searching. If another one fails, the phase stops and reports it. [L]
- Until the page's code is built, the option has no effect. The new section says so, so that nobody expects a change on the page. [U]
- The task does not wait for T170 or T171: it changes only `src/config` and its tests. [V] (the order in `src/planner-web/SPEC.md` § Out of scope puts the building, reading and debts before the page's code, not before this)
- The risk is normal: the option holds no amount, rate, path or secret, only a switch and an age in days. [U]

Decided in the spec phase. The run was unattended, so there was no interview; each choice is the recommended option:
- 12 acceptance criteria (OB1 to OB12), so the task is not split. [U]
- `reconcile` is not reported when `planner_baseline` is missing: only that section needs it, and one missing section is then one issue. [U]
- A `stored_baseline` with a problem of its own and no `planner_baseline` gives two issues, because T132 says that the key counts whatever its value. [V] (read in `src/planner-web/SPEC.md` § Config options)
- A `planner_web` that is no object has no such key, so the section is not asked for then. T132 does not name this case. [U]
- `{}` and `{"old_after_days": 45}` give the same returned config. `null` and `false` are refused and never read as "off". [U]
- A misspelled `stored_baseline` gives only the issue at that key, and does not ask for `planner_baseline`. [U]
- That `config/example.json` stays as it is, is seen in the diff and not in a test, because the demo task adds the option there later. [U]
- The rules of the older sections of `src/config/SPEC.md` that T132 lists are amended where they stand. `src/planner-web/SPEC.md` now says that this task brings the option in. [V] (each row of T132's table was checked)
- No new fact, ADR, dependency, secret, port or host is needed. [V] (the option is a switch and a number)
