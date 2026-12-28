---
id: T131
title: "Config: rules for the baseline from stored data"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#baseline-rules
allow_deps: false
depends_on: [T130]
paths: []
created: 2026-12-28
source: roadmap G9
---
## Goal
The instance config can hold the rules by which stored records become the incomes, fixed costs and spending categories of the planner's baseline. This adds the optional
fields that `src/planner-baseline/SPEC.md` § Config options (T130) defines to the SPEC, schema and types of `src/config` and to `config/example.json` (synthetic values).
A config without them stays valid and means that no baseline is built from stored data, so the file by hand goes on as before. The spec phase writes a new section
§ Baseline rules in `src/config/SPEC.md` first, because that SPEC rejects unknown keys.

Not in this task:
- Reading the rules or applying them to a record: the module `src/planner-baseline` does that in later tasks.
- Names, limits or defaults other than those of T130, and any field that T130 does not name.
- A change to `planner.savings`, `planner.past_spending_months`, `planner_web` or `loans[].detection`.
- A change to the baseline document by hand.

## Acceptance criteria (copied from the approved SPEC section)
The *base* of every case is `fixtures/config/valid.json` with `reconcile` `{"transfer_match_days": 3}` and `planner_baseline` `P`
added. The fixture itself stays unchanged and has neither key; its `acc-001` is on budget and its `acc-002` is not. `P` is:

```json
{
  "from": "2026-01-01",
  "incomes": [
    { "id": "inc-pay", "label": "pay", "match": [{ "party_name_contains": "EXAMPLE EMPLOYER", "account": "acc-001" }] }
  ],
  "fixed_costs": [
    { "id": "fc-rent", "label": "rent", "monthly": "newest", "match": [{ "party_account": "SYNTHETIC-RENT-ACCOUNT" }] },
    { "id": "fc-insurance", "label": "insurance", "match": [{ "description_contains": "EXAMPLE INSURANCE" }] }
  ],
  "categories": [
    { "id": "cat-food", "label": "food", "match": [{ "party_name_contains": "EXAMPLE GROCER" }, { "party_name_contains": "EXAMPLE MARKET" }] }
  ]
}
```

