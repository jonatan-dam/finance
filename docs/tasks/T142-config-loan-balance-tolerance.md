---
id: T142
title: "Config: tolerance for a loan's balance against its forecast"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#loan-balance-tolerance
allow_deps: false
depends_on: [T127]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
Each loan in the instance config can have the optional field `balance_tolerance_ore`: the largest difference between an entered balance and the forecast that the app
does not call large. `src/loans/SPEC.md` § Config options (T127) names the field, its type (Money ≥ 0) and its default 0. The spec phase writes a new section § Loan balance tolerance
in `src/config/SPEC.md` first, because that SPEC rejects unknown keys. Then the schema, the type `LoanConfig` and `config/example.json` (synthetic value) get the field. A config without it
stays valid, and config fills in the default, as it does for the other loan options (T033, T038). The functions that compare the balances (T143) need it.

Not in this task:
- The comparison itself, and any change in `src/loans` other than what the type check asks of its tests and helpers.
- `alerts.balance_mismatch_tolerance_ore`, which is about bank accounts, and `balance_entry`, which keeps its only value.
- A day of the month, a reminder or the lender's rate: `src/loans/SPEC.md` § What the runbook leaves open says that they get no field.

## Acceptance criteria (copied from the approved SPEC section)
Every case starts from `fixtures/config/valid.json`, which stays unchanged: neither of its two loans has `balance_tolerance_ore`, and
its `alerts.balance_mismatch_tolerance_ore` is `0`. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`,
at that path.

- [ ] BT1 Approved tests: only `tests/helpers/schedule-from-config.ts` (`LOAN_F` and `LOAN_Q`) and `tests/helpers/schedule-input.ts`
      (`LOAN_S` and `LOAN_P`) change. These four loans end in `satisfies LoanConfig`, so each gets the line
      `balance_tolerance_ore: m(0),`. Nothing else in the two files changes, and no other approved test, helper or fixture does. If
      another approved test fails, the phase stops and reports it.
- [ ] BT2 Example: in `config/example.json`, `loans[1]` has `balance_tolerance_ore` `20000` and `loans[0]` does not have the field. It
      loads with `ok: true`, and the returned values are `20000` for `loans[1]` and `0` for `loans[0]`.
- [ ] BT3 Absent: the fixture loads, and each of the two returned loans has the key `balance_tolerance_ore` with the value `0`. With
      `balance_tolerance_ore` `0` on both loans in the input, the whole returned config deep-equals that one.
- [ ] BT4 `balance_tolerance_ore` accepts `0`, `1`, `20000` and `9007199254740991`, on `loans[0]` and on `loans[1]`. Each is returned
      unchanged, and the rest of the returned config, the other loan included, is the same as without the field.
- [ ] BT5 `balance_tolerance_ore` rejects `-1`, `-0`, `0.5`, `2500.5`, `9007199254740992`, `"20000"`, `""`, `null`, `true`, `false`,
      `[]`, `[20000]` and `{}` at `loans[0].balance_tolerance_ore`. `-1` on `loans[1]` is rejected at
      `loans[1].balance_tolerance_ore`.
- [ ] BT6 Keys: `balance_tolerance` `20000` (misspelled) on `loans[0]` is rejected at `loans[0].balance_tolerance`. With
      `balance_tolerance_ore` `20000` and no `balance_entry` on `loans[0]`, the config is rejected at `loans[0].balance_entry`, which
      stays required.
- [ ] BT7 No cross-field check; each of these loads, with the amounts returned unchanged: `1` on `loans[0]` with `20000` on `loans[1]`;
      `10000001` on `loans[0]`, whose `principal_ore` is `10000000`; `250001` on `loans[1]`, whose `monthly_payment_ore` is `250000`;
      `20000` on `loans[0]` with `alerts.balance_mismatch_tolerance_ore` `0`, `20000` and `50000`.
- [ ] BT8 Together and without values: a config with `version` `2`, and with `balance_tolerance_ore` `987654.5` on `loans[0]` and
      `"zz-distinct-tolerance-zz"` on `loans[1]`, gives exactly three issues: at `version`, at `loans[0].balance_tolerance_ore` and at
      `loans[1].balance_tolerance_ore`. No issue `message` and no `formatConfigIssues` line contains `987654.5` or
      `zz-distinct-tolerance-zz`.
- [ ] BT9 Types and freezing (type-level test, plus `Object.isFrozen`): `Pick<LoanConfig, "balance_tolerance_ore">` is exactly
      `{ readonly balance_tolerance_ore: Money }`, so the field is not optional in the type. The returned loans are frozen, both with
      `balance_tolerance_ore` `20000` and without the field.
- [ ] BT10 Property tests (fast-check) check every T142 invariant (`src/config/SPEC.md` § Invariants, T142). The generators cover, for
      each of the two loans, `balance_tolerance_ore` absent, 0, other valid amounts up to the largest safe integer, and invalid values.

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan phase done; the plan is ready for the plan gate.
- **Done:** `docs/tasks/T142-plan.md`, 3 steps, no open questions (commit "T142: hand-off plan"). Before that, the tests, the type stub
  and the four lines of BT1 (commit "T142: hand-off tests").
  - `src/config/config.loan-tolerance.test.ts`: BT2 to BT8.
  - `src/config/config.loan-tolerance-types.test.ts`: BT9.
  - `src/config/config.loan-tolerance.properties.test.ts`: BT10, at least one test for each of the six T142 invariants.
  - `tests/helpers/schedule-from-config.ts` and `tests/helpers/schedule-input.ts`: BT1, one line in each of `LOAN_F`, `LOAN_Q`, `LOAN_S`
    and `LOAN_P`. No other approved test, helper or fixture changed. BT1 has no test of its own; `git diff` shows it.
  - `src/config/types.ts`: the field in `LoanConfig`, optional in the stub only (see Decisions).
- Proof: 46 tests in 3 files pass with the throwaway implementation. Shown to fail: 46 on the stubs, 0 on 18 deliberate faults, 0 by the
  type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- The tests notice each of the 18 faults. The proof counts 0 there because all 46 tests fail on the stubs already.
- **Next step:** the plan gate, then the implement phase from step 1 of the plan (schema and required type together).
- **Failing checks:** `pnpm exec vitest run`: 55 tests in 5 files fail. 46 are the new T142 tests, which fail until the field is built, as
  intended; 9 are B11 and B14 of `src/actual-sync`, which fail in the AI sandbox only. `pnpm typecheck` passes.
- **Files changed:** in the plan phase `docs/tasks/T142-plan.md`, `docs/tasks/T142-config-loan-balance-tolerance.md` and `docs/STATUS.md`;
  in the tests phase `src/config/types.ts`, the three test files and the two helpers above.

## Decisions and assumptions (with labels)
- The name, type and default come from T127 and are not chosen again here. [V] (read in `src/loans/SPEC.md` § Config options)
- The field is per loan, and required in the type `LoanConfig`, because config fills in the default, as for `max_schedule_rows` and `extra_payments`. [U]
- The risk is money: the field decides which differences in øre are called large. [U]
- Tests and helpers that build a whole `LoanConfig` by hand (in `src/loans`, `src/config` and `tests/helpers`) may no longer pass the type check with a new required field. The spec phase
  searches for them and names each one that changes. The tests phase then only adds the field there, and no expected result changes. [U]
- `fixtures/config/valid.json` stays without the field, so it shows that an existing config stays valid. [U]
- No message holds the value from the file, as for the other fields. [V] (`src/config/SPEC.md` § Validation rules (T038))
- Checked in the spec phase by searching the tests, not by running them with the new field: only four loans are written out whole,
  `LOAN_F` and `LOAN_Q` in `tests/helpers/schedule-from-config.ts`, and `LOAN_S` and `LOAN_P` in `tests/helpers/schedule-input.ts`. The
  other loans found in `src/loans` and `tests/helpers` are copies of these, and the search found no config test that compares a whole
  returned loan with a fixed value. BT1 names the two files. [L]
- `null` is rejected, as for the other loan options with a default. Only absent means the default. [U]
- No upper bound and no check against the size of the loan: the other amounts in config have none, and config has no way to warn. [U]
- The example value `20000` comes from `src/loans/SPEC.md` § Config options. It goes on the example loan that already shows the other
  options, so the other loan still shows the defaults (LO9 and DX14 need that). [U]
- The field is optional in the type stub only, because the loader returns the schema's output and a required field would fail
  `pnpm typecheck` before the schema has it. The type test of BT9 fails until the field is required. T099 and T106 did the same. [U]
- The proof ran the type check and all other tests with the field required: no approved test fails because of it, so the two files that
  BT1 names are enough. [L]
- The rejection tests first check that a valid amount loads, because today's schema rejects the unknown key at the same path. [U]
- 10 criteria, so the task is not split. No new fact or ADR is needed: the default is a setting of the app, not a public value. [U]
