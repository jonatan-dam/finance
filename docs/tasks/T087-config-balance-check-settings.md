---
id: T087
title: "Config: balance check settings"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#balance-check-options
allow_deps: false
depends_on: []
paths: []
created: 2026-12-27
source: roadmap G4
---
## Goal
The instance config can say how the balance check must read the balances of a bank. This adds the new fields that
`src/reconcile/SPEC.md` § Config options (T085) defines to the SPEC, schema and types of `src/config` and to `config/example.json`
(synthetic values): the optional `profiles.<id>.balance_check`, with exactly `includes_pending` and `sign`, and the optional
`accounts[].balance_check_from`. A config without the new fields stays valid. It is the first follow-up task of the balance check
in `src/reconcile/SPEC.md` § Out of scope, and builds on `balance_type` (T011). The spec phase writes a new section in
`src/config/SPEC.md` first, because that SPEC rejects unknown keys.

Not in this task:
- Reading the new fields: `balanceCheckRules` of `src/reconcile` does that (T089).
- The section `reconcile` with `transfer_match_days`, which is a follow-up task of its own.
- A change to `balance_type` or to `alerts.balance_mismatch_tolerance_ore`.

## Acceptance criteria (copied from the approved SPEC section)
Every case starts from `fixtures/config/valid.json`, which stays unchanged: `profile-b` has a `balance_type` and is
named by the `enable-banking` bank, `profile-c` has no `balance_type` and no bank names it, `accounts[0]` is at an
`sb1` bank with `profile: null`, `accounts[1]` is at the bank with `profile-b`, and no new field is present. `B` is
`{"includes_pending": false, "sign": "owed_negative"}`. "Rejected at" a path means `ok: false` with exactly one
issue, `invalid-schema`, at that path.

- [ ] BS1 Approved tests: no approved test, helper or fixture changes, because none lists all keys of a profile or an
      account. If an approved test fails, the phase stops and reports it.
- [ ] BS2 Example: in `config/example.json`, `example-card-profile` has `balance_check` equal to `B` and
      `example-stable-id-profile` has none; `acc-003` has `balance_check_from` `"2026-03-01"` and the other accounts
      have none. It loads with `ok: true`, and the returned config holds these values unchanged.
- [ ] BS3 Without the new fields: the fixture loads, no returned profile has a `balance_check` key and no returned
      account has a `balance_check_from` key (`in` is false). `B` on `profile-b` alone, `balance_check_from`
      `"2026-03-01"` on `accounts[1]` alone, and both together also load; the one left out is absent from the
      returned config.
- [ ] BS4 `balance_check` accepted: each of the four combinations of `includes_pending` `true` and `false` with `sign`
      `"owed_negative"` and `"owed_positive"` loads on `profile-b`, and the returned `balance_check` deep-equals it.
- [ ] BS5 `balance_check` rejected, on `profile-b`: `null`, `[]`, `"x"`, `1` and `true` at
      `profiles.profile-b.balance_check`. `{}` gives exactly two issues, at `….includes_pending` and `….sign`. `B`
      without `includes_pending`, and with it as `"false"`, `0`, `1` and `null`, is rejected at `….includes_pending`.
      `B` without `sign`, and with it as `"owed"`, `"Owed_negative"`, `"debit_negative"`, `""`, `-1`, `true` and
      `null`, is rejected at `….sign`. `B` with an extra key `note` is rejected at `….note`.
- [ ] BS6 `balance_check_from` on `accounts[1]` accepts `"2026-03-01"`, `"2028-02-29"`, `"1900-01-01"` and
      `"9999-12-31"`, each returned unchanged. It rejects `"2026-02-30"`, `"2027-02-29"`, `"2026-3-1"`, `"20260301"`,
      `"2026-03-01T00:00:00Z"`, `" 2026-03-01"`, `""`, `null`, `20260301`, `true` and `["2026-03-01"]` at
      `accounts[1].balance_check_from`.
- [ ] BS7 No cross-field check; each of these loads: `B` on `profile-c`; `B` with `includes_pending` `true` on
      `profile-b` and `balance_check_from` on `accounts[1]`; `balance_check_from` on `accounts[0]`;
      `balance_check_from` `"2026-01-01"` on `accounts[0]`, before its `actual.start_date`, and `"2026-12-31"`, after
      it; `sign` `"owed_positive"` with `amount_sign` `"debit_negative"`, and `"owed_negative"` with
      `"debit_positive"`, on `profile-b`.
