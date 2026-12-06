# Golden tests

Expected results for tax calculations, compared against the app's output. Labels: [V] primary source,
[L] likely, [U] unverified, [?] unknown.

## Rules

- Synthetic or illustrative profiles only. Never real income, interest or tax-card figures.
- Every JSON file has top-level `"_synthetic": true`.
- Every case carries a label. `V` only for results taken from Skatteetaten's own calculator or tables
  (see `docs/runbooks/tax-golden-runs.md`), with the run date.
- Amounts are whole NOK, as Skatteetaten shows them; the app compares after its own rounding to NOK.

## Files

| File | What | Label |
|---|---|---|
| `illustrative-2026.json` | Illustrative single wage earner, 2026, with and without interest; 2027 proposal and budget-deal totals | L (one third-party calculator, not Skatteetaten) |

## Skatteetaten's withholding tables

The text-format withholding tables are fetched by `pnpm golden:fetch` into `.cache/` and verified
against a pinned SHA-256. They are never committed: their reuse terms are unknown [?]. Tests that need
them skip with a clear message when the file is missing locally; CI always fetches them. See T003.

Never copy Skatteetaten's trekktabell Java code; it has no licence file [V].
