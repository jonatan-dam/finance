# Plan: T131 Config: rules for the baseline from stored data

Source: `src/config/SPEC.md` § Baseline rules, § Validation rules (T131), § Acceptance criteria › Baseline rules (T131) and
§ Invariants (T131). Approved tests, frozen: `src/config/config.baseline-rules.test.ts`,
`src/config/config.baseline-rules-types.test.ts`, `src/config/config.baseline-rules.properties.test.ts` and the helper
`tests/helpers/baseline-rules.ts`.

State at plan time [V] (local run, 2026-12-28): 276 tests fail. 267 are in two T131 files (252 and 15), because the strict schema
reports `planner_baseline` as an unknown key and the example lacks it. The other 9 are B11 and B14 of `src/actual-sync`, which
this task does not touch; `docs/STATUS.md` records them as failing inside the AI sandbox only [L]. `pnpm typecheck` passes; the
five types and their export are already in place from the tests phase.

## Steps (at most 7)
1. Schema and loader: `src/config/schema.ts`, `src/config/load.ts`. Done when `pnpm typecheck` passes and
   `pnpm exec vitest run src/config` fails only in the two BL1 tests and in tests that need the rules of step 2.
   - Put the new part after `reconcile`. Limits and names are constants with a comment: 64 for the id, 100 for the label (limits of
     the app that repeat the plan rules of `src/planner`, not public facts) and the reserved category id `unsorted`.
   - Id: export one function that says whether a string is a valid rule id for a list: it matches `ID_PATTERN`, has at most 64
     characters, and is not `unsorted` in `categories`. The schema uses it in one `.refine` on the string, not in `.regex` plus
     `.max`, so a wrong id gives one issue. Step 2 uses the same function.
   - Label: a string with `.min(1)` and `.max(100)`; zod counts UTF-16 code units, as the SPEC wants.
   - Matcher: a strict object with `account` (the existing `id` schema), `party_account`, `party_name_contains` and
     `description_contains`, all `.exactOptional()`. A text is a string with one `.refine`: `/[^\s.-]/` for `party_account` and `/\S/`
     for the other two. No trim and no transform, so a text is returned as written.
   - Rules: strict objects that share `id`, `label` and `match` (a list of matchers with `.min(1)`). Fixed costs and incomes add
     `monthly` (default `"average"`), and incomes add `special_months` (default `"leave-out"`).
   - Section: a strict object with `from` (the existing `isoDate`) and the three lists, each with `.default(() => [])` so that a
     frozen list is never shared. `configSchema` gets `planner_baseline: plannerBaseline.exactOptional()`.
   - Every schema has a fixed message that names the rule and never the value.
   - In `load.ts`, `parseConfig` copies each section by name, so add
     `...(d.planner_baseline === undefined ? {} : { planner_baseline: d.planner_baseline })`. The existing `deepFreeze` freezes it.
2. Rules over the raw input: `src/config/rules.ts`. Done when only the two BL1 tests still fail in
   `pnpm exec vitest run src/config`.
   - Needed sections, by presence of the key (`has`), so also when the section is `null`: change the existing `planner_web` check to one
     condition, `planner_web` or `planner_baseline` present and `planner` absent, with one message that names both. Add the same for
     `reconcile` with `planner_baseline` only. Do not add a second `planner` check: `dedupeIssues` compares the message, so two
     messages would give two issues.
   - Put the rest in a function of its own, called when the section is an object, as `checkDatedPlanOrder` is for loans. For each of
     the three lists, and each entry that is an object:
     - A repeated id is `invalid-schema` at each repeat. Only ids that pass the function of step 1 are compared, with a new `Set`
       for each list, so `unsorted` twice in `categories` is not also a repeat.
     - A matcher that is an object and has none of the three text keys is `invalid-schema` at the matcher. Look at the keys only, so
       a text with a wrong value has just the issue of the schema.
     - An `account` that is a string and matches `ID_PATTERN` is looked up. No such account id, or an account with `on_budget === false`,
       is `invalid-reference` at the `account`. An `on_budget` that is missing or not a boolean gives nothing here.
   - Build the paths with `childPath`. No message contains a value.