`R` is `P` with its defaults: `monthly` `"average"` and `special_months` `"leave-out"` on `inc-pay`, and `monthly` `"average"` on
`fc-insurance`. Paths below are inside `planner_baseline` unless they start with another section, and `M` is
`categories[0].match[0]`. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema` unless another kind is
named, at that path. "Exactly" a number of issues at some paths means these and no others.

- [ ] BL1 Example, and approved tests: `config/example.json` has `planner_baseline` equal to `P`. It loads with `ok: true`, and the
      returned section deep-equals `R`. No approved test, helper or fixture changes; if an approved test fails, the phase stops and
      reports it.
- [ ] BL2 Absent and defaults: the fixture loads, and the returned config has no `planner_baseline` key (`in` is false). The base
      loads, the returned section deep-equals `R`, and every other key of the returned config is the same as for the base without
      `planner_baseline`. With the section `{"from": "2026-01-01"}`, the returned one has exactly that `from` and three times `[]`.
- [ ] BL3 The section and its lists: `null`, `[]`, `"x"`, `3` and `true` are rejected at `planner_baseline`, and `{}` at `from`.
      `from` rejects `"2026-02-30"`, `"2026-1-1"`, `"01.01.2026"`, `""`, `20260101`, `null` and `true` at `from`. Each of the three
      lists rejects `null`, `{}`, `"x"` and `3` at its own path, and `[null]`, `["x"]` and `[[]]` at its entry `[0]`. A rule `{}` gives
      exactly three issues, at its `id`, `label` and `match`, in each list.
- [ ] BL4 Ids, in each list: `a`, `2-x`, and 64 times `a` load. `""`, `"Cat"`, `"-a"`, `"a_b"`, `"a b"`, 65 times `a`, 65 times `A`, `1`
      and `null` are rejected at the `id`. Two rules of one list with the id `same` are rejected at the `id` of the second, and three give
      exactly two issues, at the second and the third. Two rules with the id `Cat` give exactly two issues, one for each.
      `unsorted` is rejected in `categories`, at each use, and loads in the other two lists.
- [ ] BL5 Labels and choices: a label of 1 and of 100 × `x`, 50 × 😀, and `" "` load unchanged. `""`, 101 × `x`, 50 × 😀 plus `x`, `1` and
      `null` are rejected at the `label`. `monthly` accepts `"average"` and `"newest"`, and `special_months` `"leave-out"` and
      `"count"`, each returned unchanged; both reject `"Average"`, `""`, `null`, `true` and `3` at their own path.
- [ ] BL6 Keys: `monthly` on a category, `special_months` on a fixed cost and on a category, `note` on a rule of each list, on a
      matcher and on the section, and `fixed_cost` instead of `fixed_costs` are each rejected at the unknown key. `lable` instead
      of `label` gives exactly two issues, at `lable` and `label`.
- [ ] BL7 Matchers: `match` rejects `[]`, `{}`, `"x"` and `null` at `match`. An entry `null`, `"x"`, `[]` or `3` is rejected at `match[0]`,
      and so are `{}` and `{"account": "acc-001"}`. `{"party_name": "EXAMPLE"}` gives exactly two issues, at `M.party_name` and `M`.
      A matcher with one text, with two of them, and with all four fields loads and is returned unchanged.
- [ ] BL8 Texts: `party_account` accepts `"SYNTHETIC-RENT-ACCOUNT"`, `" x "` and `"-.1"`, and rejects `""`, `" "`, `"- . -"`, `"\t\n"`, U+00A0,
      `1` and `null`. `party_name_contains` and `description_contains` accept `"EXAMPLE GROCER"`, `" x "`, `"-"` and `"."`, and reject `""`,
      `" "`, `"\t\n"`, U+00A0, `1` and `null`. Accepted texts are returned as written; each rejected one gives one issue, at the text.
- [ ] BL9 Accounts: `M` with `account` `"acc-001"` loads. `"acc-999"`, which no account has, and `"acc-002"`, which is off budget, are
      rejected with `invalid-reference` at `M.account`. `"Acc 001"`, `""`, `1` and `null` are rejected with `invalid-schema` there. With
      `accounts[0].on_budget` `false` the base is rejected with `invalid-reference` at `incomes[0].match[0].account`; with `"yes"` it is
      rejected with `invalid-schema` at `accounts[0].on_budget`.
- [ ] BL10 The sections `planner` and `reconcile`: the base without `reconcile` is rejected at `reconcile`. Without `planner` it is
      rejected at `planner`, both with and without `planner_web`. Without `planner`, `planner_web` and `reconcile` there are exactly two
      issues, at `planner` and `reconcile`. With `reconcile` `{}` the base is rejected at `reconcile.transfer_match_days`. With
      `planner_baseline` `null` and no `reconcile` there are exactly two issues, at `planner_baseline` and `reconcile`. The base without
      `planner_web` loads.
- [ ] BL11 No other rule, and no values in messages. Each of these loads: one id in all three lists; the ids `loan-x`, `acc-001` and
      `bank-a`; two categories with the same label and the same `match`; one matcher twice in a rule; `from` `"1900-01-01"` and
      `"2999-12-31"`; a category with `party_account` `"SYNTHETIC-PAYEE"`, which `loans[1].detection` has too. The base with `version`
      `2`, `from` `"zz-distinct-from"` and `incomes[0]` with `id` `"zz-distinct_id"`, `label` 10 × `zz-distinct`, `monthly`
      `"zz-distinct-monthly"`, `special_months` `"zz-distinct-special"` and `match`
      `[{"party_name_contains": "zz-distinct-name", "account": "zz-distinct-account"}]` gives exactly seven issues: at `version` and at
      the six fields other than `party_name_contains`. No issue `message` and no `formatConfigIssues` line contains `zz-distinct`, also not
      when two categories have the id `zz-distinct-twice`.
- [ ] BL12 Types, freezing and properties. Type-level test: the five types are exported from `src/config/index.ts` and are exactly
      those of § Baseline rules, and `InstanceConfig` has `readonly planner_baseline?: PlannerBaselineConfig`. In the loaded base the
      section, its lists, rules, `match` lists and matchers are frozen (`Object.isFrozen`), and so are lists that a default filled in.
      Property tests (fast-check) check every T131 invariant below; the generators cover the section absent, valid and invalid,
      zero to several rules per list, repeated and different ids, and all four matcher fields.

"Below" in BL12 is `src/config/SPEC.md` § Invariants, "Property-test invariants (T131)".

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 4 steps of the plan. The run was unattended.
- **Done:** commits "T131: schema of the baseline rules, returned by the loader", "T131: rules across fields for the baseline rules" and
  "T131: baseline rules in the example config". All tests of `src/config` pass. No test, helper, fixture or SPEC changed (`git diff`).
- The approved tests, from the tests phase (commit "T131: hand-off tests"; the types and their export are in place too):
  - `src/config/config.baseline-rules.test.ts`: BL1 to BL11, and the freezing of BL12.
  - `src/config/config.baseline-rules-types.test.ts`: the types of BL12.
  - `src/config/config.baseline-rules.properties.test.ts`: the property tests of BL12, one or more for each T131 invariant.
  - `tests/helpers/baseline-rules.ts` (no tests): `P`, `R`, the base config and the check for exact issues.
- **Next step:** the review of the branch, with `pnpm check` run outside the AI sandbox.
- **Failing checks:** `pnpm test`: 9 tests of `src/actual-sync` (B11 and B14), the same 9 as before this phase; `docs/STATUS.md` records them as
  failing inside the AI sandbox only. They stop `pnpm check` there, so its parts were run one by one: all the others pass.
- **Files changed:** `src/config/schema.ts`, `src/config/load.ts`, `src/config/rules.ts`, `config/example.json`,
  `docs/tasks/T131-config-baseline-rules.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The names, forms, limits and defaults come from T130 and are not chosen again here. [U]
