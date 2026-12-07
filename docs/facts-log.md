# Facts log

Append-only record of every fact check. Newest last. Each entry: date, fact ids, what was read
(quote), source URL, source date, result (value, label, status), who checked.

## 2026-12-05 — initial research (transcribed 2026-12-06)

- All entries in `data/facts.json` and `data/tax/2026.json`, `data/tax/2027.json` were transcribed
  from a research hand-off checked on 2026-12-05. Labels copied as written; nothing re-derived or
  upgraded. Quotes for each fact are added on the next `/reverify-facts` run.

## 2026-12-07 — reverify actual.api.amount_integer_minor_unit
- actual.api.amount_integer_minor_unit: unreachable (the checking session had no web access, and
  no copy of @actual-app/api or its documentation was available in the workspace); status
  current -> unknown. Value stays "unknown", label stays ?, checked_on stays null. Source to read
  next time: the official Actual Budget API documentation (https://actualbudget.org/docs/api/
  and its reference page for transactions and the amountToInteger/integerToAmount helpers).