- [ ] BS8 Together and without values: one config with `profile-b` `balance_check`
      `{"includes_pending": "zz-distinct-pending-zz", "sign": "zz-distinct-sign-zz"}`, `accounts[0]`
      `balance_check_from` `"zz-distinct-date-zz"` and `accounts[1]` `balance_check_from` `"2031-02-30"` gives exactly
      four issues, one at each of the four paths. No issue `message` and no `formatConfigIssues` line contains any of
      these values.
- [ ] BS9 Types and freezing (type-level test, plus `Object.isFrozen`): `BalanceCheckConfig` is exported from
      `src/config/index.ts` and is exactly `{ readonly includes_pending: boolean; readonly sign: "owed_negative" |
      "owed_positive" }`. `BankProfile` has `readonly balance_check?: BalanceCheckConfig` and `AccountConfig` has
      `readonly balance_check_from?: IsoDate`. In a loaded config with `B`, the returned `balance_check` is frozen.
- [ ] BS10 Property tests (fast-check) check every T087 invariant (`src/config/SPEC.md` § Invariants, T087). The
      generators cover `balance_check` absent, valid and with invalid fields on both profiles, and
      `balance_check_from` absent, valid and invalid on both accounts.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 3 plan steps are finished, without a deviation.
- **Done:** "T087: validate balance_check and balance_check_from in the config schema" (step 1) and "T087: show the balance check
  settings in the example config" (step 2). Step 3: every part of `pnpm check` was run, and `git diff` shows that this phase
  changed no test, helper, fixture or SPEC (BS1). The approved test files, written in the tests phase:
  - `src/config/config.balance-check.test.ts`: BS2 (example config), BS3 (absent fields), BS4 and BS5 (`balance_check` accepted
    and rejected), BS6 (`balance_check_from`), BS7 (no cross-field check), BS8 (all four issues, no value in a message).
  - `src/config/config.balance-check-types.test.ts`: BS9 (exact types, `balance_check` frozen).
  - `src/config/config.balance-check.properties.test.ts`: BS10 (each T087 invariant).
  - BS1 has no test of its own: no approved test, helper or fixture was changed, and the proof runs all tests.
- Proof from the tests phase: 68 tests in 3 files pass with the throwaway implementation. Shown to fail: 47 on the stubs, 21 on 13
  deliberate faults, 0 by the type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- **Next step:** the review of the branch and the merge gate, with `pnpm check` run outside the AI sandbox.
- **Failing checks:** `pnpm test`: 9 of 10516 tests fail, all B11 and B14 of `src/actual-sync`, which fail inside the AI sandbox
  only. `src/config`: all 1554 pass. The nine parts of `pnpm check` were run side by side instead of as one command, with fewer
  test workers; types, lint, format, tools, golden, fixtures, secrets and public check pass.
- **Files changed:** `src/config/schema.ts`, `config/example.json`, `docs/tasks/T087-config-balance-check-settings.md`,
  `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The names, types and defaults come from `src/reconcile/SPEC.md` § Config options and are not chosen again here. [V] (read there)
- The risk is money: `sign` decides how a stored amount is read. [U]
- A profile with `balance_check` and without `balance_type` still loads: § Rules from the config of `src/reconcile/SPEC.md` gives
  `not-configured` for it, so the config needs no rule across the two fields. [U]
- `balance_check_from` is a valid calendar date, checked like the other dates in the config. It is not compared with today, because
  loading a config uses no clock. [U]
- No approved test lists all keys of a profile or an account, so none has to change, says `src/reconcile/SPEC.md` § Out of scope. The
  spec phase checks this once more. If one does list them, the new SPEC section names it. [U]
- Checked in the spec phase by searching and reading the tests, not by running them with the new fields: the type tests look at single
  fields of a profile or an account, and the tests of the example config look only at the fields they name. BS1 therefore allows no
  change to an approved test. [L]
- The spec run was unattended, so there was no interview. These choices were made without the owner: [U]
  - The object type is exported as `BalanceCheckConfig`, like the types of the other optional sections.
  - Both fields of `balance_check` are required and get no default, because a guessed `sign` would turn the meaning of an amount round.
  - A new field that has no effect loads without a message. Config has no warning channel, and the balance check names the reason.
  - `fixtures/config/valid.json` stays without the new fields, so it shows that an existing config stays valid.
- 10 acceptance criteria (BS1 to BS10), so the task is not split. [U]
- No new fact and no ADR is needed. The existing fact `enable_banking.balance_semantics` stays [?] and does not block the task. [L]
- Tests phase: the property tests use valid dates from 1900-01-01 to 9999-12-31, the ends that BS6 names. The SPEC does not say
  whether an earlier year is valid, so no test covers one. [U]
- `src/reconcile/SPEC.md` still says that the fields are not in `src/config` yet. T089 corrects that line, as its task file says. [V]
  (read there)
