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

## 2026-12-09 — reverify actual.api.amount_integer_minor_unit
- actual.api.amount_integer_minor_unit: "unknown"/? -> "Amounts are integers: the value
  multiplied by 100, whatever the currency"/V, status current.
  Source: https://actualbudget.org/docs/api/reference (Actual Budget, undated). Quote (Primitives
  table, `amount` row): "A currency amount is an integer: the value multiplied by 100, whatever
  the currency. For example, `$120.30` is `12030` and `¥1,500` is `150000`." Transaction object
  row: "| `amount` | `amount` | no |  |".
  Note: the factor is a fixed 100, not the currency's minor unit; for NOK it equals øre.
  The claim that amounts are plain numbers and not bigint is only [L], in notes. It rests on the
  documented signatures `utils.amountToInteger(numberamount) → number` and
  `utils.integerToAmount(numberamount) → number` (https://actualbudget.org/docs/api/, undated)
  and `getAccountBalance` returning `Promise<number>`. The docs do not state the JS type of the
  amount field itself. Could not quote the helper descriptions verbatim (the tool only
  paraphrased them): they convert 123.45 <-> 12345. Checked 2026-12-09.

## 2026-12-09 — reverify tax.trekktabell.2027_available
- tax.trekktabell.2027_available: "false"/V -> "true"/V, status current.
  Source: https://github.com/Skatteetaten/trekktabell (Skatteetaten, 2026-12-07: merge date of
  "Pull request #24: SPAP-50441 SPAP-49750 Trekkrutine 2027" on master, per the commit history).
  Quote (Readme.md on master): "Disse java-klassene beregner tabelltrekk for inntektsåret 2027."
  and "ArtifactId i pom-filen er også endret fra 2026 til 2027."
  Also in history: "Pull request #25: SPAP-55902 oppdatere satser etter budsjettavtale"
  (2026-12-02), so the 2027 constants include the budget agreement. Not checked here: whether
  data/tax/2027.json matches those constants. next_check 2026-12-16 (trigger: weekly in December).
  Checked 2026-12-09.
