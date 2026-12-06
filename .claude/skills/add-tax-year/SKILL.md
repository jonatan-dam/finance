---
name: add-tax-year
description: Create data/tax/<year>.json from the previous year with every value unverified, re-check it, and add golden-test stubs and a runbook entry.
disable-model-invocation: true
arguments: [year]
argument-hint: "<year>"
---

# Add tax year $year

Create `data/tax/$year.json` from the previous year's file with **every value marked not yet
verified and labelled `?`**, then have the fact-checker verify it. Never type a tax value from
memory, and never upgrade a label without a dated primary source.

## 1. Copy

1. Check that `$year` is a four-digit year and that `data/tax/$year.json` does not exist yet;
   if it exists, stop and say so.
2. Read `data/tax/<$year - 1>.json` (the previous year). Create `data/tax/$year.json` with the
   same structure, and:
   - `year`: $year; `status`: "unverified"; file-level `label`: "?";
   - `checked_on`: null; `next_check`: today; `trigger`: "New income year: verify every value";
   - `sources`: keep the previous entries as starting points, with `published`: null;
   - every value object keeps its `value` and `unit` but gets `"label": "?"`;
   - `_comment`: "Tax rules for income year $year. Copied from the previous year; NOT VERIFIED.
     Every value is labelled ? until /reverify-facts confirms it. Not financial advice."
3. Check that the JSON parses (`pnpm test` or the facts loader tests, if present).

## 2. Verify

Run `/reverify-facts data/tax/$year.json`. It updates values, labels and status from primary
sources and logs quotes in `docs/facts-log.md`. Values it cannot confirm stay labelled `?`.
Create every follow-up task it lists with `/new-task`.

## 3. Golden-test stubs

Add `tests/golden/cases-$year.json` (if absent) with `"_synthetic": true`, `"year": $year`,
`"label": "?"` and an empty `cases` array, plus a short note that cases come from the runbook
below. Add a matching skipped test (`it.todo`) in the golden test suite for the new year, so the
gap is visible without failing the build. Follow `tests/golden/README.md`.

## 4. Runbook entry

Append a generic section for $year to `docs/runbooks/tax-golden-runs.md`: which synthetic
profiles to run in Skatteetaten's tax calculator for $year (one per rule: each bracket threshold,
the personal allowance, the standard deduction, national insurance floor, the interest deduction),
and where to record the results. Synthetic profiles only; nothing about any real person.

## 5. Finish

Update `docs/STATUS.md` (one line: tax year $year added, values unverified until checked),
then run `/end-session`.