3. Example config: `config/example.json`. Done when `pnpm exec vitest run src/config` is green.
   - Add the top-level section `planner_baseline`, exactly `P` of the acceptance criteria and without the defaults, after `planner`.
   - Change no other value; the file stays marked `"_synthetic": true`. It already has `planner` and `reconcile`, and its `acc-001` is
     on budget.
4. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 when it runs in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts separately (`test:tools`,
     `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture or SPEC (BL1).

## Files to touch
- `src/config/schema.ts`: the section, its rules and matchers, the shared id function, `configSchema.planner_baseline`.
- `src/config/load.ts`: one line that returns the section when it is present.
- `src/config/rules.ts`: needed sections, repeated ids, matchers without a text, account references.
- `config/example.json`: the new section (synthetic).
- `docs/tasks/T131-config-baseline-rules.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/config/types.ts` and `src/config/index.ts` (done in the tests phase), `src/config/issues.ts`,
`fixtures/config/valid.json`, `src/planner/`, `src/planner-baseline/`, every test file and helper, and every SPEC.

## Acceptance criteria
Unless another file is named, the check is `src/config/config.baseline-rules.test.ts`.
- [ ] BL1 The example has the section and loads, and no approved test, helper or fixture changes: met by steps 1 to 4, checked by the
      named file, `pnpm test` and the `git diff` of step 4.
- [ ] BL2 Absent and defaults: met by step 1 (`exactOptional`, the defaults and the conditional key in `load.ts`).
- [ ] BL3 The section, `from` and the lists: met by step 1.
- [ ] BL4 Ids: met by step 1 (form, length, reserved id) and step 2 (repeats).
- [ ] BL5 Labels and choices: met by step 1.
- [ ] BL6 Unknown keys: met by step 1 (strict objects, a schema for each kind of rule).
- [ ] BL7 Matchers: met by step 1 (types, non-empty list) and step 2 (at least one text).
- [ ] BL8 Texts: met by step 1, with step 2 adding no second issue.
- [ ] BL9 Accounts: met by step 1 (form) and step 2 (reference, on budget).
- [ ] BL10 `planner` and `reconcile` are needed: met by step 2.
- [ ] BL11 No other rule, and no value in a message: met by steps 1 and 2 (fixed messages only).
- [ ] BL12 Types, freezing and properties: the types are done; the rest is met by steps 1 and 2 with the existing `deepFreeze`. Checked by
      the named file, `src/config/config.baseline-rules-types.test.ts`, `src/config/config.baseline-rules.properties.test.ts` and
      `pnpm typecheck`.

## Risks
- Money, a rule that is accepted but wrong: the rules decide what counts as income and spending. The checks across fields belong in
  `rules.ts`, which always runs over the raw input; zod skips an object refinement when a field has an issue [V] (repository source).
- Money, a valid section dropped without a message: with the schema change alone the config loads, but the returned value has no
  `planner_baseline`. The type is optional, so the type check does not show it. The `load.ts` line prevents this, and BL2 checks it [V]
  (repository source).
- Two issues for one problem: an id that breaks two parts, `unsorted` twice, or `planner` needed by two sections. The one refinement,
  the shared id function and the one `planner` condition prevent this; BL4 and BL10 check it [V] (repository source).
- The message of the T014 rule on `planner` changes. No test or script has the old text; only `rules.ts` and an old plan do [V] (searched).
- Privacy, a value in a message: a rule can hold a payee's name or an account number. Every message is a fixed string; BL11 checks it.
- Wrong unit or white space: zod's `.max` accepted 50 × 😀 and refused one character more, and `\s` matches U+00A0 and U+FEFF [V] (tried with
  the installed zod at plan time).
- The strict schema rejects the new key in the example until step 1 is done, and other tests read the example, so do step 1 before
  step 3. The proof run of the tests phase found no approved test that breaks [L]; step 4 shows it. If one fails, stop and report it.
- The limits 64 and 100 are repeated from `src/planner`, which config may not import. A later test in `src/planner-baseline` finds a
  difference (`src/config/SPEC.md` § Open questions).

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/config` for this module only.
- `pnpm check` before `/end-session`.