- The risk is money: the fields decide which records count as income and as spending, and so what every amount of the baseline is. [U]
- An id or account in a rule that the config does not have, and an id that is used twice, is refused when the config is loaded, as for `loans[].detection.from_account`. [U]
- No message holds a value of a rule, because a rule can hold the name of a payee or an account number. The config already has this rule for its other fields. [V]
  (`src/config/SPEC.md`, criteria on messages)
- `fixtures/config/valid.json` stays without the fields, so it shows that an existing config stays valid. [U]
- The values in the example config are invented and cannot be a real name or account number. [V] (the hard rules of `CLAUDE.md`)
- If the fields need more than 12 criteria, the spec phase keeps the first part and names the rest as a `Follow-up task:` line. [U]

Decided in the spec phase. The run was unattended, so there was no interview:
- 12 acceptance criteria (BL1 to BL12), so the task is not split. A part of the section alone would accept rules that a later part refuses. [U]
- An `account` that no account has, and one with `on_budget: false`, both have the kind `invalid-reference`: in both cases the rule points at
  something that it cannot use. A repeated id and the reserved id are `invalid-schema`, as in the other lists. [U]
- A missing `planner` or `reconcile` is reported at that section and not at `planner_baseline`, as T014 does for `planner_web`. [U]
- One problem gives one issue: an id of the wrong form is not also a repeat, and a matcher whose only text is wrong is not also without a text. [U]
- White space is what `\s` matches. T130 and `src/loans/SPEC.md` say only "white space", so the code of the comparison must use the same set. [U]
- The defaults are filled in by config, as everywhere there, so the module that reads the rules has none of its own. [U]
- A rule that never fits, or that an earlier one hides, is not refused: config has no way to warn, and the notes of the baseline show it. [U]
- The example config gets one more fixed cost than the JSON in T130, so that all four matcher fields are shown. Its text is the one in T130's table. [U]
- An invariant of T014 and one of T091 said that `planner` or `reconcile` can be removed from a valid config. They now name the new section as an exception.
  Their approved tests do not change, because their generators have no `planner_baseline`. [L] (read in the tests, not run with the new section)
- No approved test compares the whole example config or lists all its keys, so BL1 names no file. [L] (searched, not run)
- No new fact and no ADR is needed. [L]

Decided in the tests phase:
- No approved test, helper or fixture was changed, and none failed in the proof run with the section in place (BL1). [L] (the plan and implement phases run them again)
- A few cases come from § Validation rules (T131) and not from a criterion: `on_budget` missing, and `planner` or `reconcile` `null` next to the section. [U]
- The date generator starts at year 0001: the SPEC does not say whether year 0000 is a valid date, and no test depends on it. [U]

Decided in the plan phase:
- One rule in the code reports a missing `planner`, for `planner_web` and `planner_baseline` together, so its fixed message from T014 changes to name both. [U]

Decided in the implement phase:
- Deviation from the plan: the length of a label is checked with `length` in one refinement, not with zod's `.min` and `.max`. The plan says that
  `.max` counts UTF-16 code units, but the installed zod (4.6.7) counts code points and accepted 50 × 😀 plus `x`, against BL5. [V] (its source, and the test)
