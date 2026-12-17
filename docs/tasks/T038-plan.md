# Plan: T038 Config: dated extra payments and payment holidays for loans

Spec: `src/config/SPEC.md` § Dated extra payments and payment holidays (types, Validation rules (T038),
Order rules, Returned value), § Acceptance criteria › T038 (DX1–DX15), § Invariants (T038).
Approved tests (frozen): `src/config/config.dated-plan.test.ts`, `src/config/config.dated-plan-types.test.ts`,
`src/config/config.dated-plan.properties.test.ts`; helper fields already added in
`tests/helpers/schedule-input.ts` and `tests/helpers/schedule-from-config.ts` (DX14, tests phase).

Design (follows the module's existing split, plan D1 of T002): shapes, types and defaults go in the zod
schema (`schema.ts`); cross-entry order rules go in `rules.ts`, which runs over the raw JSON even when
the schema fails, so all problems are reported together (DX10). Config maps no date to a row and builds
no `SchedulePlan` (SPEC: out of scope, follow-up loans task).

## Steps (at most 7)

1. **Schema for the two options and the two entry shapes**: `src/config/schema.ts`.
   - Named constants for the option lists and defaults (`AFTER_EXTRA_PAYMENT = ["keep-term", "keep-payment"]`,
     default `"keep-term"`; `AFTER_PAYMENT_HOLIDAY = ["extend", "keep-end"]`, default `"extend"`;
     `HOLIDAY_KINDS = ["principal", "full"]`). These are calculation options, not rates or limits.
   - `extraPayment = z.strictObject({ date: isoDate, amount_ore: positiveMoney }, { error: <fixed> })`
     and `paymentHoliday = z.strictObject({ from: isoDate, to: isoDate, kind: z.enum(HOLIDAY_KINDS, { error: <fixed> }) }, { error: <fixed> })`.
     `positiveMoney` already rejects 0, negatives, non-integers, strings, null and unsafe integers
     (`isMoney`); `isoDate` (`z.iso.date`) already rejects impossible calendar dates.
   - Export `isValidIsoDate(x: unknown): boolean` as `isoDate.safeParse(x).success`, so step 3 uses
     exactly the schema's date rule.
   Done when the schema pieces compile and `pnpm typecheck` passes.

2. **Add the four fields to `loan`**: `src/config/schema.ts`.
   `after_extra_payment: z.enum(AFTER_EXTRA_PAYMENT, { error }).default(...)`,
   `after_payment_holiday: z.enum(AFTER_PAYMENT_HOLIDAY, { error }).default(...)`,
   `extra_payments: z.array(extraPayment, { error: "extra_payments must be a list" }).default(() => [])`,
   `payment_holidays: z.array(paymentHoliday, { error: "payment_holidays must be a list" }).default(() => [])`.
   Use the function form of `.default` so every parse gets a fresh array and `deepFreeze` never freezes a
   shared value (same reason as `adapters` in `load.ts`). `null` is not `undefined`, so `null` is still
   rejected (DX2, DX4, DX7). `load.ts` keeps passing `d.loans` through; `deepFreeze` freezes the lists
   and entries (DX13).
   Done when DX1–DX4, DX6, DX7, DX9, DX10, DX11 and DX13 in `config.dated-plan.test.ts` pass.

3. **Order rules**: `src/config/rules.ts`, inside the existing `for (const [i, loan] of items(input, "loans"))` loop.
   - Extras: if `loan.extra_payments` is an array, for j ≥ 1 compare entry j with entry j − 1 only when
     both are plain objects (`isObj`) and both dates pass `isValidIsoDate`; if `date[j] <= date[j − 1]`
     (string compare is calendar order for valid dates, SPEC), add `invalid-schema` at
     `loans[i].extra_payments[j].date`.
   - Holidays: if `loan.payment_holidays` is an array, for each object entry with both dates valid and
     `to < from`, add an issue at `…payment_holidays[j].to`; for j ≥ 1, when entry j's `from` and entry
     j − 1's `to` are both valid and `from[j] <= to[j − 1]`, add an issue at `…payment_holidays[j].from`.
   - Fixed messages that quote no value, e.g. "extra_payments dates must be strictly increasing",
     "to must be on or after from", "payment_holidays must be in date order without overlap". Paths via
     `childPath`.
   - No check against `start_date`, term, `payment_day`, form or a clock (SPEC "No other rule", DX9).
   Done when DX5 and DX8 pass and DX9/DX10/DX11 still pass.

4. **Make the types required**: `src/config/types.ts`.
   Remove the "T038 stub" comment and the `?` on the four `LoanConfig` fields. `ExtraPaymentConfig`,
   `PaymentHolidayConfig` and the `index.ts` exports stay as they are (already the SPEC's types).
   Done when `config.dated-plan-types.test.ts` (DX12) passes and `pnpm typecheck` passes (the zod output
   for `loans` must be assignable to the now-required fields; it is once step 2 adds defaults).

5. **Example config**: `config/example.json`.
   Add all four fields to `loan-002` (the loan that already carries the T033 options, so LO9 still holds),
   with the SPEC's synthetic dated-plan example values, e.g. `"after_extra_payment": "keep-payment"`,
   `"after_payment_holiday": "extend"`, `"extra_payments": [{"date": "2030-03-20", "amount_ore": 500000},
   {"date": "2031-03-20", "amount_ore": 250000}]`, `"payment_holidays": [{"from": "2030-06-01",
   "to": "2030-08-31", "kind": "principal"}]`. `loan-001` stays without any of them.
   Done when DX14, LO9 and the T002 "example loads" test pass, and `pnpm fixtures:check` passes.

6. **Full run and properties**: no new file.
   Run `pnpm test -- src/config` (DX15 properties in `config.dated-plan.properties.test.ts`, and every
   earlier config test unchanged), then `pnpm test -- src/loans` (the loans tests read `LoanConfig`; with
   the helper fields from the tests phase they pass unchanged), then `pnpm check`.
   Done when `pnpm check` passes with no approved test edited.

## Files to touch
- `src/config/schema.ts`: option constants, `extraPayment` and `paymentHoliday` schemas, four `loan`
  fields with defaults, exported `isValidIsoDate`.
- `src/config/rules.ts`: extra and holiday order rules in the per-loan loop.
- `src/config/types.ts`: four `LoanConfig` fields required; stub comment removed.
- `config/example.json`: four fields on `loan-002`.
- `src/config/load.ts`: no change expected (only if `pnpm typecheck` needs an explicit mapping; it should not).
- `docs/tasks/T038-config-dated-extras-holidays.md` (Progress), `docs/STATUS.md`: hand-off.

## Acceptance criteria
- [ ] DX1 Defaults: met by step 2, checked by `src/config/config.dated-plan.test.ts`.
- [ ] DX2 Options: met by steps 1–2, checked by `config.dated-plan.test.ts`.
- [ ] DX3 Extras accepted: met by steps 1–2, checked by `config.dated-plan.test.ts`.
- [ ] DX4 Extras rejected: met by steps 1–2, checked by `config.dated-plan.test.ts`.
- [ ] DX5 Extra order: met by step 3, checked by `config.dated-plan.test.ts`.
- [ ] DX6 Holidays accepted: met by steps 1–2, checked by `config.dated-plan.test.ts`.
- [ ] DX7 Holidays rejected: met by steps 1–2, checked by `config.dated-plan.test.ts`.
- [ ] DX8 Holiday order: met by step 3, checked by `config.dated-plan.test.ts`.
- [ ] DX9 No cross-check: met by steps 2–3 (no rule added), checked by `config.dated-plan.test.ts`.
- [ ] DX10 All problems reported together: met by steps 2–3 (schema and rules both always run),
      checked by `config.dated-plan.test.ts`.
- [ ] DX11 No value in messages: met by steps 1–3 (fixed messages), checked by `config.dated-plan.test.ts`.
- [ ] DX12 Types: met by step 4, checked by `src/config/config.dated-plan-types.test.ts` and `pnpm typecheck`.
- [ ] DX13 Frozen: met by step 2 (fresh defaults, existing `deepFreeze`), checked by `config.dated-plan.test.ts`.
- [ ] DX14 Example config, LO9, approved tests unchanged: met by steps 5–6, checked by
      `config.dated-plan.test.ts`, `config.loan-options.test.ts`, `pnpm test -- src/loans`, `pnpm check`.
- [ ] DX15 Property tests: met by steps 1–3, checked by `src/config/config.dated-plan.properties.test.ts`.

## Risks
- **Shared default arrays get frozen.** zod 4.6.7 shallow-clones a non-function default
  [V: `node_modules/zod/v4/classic/schemas.js`, `get defaultValue`, read 2026-12-17], but the plan uses
  `.default(() => [])` anyway, so the code does not depend on that detail.
- **Order rule and schema disagree on what a valid date is.** Then an invalid date could be compared (DX5,
  DX8 last cases). Mitigation: `rules.ts` uses `isValidIsoDate` from `schema.ts`, the same `z.iso.date`
  schema [V: code read 2026-12-17].
- **Duplicate or extra issues.** An order violation must give exactly one issue (DX5, DX8). Compare only
  adjacent entries (j with j − 1), one issue per j; a holiday with `to < from` gets its issue at `.to`, and
  the overlap check against the next holiday is separate (at the next `.from`). `dedupeIssues` removes
  exact repeats only. Swapped non-adjacent entries still give an issue at the later index (invariant 4):
  the moved entry's date is out of order with its new neighbour [L: reasoning from the invariant].
- **Missing-key and wrong-type paths.** zod 4 reports a missing key in a `strictObject` at
  `<parent>.<key>` and an unknown key via `unrecognized_keys`, which `fromZodIssues` maps to
  `<parent>.<key>` [L: same mechanism as existing loan fields; checked by DX4/DX7 tests].
- **Making the fields required breaks a `LoanConfig` literal elsewhere.** The tests phase added the
  defaults to the four helper literals; every other `LoanConfig` literal in the tests spreads one of
  those helpers, and no non-test code builds a `LoanConfig` [V: grep, 2026-12-17]. If any approved test
  still fails, stop and report it (never edit it).
- **Scope creep into loans.** Mapping dates to rows and building the `SchedulePlan` is the follow-up
  loans task (SPEC Out of scope); this task changes no file under `src/loans/`.
- No rate, limit or tax value is involved; no fact is read and none is added. No dependency.

## Check commands
- `pnpm check:fast` after each step; `pnpm test -- src/config` after steps 2, 3 and 5;
  `pnpm test -- src/loans` and `pnpm check` before /end-session.
