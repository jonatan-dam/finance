# ADR 0008: Withholding by lookup in the published tables

- Status: accepted (2026-12-12, owner)
- Date: 2026-12-09

## Context

Table withholding must match Skatteetaten's tables exactly; the golden test allows zero tolerance over
every line of the 2026 text file (about 1.06 million lines) [V]. Skatteetaten publishes the parts of
the 2026 calculation (minimum deduction, personal allowance, national insurance, 10.5 months) but not
how period income is annualised, the period factors or intermediate rounding [V, fact
`tax.withholding.calculation_method.2026`]. The only full description is the trekktabell Java code,
which has no licence file [V] and must not be copied. The text tables are published for testing payroll
systems [V]; their reuse terms are unknown [?].

## Decision

- `src/tax` finds a table amount by looking it up in the published text-format tables, not by
  computing it from rules.
- `src/tax` exports a pure parser that takes the file's text; it does no I/O. The caller reads the
  file: the golden test from `.cache/`, the running app (a later task) from its private data
  directory. Both fetch it with a pinned SHA-256; it is never committed.
- Between two lines the line at or above the income is used; above the highest line a typed error is
  returned. Both rules are labelled [U] until a primary source states them.
- Percentage cards need no table file.

## Consequences

- Exact by construction for every published line; no reverse engineering of unpublished factors.
- The golden test checks the parser, the lookup and the month rules, not an independent calculation;
  a wrong field unit would go unnoticed on both sides [U].
- The running app depends on a downloaded file each income year, and on its reuse terms [?].
- No amount above a table's highest line; a projection for high incomes needs a later task that
  computes from rules, checked against the same file.
- Each new income year needs its file pinned before withholding works for that year.

## Sources
- Skatteetaten: Trekktabeller i tekstformat (2026), https://www.skatteetaten.no/satser/trekktabeller-i-tekstformat/, checked 2026-12-09 [V]
- Skatteetaten: Forskuddsutskrivingen 2026, https://www.skatteetaten.no/rettskilder/type/uttalelser/uttalelser/forskuddsutskrivingen-2026/, 2025-12-15 [V]
- Skatteetaten/trekktabell (GitHub), https://github.com/Skatteetaten/trekktabell, no licence file, checked 2026-12-05 [V]
