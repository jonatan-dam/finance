---
id: T038
title: "Config: dated extra payments and payment holidays for loans"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#dated-extra-payments-and-payment-holidays
allow_deps: false
paths: []
created: 2026-12-17
---
## Goal

Let each entry in `loans[]` carry planned extra (one-off) principal payments and payment holidays by
date, and the per-loan options `afterExtra` and `afterHoliday`, so the user of the app can state them in
instance config instead of by row number in code. The config loader validates the new fields and returns
them in `LoanConfig`. The spec phase decides how a date maps to a schedule row (for example the row
whose due month contains the date, relative to the balance date `asOf`), what happens to entries before
`asOf` or past the schedule, and whether `loanScheduleFromConfig` builds the T037 `SchedulePlan` in this
task or in a follow-up.

## Acceptance criteria (copied from the approved SPEC section)
From `src/config/SPEC.md` § Acceptance criteria › Dated extra payments and payment holidays (T038).

Every case starts from `fixtures/config/valid.json` (`loans[0]` serial with the full term set, `loans[1]`
an annuity with only `monthly_payment_ore`, `payment_day` 20 and 15). The fixture itself does not change.
`E` is `{"date": "2030-03-20", "amount_ore": 500000}` and `H` is
`{"from": "2030-06-01", "to": "2030-08-31", "kind": "principal"}`.

- [ ] DX1 Defaults: a loan without the four fields loads, and the returned loan has
      `after_extra_payment` `"keep-term"`, `after_payment_holiday` `"extend"`, `extra_payments` `[]` and
      `payment_holidays` `[]`. This holds for every loan in the list. `extra_payments: []` and
      `payment_holidays: []` given explicitly give a returned config deep-equal to the one without them.
- [ ] DX2 Options: `after_extra_payment` accepts `"keep-term"` and `"keep-payment"`, and rejects
      `"keep_term"`, `"Keep-term"`, `""`, `1` and `null` at `loans[0].after_extra_payment`.
      `after_payment_holiday` accepts `"extend"` and `"keep-end"`, and rejects `"keep_end"`, `"shorten"`,
      `""`, `true` and `null` at `loans[0].after_payment_holiday`. Accepted values are returned unchanged.
- [ ] DX3 Extras accepted: `extra_payments: [E, {"date": "2030-09-20", "amount_ore": 1}]` loads on
      `loans[0]` and on `loans[1]`, and is returned deep-equal and in the same order. One entry with
      `amount_ore` `9007199254740991` loads.
- [ ] DX4 Extras rejected, each a single change to `E` as the only entry, giving `invalid-schema` at the
      stated path:
      `amount_ore` `0`, `-1`, `2.5`, `"500000"`, `null` and `9007199254740992` at
      `loans[0].extra_payments[0].amount_ore`; `date` `"2030-02-30"`, `"2030-3-20"`, `"20300320"`, `""`,
      `null` and `20300320` at `loans[0].extra_payments[0].date`; `date` removed at that path and
      `amount_ore` removed at `…[0].amount_ore`; an extra key `note` at `loans[0].extra_payments[0].note`;
      the entry `null`, `[]` or `"x"` at `loans[0].extra_payments[0]`. `extra_payments` `{}`, `null` or
      `"x"` gives `invalid-schema` at `loans[0].extra_payments`.
- [ ] DX5 Extra order: two entries both dated `2030-03-20` give exactly one issue, at
      `loans[0].extra_payments[1].date`. Dates `2030-09-20`, `2030-03-20` give one issue at `…[1].date`.
      Dates `2030-01-20`, `2030-02-20`, `2030-01-25` give exactly one issue, at `…[2].date`. Dates
      `2030-02-30`, `2030-01-01` give exactly one issue, at `…[0].date` (an invalid date is compared with
      nothing).
- [ ] DX6 Holidays accepted: `payment_holidays: [H, {"from": "2031-01-01", "to": "2031-01-01", "kind":
      "full"}]` loads on `loans[0]` and on `loans[1]` and is returned deep-equal and in the same order. Two
      holidays that end on `2030-08-31` and start on `2030-09-01` load.
- [ ] DX7 Holidays rejected, each a single change to `H` as the only entry, giving `invalid-schema` at the
      stated path: `kind` `"interest"`, `"Full"`, `""`, `null` and removed at
      `loans[0].payment_holidays[0].kind`; `from` `"2030-06-31"`, `"2030-6-1"`, `null` and removed at
      `…[0].from`; `to` `"2030-13-01"` and removed at `…[0].to`; an extra key `days` at `…[0].days`; the
      entry `null` or `"x"` at `loans[0].payment_holidays[0]`. `payment_holidays` `{}` or `null` gives
      `invalid-schema` at `loans[0].payment_holidays`.
- [ ] DX8 Holiday order: `from` `2030-08-31`, `to` `2030-06-01` gives exactly one issue, at
      `loans[0].payment_holidays[0].to`. `H` then `{"from": "2030-08-31", "to": "2030-09-30", "kind":
      "full"}` (touching on one day) gives exactly one issue, at `…[1].from`.
      `{"from": "2031-01-01", "to": "2031-01-31", "kind": "full"}` then `H` gives one issue at
      `…[1].from`. `H` with `to` `"2030-02-30"`, then `{"from": "2030-07-01", "to": "2030-07-31", "kind":
      "full"}`, gives exactly one issue, at `…[0].to` (an invalid date is compared with nothing).
- [ ] DX9 No cross-check: on `loans[0]` (start date `2026-01-01`, 120 months) and on `loans[1]` (no term),
      for each of the dates `1900-01-01`, `2025-12-31` (before the start), `2040-01-20` (after the term)
      and `9999-12-31`, a config with one extra on that date and one holiday from and to that date loads.
      A holiday from `2030-06-02` to `2030-06-03`, which contains no payment day, loads.
      `after_extra_payment: "keep-payment"` and `after_payment_holiday: "keep-end"` load on the annuity
      with only `monthly_payment_ore`.
- [ ] DX10 All problems are reported together: on `loans[0]`, `after_extra_payment: "x"`, an extra with
      `amount_ore: 0` and a holiday with `kind: "x"`, plus `after_payment_holiday: "x"` on `loans[1]`,
      give at least those four issues, at their paths.
- [ ] DX11 No issue `message` contains a value from the new fields. Checked with `after_extra_payment`
      `"zz-distinct-after-zz"`, `kind` `"zz-distinct-kind-zz"`, `amount_ore` `987654.5`, `date`
      `"zz-distinct-date-zz"`, and extras dated `2031-07-13` then `2031-07-12` (no message contains
      `2031`).
- [ ] DX12 Types (type-level test): `LoanConfig` has the four fields, required and readonly, with exactly
      the types of § Dated extra payments and payment holidays. `ExtraPaymentConfig` and
      `PaymentHolidayConfig` are exported from `src/config/index.ts` and are exactly
      `{ readonly date: IsoDate; readonly amount_ore: Money }` and
      `{ readonly from: IsoDate; readonly to: IsoDate; readonly kind: "principal" | "full" }`.
- [ ] DX13 Frozen: in a config loaded with DX3's extras and DX6's holidays, `extra_payments`,
      `payment_holidays` and each of their entries are frozen (`Object.isFrozen`). The default `[]` lists
      of a loan without the fields are frozen too.
- [ ] DX14 `config/example.json` carries all four fields, with synthetic values, on one loan (at least one
      extra and one holiday) and none of them on another, and loads with `ok: true`. LO9 still holds. The
      approved config tests pass unchanged. The tests phase adds the four default fields
      (`after_extra_payment: "keep-term"`, `after_payment_holiday: "extend"`, `extra_payments: []`,
      `payment_holidays: []`) to the two loans that end in `satisfies LoanConfig` in each of
      `tests/helpers/schedule-input.ts` and `tests/helpers/schedule-from-config.ts`, and changes no other
      approved test. The approved loans tests then pass unchanged. If any other approved test fails, the
      phase stops and reports it.
- [ ] DX15 Property tests (fast-check) check every T038 invariant (`src/config/SPEC.md` § Invariants,
      T038). The generators cover both options, 0–4 extras and 0–4 holidays per loan (valid and invalid
      dates, amounts and kinds, ordered and unordered lists), on both loans of the fixture.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests written; awaiting the tests gate (`pnpm task approve T038 tests`).
- **Done:** tests, stubs and the DX14 helper fields, commit "T038: hand-off tests". Earlier: spec
  (commit "T038: hand-off spec").
- **Test files** (all new tests fail for the right reason, except the four noted):
  - `src/config/config.dated-plan.test.ts`: DX1–DX11, DX13, DX14 (84 tests). Fails because the
    stub schema rejects the four new keys ("expected the config to be accepted"), the returned loans
    lack the four fields (`undefined` instead of the defaults), and `config/example.json` does not
    carry the fields yet. Every rejection test first checks that valid values load (the control).
  - `src/config/config.dated-plan-types.test.ts`: DX12 (8 tests). The four `LoanConfig` field checks
    fail because the stub fields are optional. The harness self-test, the export count and the exact
    shapes of `ExtraPaymentConfig` and `PaymentHolidayConfig` pass already: they are the interface.
  - `src/config/config.dated-plan.properties.test.ts`: DX15, one property per T038 invariant (9
    tests); the generators cover both options, 0–4 extras and 0–4 holidays per loan, valid and
    invalid, ordered and unordered, on both fixture loans and on varied loan shapes. Fails on the
    first run: missing defaults, or valid plans rejected.
- **Stubs:** `src/config/types.ts` adds `ExtraPaymentConfig`, `PaymentHolidayConfig` and the four
  `LoanConfig` fields; `src/config/index.ts` exports the two types.
- **DX14 helpers:** the four default fields added to `LOAN_S`, `LOAN_P` (`tests/helpers/schedule-input.ts`)
  and `LOAN_F`, `LOAN_Q` (`tests/helpers/schedule-from-config.ts`); no other approved test changed. With
  this change the whole suite passes apart from the new tests (5754 passed).
- **Next step:** tests gate; then the implement phase: schema and loader fill the four fields, make
  them required in `types.ts` (remove the stub note), and update `config/example.json` (DX14).
- **Failing checks:** only the 97 new T038 tests (expected). `pnpm typecheck`, `pnpm lint` and
  `pnpm fixtures:check` pass.
- **Files changed (tests phase):** the three test files above, `src/config/types.ts`,
  `src/config/index.ts`, `tests/helpers/schedule-input.ts`, `tests/helpers/schedule-from-config.ts`,
  this file, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Module `config`, type feature, risk money: the task adds amounts that change a loan schedule. Inferred
  from the title and the follow-up line in `docs/STATUS.md` ("dated extras and holidays in `loans[]`
  config (after T037)"), not asked [U].
- No new dependency (`allow_deps: false`) [U].
- The SPEC anchor `#dated-extra-payments-and-payment-holidays` is new; the spec phase creates the
  section [U].
- T037 decided that dated entries in `loans[]` and their use in `loanScheduleFromConfig` are a follow-up;
  this is that follow-up [V, `src/loans/SPEC.md` and the T037 task file].
- Amounts are integer øre (`amount_ore`), dates are ISO `YYYY-MM-DD` as other config dates [L].
- Lender practice for keeping the term or the payment, and for interest during a holiday, stays unknown
  [?]; the T037 per-call options and defaults (`keep-term`, `extend`) apply.
- Row dates and day-count interest stay out of scope (separate follow-up after core dates) [L].

Spec phase (interview, 2026-12-17):
- Scope: config only. Config validates, fills defaults and returns the fields; mapping dates to rows and
  building the `SchedulePlan` in `loanScheduleFromConfig` is a follow-up loans task [U: decision].
- Names and defaults as proposed in `src/loans/SPEC.md` § Config options: `after_extra_payment`
  (`keep-term`), `after_payment_holiday` (`extend`), `extra_payments` (`[]`), `payment_holidays` (`[]`);
  config fills them in, so the four fields are required in `LoanConfig` [U: decision].
- An extra goes with the first planned payment day on or after its date; on a payment day, with that
  payment [U: decision]. Two extras that go with the same payment are added together by the mapping.
- A holiday is an inclusive date range; every planned payment day in it is a holiday row; a range with no
  payment day has no effect [U: decision].
- Config enforces order: extras strictly increasing by date; holidays with `from ≤ to`, each `from` after
  the previous `to`. A violation is `invalid-schema` at the later entry [U: decision].
- No cross-check against `start_date`, term, `payment_day`, form or a clock. Entries on or before the
  balance date are skipped by the mapping, because the manual balance includes them [U: decision].
- New required `LoanConfig` fields break the four `satisfies LoanConfig` literals in `tests/helpers/`; the
  SPEC lets the tests phase add the default fields there and nowhere else (DX14) [V: grep of the repo,
  2026-12-17].
- No public fact is needed; no placeholder added to `data/facts.json` [U: decision].

Tests phase (2026-12-17):
- The four new `LoanConfig` fields are optional in the stub only: `load.ts` builds loans from the zod
  output, so required fields would fail `pnpm typecheck` before the schema fills them in. DX12 fails until
  they are required. A trial with the fields required broke only `src/config/load.ts`, not another approved
  test or helper [V: `pnpm typecheck`, 2026-12-17] [U: decision].
- DX5 "give one issue at" (without "exactly") is tested as exactly one issue, because the order rule says
  "A violation is one issue" [U: decision].
- DX11 puts the distinct values on `loans[0]` and the out-of-order 2031 extras on `loans[1]` in one
  config, and checks that no message contains `zz-distinct`, `987654` or `2031` [U: decision].
- `config/example.json` is outside the test-writer's paths; the implementer adds the fields there (DX14).
- The DX15 "no cross-check" property compares the issues under the four fields for two loan shapes that
  are valid by their own rules, and requires a plan that is valid by construction to load on both [U:
  decision]. The invariant-1 property always includes the fixture without the new fields (fast-check
  `examples`), so the defaults are checked on every run.
