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

## 2026-12-09 — reverify tax.text_tables.2026.url, tax.withholding.* (T003 placeholders)
Checked 2026-12-09 by a reverify-facts session with web access. Quotes were read today. The fetch
tool returns short quotes (up to about 125 characters), so longer provisions appear as consecutive
quoted fragments.
- tax.text_tables.2026.url: unknown/? -> zip URL/V, status current.
  Source: https://www.skatteetaten.no/satser/trekktabeller-i-tekstformat/ (Skatteetaten, undated;
  the 2026 year is selected). Quote: "Trekktabellene for 2026 er lagt ut samlet i én tekstfil som
  inneholder alle tabellene." Link text "Alle tabellene i en tekst-fil, pakket i en zip-fil" ->
  https://www.skatteetaten.no/contentassets/62ac7c2863c245398f9caa8b0c6b058a/alletabelleneienfiltilskatteetatenno.zip.
  When fetched today the URL returned application/zip (about 5.3 MB). The local header shows the
  entry alleTabelleneIEnFilTilSkatteetatenNo.txt. The body is compressed and was not read, so any
  further entries are unknown. No checksum was taken.
- tax.withholding.text_table_format: unknown/? -> five-column layout/V (units, encoding, line
  endings, header/trailer unknown), status current. Source: same page (undated). Quote:
  "Trekktabellene har fem kolonner. De inneholder:" then Tabellnummer (4 positions), Trekkperiode
  (1 position; "1: måned", "2: 14 dager", "3: uke", "4: 4 dager", "5: 3 dager", "6: 2 dager",
  "7: 1 dag"), Tabelltype (1 position; "0: Lønn"), Trekkgrunnlag (6 positions), Trekk (6 positions).
- tax.withholding.periods: unknown/? -> seven period types with codes 1-7 plus the table-choice
  rules/V (periods counted per year unknown), status current. Sources: the page above (undated) and
  https://www.skatteetaten.no/rettskilder/type/uttalelser/uttalelser/forskuddsutskrivingen-2026/
  (Skatteetaten, "Avgitt 15.12.2025"). Quote: "Trekktabeller for lønnstakere finnes i måneds-,
  14 dagers-, ukes-, 4-, 3-, 2- og 1-dagstabell." Also skattebetalingsforskriften § 5-10-2 (1) on
  https://lovdata.no/dokument/SF/forskrift/2007-12-21-1766/KAPITTEL_2-2 (Lovdata; the section was
  last amended by FOR-2026-06-26-1385). Quotes: "I lønn for høyst 4 dager skal arbeidsgiveren
  trekke etter den nærmest passende dagtabell." "I lønn for 5 til 10 dager skal det trekkes etter
  uketabellen." "I lønn for 11 til 17 dager skal det trekkes etter 14-dagers-tabellen." "I lønn for
  minst 25 dager og høyst 1 måned og 3 dager skal det trekkes etter månedstabellen."
- tax.withholding.table_number_scheme.2026: unknown/? -> 8000-8400 / 9010-9400 scheme plus special
  tables/V, status current. Source: Forskuddsutskrivingen 2026 (Skatteetaten, 2025-12-15). Quotes:
  "Fradragstabellene har nå nummerserie 8000 – 8400." "Tilleggstabellene har nå nummerserie 9010 –
  9400." "De siste tre sifrene i tabellnummeret angir inntektstillegg/fradrag i hele kr 1 000."
  "Utgjør fradragene mer enn kr 400 000 vil det alltid bli beregnet prosentkort." "Utgjør
  inntektstilleggene mer enn kr 400 000 vil det alltid bli beregnet prosenttrekk + eventuell
  forskuddsskatt." "Det brukes ikke lenger tabell for pensjonsutbetalinger." Also
  https://www.skatteetaten.no/bedrift-og-organisasjon/arbeidsgiver/skattekort-og-skattetrekk/forskuddstrekk/oversikt-over-tabelltrinnene-for-trekktabeller-fra-og-med-2025/
  (Skatteetaten, undated). Quote: "Tabelltrinnene for trekktabeller gjelder fra og med 2025." Rows:
  "8000 | 0 | | 10,5" through "8400 | 400 000 | | 10,5"; special-table rows include "6300 | 10,5 |
  10 % standardfradrag | Trygdeavgift mellomsats. Skattepliktig etter petroleum-skatteloven.
  Opphold i Finnmark" and "0100 | 12 | ... Skrives ikke ut, arbeidsgiver trekker etter sjøtabell."
- tax.withholding.calculation_method.2026: unknown/? -> published components/V (annualisation,
  period factors and per-period division unknown), status current. Source: Forskuddsutskrivingen
  2026 (Skatteetaten, 2025-12-15). Quotes: "Det er i alle trekktabellene tatt hensyn til
  minstefradrag og personfradrag." "Utover dette er det innarbeidet inntektsfradrag opp til kr
  400 000 og inntektstillegg opp til kr 400 000." "Eventuell formueskatt er omberegnet til
  inntektstillegg." "Det er innarbeidet trygdeavgift mellomsats og trekkfritak i 1,5 måneder."
  "Skatt på feriepenger og halvt skattetrekk i desember er i skattekortet fordelt ut på de
  resterende 10,5 månedene." The 2026 README of github.com/Skatteetaten/trekktabell (commit 155f8df,
  2025-12-07) has no period factors. The current README (2027, commit 42814eb, 2026-11-10) gives
  factors for 2027 only, so they were not used for 2026.
- tax.withholding.income_bands.2026: unknown/? -> unknown/?, status unknown (checked; not found).
  No published band width, lookup rule or highest line was found on the text-table page, the
  table-steps page, Forskuddsutskrivingen 2026 or the 2026 README. The text file is compressed and
  could not be read in this session.
- tax.withholding.rounding: unknown/? -> final-amount and percentage-basis rounding/V
  (intermediate and half-tax rounding unknown), status current. Source: skattebetalingsforskriften
  on Lovdata (URL above; regulation last amended FOR-2026-06-26-1385). Quotes: § 5-5-4
  "Trekkbeløpet skal rundes av nedover til nærmeste hele krone." § 5-10-4 "Ved gjennomføring av
  prosenttrekk skal beregningsgrunnlaget rundes av nedover til nærmeste hele krone."
- tax.withholding.above_table_rule.2026: unknown/? -> no fixed excess percentage since 2025/V
  (highest line of the 2026 file unknown), status current. Source:
  https://github.com/Skatteetaten/trekktabell/blob/155f8df/Readme.md (Skatteetaten, 2026 version,
  commit 2025-12-07). Quotes: "Trekkrutina har tidligere (før 2025) beregnet forskuddstrekket etter
  vanlige skatteregler opp til en viss grense." "For månedstabeller var denne grensen 99800." "Vi
  fjerner nå bruken av overskytende prosent, og lar trekkrutinen beregne trekket på vanlig måte også
  over denne grensen." "Denne bør uansett ikke benyttes på beløp som tilsvarer en årsinntekt lavere
  enn det høyeste trinnet på trinnskatten, for 2026 1 467 200."
- tax.withholding.holiday_pay_month_rule: unknown/? -> statutory exemptions/V (lower holiday pay and
  overtime unknown), status current. Sources: skattebetalingsforskriften § 5-7-1 on Lovdata (last
  amended 9 Feb 2023 nr. 166) and https://lovdata.no/lov/2005-06-17-67/§5-7 (law last amended
  LOV-2026-06-19-45). Quotes: § 5-7-1 (1) "Det skal ikke foretas forskuddstrekk i:" a. "feriepenger
  som utbetales i ferieåret (kalenderåret etter opptjeningsåret) og som er beregnet etter" "lov 29.
  april 1988 nr. 21 om ferie § 10 nr. 2, jf. nr. 1"; b. "Overstiger utbetalingen feriepenger
  beregnet etter ferieloven med mer enn 21 prosent," "skal det foretas forskuddstrekk i det
  overskytende beløpet,"; (2) "For månedslønte som har hatt lønn hos arbeidsgiveren i hele
  opptjeningsåret," "kan trekkfritak gjennomføres for en vanlig månedslønn i stedet for etter første
  ledd bokstav a eller b." Law § 5-7 (1) a: "Skattytere med månedsbetaling kan fritas for trekk for
  en måned i ferietiden om sommeren og for en halv måned før jul." § 5-10-2 (2): "Tidsrom som det
  etter § 5-7-1 og § 5-7-2 ikke skal foretas forskuddstrekk for, skal ikke medregnes." "Når
  skattyteren ikke har lønn i ferien, skal feriedager ikke medregnes."
- tax.withholding.half_tax_month_rule: unknown/? -> § 5-7-2 rule with a derived half-month
  amount/L, status current. Source: skattebetalingsforskriften on Lovdata (§ 5-7-2 last amended
  20 May 2016 nr. 511). Quotes: § 5-7-2 (1) "Skattepliktige med månedsbetaling av lønn og annen
  ytelse som skattlegges som lønn" "er fritatt for forskuddstrekk for siste halvdel av november
  eller første halvdel av desember." (4) "Dette gjelder likevel bare så langt den samlede ytelsen
  ikke overstiger" "arbeidstakerens gjennomsnittsfortjeneste hos arbeidsgiveren i denne del av
  inntektsåret." § 5-10-2 (1) c "Når det gjelder lønn for en halv måned, skal arbeidsgiveren likevel
  bruke månedstabellen på det dobbelte lønnsbeløp" "og dele trekkbeløpet med 2." Label L because
  "half of the month-table amount on full monthly pay" is derived from these provisions, not
  stated in them.
- tax.withholding.percent_card_month_rules: unknown/? -> the exemptions also apply to percentage
  withholding/L, status current. Source: https://lovdata.no/lov/2005-06-17-67/§5-7 (law last
  amended LOV-2026-06-19-45). Quotes: "(2) Fritaket etter første ledd bokstav a og b gjelder ikke
  når trekket beregnes etter § 5-5 fjerde ledd." § 5-5 (4): "Forskuddstrekk etter § 5-6 første ledd
  bokstav e beregnes av utbetaleren til det beløp skatten vil utgjøre". Forskrift § 5-10-3: "Har
  arbeidsgiver innhentet prosentkort for skattyter for inntektsåret, eller tabellkort med påført
  trekkprosent," "skal det trekkes med den prosenten som kortet lyder på." Label L: the provisions
  do not distinguish table and percentage withholding, and no source read today says so explicitly
  for percentage cards.
- Seen in passing, not re-labelled (out of scope): the commit list of
  github.com/Skatteetaten/trekktabell shows "Pull request #24: SPAP-50441 SPAP-49750 Trekkrutine
  2027" dated 2026-12-07. This contradicts tax.trekktabell.2027_available = "false" [V]
  (checked 2026-12-05).

## 2026-12-09 — 2026 text file inspected (T003)
Checked 2026-12-09 in a main session without changing labels to V for anything not read from the
file. The owner downloaded the zip from the URL in tax.text_tables.2026.url into `.cache/golden/2026/`
(git-ignored; nothing from the file is committed). SHA-256 of the zip:
7efc309a1a0b5a815956aa12bda7c373813649b747a56f5ea044faad2a3a3a39; of the text file:
51f7d0de944f979e8faaf38b8aa55678de7ac167a2e9896860cfcd197647feca. `unzip -l`: one entry,
alleTabelleneIEnFilTilSkatteetatenNo.txt, 21,275,980 bytes, dated 2025-12-07 16:25. Values below
were counted from the file with awk; no quote applies (the file is data without text).
- tax.text_tables.2026.url: "further entries: unknown" -> exactly one entry. Label V unchanged.
- tax.withholding.text_table_format: added ASCII, CRLF, no separators, no header or trailer,
  1,063,799 lines of 18 digits, type 0 on every line, basis strictly rising and amount never
  falling within a table and period, lines not ordered by table number. Units stay unknown: neither
  the source page nor the file states them (whole NOK is only consistent with the values). Label V
  unchanged.
- tax.withholding.income_bands.2026: unknown/? -> step and highest line per period/V, status
  current. Month 100/200000, 14 days 50/100000, week 20/50000, 4 days 20/40000, 3 days 20/30000,
  2 days 20/20000, 1 day 20/10000; same for every table with the period; no gaps. 664 table-period
  series; 461 start at amount 0, the 203 others (all 9xxx) start above 0. Lookup between lines,
  the point of a band the amount is computed at, and below the first line: still unknown.
- tax.withholding.table_number_scheme.2026: added that the file holds exactly the 96 listed tables
  and that 0100 and 0101 have periods 1-3 only. Label V unchanged.
- tax.withholding.above_table_rule.2026: the highest line is now known (see income_bands); what
  applies above it is still unknown. Label V unchanged.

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

## 2026-12-10 — reverify tax.withholding.amount_above_pay_rule
Checked 2026-12-10 by a reverify-facts session with web access. Quotes were read today; the fetch
tool returns short quotes, so longer provisions appear as consecutive quoted fragments.
- tax.withholding.amount_above_pay_rule: "unknown"/? -> trekk is held back from the payment and
  limited to the cash paid (inferred)/L, status current. next_check 2027-06-30.
  Source: https://lovdata.no/lov/2005-06-17-67/§5-10 (Finansdepartementet via Lovdata; law last
  amended LOV-2026-06-19-45, § 5-10 last amended by lov 22 June 2018 nr. 65). Quotes: § 5-10 (1)
  "Forskuddstrekket eller skattetrekket etter § 5-4 første ledd (kildeskatteordning) gjennomføres ved
  at arbeidsgiveren," ... "beregner trekkbeløpet" "og holder dette tilbake i oppgjøret med
  skattyteren." § 5-10 (3) "Når skattyteren mottar naturalytelser, skal arbeidsgiveren gjennomføre
  forskuddstrekk eller skattetrekk" "så langt de kontante ytelser rekker." "Er det ikke dekning for
  det samlede beregnede trekk i de kontante ytelsene, plikter arbeidsgiveren" "straks å melde fra om
  forholdet til skattekontoret."
  Also https://lovdata.no/dokument/SF/forskrift/2007-12-21-1766/%C2%A75-10-10 (Lovdata; regulation
  last amended FOR-2026-06-26-1385). Quotes: § 5-10-10 (2) "På samme måte skal forskuddstrekk
  foretas i den samlede forskudds- og restlønn når lønnsoppgjøret blir foretatt" "til forutsatt tid,
  men restlønnen ikke gir dekning for trekkbeløpet." "Trekkbeløp som i slike tilfeller ikke kan
  avkortes med det samme, kan arbeidsgiveren så snart det er adgang til det," "avkorte i annen lønn
  mv. etter at det er foretatt pliktig forskuddstrekk i denne."
  Supporting (secondary to the law): Skattebetalingshåndboken 2023, 5-10.6,
  https://www.skatteetaten.no/en/rettskilder/type/handboker/skattebetalingshandboken/gjeldende/kapittel-5.-forskuddstrekk-og-skattetrekk/ID-5-12.001/ID-5-12.007/
  (Skatteetaten, undated): "Er det ikke dekning for det samlede beregnede trekket i de kontante
  ytelsene arbeidstakeren mottar," "må arbeidsgiveren straks melde fra om forholdet til
  skattekontoret,".
  Label L, not V: no source read today addresses a cash-only pay period where the table line is
  above the pay; the cap at the cash paid is inferred from "holder dette tilbake i oppgjøret" and the
  benefits-in-kind and advance rules. Whether the uncovered rest is carried to later pay in that
  case is not stated (the carry-forward in § 5-10-10 (2) applies to advances only). The pending
  amendment FOR-2026-11-23-2460 (in force 2027-01-01) was read and does not touch chapter 5.

## 2026-12-10 — reverify enable_banking.pending_id_stable_on_booking enable_banking.pending_date_range sb1.personal_client.pending_transactions
Checked 2026-12-10 by a reverify-facts session with web access. The fetch tool returns short quotes
only, so a long sentence appears as a quoted start plus a paraphrase, marked as such.
- enable_banking.pending_id_stable_on_booking: "unknown"/? -> "Depends on the bank: entry_reference
  is normally set only on BOOK items; set on PDNG items only when the bank's id stays unchanged after
  booking, otherwise exclude pending items from matching. transaction_id is not stable."/V, status
  current. next_check 2027-06-10 (no trigger; undated docs).
  Source: https://enablebanking.com/docs/faq/ (Enable Banking, undated), heading "Are there unique
  identifiers for transactions?". Quote: "If an ASPSP provides a unique identifier for pending
  transactions" [sentence continues, paraphrased by the fetch tool: and that identifier remains
  unchanged after the transaction becomes booked, the API also returns entry_reference values for
  pending transactions.] "Otherwise, pending transactions should be excluded when matching
  transactions." Same page, on transaction_id: "the value may change if the list of transactions is
  retrieved again."
  Also https://enablebanking.com/docs/api/reference/ (Enable Banking, undated), Transaction schema.
  entry_reference: "This identifier is both unique and immutable for accounts with the same
  identification hashes". transaction_id: "This value can not be used to uniquely identify
  transactions". TransactionStatus: PDNG "Instant Balance Transaction (ISO20022 Expected)", BOOK
  "Accounted transaction (ISO20022 Closing Booked)".
- enable_banking.pending_date_range: "unknown"/? -> "unknown"/?, status unknown. Source reached but
  silent: neither page says whether pending items are returned outside date_from/date_to, or how a
  pending item's booking_date/value_date/transaction_date are filled. next_check 2027-03-10.
  Read: https://enablebanking.com/docs/api/reference/ (Enable Banking, undated). date_from: "Date to
  fetch transactions from (including the date, UTC timezone is assumed)". TransactionsFetchStrategy
  default: "Fetches transactions as requested by the user by passing the `date_from` and `date_to`
  parameters to an ASPSP." So date filtering is delegated to each bank, and behaviour for pending
  items may differ by bank; this is an inference, not a documented rule.
  Unverified lead, not used for any label: a search result attributed to the SpareBank 1 PSD2
  (Berlin Group) documentation a known issue that bookingStatus=both or pending always returns all
  pending items and that dateFrom, dateTo and limit do not filter them. The page fetched
  (https://psd2.soa.sparebank1.no/portal-sandbox/documentation) is a landing page and did not contain
  that text; its "Documentation" and "Release notes" subpages were not read.
- sb1.personal_client.pending_transactions: unreachable (https://developer.sparebank1.no/ and the
  Transactions API page https://developer.sparebank1.no/#/api/9858DA06FBC842699E8E73B280DAF422 are a
  script-rendered app; the fetch returned only the title. The official tutorials
  github.com/SpareBank1/sb1-personal-client-python-tutorial and github.com/SpareBank1/sb1-open-api-tutorial
  do not describe pending items or id fields.) Status unknown, label ?, checked_on left empty;
  next_check moved to 2027-01-10. Third-party client code on GitHub was found but is not a primary
  source. Read the portal in a browser, or inspect a synthetic/sandbox response, to settle this.

## 2026-12-10 — pin tax.text_tables.2026.{zip_sha256,zip_bytes,entry_name,entry_sha256,entry_bytes} (T009 placeholders)
Checked 2026-12-10 in a main session. The owner downloaded the zip with curl from the URL in
tax.text_tables.2026.url into `.cache/` (git-ignored; nothing from the file is committed). The
response was HTTP 200 with no redirect, content-type application/x-zip-compressed,
content-length 5573779, last-modified 2026-01-05. The file is byte-identical to the copy
inspected on 2026-12-09. Source: the file itself; no quote applies (binary data).
- tax.text_tables.2026.zip_sha256: unknown/? -> 7efc309a1a0b5a815956aa12bda7c373813649b747a56f5ea044faad2a3a3a39/V (sha256sum), status current.
- tax.text_tables.2026.zip_bytes: unknown/? -> 5573779/V (file size), status current.
- tax.text_tables.2026.entry_name: unknown/? -> alleTabelleneIEnFilTilSkatteetatenNo.txt/V (unzip -lv, one entry), status current.
- tax.text_tables.2026.entry_sha256: unknown/? -> 51f7d0de944f979e8faaf38b8aa55678de7ac167a2e9896860cfcd197647feca/V (sha256sum of unzip -p), status current.
- tax.text_tables.2026.entry_bytes: unknown/? -> 21275980/V (byte count of unzip -p, equal to unzip -lv), status current.
- Open question in src/store/SPEC.md answered: the download is not redirected and carries a
  content-length header (observed 2026-12-10).

## 2026-12-10 — reverify enable_banking.pending_date_range
Second pass today by a reverify-facts session with web access; it reads pages the first pass did not.
- enable_banking.pending_date_range: "unknown"/? -> "unknown"/?, status unknown. No file change
  (checked_on already 2026-12-10; next_check stays 2027-03-10). No primary source read today says
  whether PDNG items are returned outside date_from/date_to, or how a pending item's dates are filled.
  Read: https://enablebanking.com/docs/api/reference/ (Enable Banking, undated), full page incl.
  schemas. booking_date: "Booking date of the transaction on the account, i.e. the date at which the
  transaction has been recorded on books" (optional; value_date and transaction_date also optional).
  GET /accounts/{account_id}/transactions also takes transaction_status: "Filter transactions by
  provided status". TransactionsFetchStrategy default: "Fetches transactions as requested by the
  user by passing the `date_from` and `date_to` parameters to an ASPSP."; longest: "date_to is
  ignored in this strategy." Neither mentions status.
  Read: https://enablebanking.com/docs/faq/ (Enable Banking, undated). Silent on date ranges.
  Read: https://enablebanking.com/blog/2024/03/11/changelog-february-2024 (Enable Banking, 2024-03-11
  per URL). Quote: "the date_from and date_to parameters are handled in the same way as before."
  Silent on pending items.
  Read: https://enablebanking.com/blog/2024/10/29/how-to-sync-account-transactions-from-open-banking-apis-without-unique-transaction-ids
  (Enable Banking, 2024-10-29 per URL). Quote: "This algorithm synchronises only "accounted"
  transactions i.e. those with a status of BOOK in the Enable Banking API." Silent on pending items.
  Not read, so not used: search summaries of per-bank changelog lines (e.g. one bank's "invalid
  booking date values for pending transactions" removed) suggest that pending-item dates and fetching
  vary by bank. That fits the delegation to the ASPSP but does not make a rule.

## 2026-12-12 — reverify tax.withholding.amount_above_pay_rule
Checked 2026-12-12 by a reverify-facts session with web access. The fetch tool returns short quotes
only, so longer provisions appear as quoted fragments.
- tax.withholding.amount_above_pay_rule: unchanged (trekk is held back from the payment and limited
  to the cash paid, inferred)/L -> unchanged/L, status current. checked_on 2026-12-12, next_check
  2027-06-30 (no trigger).
  Source: https://lovdata.no/lov/2005-06-17-67/§5-10 (Finansdepartementet via Lovdata; law last
  amended LOV-2026-06-19-45, in force 2026-07-01; § 5-10 last amended by lov 22 June 2018 nr. 65).
  Quote § 5-10 (1): "Forskuddstrekket eller skattetrekket etter § 5-4 første ledd (kildeskatteordning)
  gjennomføres ved at arbeidsgiveren". § 5-10 (3): "så langt de kontante ytelser rekker." and "Er det
  ikke dekning for det samlede beregnede trekk i de kontante ytelsene".
  Also https://lovdata.no/dokument/SF/forskrift/2007-12-21-1766/%C2%A75-10-10 (Lovdata; regulation
  last amended FOR-2026-06-26-1385; FOR-2026-11-23-2460 pending, in force 2027-01-01). Quote
  § 5-10-10 (2): "men restlønnen ikke gir dekning for trekkbeløpet." "Trekkbeløp som i slike tilfeller
  ikke kan avkortes med det samme," ... "avkorte i annen lønn mv. etter at det er foretatt pliktig
  forskuddstrekk i denne." Not all of chapter 5 of the regulation was read (the fetch covered part of
  the page); no cap on withholding relative to cash pay was found in the part read.
  Supporting (secondary to the law): Skattebetalingshåndboken 2023, 5-10.3,
  https://www.skatteetaten.no/en/rettskilder/type/handboker/skattebetalingshandboken/gjeldende/kapittel-5.-forskuddstrekk-og-skattetrekk/ID-5-12.001/ID-5-12.004/
  (Skatteetaten, undated): "Forskuddstrekk og skattetrekk er gjennomført når trekkbeløpet er beregnet
  og holdt tilbake i oppgjøret med skattyteren." 5-10.2 (ID-5-12.003) and 5-10.3 were read; neither
  addresses a cash-only pay period where the table amount is above the pay.
  Label stays L: still no primary source states the rule for that case; the cap at the cash paid
  remains an inference.

## 2026-12-12 — reverify enable_banking.pending_date_range
Checked 2026-12-12 by a reverify-facts session with web access. The fetch tool returns short quotes
only.
- enable_banking.pending_date_range: "unknown"/? -> "unknown"/?, status unknown. checked_on
  2026-12-12, next_check stays 2027-03-10 (no trigger). Sources reached but silent: no primary
  source read today says whether PDNG items are returned outside date_from/date_to, which date
  field the range applies to, or how a pending item's dates are filled.
  Read: https://enablebanking.com/docs/api/reference/ (Enable Banking, undated), full page in two
  parts. date_from: "Date to fetch transactions from (including the date, UTC timezone is assumed)";
  date_to: "Date to fetch transactions to (including the date, UTC timezone is assumed)";
  transaction_status: "Filter transactions by provided status". TransactionsFetchStrategy default:
  "Fetches transactions as requested by the user by passing the `date_from` and `date_to` parameters
  to an ASPSP."; longest: "date_to is ignored in this strategy." booking_date: "Booking date of the
  transaction on the account, i.e. the date at which the transaction has been recorded on books"
  (optional). TransactionStatus PDNG: "Instant Balance Transaction (ISO20022 Expected)".
  Read: https://enablebanking.com/docs/markets/no/ (Enable Banking, undated). Silent on pending
  items, date ranges and history depth.
  Read: https://enablebanking.com/docs/tppapi/latest (Enable Banking, "Open Banking aggregation API
  v1", undated; older API, not the one the adapter uses), full page. dateFrom: "Initial date of the
  data range being requested"; dateTo: "Final date of the data range being requested". Silent on
  pending items.
  Not read in full: https://enablebanking.com/docs/core/0.16/ (Enable Banking core changelog, latest
  listed release 0.16.10, 2026-11-22). Only the first 100000 of about 456000 characters were read;
  that part holds no changelog entry text. Search summaries of per-bank lines there (for example
  some connectors defaulting a missing transaction status to "booked", one connector not supporting
  pending status) suggest pending handling varies by bank. Not used for any label; a per-bank
  changelog line would not settle a general rule in any case.

## 2026-12-12 — reverify sb1.personal_client.pending_transactions
Checked 2026-12-12 by a reverify-facts session with web access.
- sb1.personal_client.pending_transactions: unreachable (the primary source is not publicly
  readable). https://developer.sparebank1.no/#/api/9858DA06FBC842699E8E73B280DAF422 is a
  script-rendered app; the fetch again returned only the title "SpareBank 1 Developer Portal".
  https://developer.sparebank1.no/personlig-klient answers 302 to login.sparebank1.no (OAuth
  authorize); the login was not followed. A fetch of https://sparebank1.github.io/sb1fs/ (SpareBank 1
  "Fintech for Dummies" page) was not permitted in this session, so it was not read. Status unknown,
  label ?, value "unknown"; no file change (checked_on stays empty, next_check stays 2027-01-10).
  Not used for any label: third-party client code on GitHub (search summaries mention a
  reserved/booked distinction and an id that is not stable between sessions), and the SpareBank PSD2
  (Berlin Group) docs, which describe bookingStatus pending/booked for a different API (the PSD2 API
  for licensed third parties, not the personal client). To settle this, read the Transactions API
  page in a logged-in browser, or inspect a synthetic/sandbox response.

## 2026-12-12 — reverify due
A reverify-facts session with web access checked these on 2026-12-12. The fetch tool only returns
short quotes, so longer provisions appear as consecutive quoted fragments. regjeringen.no and
finanstilsynet.no could not be fetched in this session (permission not granted), so Lovdata was
the only source for the lending rules.
- enable_banking.api.base_url: "unknown"/? -> "https://api.enablebanking.com (https://api.tilisy.com
  is deprecated)"/V, status current. next_check 2027-06-12 for all V entries below.
  Source: https://enablebanking.com/docs/api/reference/ (Enable Banking, undated). Quote: production
  "https://api.enablebanking.com"; "https://api.tilisy.com" marked "(deprecated)".
- enable_banking.api.jwt_claims: "unknown"/? -> RS256, typ JWT, kid = application id, iss
  enablebanking.com, aud api.enablebanking.com, iat/exp, max TTL 86400 s/V, status current.
  Source: same page (undated). Quotes: "alg": "RS256"; "kid": "<application_id>"; "iss":
  "enablebanking.com"; "aud": "api.enablebanking.com"; "Maximum allowed time-to-live for token is
  86400 seconds (24 hours)." The page does not say what unit the timestamps use.
- enable_banking.api.auth_flow: "unknown"/? -> POST /auth, POST/GET/DELETE /sessions with fields/V,
  status current. Source: same page (undated). Quotes: StartAuthorizationRequest access "Scope of
  access to be request from ASPSP and to be confirmed by PSU" (required), state "Arbitrary string.
  Same string will be returned in query parameter when redirecting to the URL passed via
  redirect_url parameter" (required), psu_type required: false; url "URL to redirect PSU to";
  session_id "ID of the PSU session"; uid "Unique account identificator used for fetching account
  balances and transactions." (required: false); currency "Specifies the currency of the account";
  valid_until "This parameter specifies the date and time until which the authorised session remains
  valid."; DELETE "Delete session by session ID. PSU's bank consent will be closed automatically if
  possible". SessionStatus values: AUTHORIZED, CANCELLED, CLOSED, EXPIRED, INVALID,
  PENDING_AUTHORIZATION, RETURNED_FROM_BANK, REVOKED.
- enable_banking.api.transactions_endpoint: "unknown"/? -> path, inclusive UTC dates,
  continuation_key paging, seven status values, optional transaction_date/V, status current.
  Source: same page (undated). Quotes: date_from "Date to fetch transactions from (including the
  date, UTC timezone is assumed)"; date_to "Date to fetch transactions to (including the date, UTC
  timezone is assumed)"; continuation_key "Value to retrieve next page of transactions. Null if
  there are no more pages. Only valid in current session."; TransactionStatus "BOOK", "CNCL",
  "HOLD", "OTHR", "PDNG", "RJCT", "SCHD"; transaction_date (optional) "Date used for specific
  purposes:". The page does not say which date field date_from/date_to filter on (left as unknown in
  the value).
- enable_banking.api.amount_format: "unknown"/? -> decimal-string amount with currency, required
  CRDT/DBIT on transactions, sign not stated/V, status current. Source: same page (undated). Quotes:
  amount "Represented as a decimal number, using . (dot) as a decimal separator." "Allowed precision
  (number of digits after the decimal separator) varies depending on the currency."
  credit_debit_indicator (required: true) "Accounting flow of the transaction"; "CRDT": "Credit type
  transaction"; "DBIT": "Debit type transaction". The string type comes only from the examples
  ("1.23"). BalanceResource has no indicator field. The page does not say whether the amount can be
  signed.
- enable_banking.api.balances: "unknown"/? -> path, fields and twelve balance_type codes/V, status
  current. Source: same page (undated). Quotes: `GET /accounts/{account_id}/balances`; balance_type
  "Available balance type values"; reference_date "Reference date for the balance"; CLBD
  "(ISO20022 ClosingBooked) Accounting Balance"; ITAV "(ISO20022 InterimAvailable) Available balance
  calculated in the course of the day"; XPCD "(ISO20022 Expected) Instant Balance".
- enable_banking.api.error_responses: "unknown"/? -> ErrorResponse shape, ASPSP_RATE_LIMIT_EXCEEDED,
  EXPIRED/CLOSED/REVOKED_SESSION, Retry-After undocumented/V, status current. Sources: same page
  (undated) and https://enablebanking.com/docs/faq/ (Enable Banking, undated). Quotes: code "Error
  code, identical to the http response code"; error "Text error code"; "ASPSP_RATE_LIMIT_EXCEEDED":
  "ASPSP Rate limit exceeded"; "EXPIRED_SESSION": "Session is expired"; "CLOSED_SESSION": "Session
  is closed"; "REVOKED_SESSION": "Session is revoked". FAQ: "The 429 error most likely comes with the
  `ASPSP_RATE_LIMIT_EXCEEDED` error in the response body"; "So we recommend to continue data
  fetching after 6 hours." No Retry-After header is mentioned.
- enable_banking.access_limit_unit: "unknown"/? -> "unknown"/?, status unknown. checked_on
  2026-12-12, next_check 2027-03-12. The sources were reached but say nothing on this. FAQ (undated):
  "many ASPSPs have the limit of 4 times a day for data fetches when PSU (i.e. the end-user) is not
  online"; "Whether a data fetch is made in background or online is determined based on absence or
  presence of so-called PSU headers." Neither the FAQ nor the API reference says whether a "data
  fetch" is a request, a page, an endpoint per account or an account.
- lending.regulation.in_force: "unknown"/? -> utlånsforskriften FOR-2020-12-09-2648, in force
  2021-01-01, last amended FOR-2024-12-04-2925 (2024-12-31), no end date/V, status current.
  Source: https://lovdata.no/dokument/SF/forskrift/2020-12-09-2648 (Finansdepartementet via
  Lovdata; consolidated as of 2024-12-31). Quotes: "Forskrift om finansforetakenes utlånspraksis
  (utlånsforskriften)"; Hjemmel "LOV-2015-04-10-17-§1-7"; Sist endret "FOR-2024-12-04-2925 fra
  31.12.2024"; § 19 "Forskriften trer i kraft 1. januar 2021." Amending regulation
  https://lovdata.no/dokument/LTI/forskrift/2024-12-04-2925 (Kunngjort 04.12.2024): "Endringene trer
  i kraft 31. desember 2024." Neither page has a "gjelder til" date.
- lending.stress_test.rate_addition: "unknown"/? -> "3"/V, status current.
  lending.stress_test.minimum_rate: "unknown"/? -> "7"/V, status current.
  Source: https://lovdata.no/forskrift/2020-12-09-2648/§5 (Lovdata; § 5 amended by FOR-2022-12-09-2120
  and FOR-2024-12-04-2925). Quote § 5 (1): "Finansforetaket skal ikke yte lån dersom kunden ikke vil
  ha tilstrekkelige midler til å dekke normale utgifter til" "livsopphold ved en renteøkning på 3
  prosentpoeng på kundens samlede gjeld, men slik at finansforetaket uansett skal" "legge til grunn
  en rente på minst 7 prosent." The 2024 amendment replaced only "§ 5 annet og nytt tredje ledd".
- lending.stress_test.scope: "unknown"/? -> total debt; living costs; income and all relevant
  expenses; credit lines at full use; fixed-rate rule; student loans and co-borrowers unknown/V,
  status current. Source: same § 5 page. Quotes § 5 (2): "Vurderingen av kundens betjeningsevne skal
  være basert på kundens inntekt og alle relevante utgifter, herunder renter," "avdrag på lån og
  normale utgifter til livsopphold." "For rammekreditter skal full utnyttelse av samlede rammer
  ligge til grunn for vurderingen." § 5 (3): "Ved fastrentelån skal renteøkningen etter første ledd
  beregnes på grunnlag av det beløp som etter nedbetalingsplanen" "er utestående ved utløpet av
  fastrenteperioden." "Vurderingen av betjeningsevnen kan gjøres på grunnlag av kundens forventede
  inntekter og utgifter ved utløpet av" "fastrenteperioden."
- lending.debt_to_income.max_factor: "unknown"/? -> "5"/V, status current.
  lending.debt_to_income.debt_scope: "unknown"/? -> total debt; personinntekt or alminnelig inntekt
  before deductions; documented tax-free income; student loans and co-borrowers unknown/V, status
  current. Source: https://lovdata.no/forskrift/2020-12-09-2648/§6 (Lovdata; "Endret ved forskrift 9
  des 2022 nr. 2120 (i kraft 1 jan 2023)."). Quotes: "Finansforetaket skal ikke yte lån dersom
  kundens samlede gjeld overstiger fem ganger årsinntekt." "Med årsinntekt menes her personinntekten
  slik den er definert i skatteloven," "eventuelt alminnelig inntekt før minstefradrag og
  personfradrag." "Skattefri inntekt kan likevel medregnes dersom inntekten er dokumenterbar og stabil
  over tid."
- lending.loan_to_value.max_share: "unknown"/? -> "90"/V, status current, applies_from 2024-12-31.
  Source: https://lovdata.no/forskrift/2020-12-09-2648/§7 (Lovdata; § 7 (1) replaced by
  FOR-2024-12-04-2925, in force 2024-12-31). Quotes: "Nedbetalingslån med pant i bolig skal på
  innvilgelsestidspunktet ikke overstige 90 prosent" "av et forsvarlig verdigrunnlag for boligen, som
  ikke kan være høyere enn markedsverdi" "fastsatt ut fra en forsiktig vurdering." "Lån uten
  avdragsplikt (rammekreditter) skal på innvilgelsestidspunktet ikke overstige 60 prosent" "Alle lån
  med pant i boligen skal tas med i beregningen av belåningsgrad, herunder fellesgjeld i borettslag og
  boligsameier."
- Lending next_check 2027-06-12 (no trigger). Past changes were adopted in December, so check again
  before 2027-12. Not read and so not used: Finanstilsynet's guidance "Praksis for lån til
  forbrukere" (2024). It may say how student loans and co-borrowers' debt count; read it in a session
  where finanstilsynet.no can be fetched. Search snippets from regjeringen.no and finanstilsynet.no
  matched the values above, but no label rests on them.

## 2026-12-12 — reverify node.sqlite.stability
- node.sqlite.stability: "unknown"/? -> "1.2 - Release candidate"/V, status current. next_check
  2027-03-12 (no trigger; a v26 minor release can change the stability index).
  Source: https://nodejs.org/docs/v26.13.1/api/sqlite.html (Node.js project; page undated, v26.13.1
  released 2026-11-10 per https://nodejs.org/dist/index.json). Quote: "Stability: 1.2 - Release
  candidate." History: "v25.7.0 | SQLite is now a release candidate." "v23.4.0, v22.13.0 | SQLite is
  no longer behind `--experimental-sqlite` but still experimental." The same text appears in
  https://nodejs.org/docs/latest-v26.x/api/sqlite.html (v26.15.0, released 2026-12-07).
  Stability index (https://nodejs.org/docs/v26.13.1/api/documentation.html, undated): "1.2 - Release
  candidate. Experimental features at this stage are hopefully ready to become stable." "Experimental
  features may also emit a warning." Whether loading node:sqlite emits an ExperimentalWarning in 26.x
  is not stated; it stays [?].
  Busy timeout: constructor option "`timeout` ... The busy timeout in milliseconds. ... Default: `0`."
  ("v24.0.0, v22.16.0 | Add `timeout` option."). The docs do not mention PRAGMA busy_timeout or BEGIN
  IMMEDIATE; `exec()` "allows one or more SQL statements to be executed without returning any
  results." Both stay [?].
  Also found: DEP0210 (https://nodejs.org/docs/v26.13.1/api/deprecations.html), "v26.11.0 |
  Documentation-only deprecation." "`node:sqlite`'s `DatabaseSync` class was renamed to `Database`.
  `DatabaseSync` is kept as a deprecated alias. Use `Database` instead."

## 2026-12-13 — reverify enable_banking.pending_date_range sb1.personal_client.pending_transactions
Checked 2026-12-13 by a reverify-facts session with web access. The fetch tool returns short quotes
only, so longer sentences appear as quoted fragments.
- enable_banking.pending_date_range: "unknown"/? -> "unknown"/?, status unknown. checked_on
  2026-12-13, next_check stays 2027-03-10 (no trigger). The Enable Banking sources were reached but
  are still silent.
  Read: https://enablebanking.com/docs/api/reference/ (Enable Banking, undated), full page in two
  parts. date_from: "Date to fetch transactions from (including the date, UTC timezone is assumed)";
  TransactionsFetchStrategy default: "Fetches transactions as requested by the user by passing the
  `date_from` and `date_to` parameters to an ASPSP." and "If not date_to or date_from is passed, then
  meaningful defaults are used."; TransactionStatus PDNG: "Instant Balance Transaction (ISO20022
  Expected)". No sentence says which date field the range filters on, or whether PDNG items are
  returned outside the range.
  Read: https://enablebanking.com/docs/faq/ (Enable Banking, undated). Quote: "If the requested
  `date_from` – `date_to` range is unavailable, the API returns a `WRONG_TRANSACTIONS_PERIOD` error."
  Silent on pending items and date ranges.
  New primary lead, ASPSP-specific, not used for the label: the SpareBank 1 Open Banking (PSD2,
  Berlin Group) documentation https://psd2.soa.sparebank1.no/developer/docs/documentation (SpareBank 1,
  version table latest row 2.17.0, 22-Oct-2026), section "Known Issues". Quote: "GET
  /v1/accounts/{id}/transactions with bookingStatus=both or pending will always return all pending
  transactions." "dateFrom, dateTo and limit cannot be used to filter pending transactions."
  "Sandbox and card-account services is not affected by this issue." Account Transactions section:
  "Transactions on an account are grouped into pending and booked transactions." ... "certain
  properties of pending transactions may change between read requests." (the same paragraph,
  paraphrased by the fetch tool, says the transactionId of booked transactions can be expected to be
  stable). This describes one bank's PSD2 API as a known issue. It does not say whether Enable
  Banking passes such items through or filters them, so the general fact stays unknown. Release notes
  https://psd2.soa.sparebank1.no/developer/docs/release-notes were read; no entry mentions dateFrom,
  dateTo or pending transactions.
- sb1.personal_client.pending_transactions: unreachable (the primary source is not publicly
  readable). https://developer.sparebank1.no/#/documentation/gettingstarted again returned only the
  title "SpareBank 1 Developer Portal" (script-rendered app). No file change: status unknown,
  label ?, value "unknown", checked_on stays empty, next_check stays 2027-01-10. The SpareBank 1 PSD2
  documentation above covers the PSD2 API for licensed third parties, not the personal client, and
  is not used here. Third-party client code on GitHub (search summaries mention a reserved/booked
  status and an id that is not stable between sessions) is not a primary source and is not used.
  To settle this, read the Transactions API page in a logged-in browser, or inspect a synthetic or
  sandbox response.

## 2026-12-13 — reverify node.sqlite.stability tax.withholding.amount_above_pay_rule
Checked 2026-12-13 by a reverify-facts session with web access. The fetch tool returns short quotes
only, so longer provisions appear as consecutive quoted fragments.
- node.sqlite.stability: "1.2 - Release candidate"/V -> "1.2 - Release candidate"/V (confirmed),
  status current. checked_on 2026-12-13, next_check 2027-03-13 (no trigger; a v26 minor release can
  change the stability index).
  Source: https://nodejs.org/docs/v26.13.1/api/sqlite.html (OpenJS Foundation / Node.js project;
  page undated, v26.13.1 released 2026-11-10 per https://nodejs.org/dist/index.json). Quote:
  "Stability: 1.2 - Release candidate." History: "v25.7.0 | SQLite is now a release candidate."
  "v23.4.0, v22.13.0 | SQLite is no longer behind `--experimental-sqlite` but still experimental."
  Same Stability line and history in https://nodejs.org/docs/latest-v26.x/api/sqlite.html (header
  "Node.js v26.15.0 Documentation"; v26.15.0 released 2026-12-07, still the latest v26 per
  dist/index.json). The first 100000 characters of each page were read; no ExperimentalWarning is
  mentioned there, so whether one is emitted stays [?].
- tax.withholding.amount_above_pay_rule: unchanged (trekk is held back from the payment and limited
  to the cash paid, inferred)/L -> unchanged/L, status current. checked_on 2026-12-13, next_check
  2027-06-30 (no trigger).
  Source: https://lovdata.no/lov/2005-06-17-67/§5-10 (Finansdepartementet via Lovdata; law "Sist
  endret" LOV-2026-06-19-45 fra 01.07.2026; § 5-10 last amended by lov 22 June 2018 nr. 65).
  Quote § 5-10 (1): "beregner trekkbeløpet og holder dette tilbake i oppgjøret med skattyteren."
  § 5-10 (3): "Når skattyteren mottar naturalytelser, skal arbeidsgiveren gjennomføre forskuddstrekk
  eller skattetrekk" "så langt de kontante ytelser rekker." "Er det ikke dekning for det samlede
  beregnede trekk i de kontante ytelsene, plikter arbeidsgiveren straks å melde fra" "om forholdet
  til skattekontoret."
  Also https://lovdata.no/dokument/SF/forskrift/2007-12-21-1766/%C2%A75-10-10 (Lovdata; "Sist endret"
  FOR-2026-06-26-1385). Quote § 5-10-10 (2): "På samme måte skal forskuddstrekk foretas i den samlede
  forskudds- og restlønn" "når lønnsoppgjøret blir foretatt til forutsatt tid, men restlønnen ikke
  gir dekning for trekkbeløpet." "Trekkbeløp som i slike tilfeller ikke kan avkortes med det samme,
  kan arbeidsgiveren så snart det er adgang til det," "avkorte i annen lønn mv. etter at det er
  foretatt pliktig forskuddstrekk i denne." §§ 5-10-1 to 5-10-4 were in the part read (characters
  100000-200000); § 5-10-1 (1) limits table withholding to pay for the income year ("skal
  forskuddstrekket beregnes etter tabell, men bare i lønn eller annen godtgjørelse") and bars a second
  table deduction for the same period, but no sentence caps table withholding at the cash pay of the
  period. A search restricted to skatteetaten.no, lovdata.no and regjeringen.no found nothing new
  on a cash-only pay period where the table amount is above the pay.
  Label stays L: the cap at the cash paid is still an inference, not a stated rule.

## 2026-12-13 — reverify enable_banking.pending_date_range sb1.personal_client.pending_transactions enable_banking.access_limit_unit enable_banking.consent_length_per_bank tax.withholding.amount_above_pay_rule
Checked 2026-12-13 by a reverify-facts session with web access. The fetch tool returns short quotes
only, so longer sentences appear as quoted fragments.
- enable_banking.consent_length_per_bank: "unknown"/? -> set per ASPSP via maximum_consent_validity
  (seconds), valid_until capped at now + that value, 180 days for most ASPSPs/V, status current.
  checked_on 2026-12-13, next_check 2027-06-13 (no trigger).
  Source: https://enablebanking.com/docs/faq/ (Enable Banking, undated). Quotes: "The maximum value
  you can set for `valid_until` is dictated by the ASPSP"; "For the majority of ASPSPs, this value
  corresponds to 180 days."; "The PSU consent only needs to be renewed once the `valid_until`
  date-time is reached."; "In certain cases, sessions (consents) may expire prematurely before the
  `valid_until` timestamp is reached."
  Source: https://enablebanking.com/docs/api/reference/ (Enable Banking, undated). Quotes: ASPSPData
  maximum_consent_validity (integer): "Maximum consent validity which bank supports in seconds";
  Access.valid_until: "provided in seconds for each ASPSP in response to the GET /aspsps request" and
  "cannot exceed the date and time, calculated as "now" + `maximum_consent_validity`". The example
  value 15552000 is 180 days. The value for any given bank is not in the docs; it is read from
  GET /aspsps at link time. Search summaries of Enable Banking's core changelog mention banks with
  shorter limits; that changelog was not read and is not used.
- enable_banking.access_limit_unit: "unknown"/? -> "unknown"/?, status unknown. checked_on
  2026-12-13, next_check 2027-03-13 (no trigger). Sources reached, still silent.
  FAQ (undated): "many ASPSPs have the limit of 4 times a day for data fetches when PSU" [is not
  online]; "Whether a data fetch is made in background or online is determined based on absence or
  presence of so-called PSU headers." API reference (undated), full page in two parts:
  ASPSP_RATE_LIMIT_EXCEEDED "ASPSP Rate limit exceeded"; TransactionsFetchStrategy longest "This
  strategy may use extra ASPSP calls." This hints that ASPSP calls are what counts, but no sentence
  defines a data fetch as a request, a page, an endpoint per account or an account, so the label
  stays ?.
- enable_banking.pending_date_range: "unknown"/? -> "unknown"/?, status unknown. No file change
  (checked_on already 2026-12-13, next_check 2027-03-10). Same two pages, read in full today.
  date_from: "Date to fetch transactions from (including the date, UTC timezone is assumed)";
  default strategy: "Fetches transactions as requested by the user by passing the `date_from` and
  `date_to` parameters to an ASPSP."; PDNG: "Instant Balance Transaction (ISO20022 Expected)". No
  sentence says which date field the range filters on or whether PDNG items outside the range are
  returned.
- sb1.personal_client.pending_transactions: unreachable (https://developer.sparebank1.no/ returns
  only the title "SpareBank 1 Developer Portal", script-rendered). No file change: value "unknown",
  status unknown, label ?, checked_on stays empty, next_check stays 2027-01-10. The official
  SpareBank1 GitHub tutorials (sb1-personal-client-python-tutorial, sb1-open-api-tutorial) were read
  and say nothing about pending or reserved items. Third-party client code found by search is not a
  primary source and is not used.
- tax.withholding.amount_above_pay_rule: unchanged/L -> unchanged/L, status current. No file change
  (checked_on already 2026-12-13, next_check 2027-06-30).
  Source: https://lovdata.no/lov/2005-06-17-67/§5-10 (Finansdepartementet via Lovdata; law "Sist
  endret" LOV-2026-06-19-45 fra 01.07.2026; § 5-10 last amended by lov 22 June 2018 nr. 65). Quote
  § 5-10 (3): "Når skattyteren mottar naturalytelser, skal arbeidsgiveren gjennomføre forskuddstrekk
  eller skattetrekk" "så langt de kontante ytelser rekker." No sentence caps table withholding at the
  cash pay of a period. Skattebetalingsforskriften "Sist endret" is still FOR-2026-06-26-1385; § 5-10-10
  was not re-read in this pass (it lies beyond the part fetched). Skattebetalingshåndboken
  (https://oppslag.rettskilder.skatteetaten.no/..., Skatteetaten) could not be fetched (the tool was
  not permitted for that host); read it in a later session for a stated rule that could allow V.

## 2026-12-15 — reverify due
Checked 2026-12-15 by a reverify-facts session with web access. stortinget.no and regjeringen.no
could not be fetched (permission not granted); search summaries of their pages were not used for any
value or label.
- tax.card.2027.delivery: "Expected mid-December 2026"/L -> "Available from 2026-12-15"/V, status
  current. next_check null (the event has happened).
  Source: https://www.skatteetaten.no/press/nyhetsrommet/na-kommer-skattekortet-for-2027-dette-bestemmer-hvor-mye-skatt-du-trekkes-neste-ar/
  (Skatteetaten, "Publisert: 15.12.2026"). Quote: "I dag får 4,4 millioner nordmenn beskjed om at
  skattekortet for 2027 er tilgjengelig."
- tax.2027.vote_date: "2026-12-14"/U -> unchanged/U, status current; not confirmed, so checked_on
  stays 2026-12-05. next_check 2026-12-17. The Storting's own pages were unreachable (see above).
  https://lovdata.no/register/stortingsvedtak?year=2026 (Lovdata, undated) was read. Quote: "0 treff",
  "Ingen dokumenter å vise". The first two pages of https://lovdata.no/register/lovtidend (newest
  entry 15.12.2026 kl. 16.10) showed no skattevedtak either. This does not show that the vote did
  not take place, only that the decision was not found there.
- data/tax/2027.json: status proposal -> proposal (adoption not confirmed). next_check 2026-12-17.
  checked_on stays 2026-12-05 because not every value was re-checked. pending_changes not applied.
  Skatteetaten's rate pages for trinnskatt, trygdeavgift and personfradrag (skatteetaten.no/satser/,
  undated) offer years up to 2026 only, and "Forskuddsutskrivingen 2027" at the URL pattern of the
  2026 edition returned HTTP 404.
  Source for the lines below: Konstanter.java for 2027 in https://github.com/Skatteetaten/trekktabell
  (Skatteetaten), commit 42814eb, 2026-11-10 per the commit history:
  https://github.com/Skatteetaten/trekktabell/blob/42814eb/src/main/java/no/skatteetaten/fastsetting/formueinntekt/forskudd/trekkrutine2027/Konstanter.java
  - standard_deduction_wages.rate: unknown/? -> "46"/L. Quote: "MINSTE_FRAD_PROSENT = prosent(46.0)".
  - national_insurance_wages.floor: unknown/? -> 99650/L. Quote: "AVG_FRI_TRYGDEAVGIFT = 99_650L".
  - national_insurance_wages.cap_share_above_floor: unknown/? -> "25"/L. Quote:
    "TRYGDE_PROSENT = prosent(25.0)".
  - bracket_tax[0..4].rate: unknown/? -> "1.7", "4.0", "13.7", "16.8", "17.8"/L. Quotes:
    "PROSENT_TRINN1 = prosent(1.7)", "PROSENT_TRINN2 = prosent(4.0)", "PROSENT_TRINN3 =
    prosent(13.7)", "PROSENT_TRINN4 = prosent(16.8)", "PROSENT_TRINN5 = prosent(17.8)".
  - Label L, not V: the code does not say that it holds the government proposal. That is inferred
    from the date and from its match with the proposal values already in the file.
  - Same values in that commit, labels unchanged: personal_allowance ("PERSONFRADRAG = 120_180L"),
    standard_deduction_wages.max ("MAX_MINSTE_FRADRAG = 99_550L"), national_insurance_wages.rate
    ("HOY_TRYGDEAVG_PROSENT = prosent(7.4)"), the five bracket thresholds (235_150, 331_050, 754_050,
    1_019_300, 1_525_900), ordinary_income rates (22.0 and 18.5) and finnmark_deduction (45 000,
    derived: "PERSONFRADRAG_FINNMARK = 165_180" minus 120_180).
  - pending_changes: unchanged/L. Commit b704613 ("SPAP-55902 oppdatere satser etter budsjettavtale",
    2026-12-02) makes the same four changes: personfradrag 121_155, trygdeavgift 7.5, bracket 4 16.9,
    bracket 5 17.9. Master (f61c496, 2026-12-07) holds the same values. They predate the vote, so
    they do not show adoption.
  - Not re-checked: commuting (three values), ips_max, union_fees_max (still unknown/?).

## 2026-12-15 — reverify lending.total_debt.student_loans_and_joint_debt
Checked 2026-12-15 by a reverify-facts session with web access. finanstilsynet.no and regjeringen.no
could not be fetched (permission not granted); search summaries of their pages were not used for the
value or label.
- lending.total_debt.student_loans_and_joint_debt: "unknown"/? -> "unknown"/?, status unknown.
  checked_on stays empty because the current guidance was not read. next_check 2026-12-22 (no trigger).
  - Unreachable, to read next: Finanstilsynet's guidance "Praksis for lån til forbrukere"
    (https://www.finanstilsynet.no/contentassets/92f054dcf46040a1990e6c20c7133a55/praksis-for-lan-til-forbrukere2.pdf)
    and its guide to the 2026 mortgage survey
    (https://www.finanstilsynet.no/contentassets/8fa0752cf0dd43c38497c59d24177f6a/veiledning_boliglansundersokelsen_2026.pdf).
  - Current regulation, read and still silent on all three questions:
    https://lovdata.no/dokument/SF/forskrift/2020-12-09-2648 (Finansdepartementet via Lovdata, last
    amended by FOR-2024-12-04-2925, in force 2024-12-31). Quote § 6: "Finansforetaket skal ikke yte lån
    dersom kundens samlede gjeld overstiger fem ganger årsinntekt." Quote § 5, stress test only: "For
    rammekreditter skal full utnyttelse av samlede rammer ligge til grunn for vurderingen."
  - Background only, two circulars on the earlier regulations (read in full). Whether the current
    guidance says the same was not checked, so they support no label here. Neither names student loans.
    - Credit lines: https://lovdata.no/static/RFT/rft-2019-0005.pdf (Finanstilsynet via Lovdata,
      rundskriv 5/2019, 2019-04-25; on the consumer loan regulation that applied to 2020-12-31). Quote:
      "Også ved beregningen av kundens gjeldsgrad skal finansforetaket legge til grunn samlet
      utnyttelse av rammekreditter, herunder kredittkortavtaler."
    - Co-borrowers: https://lovdata.no/static/RFT/rft-2019-0013.pdf (Finanstilsynet via Lovdata,
      rundskriv 13/2019, 2019-12-20; on the mortgage regulation in force from 2020-01-01). Quotes:
      "dersom det er flere låntakere (medlåntakere) i et låneforhold, er forskriften ikke til hinder
      for å se låntakernes økonomi samlet i vurderingen av betjeningsevne og gjeldsgrad"; "Bankene må
      imidlertid uansett gjøre en selvstendig forsvarlighetsvurdering av låntakerne hver for seg." It
      does not say how debt shared with someone outside the application is counted.

## 2026-12-16 — reverify due
Checked 2026-12-16 by a reverify-facts session with web access. The fetch tool returns short quotes
only. Two sources were new since the last check: the 2027 text tables, and the 2027 period factors in
the trekktabell README (the README was seen on 2026-12-09 but not used).
- tax.trekktabell.2027_available: "true"/V -> "true"/V (confirmed), status current. next_check
  2026-12-23 (trigger: weekly in December).
  Source: https://github.com/Skatteetaten/trekktabell/commits/master (Skatteetaten). The newest commit
  is still f61c496, 2026-12-07, "Pull request #24: SPAP-50441 SPAP-49750 Trekkrutine 2027"; no rate
  update since. Quote (Readme.md on master): "Disse java-klassene beregner tabelltrekk for
  inntektsåret 2027."
- tax.withholding.text_table_format: unchanged/V, status current. next_check 2027-01-15.
  Source: https://www.skatteetaten.no/satser/trekktabeller-i-tekstformat/ (Skatteetaten, undated),
  read for 2026 and 2027. Both years give the same five columns: table number 4 positions, period 1
  (codes 1-7), table type 1 (0 wages), basis 6, amount 6. The page states no unit for the amounts, so
  that part stays unknown. The details counted from the 2026 file (lines, encoding, order) were not
  re-counted; the 2026 zip URL is unchanged.
  New: the 2027 tables are published. Quote: "Trekktabellene for 2027 er lagt ut samlet i én tekstfil
  som inneholder alle tabellene." URL:
  https://www.skatteetaten.no/contentassets/5d37a483d48a48b09e037e53c8244400/alletabelleneienfiltilskatteetatenno2027.zip
  (fetched: application/x-zip-compressed, about 5.4 MB, first entry
  alleTabelleneIEnFilTilSkatteetatenNo.txt). The content was not inspected, so it is not known
  whether the 2027 lines follow the 2026 layout, steps and highest lines. No fact id exists for this URL.
- tax.withholding.periods: seven period types and choice rules, periods per year unknown/V -> same,
  plus the 2027 factors/V, status current. next_check 2027-01-15.
  Sources: the text-table page above (codes 1-7, both years); Forskuddsutskrivingen 2026
  (https://www.skatteetaten.no/rettskilder/type/uttalelser/uttalelser/forskuddsutskrivingen-2026/,
  Skatteetaten, 2025-12-15), quote: "Trekktabeller for lønnstakere finnes i måneds-, 14 dagers-,
  ukes-, 4-, 3-, 2- og 1-dagstabell."; skattebetalingsforskriften § 5-10-2 (1)
  (https://lovdata.no/dokument/SF/forskrift/2007-12-21-1766/KAPITTEL_2-2, Lovdata, last amended
  FOR-2026-06-26-1385), letters a-g read and unchanged, quote: "I lønn for 5 til 10 dager skal det
  trekkes etter uketabellen."
  2027 factors: https://github.com/Skatteetaten/trekktabell/blob/f61c496/Readme.md (Skatteetaten,
  2026-12-07). Table "Normaltabeller 8000-8400, 9010-9400", columns Periode, tilAarsloennFaktor,
  trekkperiode; rows "1_MAANED | 12.144 | 10.5", "14_DAGER | 26.312 | 22.75", "1_UKE | 52.624 | 45.5",
  "4_DAGER | 65.78 | 56.875", "3_DAGER | 87.707 | 75.833", "2_DAGER | 131.56 | 113.75", "1_DAG |
  263.12 | 227.5". The special tables have their own rows there. The README gives no factors for 2026
  and says the assumptions were adjusted ("Internlogikken har blitt justert til å være tilpasset
  gjennomsnittlig lønnsmottaker."), so the 2027 factors must not be used for 2026.
- tax.withholding.calculation_method.2026: unchanged/V, status current. next_check 2027-01-15.
  Source: Forskuddsutskrivingen 2026 (URL above, 2025-12-15), read in full in two parts. Quotes: "Det
  er i alle trekktabellene tatt hensyn til minstefradrag og personfradrag."; "Det er innarbeidet
  trygdeavgift mellomsats og trekkfritak i 1,5 måneder."; "Eventuell formueskatt er omberegnet til
  inntektstillegg." Annualisation and period factors for 2026 were not found there or in the 2026
  README (commit 155f8df); they stay unknown.
- tax.withholding.income_bands.2026: unchanged/V, status current. The value comes from the 2026 file,
  which was not re-read, so checked_on stays 2026-12-09; only next_check moved, to 2027-01-15. No rule
  for an income between two lines or below the first line was found on the text-table page, in
  Forskuddsutskrivingen 2026, in §§ 5-10-1 and 5-10-2 or on Skatteetaten's employer page
  https://www.skatteetaten.no/en/business-and-organisation/employer/tax-deduction-cards-and-tax-deductions/how-to-deduct-the-correct-amount-of-tax/
  (undated). That part stays unknown.
- tax.withholding.rounding: unchanged/V, status current. next_check 2027-01-15.
  Source: skattebetalingsforskriften (Lovdata URL above, last amended FOR-2026-06-26-1385). Quotes:
  § 5-5-4 "Trekkbeløpet skal rundes av nedover til nærmeste hele krone."; § 5-10-4 "Ved gjennomføring
  av prosenttrekk skal beregningsgrunnlaget rundes av nedover til nærmeste hele krone." No published
  rule on intermediate rounding in the table calculation or on half tax was found; still unknown.
- tax.withholding.above_table_rule.2026: unchanged/V, status current. next_check 2027-01-15.
  Source: https://github.com/Skatteetaten/trekktabell/blob/155f8df/Readme.md (Skatteetaten,
  2025-12-07). Quotes: "Vi fjerner nå bruken av overskytende prosent"; "Denne bør uansett ikke
  benyttes på beløp som tilsvarer en årsinntekt lavere enn det høyeste trinnet på trinnskatten, for
  2026 1 467 200." The highest lines of the 2026 file were not re-read. What an employer withholds
  above the highest line was not found in any source read today; still unknown.
- Not available or not fully read: "Forskuddsutskrivingen 2027" at the URL pattern of the 2026 edition
  returned HTTP 404. Skatteetaten's table lookup (https://trekktabell.formueinntekt.skatt.skatteetaten.no/)
  returned only its title. Skattebetalingshåndboken
  (https://oppslag.rettskilder.skatteetaten.no/rettskilder2/type/handboker/skattebetalingshandboken/gjeldende/SKTB_ID-5-0.001)
  was fetched, but the tool reported the text as truncated; nothing on the unknown parts was found in
  what was read. Characters 200000 onwards of the Lovdata chapter were not read.

## 2026-12-17 — reverify data/tax/2027.json, tax.2027.vote_date
Checked 2026-12-17 by a reverify-facts session with web access. stortinget.no and regjeringen.no
could not be fetched (permission not granted). Search summaries of their pages, which said the
vote took place on 2026-12-14, were not used for any value or label.
- tax.2027.vote_date: "2026-12-14"/U -> unchanged/U, status current. Still not confirmed, so
  checked_on stays 2026-12-05. next_check 2026-12-21.
  https://lovdata.no/register/stortingsvedtak?year=2026 (Lovdata, undated) was read today. Quote:
  "0 treff", "Ingen dokumenter å vise". The first page of https://lovdata.no/register/lovtidend
  (newest entry "Kunngjort 16.12.2026 kl. 16.40") showed no Stortingsvedtak. Neither shows that the
  vote did not take place.
- data/tax/2027.json: status proposal -> proposal (adoption not confirmed). Values and labels
  unchanged. pending_changes not applied and stays L. checked_on stays 2026-12-05 because commuting,
  ips_max and union_fees_max were not re-checked. next_check 2026-12-21. Only _comment changed.
  - New source: https://www.skatteetaten.no/rettskilder/type/uttalelser/uttalelser/forskuddsutskrivningen-for-2027
    (Skatteetaten, "Avgitt 16.12.2026"; note the spelling, the URL pattern of the 2026 edition gives
    404). It cites Prop. 1 LS, Innst. 3 S and Innst. 4 L (2026–2027) and refers to "Skattesatser
    2027 på regjeringen.no". It gives no rates and does not say the decisions were adopted.
  - https://www.skatteetaten.no/satser/trinnskatt/?year=2027 (Skatteetaten, undated; 2027 was not
    offered on 2026-12-15). Quotes: "Inntekten mellom 0 – 235 150 kroner" "Ingen trinnskatt";
    "Inntekten mellom 235 151 – 331 050 kroner" "1,7 % trinnskatt"; "Inntekten mellom 331 051 –
    754 050 kroner" "4,0 % trinnskatt"; "Inntekten mellom 754 051 – 1 019 300 kroner" "13,7 %
    trinnskatt"; "Inntekten mellom 1 019 301 – 1 525 900 kroner" "16,9 % trinnskatt"; "Inntekten fra
    og med 1 525 901 kroner" "17,9 % trinnskatt". The year parameter works: ?year=2026 shows the
    2026 table (226 100 to 1 467 200, 16,8 % and 17,8 %).
  - https://www.skatteetaten.no/satser/trygdeavgift/?year=2027 (Skatteetaten, undated). Quotes:
    "Lønnsinntekt, sykepenger osv." "7,5 %"; "Nedre grense i personinntekten / grunnlaget" "99 650
    kr"; "Avgiften utgjør aldri mer enn 25 prosent av den delen av personinntekten/grunnlaget som
    overstiger".
  - These values match pending_changes (trinn 4 and 5 +0.1, trygdeavgift 7.5) and the file's
    thresholds, floor and 25 percent. No label was upgraded: the pages are undated and do not say
    whether the values are proposed or adopted.
  - Not yet on Skatteetaten for 2027: personfradrag and minstefradrag (year selector ends at 2026;
    personfradrag 2026 shows "114 540 kroner", minstefradrag 2026 "46 %" and "95 700 kr", both 2026
    values). https://www.skatteetaten.no/satser/reisefradrag/?year=2027 returned HTTP 404.
  - Not re-checked: commuting (three values), ips_max, union_fees_max (still unknown/?).

## 2026-12-19 — reverify due
Checked 2026-12-19 by a reverify-facts session with web access. The live API docs are undated, so the
facts rest on the source and docs at tag v26.12.0 of https://github.com/actualbudget/actual (Actual
Budget; release post https://actualbudget.org/blog/release-26.12.0 dated 2026-12-01; npm `latest` of
@actual-app/api is "26.12.0"). Code was read through a fetch tool that gives short quotes and
summaries; nothing was run. Paths below are under packages/loot-core/src/server/ unless stated.
next_check for all five: 2027-03-19.
- actual.api.imported_id: "unknown"/? -> can be chosen, stored and returned unchanged, no limit found/V,
  status current.
  Source: aql/schema-helpers.ts, aql/schema/index.ts, accounts/sync.ts (2026-12-01). Quotes: schema
  "imported_id: f('string')," and "imported_id: 'financial_id',"; string conversion falls to "default:"
  "return value;"; addTransactions inserts "...trans,". Docs
  (https://actualbudget.org/docs/api/reference, undated): "A unique id usually given by the bank, if
  importing. Use this to avoid duplicate transactions." No documented maximum length was found.
- actual.api.import_matching: "unknown"/? -> importTransactions matches by imported_id, then by amount
  within 7 days; addTransactions does not match; rules run in both/V, status current.
  Source: accounts/sync.ts (2026-12-01). Quotes: "WHERE imported_id = ? AND account = ?";
  "strictIdChecking = true,"; "(imported_id IS NULL OR ? IS NULL)"; "AND date >= ? AND date <= ? AND
  amount = ?"; "monthUtils.subDays(trans.date, 7)"; "// matching: it just find the first transaction that
  hasn't been"; in addTransactions "const trans = await runRules(originalTrans, accountsMap);".
  accounts/app.ts passes only isPreview, defaultCleared, reimportDeleted and payeeNameNormalization.
  Docs at the tag (packages/docs/docs/api/reference.md): "This method does **not** avoid duplicates.";
  "if `false`, they will be skipped (defaults to `true` for backward compatibility)".
  Conflict: the docs say "Use `addTransactions` instead for adding raw transactions without
  post-processing.", but the code runs rules there. The code was followed.
- actual.api.transfer_side_effects: "unknown"/? -> update changes the other side's amount, notes and
  payee but not date or cleared; delete removes it unless it is part of a split/V, status current.
  Source: transactions/transfer.ts (2026-12-01). Quotes: "amount: -transaction.amount,"; "await
  db.deleteTransaction({ id: transaction.transfer_id });"; "If it's a child transaction, we don't delete
  it because that would invalidate the whole split transaction." transactions/app.ts and
  transactions/index.ts: "runTransfers = true,". The docs do not describe this.
- actual.api.local_budget_copy: "unknown"/? -> unencrypted copy on disk under dataDir, kept after
  shutdown/V, status current.
  Source: cloud-storage.ts (2026-12-01). Quotes: "buffer = await encryption.decrypt(buffer,
  fileData.encryptMeta);"; "await fs.writeFile(fs.join(budgetDir, 'db.sqlite'), dbContent);". Docs at the
  tag: "Budget data will be cached locally here, in subdirectories for each file."; "`dataDir` defaults to
  the current working directory in Node.js"; getting-started/sync.md: "Data on your local device is still
  unencrypted." budgetfiles/app.ts: closing a budget removes no files. In-memory use: nothing found.
- actual.api.version_compatibility: "unknown"/? -> no version comparison on connecting; the budget file's
  migrations are checked/V, status current. Whether the releases must match, and whether syncing works in
  every combination, stays unknown.
  Source: migrate/migrations.ts (2026-12-01). Quotes: "A database containing unknown applied ids from that
  era was touched by a newer release" "— and is still safe to open."; "if (unknownIds.some(id => id <=
  ADDITIVE_ONLY_CUTOFF)) {". Docs at the tag, `out-of-sync-migrations`: "The budget file is damaged or from
  a version too old to open. Files from a newer Actual open fine." main.ts, get-server-version:
  "version = info.build.version;". Search extracts from other projects reported this error with API
  releases older than the app; not a primary source, so only [U] in notes.

## 2026-12-19 — reverify due (T049 placeholders)
Checked 2026-12-19 by a reverify-facts session with web access. The facts rest on the source and docs at
tag v26.12.0 of https://github.com/actualbudget/actual (Actual Budget; release post
https://actualbudget.org/blog/release-26.12.0 dated "December 1, 2026"). Files were read through a fetch
tool that gives short quotes and summaries, so statements that something is absent rest on its summary.
Nothing was installed or run. Paths are under packages/loot-core/src/ unless stated. next_check for all
six: 2027-03-19.
- actual.api.api_key_login: "unknown"/? -> passed to init as sessionToken; budget keys added in 26.12.0/V,
  status current.
  Source: packages/docs/docs/api/index.md (2026-12-01). Quotes: "Pass the key as `sessionToken` when
  connecting:"; "you can generate budget-scoped API keys rather than providing your password." Release post:
  "Add server support for creating and revoking API keys for individual budgets" (#9343). server/main.ts:
  "if ('sessionToken' in config && config.sessionToken) {". packages/sync-server/src/app-sync.ts accepts
  keys on five routes (list, info, download, sync, user-get-key) and checks `apiKeyFileIds`; upload,
  reset, rename and delete use the session check. app-api-keys.ts: only permission "bank-sync-global"; no
  expiry field. accounts/password.js: "DELETE FROM api_keys WHERE user_id IN (SELECT id FROM users WHERE
  user_name = '')". Upload problem [L], put together from several files: budgetfiles/app.ts "await
  cloudStorage.possiblyUpload();", util/validate-user.ts 'token-not-found', cloud-storage.ts "await
  asyncStorage.removeItem('user-token');" and "lastUploaded: monthUtils.currentDay(),".
- actual.api.sync_behaviour: "unknown"/? -> automatic sync about 1 second after a write; sync() rejects on
  failure; shutdown syncs and ignores a failure/V, status current.
  Source: server/sync/index.ts (2026-12-01). Quotes: "const FULL_SYNC_DELAY = 1000;"; "syncTimeout =
  setTimeout(fullSync, FULL_SYNC_DELAY);"; "return { error: { message: e.message, reason: e.reason, meta:
  e.meta } };". server/api.ts, api/sync: "throw withErrorCode(new Error(getSyncError(result.error.reason,
  id, result.error.meta)),". packages/api/index.ts, shutdown: "await internal.send('sync');" inside a try
  whose catch only says "// most likely that no budget is loaded, so the sync failed".
- actual.api.error_codes: "unknown"/? -> rejected Error, usually with a code; codes listed in the value/V,
  status current.
  Source: packages/docs/docs/api/index.md (2026-12-01). Quotes: "The session token given to init is
  invalid or has expired." (token-expired); "The budget file is end-to-end encrypted, and no encryption
  password was given." (missing-key); "The budget file could not be decrypted — the encryption password is
  wrong." (decrypt-failure); "Other errors may only carry a message, so always keep a fallback."
  server/api.ts, api/download-budget: network-failure, budget-not-found and missing-key. shared/errors.ts:
  "Budget "${id}" not found." server/sync/index.ts builds invalid-schema errors with sql and params.
- actual.api.console_output: "unknown"/? -> prints by default, can hold budget data; verbose: false stops
  info, log and debug but not warnings and errors/V, status current.
  Source: platform/server/log/index.ts (2026-12-01). Quotes: "let verboseMode = true;"; "if (verboseMode)
  {"; warn and error have no such check. server/main.ts: "setVerboseMode(config.verbose)", before storage
  and login. server/sync/index.ts: "logger.info(JSON.stringify(messages))". server/post.ts logs the URL,
  request data and response of a failed call. Not every file was read.
- actual.api.node_runtime: "unknown"/? -> Node.js 22 or newer; native code through better-sqlite3, prebuilt,
  no install script/V, status current.
  Source: packages/api/package.json (2026-12-01). Quotes: "engines": { "node": ">=22" };
  "better-sqlite3": "^13.0.3". packages/api/validateNodeVersion.ts: "if (!satisfies(nodeVersion,
  minimumNodeVersion)) {". https://registry.npmjs.org/better-sqlite3/13.0.3 (undated): "gypfile":false, no
  install script. https://github.com/WiseLibs/better-sqlite3 at v13.0.3: package.json lists "prebuilds/**"
  in files; release notes of v13.0.0 (21 July, no year shown): prebuilt binaries ship with the package.
  hyperformula and @jlongster/sql.js (npm `latest`) and absurd-sql 0.0.54 also show no install script; the
  remaining dependencies were not checked.
- actual.api.rules_on_update: "unknown"/? -> rules do not run on an API update/V, status current.
  Source: server/transactions/index.ts (2026-12-01). Quotes: "await db.updateTransaction(t);"; "t.category =
  null;". server/api.ts, api/transaction-update: "return (await
  handlers['transactions-batch-update'](diff))['updated'];"; no mention of runRules in either file.
  server/transactions/transfer.ts, addTransfer only: "const { notes, cleared, schedule } = await
  runRules(transferTransaction);".

## 2026-12-19 — reverify due (T051 placeholders)
Checked 2026-12-19 by a reverify-facts session with web access. Files were read through a fetch tool that
gives short quotes and summaries, so statements that something is absent rest on its summary. Nothing was
installed or run. next_check for both: 2027-03-19.
- actual.api.redirects: "unknown"/? -> follows redirects, also to another host, and keeps sending the API
  key/V, status current.
  Source: https://github.com/actualbudget/actual/tree/v26.12.0 (Actual Budget, 2026-12-01), under
  packages/loot-core/src/. platform/server/fetch/index.api.ts: "export const fetch = globalThis.fetch;"
  (packages/api/vite.config.mts: "conditions: ['api'],"). server/post.ts and server/cloud-storage.ts: no
  `redirect` option in any fetch call. Key header in cloud-storage.ts and sync/index.ts:
  "'X-ACTUAL-TOKEN': userToken"; encryption/app.ts sends the token in the POST body instead.
  Source: https://github.com/nodejs/node/tree/v26.13.1/deps/undici/src/lib/web/fetch (Node.js, release
  dated 2026-11-11). request.js: "redirect: init.redirect ?? 'follow',". index.js, httpRedirectFetch:
  "if (request.redirectCount === 20) {"; "if (!sameOrigin(requestCurrentURL(request), locationURL)) {"
  followed by deletes of 'authorization', 'proxy-authorization', 'cookie' and 'host' only; for 301 and 302
  after a POST "request.method = 'GET'" and "request.body = null". The scheme check only requires HTTP(S).
  Other hosts: none hard-coded in the thirteen server files read; server-config.ts builds every address from
  the configured URL. The remaining files and the dependencies were not read [?].
  Not reached: https://fetch.spec.whatwg.org/ (no permission to fetch it in this session); the Node.js
  source was used, which is what the library runs on.
- sqlite.lock_release: "unknown"/? -> released when the process ends; excludes a second connection in the
  same process; dropped by a close outside SQLite; network file systems advised against/V, status current.
  Source: https://www.sqlite.org/howtocorrupt.html (SQLite, 2026-04-13). Quotes: "the close() system call
  will cancel all POSIX advisory locks on the same file for all threads and all file descriptors in the
  process."; "This is especially true of network filesystems and NFS in particular."; "if multiple copies of
  SQLite are linked into the same application, then there will be multiple instances of this global list."
  https://www.sqlite.org/atomiccommit.html (2026-04-21): "It is usually also the case that the lock will
  vanish if the process that created the lock exits." https://www.sqlite.org/lockingv3.html (2025-05-31):
  "SQLite uses POSIX advisory locks to implement locking on Unix."; "Your best defense is to not use SQLite
  for files on a network filesystem." https://www.sqlite.org/lang_transaction.html (2026-02-18): "EXCLUSIVE
  is similar to IMMEDIATE in that a write transaction is started immediately."
  SQLite source at tag version-3.54.1, the version in Node.js 26.13.1 (deps/sqlite/sqlite3.h: "3.54.1",
  source id dated 2026-10-16): src/os_unix.c, unixLock: "If some thread using this PID has a lock via a
  different unixFile* handle that precludes the requested lock, return BUSY."; src/pager.c,
  sqlite3PagerBegin: "If exFlag is true, then acquire at least an EXCLUSIVE lock."
  Process end, because SQLite says only "usually": https://github.com/torvalds/linux/tree/v6.6 (undated
  files): kernel/exit.c, do_exit: "exit_files(tsk);", also reached by fatal signals through do_group_exit;
  fs/file.c, close_files: "filp_close(file, files);"; fs/open.c, filp_flush: "locks_remove_posix(filp,
  id);"; fs/locks.c: "POSIX locks belonging to this task are deleted at this time."
  Not reached: the Linux man page on man7.org (no permission to fetch it in this session). No text about
  empty database files was found, so that part stays [L].

## 2026-12-20 — reverify due (T053 placeholders)
Checked 2026-12-20 by a reverify-facts session with web access. Files were read through a fetch tool that
gives short quotes and summaries, so statements that something is absent rest on its summary. Nothing was
installed or run. next_check for all four: 2027-03-20.
- actual.api.read_write_methods: "unknown"/? -> five methods with parameters, returned fields and behaviour for
  splits, transfers and reconciled entries/V, status current.
  Source: https://github.com/actualbudget/actual/tree/v26.12.0 (Actual Budget, 2026-12-01).
  packages/api/methods.ts: "return send('api/transactions-get', { accountId, startDate, endDate });";
  "fields: Partial<TransactionEntity>,"; "runTransfers = false,"; "export { q } from './app/query';". Under
  packages/loot-core/src/: server/api.ts: "startDate && { date: { $gte: startDate } },"; ".options({ splits:
  'grouped' })"; "return 'ok' as const;"; "const { diff } = updateTransaction(transactions, { ...existing,
  ...fields });". server/aql/schema/executors.ts: "subtransactions: childs.map(mapper),"; "all split
  transactions will still be returned regardless". server/aql/schema/index.ts: "transfer_id: f('id'),";
  "reconciled: f('boolean', { default: false }),". server/aql/schema-helpers.ts: "Can't convert to integer: ".
  server/transactions/index.ts and app.ts: no check on reconciled. Docs at the tag
  (packages/docs/docs/api/reference.md): "between the specified dates (inclusive)".
  Conflict: the docs say "Returns an array of ids of the newly created transactions.", but the handler of
  addTransactions returns 'ok'. The code was followed.
- actual.api.dependencies: "unknown"/? -> 5 direct and 29 indirect dependencies, no install script found, native
  code only in better-sqlite3 with prebuilt binaries/V, status current. Worker threads and other processes:
  none found, not every file read [?].
  Source: packages/api/package.json and vite.config.mts at v26.12.0 (2026-12-01): "noExternal: true", "external:
  ['better-sqlite3']"; packages/loot-core and packages/crdt package.json for their dependencies.
  https://registry.npmjs.org/ (undated), metadata of every package: no preinstall, install or postinstall;
  mostly the newest release, and hyperformula 3.5.0, chevrotain 6.5.0, regexp-to-ast 0.4.0 and
  safari-14-idb-fix 1.0.6 because of their ranges. date-fns: metadata not readable in full, package.json of the
  repository at v4.4.0 instead [L]. https://github.com/WiseLibs/better-sqlite3 at v13.0.3, lib/binding.js:
  "const PREBUILD_PLATFORMS = ['linux', 'darwin', 'win32'];", "const PREBUILD_ARCHS = ['x64', 'arm64'];";
  .github/workflows/build.yml builds eight targets, linuxmusl included, and publishes them in prebuilds/.
  loot-core platform/server/fs/index.api.ts: "path.join(__dirname, 'migrations')", "path.join(__dirname,
  'default-db.sqlite')"; asyncStorage/index.electron.ts: "join(lootFs.getDataDir(), 'global-store.json')".
  Not reached: the file list of the published better-sqlite3 package on unpkg.com (no permission to fetch it in
  this session).
- node.permission_model: "unknown"/? -> stable, no guarantee against malicious code; rules for directories, '*',
  symbolic links, network, add-ons and the message channel/V, status current.
  Source: https://github.com/nodejs/node/tree/v26.13.1 (Node.js; release dated 2026-11-10 in
  https://nodejs.org/dist/index.json). doc/api/permissions.md: "Stability: 2 - Stable"; "It does not provide
  security guarantees in the presence of malicious code."; "After passing a wildcard character (`*`) all
  subsequent characters will be ignored."; "if `/home/test/files` exists, it will be treated as
  `/home/test/files/*`."; "Symbolic links will be followed even to locations outside of the set of paths that
  access has been granted to."; about process._debugProcess: "is not gated by the `kInspector` scope or any
  other Permission Model scope." src/permission/boolean_permission.h: the network permission is "bool flag_ =
  false;" and ignores the host. src/pipe_wrap.cc: "if (!IsProcessStdioOrIPCChannel(env, fd)) {";
  src/stream_wrap.cc: "return fd >= 0 && (fd <= 2 || fd == env->ipc_channel_fd());".
  src/node_process_methods.cc: "int r = kill(pid, SIGUSR1);", and no permission check in Kill or DebugProcess.
  doc/api/cli.md, --disable-sigusr1: "Disable the ability of starting a debugging session by sending a
  `SIGUSR1` signal to the process."
- node.system_ca: "unknown"/? -> adds the system's authorities to the bundled ones on Linux, read from
  /etc/ssl/cert.pem and /etc/ssl/certs, also for fetch/V, status current. With the permission model and an
  empty environment: [L], not run.
  Source: the same release. doc/api/cli.md: "Node.js uses the trusted CA certificates present in the system
  store along with"; "On other systems, Node.js loads certificates from the default certificate file" "(typically
  `/etc/ssl/cert.pem`) and default certificate directory (typically `/etc/ssl/certs`)". doc/api/tls.md: "When
  --use-system-ca is enabled, this would also include certificates from the system's trusted store."
  src/crypto/crypto_context.cc, NewRootCertStore: "if (use_system_ca) {" after the loop over
  GetBundledRootCertificates(); "uv_fs_stat(nullptr, &stats_req, file_path.c_str(), nullptr);"; no permission
  check in the loading code. deps/openssl/openssl_common.gypi: OPENSSLDIR "/etc/ssl" on Linux.
  lib/internal/tls/secure-context.js: "context.addRootCerts();" without ca.
  deps/undici/src/lib/core/connect.js: no ca set in the tls.connect call.

## 2026-12-20 — reverify due (T055 placeholders)
Checked 2026-12-20 by a reverify-facts session with web access. Source for all three:
https://github.com/actualbudget/actual/tree/v26.12.0 (Actual Budget, 2026-12-01; still the newest release on the
releases page). Files were read through a fetch tool that gives short quotes and summaries, so statements that
something is absent rest on its summary. Nothing was installed or run. Paths are under packages/loot-core/src/
unless stated. next_check for all three: 2027-03-20.
- actual.api.open_methods: "unknown"/? -> parameters, password, sync after the download, form of the version answer,
  request and refusal in init/V, status current.
  packages/api/methods.ts: "{ password }: { password?: string } = {},". server/api.ts, api/download-budget: "if
  (activeFile.encryptKeyId) {" around every use of the password. server/budgetfiles/app.ts, downloadBudget: "await
  loadBudget({ id });", "result = await syncBudget();". server/main.ts: "return { error: 'no-server' };", "{ error:
  'network-failure' }", "if (!user || user.tokenExpired === true) {" (token-expired), "if (user.offline === true) {"
  (network-failure). server/auth/app.ts: GET SIGNUP_SERVER + '/validate' with "'X-ACTUAL-TOKEN': userToken".
  server/post.ts, get: "return fetch(url, opts).then(res => res.text());", so no status check.
  packages/sync-server/src/util/validate-budget-session.ts: "res.status(401).send({ status: 'error', reason:
  'unauthorized' });".
  Conflict: the comment "no need to perform a sync as the file will already be up-to-date" in api/download-budget; the
  handler that it calls does sync. The code was followed.
  Found on the way: the result of loading is not checked in downloadBudget ("await handlers['load-budget']({ id:
  result.id });"), so a file that cannot be opened probably gives no error there [L]. This limits what
  actual.api.version_compatibility and actual.api.error_codes say about out-of-sync-migrations; those two were not due
  and were not changed.
- actual.api.payee_name: "unknown"/? -> accepted; finds by name without regard to case, or creates; trims, keeps the
  case; empty or missing gives no payee/V, status current.
  server/accounts/sync.ts: "const trimmed = payee_name.trim();"; "if (trimmed === '') { payee_name = null; }"; "case
  'original': return payeeName;"; "{ payeeNameNormalization: 'original' },"; "if (trans.payee == null && payeeName)
  {"; "payee = payee || (await db.getPayeeByName(payeeName));". server/db/index.ts: "SELECT * FROM payees WHERE
  UNICODE_LOWER(name) = ? AND tombstone = 0". platform/server/sqlite/index.electron.ts: "arg?.toLowerCase(),".
  types/models/import-transaction.ts: "If this matches an already existing payee, that payee will be used."
  server/models.ts: only a missing name is refused, no length check.
- actual.api.offline_budget: "unknown"/? -> possible with init without serverURL and runImport; sync() rejects/V, status
  current. Not run; how to make a transfer and a reconciled entry is [L].
  packages/docs/docs/api/index.md: "If no `serverURL` is provided, no network connections will be made,"; "In this
  mode, a new file is always created". server/api.ts: "await handlers['create-budget']({ budgetName, avoidUpload:
  true });"; "await handlers['load-budget']({ id });"; "logger.warn('cloudStorage.upload failed during finish-import',
  err);". server/main.ts, without serverURL: "setServer(null);", "setSyncingMode('offline');" on load-budget.
  server/budgetfiles/app.ts, syncBudget: "setSyncingMode('enabled');". server/sync/index.ts:
  "getServer().SYNC_SERVER + '/sync',", with no check for a missing server.

## 2026-12-21 — reverify due
Checked 2026-12-21 by a reverify-facts session with web access. Due: actual.api.budget_list, data/tax/2027.json,
tax.2027.vote_date. Lovdata pages were read through a fetch tool that gives short quotes and summaries. Unreachable
today: stortinget.no (Lovvedtak 20 (2026–2027)) and regjeringen.no (Skattesatser 2027); the fetch permission was
refused, so neither was read.
- tax.2027.vote_date: 2026-12-14/U -> 2026-12-14/V, status current; next_check null (past date).
  Source: https://lovdata.no/dokument/STV/forskrift/2026-12-14-2922 (Stortinget via Lovdata, kunngjort 2026-12-18).
  Quote: "Vedtatt av Stortinget 14. desember 2026 med hjemmel i Kongeriket Norges Grunnlov 17. mai 1814 § 75 bokstav a."
- data/tax/2027.json: status proposal -> adopted, file label V, checked_on 2026-12-21, next_check 2027-01-04 (new
  trigger: the 2027 lovsaker law on Lovdata). pending_changes removed because it is now in the leaves.
  Source: https://lovdata.no/dokument/STV/forskrift/2026-12-14-2922 (Stortingets skattevedtak 2027, kunngjort
  2026-12-18).
  - personal_allowance: 120180/V -> 121155/V. Quote (§ 6-3): "Fradrag etter skatteloven § 15-4 er 121 155 kroner i
    klasse 1."
  - bracket_tax[3].rate: 16.8/L -> 16.9/V. Quote (§ 3-1): "16,9 pst. for den delen av inntekten som overstiger
    1 019 300 kroner, og"
  - bracket_tax[4].rate: 17.8/L -> 17.9/V. Quote (§ 3-1): "17,9 pst. for den delen av inntekten som overstiger
    1 525 900 kroner."
  - bracket_tax[0..2].rate: 1.7, 4.0, 13.7/L -> same/V. Quotes (§ 3-1): "for den delen av inntekten som overstiger
    235 150 kroner", "... 331 050 kroner", "... 754 050 kroner", at 1,7, 4,0 and 13,7 pst. All five thresholds
    confirmed, V.
  - standard_deduction_wages.max: 99550/V confirmed. Quote (§ 6-1): "skal ikke settes høyere enn 99 550 kroner."
  - ordinary_income.rate 22/V and rate_finnmark_nord_troms 18.5/V confirmed as sums: § 3-8 "skal være maksimum
    13,40 pst." (kommune) and "skal være maksimum 2,85 pst." (fylke); § 3-2 "For personlig skattepliktig og dødsbo
    ellers: 5,75 pst." and "... i Finnmark fylke eller kommunene Karlsøy … Storfjord i Troms fylke: 2,25 pst."
  - national_insurance_wages.rate: 7.4/V -> 7.5/V.
    Source: https://lovdata.no/dokument/STV/forskrift/2026-12-14-2923 (avgifter til folketrygden 2027, kunngjort
    2026-12-18). Quote (§ 7): "Av lønnsinntekt og annen personinntekt som nevnt i folketrygdloven § 23-3 annet ledd
    nr. 2, beregnes trygdeavgift med 7,5 pst."
  - national_insurance_wages.floor 99650/L and cap_share_above_floor 25/L: kept L. Not in the 2027 vedtak.
    Source: https://lovdata.no/lov/1997-02-28-19/§23-3 (Lovdata, last amended by lov 23 juni 2026 nr. 65). Quotes:
    "Det skal ikke betales avgift når inntekten er inntil 99 650 kroner." "Avgiften må ikke utgjøre mer enn 25
    prosent av den del av inntekten som overstiger 99 650 kroner." Skatteetaten's undated page
    https://www.skatteetaten.no/satser/trygdeavgift/?year=2027 shows 7,5 %, "99 650 kr" and the 25 percent rule, but
    it is undated.
  - standard_deduction_wages.rate 46/L: kept L. Source: https://lovdata.no/lov/1999-03-26-14/§6-32 (last amended by
    lov 23 juni 2026 nr. 66; lov 18 des 2026 nr. 87 changes only the fourth paragraph). Quote: "gis med 46 prosent
    av summen av slik inntekt."
  - finnmark_deduction: 45000/V -> 45000/L. Source: https://lovdata.no/lov/1999-03-26-14/§15-5 (last amended by lov
    22 des 2025 nr. 119, for income year 2026). Quote: "Fradraget gis ved skatteberegningen med 45 000 kroner, men får
    ikke virkning ved beregning av trygdeavgift og trinnskatt."
  - commuting.non_deductible_first 12000/V -> 12000/L, commuting.max 120000/V -> 120000/L. Source:
    https://lovdata.no/lov/1999-03-26-14/§6-44 (last amended by lov 22 des 2025 nr. 119). Quote: "Fradrag er
    begrenset til den del av beløpet som overstiger 12 000 kroner" "og gis ikke for beløp som overstiger 120 000
    kroner i året."
  - commuting.rate_per_km: 1.90/V -> 1.90/L. The rate is set by the ministry in a regulation (§ 6-44); the 2027
    satsforskrift (https://lovdata.no/dokument/SF/forskrift/2026-11-18-2405, kunngjort 2026-11-19) holds no rate for
    travel between home and work, and the Regjeringen overview could not be fetched.
  - ips_max: 25000/V -> 25000/L. Source: https://lovdata.no/lov/1999-03-26-14/§6-47 (last amended by lov 22 des
    2025 nr. 119). Quote: "Samlet fradrag etter bokstav c og d kan ikke overstige 25 000 kroner per år."
  - union_fees_max: unknown/? kept, status unknown. https://lovdata.no/lov/1999-03-26-14/§6-20 reads "Fradrag kan
    samlet gis med inntil 8 700 kroner", last amended by lov 22 des 2025 nr. 119 (income year 2026); no 2027 amount found.
  Why the L labels: the V labels came from the proposal. The amounts in skatteloven for 2026 were set by the
  "lovsaker" law of 22 des 2025 nr. 119. The 2027 equivalent, Lovvedtak 20 (2026–2027), was voted on 2026-12-18 but is not on Lovdata. The Statsråd of
  18 des 2026 (https://lovdata.no/artikkel/statsrad_18__desember_2026/5700) sanctioned only lov nr. 87
  (Lovvedtak 9), which changes none of these amounts. The 2027 amounts could not be confirmed.
  Not in the file: § 6-6 "Forsøksordning med arbeidsfradrag" (130 000 kroner, reduced by 40 percent of income above
  358 800 kroner), and § 6-4 and § 6-5. No new key was added.
- actual.api.budget_list: "unknown"/? -> list form, requests, failure, loadBudget on an open budget/L, status current;
  next_check 2027-03-21.
  Source: https://github.com/actualbudget/actual/tree/v26.12.0 (Actual Budget, 2026-12-01). Label L because the main
  handler bodies were partly summarized by the fetch tool and nothing was run.
  Quotes: server/api.ts: "const budgets = await handlers['get-budgets']();", "const files = (await
  handlers['get-remote-files']()) || [];", "const file = files.find(f => f.groupId === syncId);", "if (currentId !==
  id) {". server/api-models.ts: "return file as APIFileEntity;", "if (file.deleted) {", "cloudFileId: file.fileId,
  state: 'remote', groupId: file.groupId,". server/budgetfiles/app.ts: "We treat the directory name as the canonical
  id.", "name: prefs.budgetName || '(no name)',". server/cloud-storage.ts: "if (!userToken) { return null; }",
  "const id = localId || uuidv4();", "const budgetDir = fs.getBudgetDir(id);", "meta = { ...meta, id, cloudFileId:
  fileData.fileId,". [L]: that getBudgetDir names the directory with the id was not read.

## 2026-12-21 — reverify due (node.permission_fsync)
Checked 2026-12-21 by a reverify-facts session with web access. Due: node.permission_fsync. GitHub and nodejs.org
were read through a fetch tool that gives short quotes and summaries; nothing was run.
- node.permission_fsync: "unknown"/? -> refused for every path (fsync and fdatasync in callback, sync and FileHandle
  forms; fs.promises.writeFile with flush: true through FileHandle.sync; FileHandle forms since 26.9.0)/V, status
  current; next_check 2027-03-21.
  Source: https://github.com/nodejs/node/blob/v26.13.1/doc/api/permissions.md (OpenJS Foundation, undated page;
  release 26.13.1 of 2026-11-10). Quote (File System Permissions): "When the permission model is enabled these
  operations are disabled and throw `ERR_ACCESS_DENIED`, regardless of how the descriptor was obtained." "This applies
  both to the top-level `node:fs` functions and to the equivalent `FileHandle` methods, and currently includes
  `fsync`/`fdatasync`, `fchmod`, `fchown`, and `futimes` (and their synchronous variants)."
  Source: https://raw.githubusercontent.com/nodejs/node/v26.13.1/lib/internal/fs/promises.js (also v26.15.1). Quotes:
  "throw new ERR_ACCESS_DENIED('fsync API is disabled when Permission Model is enabled.');" and, in writeFile,
  "writeOp = handleFdSync(writeOp, fd);"; handleFdSync calls handle.sync(), and sync() is "fsCall(fsync, this)".
  The permission check is not in the promises fsync of v26.0.0, v26.8.0 and v26.8.1, and is in v26.9.0, v26.10.0,
  v26.11.0 and v26.12.0.
  Source: https://nodejs.org/en/blog/release/v26.9.0 (Node.js, 2026-09-16). Quote: "**permission**: block FileHandle
  fsync and fdatasync (Rafael Gonzaga) [#65431]". https://github.com/nodejs/node/pull/65431 merged 2026-08-27.
  Source for the callback and sync forms: https://raw.githubusercontent.com/nodejs/node/v26.0.0/lib/fs.js. Quote:
  "throw new ERR_ACCESS_DENIED('fsync API is disabled when Permission Model is enabled.');" (fsyncSync). Added by
  https://github.com/nodejs/node/commit/ebbf942a83 "lib: disable futimes when permission model is enabled"
  (CVE-2025-55132), shipped in the security releases of 2026-01-13
  (https://nodejs.org/en/blog/vulnerability/december-2025-security-releases: 20.20.0, 22.22.0, 24.13.0, 25.3.0).
  Not read: the backports to the 20.x, 24.x and 25.x lines, which 24.x release blocks the FileHandle forms, and
  whether the 26.9.0 audit-mode change affects this check.

## 2026-12-22 — reverify lending.total_debt.student_loans_and_joint_debt
Checked 2026-12-22 by a reverify-facts session with web access. finanstilsynet.no and regjeringen.no still could not
be fetched (permission not granted); search summaries of their pages were not used for the value or label.
- lending.total_debt.student_loans_and_joint_debt: "unknown"/? -> "unknown"/?, status unknown. checked_on stays empty
  because the current guidance was not read. next_check 2027-01-22 (no trigger; a retry needs fetch access to
  finanstilsynet.no).
  - Unreachable, to read next: Finanstilsynet's guidance "Praksis for lån til forbrukere", page
    https://www.finanstilsynet.no/nyhetsarkiv/rundskriv/2024/praksis-for-lan-til-forbrukere/ and PDF
    https://www.finanstilsynet.no/contentassets/92f054dcf46040a1990e6c20c7133a55/praksis-for-lan-til-forbrukere2.pdf.
    According to search summaries only, it is from December 2024 and replaces circular 6/2022. No copy was found on
    Lovdata.
  - Current regulation, read again through a fetch tool that gives short quotes:
    https://lovdata.no/dokument/SF/forskrift/2020-12-09-2648 (Finansdepartementet via Lovdata, last amended by
    FOR-2024-12-04-2925, in force 2024-12-31). Still silent on all three questions: the tool reported no occurrence of
    studielån, utdanningslån, Lånekassen, medlåntaker or samskyldner, and no definition of "samlede gjeld". Quote § 6:
    "Finansforetaket skal ikke yte lån dersom kundens samlede gjeld overstiger fem ganger årsinntekt." Quote § 5,
    stress test only: "For rammekreditter skal full utnyttelse av samlede rammer ligge til grunn for vurderingen."
  - Background only, read in full: https://lovdata.no/static/RFT/rft-2022-0006.pdf (Finanstilsynet via Lovdata,
    circular 6/2022, 2022-12-19; on the regulation as amended from 2023-01-01, before the 2024 amendment). It has no
    section on § 6, does not name student loans, and does not say how debt is counted between co-borrowers. Quote on
    § 4 (documentation): "Det innebærer at det må innhentes informasjon om alle kundens gjeldsposter og rente- og
    avdragsvilkår i de enkelte låneavtalene, med mindre gjeldsposten er uvesentlig for en samlet vurdering av
    betjeningsevnen." Quote on the flexibility quota (§§ 12, 15, 17), not on debt to income: "Rammekreditter skal
    medregnes med totalt innvilget kredittbeløp." The first quote fits counting student loans, but that is an
    inference, so it supports no label here.

## 2026-12-22 — reverify due (T064 placeholders)
Checked 2026-12-22 by a reverify-facts session with web access. Due: enable_banking.rate_limit_pause,
enable_banking.background_history_depth. Pages were read through a fetch tool that gives short quotes. The FAQ and the
API reference carry no publication or update date, so `published` stays null, as for the other facts from these pages.
- enable_banking.rate_limit_pause: "unknown"/? -> "360" minutes/V, status current. next_check 2027-06-22 (no trigger).
  Source: https://enablebanking.com/docs/faq/ (Enable Banking, undated), "Why am I getting 429 response code? Are there
  rate limits for the API?". Quotes: "If you get `ASPSP_RATE_LIMIT_EXCEEDED` when fetching data in background, there is
  no way to avoid limits."; "So we recommend to continue data fetching after 6 hours." 6 hours = 360 minutes. This is a
  recommendation, not a guarantee that the bank's limit has reset.
- enable_banking.background_history_depth: "unknown"/? -> depends on the bank and the time since authorisation; many
  banks limit to the past 90 days after around one hour; WRONG_TRANSACTIONS_PERIOD with strategy default/V, status
  current. next_check 2027-06-22 (no trigger).
  Source: https://enablebanking.com/docs/faq/ (Enable Banking, undated). Quotes: "full history is typically available
  only" "for a short period of time after the initial authorisation to the account is made."; "it is generally around
  one hour."; "Once this time has elapsed, many ASPSPs restrict access to transaction data to just the past 90 days.";
  "We do not provide information on the duration of transaction history that an ASPSP provides."; "If the requested
  `date_from` – `date_to` range is unavailable, the API returns a `WRONG_TRANSACTIONS_PERIOD` error."; on strategy
  longest: "No `WRONG_TRANSACTIONS_PERIOD` error is returned, the API simply returns an empty list." Also: "if a request
  is made for transactions before the date an account was opened," "an error can be raised." (which error is not named).
  Source: https://enablebanking.com/docs/api/reference/ (Enable Banking, undated). Quotes: WRONG_TRANSACTIONS_PERIOD
  "Wrong transactions period requested"; strategy longest "Tries to find the longest possible period of transactions and
  fetches transactions for that period."
  Not stated: the limit of a given bank, whether the 90th day itself is included, the HTTP status of the error, and
  whether PSU headers change the limit. A search summary said that one bank refuses older periods only when the user is
  absent; that text was not found in the parts of https://enablebanking.com/docs/core/latest that were read, and it is
  not used. The Norway page https://enablebanking.com/docs/markets/no/ says nothing about history length.

## 2026-12-24 — reverify due
Due: tax.trekktabell.2027_available. Checked 2026-12-24 by a reverify-facts session with web access.
- tax.trekktabell.2027_available: "true"/V -> "true"/V (confirmed), status current. next_check 2026-12-31
  (trigger: weekly in December).
  Source: https://github.com/Skatteetaten/trekktabell/commits/master (Skatteetaten, newest commit 2026-12-07). The
  newest commit is still f61c496, "Pull request #24: SPAP-50441 SPAP-49750 Trekkrutine 2027"; no rate update since.
  Quotes (Readme.md on https://github.com/Skatteetaten/trekktabell): "Disse java-klassene beregner tabelltrekk for
  inntektsåret 2027."; "Endringene i skattesatsene for 2027 er lagt inn i klassen `Konstanter`." The rate values in
  Konstanter.java were not re-read.
  Also read: https://www.skatteetaten.no/satser/trekktabeller-i-tekstformat/ (Skatteetaten, undated). Quote:
  "Trekktabellene for 2027 er lagt ut samlet i én tekstfil som inneholder alle tabellene." The zip URL is the one
  logged on 2026-12-16, and the page shows no correction notice. The zip was not downloaded.

## 2026-12-24 — reverify due (T070 placeholders)
Checked 2026-12-24 by a reverify-facts session with web access. Due: eight facts under enable_banking.api. Pages were
read through a fetch tool that gives short quotes. "Reference" is https://enablebanking.com/docs/api/reference/ and "FAQ"
is https://enablebanking.com/docs/faq/ (both Enable Banking, undated), so `published` stays null, as for the other facts
from these pages. All eight: status current, next_check 2027-06-24 (no trigger).
- enable_banking.api.jwt_issuer: "unknown"/? -> "enablebanking.com"/V. Source: Reference. Quote: `"iss":
  "enablebanking.com"`, "always the same".
- enable_banking.api.jwt_audience: "unknown"/? -> "api.enablebanking.com"/V. Source: Reference. Quote: `"aud":
  "api.enablebanking.com"`, "always the same"; the older value "api.tilisy.com" is "now deprecated".
- enable_banking.api.jwt_max_lifetime_seconds: "unknown"/? -> "86400"/V. Source: Reference. Quote: "Maximum allowed
  time-to-live for token is 86400 seconds (24 hours)."
- enable_banking.api.rate_limited_codes: "unknown"/? -> "ASPSP_RATE_LIMIT_EXCEEDED"/V. Source: Reference, ErrorCode.
  Quote: "ASPSP Rate limit exceeded". The full list (43 codes) was read; no other code is about a bank's access limit.
  PAYMENT_LIMIT_EXCEEDED ("The amount value or the the number of transactions exceeds the limit") is for payments.
- enable_banking.api.consent_expired_codes: "unknown"/? -> "EXPIRED_SESSION CLOSED_SESSION REVOKED_SESSION"/V. Source:
  Reference, ErrorCode. Quotes: "Session is expired"; "Session is closed"; "Session is revoked". Left out, because they
  do not say that a session has ended: SESSION_DOES_NOT_EXIST ("No session found matching provided id") and
  WRONG_SESSION_STATUS ("Wrong session status").
- enable_banking.api.session_account_fields: "unknown"/? -> name, number, hash and uid paths/V.
  Source: Reference. Quotes: name "Account holder(s) name"; details "Account description set by PSU or provided by
  ASPSP"; product "Product Name of the Bank for this account, proprietary definition"; account_id "Primary account
  identifier"; account_id.other "Other identification if iban is not provided"; identification_hash (required) "Primary
  account identification hash." "It can be used for matching accounts between multiple sessions" "(even in case the
  sessions are authorized by different PSUs)."; identification_hashes "Identification hash is based on the account
  number." "Not all of these hashes can be used to uniquely identify an account"; uid "It is valid only until the session
  to which the account belongs is in the AUTHORIZED status."
  Source: FAQ, re-authorisation. Quotes: "The **account IDs** assigned by the Enable Banking API will also be
  different."; "This field provides a stable identifier for an account across different sessions and even different users."
  Note: `name` is the holder's name, not a name for the account; `details` and `product` describe the account.
- enable_banking.api.redirect_parameters: "unknown"/? -> code, state, error, error_description; state after a refusal
  not explicit/V. Source: Reference, account information flow. Quotes: "Possible query parameters returned in the step
  8"; code "authorisation code"; state "same as state, provided in the step 3"; error "error code"; error_description
  "human-readable error description"; "If the authorisation went successfully then query string from step 8 will contain
  `code` parameter"; "user cancelled authentication before accepting data sharing consent (error code is
  `access_denied`)"; "user cancelled authorisation of access to account information (error code is `access_denied`)".
  StartAuthorizationRequest state: "Arbitrary string. Same string will be returned in query parameter when redirecting to
  the URL passed via redirect_url parameter". The parameters are one list, not split by outcome, so that `state` comes
  back after a refusal follows only from the general wording.
- enable_banking.api.session_end_effect: "unknown"/? -> partly documented, with two parts left as unknown in the value/V.
  Source: FAQ, EXPIRED_SESSION. Quotes, in a list of possible reasons: "The ASPSP does not support multiple
  authorisation sessions for one PSU (end user)"; "authorising a new session will expire a previous one."; on the error:
  "The error is accompanied by a 401 response status code; however, a 401 response code may occur for other errors as
  well." Source: Reference, DELETE /sessions/{session_id}. Quote: "Delete session by session ID. PSU's bank consent will
  be closed automatically if possible".
  Also read: https://enablebanking.com/docs/api/quick-start/alt (undated), status EXPIRED: "Session expired. (commonly
  caused by user starting a new session)".
  Not stated: whether DELETE on an older session can affect a newer one at the same bank, and which code and HTTP status
  DELETE gives for a session that has already ended or does not exist.

## 2026-12-26 — reverify enable_banking.balance_semantics (T085 placeholder)
Checked 2026-12-26 by a reverify-facts session with web access. Pages were read through a fetch tool that gives short
quotes.
- enable_banking.balance_semantics: "unknown"/? -> "unknown"/?, status unknown. next_check 2027-03-26 (no trigger).
  Sources reached but silent on what the fact asks: no page read says which balance types include pending items or what
  sign the amount has when the account owes money, and reference_date has only a label, not a meaning.
  Source: https://enablebanking.com/docs/api/reference/ (Enable Banking, undated), read in two parts.
  reference_date (optional): "Reference date for the balance". balance_type: CLBD "(ISO20022 ClosingBooked) Accounting
  Balance"; ITBD "(ISO20022 InterimBooked) Booked balance calculated in the course of the day"; ITAV "(ISO20022
  InterimAvailable) Available balance calculated in the course of the day"; XPCD "(ISO20022 Expected) Instant Balance";
  CLAV "(ISO20022 Closing Available) Closing available balance"; VALU "Value-date balance"; OTHR "Other Balance".
  last_committed_transaction (optional): "Entry reference of the last transaction contributing to the balance value".
  AmountType amount: "Represented as a decimal number, using . (dot) as a decimal separator."; no rule for negative
  amounts, and BalanceResource has no credit/debit field. The transaction status PDNG has nearly the same text as XPCD,
  "Instant Balance Transaction (ISO20022 Expected)", but no sentence says that XPCD includes PDNG items.
  Source: https://enablebanking.com/docs/faq/ (Enable Banking, undated). Quote: "Each ASPSP supports only a limited number
  of balance types. The most common are CLBD, ITAV and XPCD." Nothing on the three questions.
  Also read: https://enablebanking.com/docs/core/latest (undated; characters 0 to 400000 of 456543), the same
  descriptions; https://enablebanking.com/docs/tppapi/latest (undated), another API, whose balances have a
  creditDebitIndicator ("Indicates whether the balance is a credit or a debit balance"), not used for this fact;
  https://enablebanking.com/accounts-api/ and https://enablebanking.com/docs/markets/no/ (undated), nothing on this.
  Not read: the ISO 20022 definitions of the codes that the reference names. The fetch of
  https://www.iso20022.org/message/mdr/12666/download/111 (a 2009 document) was refused by the session's permissions. A
  search summary said that Expected includes pending items and that the booked types do not; it is not used. ISO text
  would also not show how a given bank fills a type.

## 2026-12-28 — reverify sb1.personal_client.refresh_rolls_forward sb1.personal_client.sandbox sb1.personal_client.api.* (T133 placeholders)
Checked 2026-12-28 by a reverify-facts session with web access. Pages were read through a fetch tool that gives short
quotes and summaries; nothing was run. The API documentation itself was not readable: https://developer.sparebank1.no/
returned only its title, and https://developer.sparebank1.no/personlig-klient redirects to a login that was not followed.
The values rest on example code from SpareBank 1, so they can be older than the API:
"Kotlin" is https://github.com/SpareBank1/sb1-open-api-tutorial (newest commit 997168b, 2024-03-26; code changed in
a9aca93, 2024-03-25); "Python" is https://github.com/SpareBank1/sb1-personal-client-python-tutorial (newest commit
8090f6b, 2024-03-26). Ids below are without `sb1.personal_client.`.
- api.authorize_url: "unknown"/? -> "https://api-auth.sparebank1.no/oauth/authorize"/V, status current. next_check
  2027-06-28. Source: Kotlin README and Python. Quote (tutorial_5.py): `authorize_uri =
  "https://api-auth.sparebank1.no/oauth/authorize"`.
- api.token_url: "unknown"/? -> "https://api-auth.sparebank1.no/oauth/token"/V, status current. next_check 2027-06-28.
  Source: Python. Quote: `token_uri = "https://api-auth.sparebank1.no/oauth/token"`. Kotlin: `Unirest.post(
  configuration.authUrl + "/oauth/token")` with `api_auth_url: https://api-auth.sparebank1.no`.
- api.base_url: "unknown"/? -> "https://api.sparebank1.no"/V, status current. next_check 2027-06-28. Source: Kotlin,
  application.yaml. Quote: `api_url: https://api.sparebank1.no`. Python has the same origin.
- api.bank_parameter: "unknown"/? -> "finInst"/V, status current. next_check 2027-06-28. Source: Kotlin README. Quote:
  "finInst: is your bank's identifier." Python README on it: "this is optional".
- api.client_authentication: "unknown"/? -> "basic"/L, status current. next_check 2027-06-28. Source: Python. Quote:
  `auth=(client_id, client_secret)`. L because Kotlin sends form fields instead: `.field("client_secret",
  configuration.clientSecret)`.
- api.login_request: "unknown"/? -> parameters of the login and the exchange, with the unknown parts named/V, status
  current. next_check 2027-01-28. Source: Python. Quotes: `'?response_type=code&client_id=' + client_id`; `data =
  {'grant_type': 'authorization_code', 'code': authorization_code, 'redirect_uri': redirect_uri}`; "with the grant_type
  set to refresh_token"; "a http get parameter named "code" is added". Kotlin README: "the authorization code is only valid
  for a couple of minutes and can only be used once to get an oauth token." Conflict: Kotlin sends the field
  `redirect_url`; the name in Python and RFC 6749 was followed.
- api.account_fields and api.balance_fields: "unknown"/? -> fields of the default account, with the unknown parts named/L,
  status current. next_check 2027-01-28. Source: Kotlin, dto/account/AccountDto.kt (2024-03-25). Quotes: `val key: String,`;
  `val accountNumber: String,`; `val balance: Number,`; `val availableBalance: Number,`. Python: `response['owner']['name']`.
- api.transaction_fields: "unknown"/? -> list and four fields, with the unknown parts named/L, status current. next_check
  2027-01-28. Source: Kotlin, dto/TransactionDto.kt and dto/TransactionsDto.kt (2024-03-25). Quotes: `val list:
  List<TransactionDto>?,`; `val valueDate: String,`; `val amount: Number,`; `val reference: String,`; `val
  counterPartyAccountNumber: String? = null`.
- api.amount_format: "unknown"/? -> plain number without a currency, with the unknown parts named/L, status current.
  next_check 2027-01-28. Source: Kotlin, commit a9aca93 (2024-03-25). Quote: `val amount: MoneyDto,` replaced by `val
  amount: Number,`. L because these are classes in example code; that the JSON library (Gson) also reads a number written
  as text was not checked.
- api.error_responses: "unknown"/? -> 401 for an access token that has ended, with the unknown parts named/L, status
  current. next_check 2027-01-28. Source: https://github.com/sparebank1utvikling/SB1_open_api_kotlin_example (SpareBank 1
  Utvikling, 2023-03-09; no verified badge was seen for this organisation). Quote: "it will refresh the access token every
  time a call from the adapter fails with 401." Python: `if (api_call_response.text == 'Unauthorized'):`.
- refresh_rolls_forward: "unknown"/? -> "unknown"/?, status unknown. checked_on 2026-12-28, next_check 2027-01-28. Tutorials
  reached but silent. Quote (Python README): "The refresh token is valid for 30 days, and can be used to get a new access
  token."
- sandbox: "unknown"/? -> "unknown"/?, status unknown. checked_on 2026-12-28, next_check 2027-01-28. Python commit 66e784b
  (2021-11-25) removed "It is possible to create applications that use sandbox data."; Kotlin commit a9aca93 removed "Go to
  the sandbox environment". Still there: the Kotlin repository description ("from a sandbox or production environment")
  and a code comment ("Used in Sandbox"). The old note "The tutorials mention no sandbox." was wrong and is replaced.
- Status unknown and label ? kept, checked_on left empty, next_check 2027-01-28 (portal not readable, tutorials silent or
  incomplete): api.login_scope, api.grant_refused_codes, api.token_answer, api.refresh_end_field, api.revocation,
  api.accept_header, api.accounts_request, api.balance_request, api.transactions_request, api.account_id_stable,
  api.transaction_pages, api.date_format, api.request_limits. Partial finds are in the notes of the entries:
  - login_scope: no tutorial sends a scope. That does not show that none exists, so `none` was not filled in.
  - accept_header: Kotlin sets only `.header("Content-Type", "application/vnd.sparebank1.v1+json")` on its GET requests.
  - accounts_request: only `"/personal/banking/accounts/default"` was found, not a list of all accounts.
  - transactions_request: `"${configuration.apiUrl}/personal/banking/transactions"` with `.queryString("accountKey",
    encodedAccountId)`; no parameters for days.
- Not read, to read next: dto/OauthDto.kt and dto/account/CustomerDto.kt in Kotlin; adapters/SB1ApiAdapter.kt,
  adapters/AccountData.kt and adapters/TokenStore.kt in SB1_open_api_kotlin_example (the last three may show the refresh, the
  accept header and the list of accounts). Fetching raw.githubusercontent.com, api.github.com and
  https://sparebank1.github.io/sb1fs/ was not permitted; the pages on github.com can be fetched.
- Lead on a fact that was not in this check: a search summary of a third-party project says that the portal gives 365 days
  for the refresh token, while sb1.personal_client.refresh_token_lifetime says 30 days [V] from the tutorials of 2024. Not a
  primary source and not used; that fact was not changed.
- sb1.personal_client.api.client_authentication: not confirmed by a second check; the old value stays.
- sb1.personal_client.api.login_request: not confirmed by a second check; the old value stays.
- sb1.personal_client.api.account_fields: not confirmed by a second check; the old value stays.
- sb1.personal_client.api.transaction_fields: not confirmed by a second check; the old value stays.
- sb1.personal_client.api.amount_format: not confirmed by a second check; the old value stays.
- sb1.personal_client.api.balance_fields: not confirmed by a second check; the old value stays.
- sb1.personal_client.api.error_responses: not confirmed by a second check; the old value stays.
## 2026-12-28 — reverify enable_banking.api.transaction_payment_reference payments.norway.iban_format (T129 placeholders)
Checked 2026-12-28 by a reverify-facts session with web access. Pages were read through a fetch tool that gives short
quotes.
- enable_banking.api.transaction_payment_reference: "unknown"/? -> reference_number, with reference_number_schema (NORF
  for the KID)/V, status current. next_check 2027-06-28 (no trigger).
  Source: https://enablebanking.com/docs/api/reference/ (Enable Banking, undated, so `published` stays null, as for the
  other facts from this page). Quotes: Transaction.reference_number (optional) "Credit transfer reference number (also
  known as the creditor reference or the structured creditor reference)."; "The value is set when it is known that the
  transaction data contains a reference number" "(in either ISO 11649 or another format)."; "If the format is known it is
  provided in the reference_number_schema field."; reference_number_schema (optional) "Indicates what kind of reference
  number is used."; ReferenceNumberScheme NORF "Norwegian KID (OCR)"; remittance_information "When it is known that
  remittance information contains a reference number (either based on ISO 11649 or a local scheme)," "the reference number
  is also available via the `reference_number` field."
  Not stated: which banks fill the field. The FAQ https://enablebanking.com/docs/faq/ and the Norway page
  https://enablebanking.com/docs/markets/no/ (both undated) say nothing about it.
- payments.norway.iban_format: "unknown"/? -> "unknown"/?, status unknown. next_check 2027-03-28 (no trigger).
  The sources that define the format were not read. The session's permissions refused the fetch of the IBAN registry
  (https://www.swift.com/swift-resource/11971/download) and of two Bits pages
  (https://bits.no/document/standard-for-kontonummer-i-norsk-banknaering-ver10/ and
  https://bits.no/infrastruktur/iban/). A report on account number portability
  (https://www.regjeringen.no/globalassets/upload/fin/fma/rapport_kontonummerportabilitet.pdf, dated 2007-06-15 in the
  search result) was fetched, but its PDF text could not be read here.
  Read, but not enough for a label: Skatteetaten pages (undated) that give IBANs of its own accounts and do not define the
  format. https://www.skatteetaten.no/en/person/payment-and-collection/tema/fines-penalty-notices-and-traffic-fees/pay/:
  "the first two characters are letters, the remaining are numbers".
  https://www.skatteetaten.no/en/business-and-organisation/vat-and-duties/vat/paying-vat/create-kid-number/ gives two
  accounts in both forms; each IBAN is NO, two digits and the 11 digits of the account number (the numbers are left out
  here).
  Search summaries of the registry and of the Bits standard give the same form: 15 characters, NO, two check digits and
  the 11-digit account number. They are not used as a source. No contradiction was seen.
- enable_banking.api.transaction_payment_reference: not confirmed by a second check; the old value stays.

## 2026-12-28 — reverify sb1.personal_client.api.new_login_effect (T134 placeholder)
Checked 2026-12-28 by a reverify-facts session with web access. Pages were read through a fetch tool that gives short
quotes and summaries; nothing was run.
- sb1.personal_client.api.new_login_effect: "unknown"/? -> "unknown"/?, status unknown. checked_on left empty, next_check
  2027-01-28 (no trigger). No source that was read says whether a new login ends an earlier one, or what happens when a
  replaced refresh token is used again.
  Not readable: https://developer.sparebank1.no/ gave only its title; https://developer.sparebank1.no/personlig-klient
  redirects to a login that was not followed; the session's permissions refused the fetch of
  https://www.sparebank1.no/nb/ostfold-akershus/bedrift/open-api/gettingstarted.html.
  Read, but silent on both questions (no dates were shown on the pages):
  - https://github.com/SpareBank1/sb1-open-api-tutorial (SpareBank 1), README: "The token endpoint returns a refresh token
    together with the access token, that can be used to get a new oauth token."; "Refresh token is not implemented in this
    application."
  - https://github.com/SpareBank1/sb1-personal-client-python-tutorial (SpareBank 1), README: "The refresh token is valid
    for 30 days, and can be used to get a new access token."
- Partial finds for other facts, which were not changed (sb1.personal_client.api.token_answer and login_request):
  - dto/OauthDto.kt in the Kotlin tutorial has the fields access_token, token_type, expires_in and scope, and no refresh
    token.
  - adapters/SB1ApiAdapter.kt in https://github.com/sparebank1utvikling/SB1_open_api_kotlin_example (SpareBank 1 Utvikling)
    refreshes with the form fields client_id, client_secret, grant_type, refresh_token and redirect_uri, and saves
    `response.refresh_token!!` from the answer. So the example expects a refresh token in the answer to a refresh. It does
    not show whether that token is a new one, or whether the old one still works.
- Lead, not a primary source and not used: a third-party issue says that the portal gives 365 days for the refresh token,
  while sb1.personal_client.refresh_token_lifetime says 30 days [V]. That fact was not changed.

## 2026-12-29 — SB1 developer portal: sb1.personal_client.* (T133, T134, T004)
Checked 2026-12-29 by a session without access to the portal. The user of the app copied the text of its pages, and the
session read those copies; the addresses in the entries were not opened by the session. Pages: the guide Create a
customer client and the FAQ (no dates), Accounts (updated 2026-12-18), Transactions (updated 2026-12-17) and the front
page (news of 2026-12-17). The parts that the pages fold in, such as the types and descriptions of fields, were not in
the copies. The agreement was not read. A fact that rests on a page without a date is L at most, except the two lifetimes,
which were V before. Ids below are without `sb1.personal_client.`.
- access_token_lifetime: "10"/V -> "10"/V, status current, next_check 2027-06-29. Guide: "the access token is valid
  for 10 minutes and the refresh token is valid for 365 days."
- refresh_token_lifetime: "30"/V -> "365"/V, status current, next_check 2027-01-29. Guide: "OAuth refresh_token
  (valid for 365 days)". The tutorials of 2024 say 30 days; the portal is newer.
- pending_transactions: "unknown"/? -> "description, see the entry"/V, status current, next_check 2027-01-29.
  Transactions, example: `"bookingStatus": "PENDING"`.
- api.authorize_url: "unknown"/? -> "https://api.sparebank1.no/oauth/authorize"/V, status current, next_check
  2027-03-31. News: "We plan to phase out the host api-auth.sparebank1.no by the end of March 2027. You must switch
  to api.sparebank1.no."; "This applies to the OAuth endpoints /oauth/authorize, /oauth/token." The guide has the
  full address.
- api.token_url: "unknown"/? -> "https://api.sparebank1.no/oauth/token"/V, status current, next_check 2027-03-31.
  News: "https://api-auth.sparebank1.no/oauth/token becomes https://api.sparebank1.no/oauth/token."
- api.client_authentication: "unknown"/? -> "body"/L, status current, next_check 2027-01-29. Guide: the curl request
  has client_id and client_secret as `--data-urlencode` fields.
- api.bank_parameter: "unknown"/? -> "finInst"/L, status current, next_check 2027-01-29. Guide:
  `&finInst=FINANCIAL_INSTITUTION`.
- api.grant_refused_codes: "unknown"/? -> "invalid_grant"/L, status current, next_check 2027-01-29. RFC 6749 section
  5.2, October 2012, read through a fetch tool: "The provided authorization grant (e.g., authorization code, resource
  owner credentials) or refresh token is invalid, expired, revoked". Not from the bank.
- api.login_request: "unknown"/? -> "description, see the entry"/L, status current, next_check 2027-01-29. Guide: the
  requests of its steps 2, 3 and 5.
- api.token_answer: "unknown"/? -> "description, see the entry"/L, status current, next_check 2027-01-29. Guide,
  answer to a refresh: `"refresh_token": "NEW_REFRESH_TOKEN"`.
- api.revocation: "unknown"/? -> "description, see the entry"/L, status current, next_check 2027-01-29. Guide:
  "immediately log in to the developer portal and delete the customer client."
- api.base_url: "unknown"/? -> "https://api.sparebank1.no"/V, status current, next_check 2027-06-29. Accounts: "Base
  URL: https://api.sparebank1.no/personal/banking/accounts". Transactions has the same origin.
- api.accept_header: "unknown"/? -> "application/vnd.sparebank1.v1+json; charset=utf-8"/V, status current, next_check
  2027-06-29. Transactions: "application/vnd.sparebank1.v1+json; charset=utf-8", "Controls Accept header."
- api.accounts_request: "unknown"/? -> "description, see the entry"/V, status current, next_check 2027-06-29.
  Accounts: "List the caller's accounts"; includeCreditCardAccounts, includeAskAccounts and includePensionAccounts
  have "Default value : false".
- api.transactions_request: "unknown"/? ->
  "/personal/banking/transactions?accountKey={account}&fromDate={from}&toDate={to}"/V, status current, next_check
  2027-06-29. Transactions: the query parameters accountKey (required), fromDate and toDate.
- api.account_fields: "unknown"/? -> "description, see the entry"/V, status current, next_check 2027-06-29. Accounts:
  "If the credit cards cannot be fetched, they are left out of the response instead of failing the request."
- api.transaction_pages: "unknown"/? -> "description, see the entry"/V, status current, next_check 2027-01-29.
  Transactions: "Maximum number of transactions returned"; "Date is based on the date when the transaction was
  performed in Norwegian time."
- api.transaction_fields: "unknown"/? -> "description, see the entry"/V, status current, next_check 2027-06-29.
  Transactions: "The id is not persistent, and may change over sessions"; `"errors": "CREDIT_ACCOUNTS_FAILED"`.
- api.amount_format: "unknown"/? -> "description, see the entry"/V, status current, next_check 2027-01-29.
  Transactions, example: `"amount": 102.21`.
- api.date_format: "unknown"/? -> "description, see the entry"/V, status current, next_check 2027-06-29.
  Transactions, example: `"interestDate": 1612738800000`.
- api.balance_fields: "unknown"/? -> "description, see the entry"/V, status current, next_check 2027-01-29. Accounts,
  example: `"balance": 123.45`, `"availableBalance": 123.45`; both are marked as required.
- api.error_responses: "unknown"/? -> "description, see the entry"/L, status current, next_check 2027-01-29.
  Accounts: "Not found when the account key is not matched, or does not belong to the caller". FAQ: "you will get an
  HTTP 429 response." Guide: "Errors during the OAuth-Flow often generate a generic error message".
- api.request_limits: "unknown"/? -> "description, see the entry"/L, status current, next_check 2027-01-29. FAQ:
  "Normally this quota is 60 API requests each hour."
- Status unknown and label ? kept, next_check 2027-01-29: refresh_rolls_forward, api.login_scope,
  api.refresh_end_field, api.new_login_effect, api.balance_request, api.account_id_stable. What the pages say about
  them is in the notes of the entries. login_scope: the owner decided to keep it unknown, because the tokens can also
  be used to transfer money and no page names a scope that only reads.

## 2026-12-29 — reverify tax.return.loan_figures tax.return.loan_interest_basis tax.return.joint_loans (T153 placeholders)
Checked 2026-12-29 by a reverify-facts session with web access. Pages were read through a fetch tool that gives short
quotes and summaries. "Guidance" is Skatteetaten's guidance to lenders on reporting deposits, loans and interest
(undated, so L at most):
https://www.skatteetaten.no/en/business-and-organisation/reporting-and-industries/third-part-data/bank-finans-og-forsikring/innskudd-utlan-og-renter-mv/rettledning/
- tax.return.loan_figures: "unknown"/? -> each loan account separately, whole kroner to the nearest, balance with due and
  unpaid interest (full text in the entry)/L, status current. next_check 2027-03-31.
  Source: Guidance (Skatteetaten, undated). Quotes: 3.1.3 "Ved rapportering må hver enkelt konto rapporteres for seg.";
  3.1.15 "Beløp skal avrundes til nærmeste hele krone etter vanlige avrundingsregler." and "Dersom en beløpspost er under
  50 øre, oppgis kr 0."; 4 "Lånesaldo som skal rapporteres utgjør totalt utestående beløp inklusiv forfalte, men ikke
  betalte renteterminer."
  Also https://lovdata.no/dokument/SF/forskrift/2016-11-23-1360/KAPITTEL_6-2-2 (Lovdata, § 7-3-4, latest amendment listed
  in force 2026-01-01): "Alle beløp skal oppgis i hele norske kroner."
  Not settled: whether the tax return shows each account or a sum for each lender, and whether the balance of a loan holds
  interest that is not yet due. On the second, Skatte-ABC G-5-5.1
  (https://oppslag.rettskilder.skatteetaten.no/rettskilder2/type/handboker/skatte-abc/gjeldende/skatteabc-G-5, 2026-06-26)
  lists as not deductible debt: "renter av gjeld så lenge renteterminen ikke er forfalt til betaling".
  Not readable: the schema of the tax return and the page that documents it (the session's permissions refused both
  fetches), and the PDF of the file format for lenders (no text could be read).
- tax.return.loan_interest_basis: "unknown"/? -> interest accrued in the year, with exceptions, and with some fees (full
  text in the entry)/L, status current. next_check 2027-03-31.
  Source: Guidance (Skatteetaten, undated). Quotes: 3.1.16, to report "Renter som har påløpt i løpet av året", not to
  report "Renter som er betalt, men ikke påløpt eller forfalt"; 3.1.17 "Slike rentebetalinger skal derfor rapporteres for
  det året de påløper"; 4 "Siden rentene har påløpt, men ikke forfalt, skal A få fradrag."; 3.1.18 "Renter og
  fradragsberettigede kostnader som likestilles med renter rapporteres samlet." (Termingebyr and Etableringsgebyr are
  listed as reported, Purregebyr and Fakturagebyr as not reported).
  Also Skatte-ABC R-12-3.2.3
  (https://oppslag.rettskilder.skatteetaten.no/rettskilder2/type/handboker/skatte-abc/gjeldende/skatteabc-R-12/skatteabc-R-12.037/skatteabc-R-12.077,
  2026-01-07), on interest that is due and not paid: "Rentene kommer først til fradrag det året de betales."
  Not settled: interest that was added to the debt.
- tax.return.joint_loans: "unknown"/? -> divided equally between the co-borrowers/V, status current. next_check
  2027-03-31.
  Source: https://www.skatteetaten.no/en/press/nyhetsrommet/na-kommer-de-forste-skattemeldingene--28-millioner-ligger-an-til-fa-penger-til-gode/
  (Skatteetaten, 2025-03-13). Quote: "Lån og renter fordeles likt mellom medlåntakere i skattemeldingen."
  Still the rule on Skatteetaten's current page
  https://www.skatteetaten.no/en/person/taxes/get-the-taxes-right/bank-and-loans/loans-and-interest-on-loans/division/
  (undated): "Loans you share with others are divided equally between you."; "The interest is also divided equally." The
  exceptions in the notes of the entry are from this page.
  Also § 7-3-4 fifth paragraph (Lovdata, as above): "Har et lån flere låntakere, skal beløp oppgis for den enkelte
  låntaker i samsvar med deres ansvarsforhold."
- tax.return.loan_figures: not confirmed by a second check; the old value stays.
- tax.return.loan_interest_basis: not confirmed by a second check; the old value stays.
- tax.return.joint_loans: not confirmed by a second check; the old value stays.
## 2026-12-29 — reverify tax.text_tables.reuse_terms
Checked 2026-12-29 by a reverify-facts session with web access. Pages were read through a fetch tool that gives short
quotes and summaries, so statements that something is absent rest on its summary.
- tax.text_tables.reuse_terms: "unknown"/? -> "unknown"/?, status unknown. checked_on 2026-12-29, next_check 2027-03-29
  (no trigger). The source was reached but is silent: no terms for the table file were found.
  Source: https://www.skatteetaten.no/en/rates/deduction-tables-in-text-format/ and
  https://www.skatteetaten.no/satser/trekktabeller-i-tekstformat/ (Skatteetaten, both undated). No sentence on licence,
  copyright, reuse or open data. The nearest text is on the use of the tables: "kan benyttes av arbeidsgivere ved test av
  skattetrekk i lønnssystem". It does not say that other use is not allowed.
  Also read, nothing on reuse terms: https://www.skatteetaten.no/om-skatteetaten/sikkerhet/,
  https://www.skatteetaten.no/samarbeidspartnere/, https://www.skatteetaten.no/deling/ and
  https://www.skatteetaten.no/en/deling/inntekt-skatt-og-avgift/intro/finne-data/ (Skatteetaten, undated);
  https://github.com/Skatteetaten/trekktabell (Skatteetaten), where no licence file or licence text was seen in the file
  list, which may have been cut short.
  General law, which does not name the file, so no label rests on it:
  - https://lovdata.no/lov/2006-05-19-16/§7 (offentleglova, Lovdata, last amended LOV-2026-05-29-20 from 2026-07-01).
    Quotes: "Informasjon som det er gitt tilgang til etter lova her eller anna lovgiving"; "kan brukast til eitkvart
    formål"; "dersom ikkje anna lovgiving eller retten til ein tredjeperson er til hinder for det".
  - https://lovdata.no/lov/2018-06-15-40/§14 (åndsverkloven, Lovdata, last amended LOV-2024-12-13-76 from 2025-01-01).
    Quotes: "Lover, forskrifter, rettsavgjørelser og andre vedtak av offentlig myndighet er uten vern etter denne loven.";
    "Det samme gjelder forslag, utredninger, uttalelser og lignende"; "som gjelder offentlig myndighetsutøvelse, og er
    avgitt av offentlig myndighet,". § 24 on databases lists § 14 among the provisions that apply correspondingly.
  - https://lovdata.no/dokument/LTI/lov/2026-06-19-36 (dataforvaltningsloven, Lovdata, 2026-06-19), in force "Kongen
    bestemmer"; no commencement date was found. Quotes: § 5 "kan brukes til ethvert formål"; § 13 "Det kan bare stilles
    vilkår for viderebruk" when they are "nedfelt i en åpen standardlisens".
  That the table file is covered by these rules, and so can be reused freely, is an inference [U].
  Not read: the search page of https://data.norge.no/ (the session's permissions refused the fetch). Two web searches
  found no entry there for the tables; a search summary gives the licence NLOD for another Skatteetaten dataset, which
  says nothing about this file. A written answer from Skatteetaten would settle the question.

## 2026-12-29 — reverify sb1.personal_client.api.row_limit sb1.personal_client.api.card_transactions sb1.personal_client.api.non_unique_id (T160 placeholders)
Checked 2026-12-29 by a reverify-facts session with web access. Pages were read through a fetch tool that gives short
quotes and summaries, so statements that something is absent rest on its summary. No primary source could be read:
https://developer.sparebank1.no/ and its page Transactions
(https://developer.sparebank1.no/#/api/9858DA06FBC842699E8E73B280DAF422) gave only their title. The READMEs of the two
tutorials of SpareBank 1 (https://github.com/SpareBank1/sb1-open-api-tutorial and
https://github.com/SpareBank1/sb1-personal-client-python-tutorial) say nothing on the three questions.
- sb1.personal_client.api.row_limit: unreachable (portal gives only its title); "unknown"/? -> "unknown"/?, status unknown.
- sb1.personal_client.api.card_transactions: unreachable (as above); "unknown"/? -> "unknown"/?, status unknown.
- sb1.personal_client.api.non_unique_id: unreachable (as above); "unknown"/? -> "unknown"/?, status unknown.
- For all three: checked_on left empty, next_check 2027-01-29 (no trigger).
- Leads, not a primary source and not used for a value or label: a third-party project has files that it calls the OpenAPI
  specs of the bank, https://github.com/magnusrodseth/sparebank1-cli/tree/main/docs/api (catalog.json: Transactions
  version 1, lastModified 2026-05-29). The portal's page is newer (2026-12-17). Quotes from transactions_d1e1ab4d...json:
  - rowLimit: "Maximum number of transactions returned", integer, int64; no default or maximum was seen.
  - nonUniqueId: "Can not be used alone as an ID for the transaction". Nothing on whether it stays the same.
  - Credit cards: accountKey is "Keys to the accounts you want to get transactions from" (a list); CREDIT_ACCOUNTS_FAILED
    is "Could not retrieve transactions for some credit card accounts"; CreditCardIdentifiersDTO is "Identifiers used to
    build transaction details URL for credit card transactions." So the request seems to cover cards [U], but no text says
    that the key from the list of accounts is the one to send.
  - Four of the six files for Accounts were read. They have no schema for an account, so the field that tells a credit
    card from a pension agreement was not found.
- To read next: the parts that the portal's page Transactions folds in (the parameter rowLimit, the fields nonUniqueId and
  creditCardIdentifiers, the list of errors) and the fields of an account on the page Accounts, copied by the user of the
  app as on 2026-12-29. What they do not state can only be seen in an answer after the first login.

## 2026-12-31 — reverify sb1.personal_client.api.login_scope sb1.personal_client.api.row_limit sb1.personal_client.api.request_limits
Checked 2026-12-31 by a reverify-facts session with web access. The session could not read the developer portal
(https://developer.sparebank1.no/ gave only its title). The portal and the agreement were read by hand on 2026-12-31, and
the session was given what they say. Only text in quotation marks is a quote. The session itself read the READMEs of the
two official tutorials, through a fetch tool that gives short quotes.
- sb1.personal_client.api.login_scope: "unknown"/? -> "none"/L, status current. next_check 2027-01-29 (no trigger).
  Source: https://developer.sparebank1.no/#/documentation/gettingstarted (SB1, undated), read by hand: the login has no
  scope. The session read the same in https://github.com/SpareBank1/sb1-personal-client-python-tutorial (newest commit
  8090f6b, 2024-03-26), whose login address has only response_type, client_id, redirect_uri, finInst and state. Quote:
  "?response_type=code&client_id=' + client_id + '&redirect_uri=' + redirect_uri". The README of
  https://github.com/SpareBank1/sb1-open-api-tutorial has the same five parameters and no scope.
  L and not V: the guide has no date, and no page says outright that no scope exists. The decision of 2026-12-29 to keep
  this unknown is replaced: that the tokens can also be used to transfer money is now an accepted risk. "none" does not
  make the token read-only; only the adapter is.
- sb1.personal_client.api.row_limit: "unknown"/? -> "unknown"/?, status unknown. checked_on 2026-12-31, next_check
  2027-01-29 (no trigger). Source: https://developer.sparebank1.no/#/api/9858DA06FBC842699E8E73B280DAF422 (SB1, page date
  not noted on 2026-12-31), read by hand. Quote: "Maximum number of transactions returned", type integer (int64). No
  default and no maximum is stated.
- sb1.personal_client.api.request_limits: value and L kept, status current. The agreement (SB1, date not noted), read by
  hand, does not mention automatic calls, and says that documented limits must not be circumvented (not a quote).
  So whether automatic calls are allowed is still not stated. The 60 requests each hour were not checked again, so
  checked_on stays 2026-12-29 and next_check 2027-01-29.
## 2026-12-29 — reverify tax.yearly_tax.* tax.interest_deduction.{timing,loan_fees,joint_loans} tax.holiday_pay.base (T157 placeholders)
Checked 2026-12-29 by a reverify-facts session with web access. Pages were read through a fetch tool that gives short
quotes and summaries. For a law, the source date is that of the latest amending act shown on the page. "ABC R-12" is
https://oppslag.rettskilder.skatteetaten.no/rettskilder2/type/handboker/skatte-abc/gjeldende/skatteabc-R-12/skatteabc-R-12.037/skatteabc-R-12.038
(Skatteetaten, 2026-01-07). The values are texts; see the entries.
- tax.yearly_tax.standard_deduction_rule: "unknown"/? -> text/V, status current. next_check 2027-12-20.
  Source: https://lovdata.no/dokument/NL/lov/1999-03-26-14/KAPITTEL_6-3 (Lovdata, law last changed by LOV-2026-12-21-95).
  Quotes: § 6-32 "gis med 46 prosent av summen av slik inntekt"; "Stortinget fastsetter øvre grenser for minstefradrag
  etter bokstav a og b."; § 6-30 "gis som minstefradrag med mindre skattyteren har hatt større faktiske kostnader". § 6-31
  a refers to § 5-10. Source: https://lovdata.no/dokument/NL/lov/1999-03-26-14/§5-10. Quote: "lønn, honorar, feriepenger
  og annen godtgjørelse vunnet ved arbeid". No lower limit was found in §§ 6-30 to 6-32.
- tax.yearly_tax.ordinary_income_rule: "unknown"/? -> text/L, status current. next_check 2027-01-29.
  Source: Skatte-ABC P-10-1,
  https://oppslag.rettskilder.skatteetaten.no/rettskilder2/type/handboker/skatte-abc/gjeldende/skatteabc-P-10/skatteabc-P-10.003/skatteabc-P-10.012
  (Skatteetaten, 2026-06-04). Quote: "Personfradraget kan ikke føre til negativ inntekt, og kan dermed heller ikke gi
  fremførbart underskudd." Source: https://lovdata.no/dokument/NL/lov/1999-03-26-14/KAPITTEL_15 (Lovdata). Quotes: § 15-4
  "Personlig skattyter skal ha personfradrag i alminnelig inntekt."; § 15-5 "Fradraget gis ved skatteberegningen med 45 000
  kroner, men får ikke virkning ved beregning av trygdeavgift og trinnskatt." Skatte-ABC T-12 (2026-06-04): "særskilt
  fradrag (Finnmarksfradrag) i alminnelig inntekt ved skatteberegningen". L because no text that was read says what happens
  to a zone deduction larger than the income.
- tax.yearly_tax.national_insurance_rule: "unknown"/? -> text/V, status current. next_check 2027-12-20.
  Source: https://lovdata.no/dokument/NL/lov/1997-02-28-19/§23-3 (Lovdata, last act in the amendment list 2026-06-23).
  Quotes: "Trygdeavgift fastsettes i prosent av personinntekt etter skatteloven § 12-2."; "Det skal ikke betales avgift når
  inntekten er inntil 99 650 kroner."; "Avgiften må ikke utgjøre mer enn 25 prosent av den del av inntekten som overstiger
  99 650 kroner." Source: https://lovdata.no/dokument/NL/lov/1999-03-26-14/KAPITTEL_12 (Lovdata). Quote: § 12-2 a "fordel
  vunnet ved arbeid etter § 5-10"; § 5-10 names holiday pay (above). The amounts in data/tax were not compared.
- tax.yearly_tax.bracket_tax_rule: "unknown"/? -> text/L, status current. next_check 2027-01-29.
  Source: https://lovdata.no/dokument/STV/forskrift/2026-12-14-2922, § 3-1 (Lovdata, 2026-12-14). Quotes: "skal av
  personinntekt fastsatt etter skatteloven kapittel 12, svare trinnskatt til staten"; "4,0 pst. for den delen av inntekten
  som overstiger 331 050 kroner,"; "13,7 pst. for den delen av inntekten som overstiger 754 050 kroner,". L because the text
  gives no upper end for a rate; that it stops at the next threshold is only implied. That personal income is a gross amount
  was seen only in a search result (Skatte-ABC P-13-2.1).
- tax.yearly_tax.rounding: "unknown"/? -> "unknown"/?, status unknown, checked_on left empty. next_check 2027-01-29.
  Source: https://lovdata.no/dokument/SFO/forskrift/1984-03-05-1259 (Lovdata), the old rule on rounding to the nearest
  krone. Quote: "Opphevet ved forskrift 9 des 2016 nr. 1533 (i kraft 1 jan 2017)". The skattevedtak for 2027 has no
  rounding rule. The page of Skattebetalingshåndboken on 10-4.7 gave only its menu. A search result says that
  skattebetalingsforskriften § 10-4-4 drops the øre of a claim; the rule itself was not read and is not used.
- tax.interest_deduction.timing: "unknown"/? -> text with one part named as unknown/V, status current. next_check 2027-01-29.
  Source: ABC R-12, 3.2. Quotes: "kan fradras etter hovedregelen i det året det oppstår en ubetinget plikt til å betale
  rentene"; "Rentene kommer først til fradrag det året de betales." (interest due and not paid). Source:
  https://lovdata.no/dokument/NL/lov/1999-03-26-14/KAPITTEL_14 (Lovdata). Quotes: § 14-20 "Renter som er forfalt og ikke
  betalt i det år rentene er påløpt kommer til fradrag i det år betaling skjer."; "For renter av gjeld til Statens
  lånekasse for utdanning gjelder § 14-3 tredje ledd tilsvarende." § 14-3 was not read. What a lender reports: the guide for
  lenders was seen only in a search result; the address that was fetched gave only a menu.
- tax.interest_deduction.loan_fees: "unknown"/? -> text with one part named as unknown/V, status current. next_check
  2027-01-29. Source: ABC R-12, 6.10 and 6.23. Quotes: "Gebyr mv. som har en nær og direkte tilknytning til låneforholdet
  anses som rentekostnader" (example: termingebyr); costs charged by the lender, such as "etableringsgebyr,
  behandlingsgebyr", are "likestilles med renter"; "Kostnader som betales til andre enn långiver er som utgangspunktet ikke å
  anse som renter." Also read: a statement of principle of 2016-03-15,
  https://www.skatteetaten.no/en/rettskilder/type/uttalelser/prinsipputtalelser/det-skatterettslige-rentebegrepet/, which
  agrees on the fee for setting up a loan. Whether a lender reports the fees was not confirmed.
- tax.interest_deduction.joint_loans: "unknown"/? -> text/L, status current. next_check 2027-01-29.
  Source: https://www.skatteetaten.no/en/person/taxes/get-the-taxes-right/bank-and-loans/loans-and-interest-on-loans/division/
  (Skatteetaten, undated, so L at most). Quotes: "the loan is divided equally between you"; "Spouses, registered partners,
  and spouse-equivalent cohabitants may divide interests and loans differently."; "Cohabiting partners and others who share a
  loan cannot divide interest and loans differently."; "The agreement must show the division – for example, 100/0 – and it
  must be signed by all borrowers."
- tax.holiday_pay.base: "unknown"/? -> text with one part named as unknown/V, status current. next_check 2027-01-29.
  Source: https://lovdata.no/dokument/NL/lov/1988-04-29-21/§10 (Lovdata, law last changed by LOV-2023-03-17-3 from
  2024-01-01). Quotes: "Feriepenger fra arbeidsgiver beregnes på grunnlag av arbeidsvederlag som er utbetalt i
  opptjeningsåret."; not part of it: "feriepenger etter loven her som er utbetalt i opptjeningsåret,". How the pay for the
  days of holiday is taken out of the wages: not found in what was read of §§ 10 and 11; the fetch of a page of
  Arbeidstilsynet was refused by the session's permissions. Search results show that collective agreements have methods of
  their own; not used.
- tax.yearly_tax.standard_deduction_rule: not confirmed by a second check; the old value stays.
- tax.yearly_tax.ordinary_income_rule: not confirmed by a second check; the old value stays.
- tax.yearly_tax.national_insurance_rule: not confirmed by a second check; the old value stays.
- tax.yearly_tax.bracket_tax_rule: not confirmed by a second check; the old value stays.
- tax.interest_deduction.timing: not confirmed by a second check; the old value stays.
- tax.interest_deduction.loan_fees: not confirmed by a second check; the old value stays.
- tax.interest_deduction.joint_loans: not confirmed by a second check; the old value stays.
- tax.holiday_pay.base: not confirmed by a second check; the old value stays.

## 2027-01-01 — reverify tax.trekktabell.2027_available
Checked 2027-01-01 by a reverify-facts session with web access. Pages were read through a fetch tool that gives short
quotes and summaries, so statements that something is absent rest on its summary.
- tax.trekktabell.2027_available: "true"/V -> "true"/V (confirmed), status current. next_check 2027-12-01
  (trigger: weekly in December; the December 2026 checks are done, so this is the start of the next December).
  Source: https://github.com/Skatteetaten/trekktabell/commits/master (Skatteetaten, newest commit 2026-12-07). The
  newest commit is still f61c496, "Pull request #24: SPAP-50441 SPAP-49750 Trekkrutine 2027"; no rate update since.
  Quotes (Readme.md on https://github.com/Skatteetaten/trekktabell): "Disse java-klassene beregner tabelltrekk for
  inntektsåret 2027."; "Endringene i skattesatsene for 2027 er lagt inn i klassen `Konstanter`." The rate values in
  Konstanter.java were not re-read.
  Also read: https://www.skatteetaten.no/satser/trekktabeller-i-tekstformat/ (Skatteetaten, undated). Quote:
  "Trekktabellene for 2027 er lagt ut samlet i én tekstfil som inneholder alle tabellene." The zip URL is the one
  logged on 2026-12-16, and no correction notice was seen. The zip was not downloaded.

## 2027-01-01 — reverify sb1.personal_client.api.requests_per_hour (T190 placeholder)
Checked 2027-01-01 by a reverify-facts session with web access. Pages were read through a fetch tool that gives short
quotes and summaries.
- sb1.personal_client.api.requests_per_hour: unreachable (the portal gives only its title); "unknown"/? -> "unknown"/?,
  status unknown. checked_on left empty, next_check 2027-01-29 (no trigger), the same day as api.request_limits.
  Tried: https://developer.sparebank1.no/, https://developer.sparebank1.no/#/documentation/faq (a guessed address) and
  https://developer.sparebank1.no/#/documentation/gettingstarted (SpareBank 1, undated). The READMEs of
  https://github.com/SpareBank1/sb1-open-api-tutorial and
  https://github.com/SpareBank1/sb1-personal-client-python-tutorial name no limit.
  Known from before, not read today: the FAQ (undated), in the copy of 2026-12-29 above: "Normally this quota is 60 API
  requests each hour." On that quote api.request_limits has its value and its L. It was not copied to this entry,
  because a label is raised only on a dated source that is read the same day.
  Leads, seen only in a search summary and not used: a third-party project also names 60 calls an hour. The page
  https://psd2.soa.sparebank1.no/developer/docs/documentation/ gives limits for licensed third parties, which seems to
  be another API.
- sb1.personal_client.api.request_limits: not changed, not checked again.

## 2027-01-02 — reverify tax.yearly_tax.{standard_deduction_rule,ordinary_income_rule,national_insurance_rule,bracket_tax_rule} tax.interest_deduction.{timing,loan_fees}
Checked 2027-01-02 by a reverify-facts session with web access. Pages were read through a fetch tool that gives short
quotes and summaries, so statements that something is absent rest on its summary. For a law, the source date is that of
the latest amending act listed at the section. All six: "unknown"/? -> text/V (see the entries), status current,
next_check 2027-12-20 (no trigger). "Prop." is Prop. 1 LS (2026–2027),
https://www.regjeringen.no/no/dokumenter/prop.-1-ls-20262027/id3176120/?ch=1 (Finansdepartementet, "2. oktober 2026"),
and "ABC R-12" is
https://oppslag.rettskilder.skatteetaten.no/rettskilder2/type/handboker/skatte-abc/gjeldende/skatteabc-R-12/skatteabc-R-12.037/skatteabc-R-12.038
(Skatteetaten, "Publisert 07.01.2026").
- tax.yearly_tax.standard_deduction_rule: "unknown"/? -> text/V, status current.
  Source: https://lovdata.no/dokument/NL/lov/1999-03-26-14/KAPITTEL_6-3 (Lovdata, § 6-32 last amended "18 des 2026 nr. 87
  (i kraft 1 jan 2027"). Quote: "Minstefradrag i lønnsinntekt, jf. skatteloven § 6-31 første ledd bokstav a, c, d og annet
  ledd," (46 percent of that income; letter c: the Storting sets upper limits). Holiday pay:
  https://lovdata.no/dokument/NL/lov/1999-03-26-14/§5-10 (Lovdata, last amended 2018-12-20): "lønn, honorar, feriepenger og
  annen godtgjørelse vunnet ved arbeid i og utenfor tjenesteforhold, men ikke i virksomhet." No lower limit:
  https://www.skatteetaten.no/en/rettskilder/type/skattedirektoratets-meldinger/forskuddsmeldingen-2023/ (Skatteetaten,
  2022-12-21): "Nedre grense for minstefradrag fjernes for å forenkle fradraget."
- tax.yearly_tax.ordinary_income_rule: "unknown"/? -> text/V, status current.
  Source: https://lovdata.no/dokument/NL/lov/1999-03-26-14/KAPITTEL_15 (Lovdata, § 15-4 last amended by the act of
  2026-12-18, § 15-5 by "22 des 2025 nr. 119"). Quotes: § 15-4 "Personlig skattyter skal ha personfradrag i alminnelig
  inntekt."; § 15-5 "skal ha et særskilt fradrag i alminnelig inntekt."; "Fradraget skal ikke påvirke alminnelig inntekt
  fastsatt etter skattelovgivningens øvrige bestemmelser."; "Ved beregningen av skatter får reglene om personfradrag
  tilsvarende anvendelse for fradrag etter denne paragraf,". Source: Skatte-ABC P-10-1,
  https://oppslag.rettskilder.skatteetaten.no/rettskilder2/type/handboker/skatte-abc/gjeldende/skatteabc-P-10/skatteabc-P-10.003/skatteabc-P-10.012
  (Skatteetaten, "Publisert 04.06.2026"): "Personfradraget kan ikke føre til negativ inntekt, og kan dermed heller ikke gi
  fremførbart underskudd." The check of 2026-12-29 gave L because no text names a special deduction larger than the
  income. Still no page says it in those words; V rests on § 15-5 (3) and (4) together with P-10-1. The reservation in (4)
  for skattebetalingsloven § 8-2 (2) could not be read; the heading of § 8-2 is on the distribution of tax.
- tax.yearly_tax.national_insurance_rule: "unknown"/? -> text/V, status current.
  Source: https://lovdata.no/dokument/NL/lov/1997-02-28-19/§23-3 (Lovdata, last amended "23 juni 2026 nr. 65"). Quotes:
  "Trygdeavgift fastsettes i prosent av personinntekt etter skatteloven § 12-2."; "Det skal ikke betales avgift når
  inntekten er inntil 99 650 kroner."; "Avgiften må ikke utgjøre mer enn 25 prosent av den del av inntekten som overstiger
  99 650 kroner." Source: Prop., section 2.3.1: "For det andre betales trygdeavgift og trinnskatt av personinntekt, som er
  brutto arbeids-, trygde- og pensjonsinntekt, uten fradrag." Table 2.1, row "Trygdeavgift (7,6 pst.)": 15 200, 49 400 and
  76 000 for wages of 200 000, 650 000 and 1 000 000. Personal income from work is "fordel vunnet ved arbeid etter § 5-10"
  (skatteloven § 12-2 a, https://lovdata.no/dokument/NL/lov/1999-03-26-14/KAPITTEL_12), which names holiday pay (above).
- tax.yearly_tax.bracket_tax_rule: "unknown"/? -> text/V, status current.
  Source: Prop., section 2.3.1 (quote above) and table 2.1, rules of 2026, wage of 1 000 000: "Trinn 1 (1,7 pst. over
  226 100)" 1 567, "Trinn 2 (4 pst. over 318 300)" 16 270, "Trinn 3 (13,7 pst. over 725 050)" 34 942, "Trinn 4 (16,8 pst.
  over 980 100)" 3 343, "Samlet trinnskatt" 56 122. These amounts fit only when each rate stops at the next threshold,
  which was the open point on 2026-12-29. Source: https://lovdata.no/dokument/STV/forskrift/2026-12-14-2922 § 3-1
  (Lovdata, 2026-12-14): "Personlig skattyter i klasse 0 og 1 skal av personinntekt fastsatt etter skatteloven kapittel
  12,"; "svare trinnskatt til staten med"; "1,7 pst. for den delen av inntekten som overstiger 235 150 kroner,". Also read:
  https://www.skatteetaten.no/satser/trinnskatt/ (Skatteetaten, undated), with an interval for each rate.
- tax.interest_deduction.timing: "unknown"/? -> text/V, status current.
  Source: ABC R-12, 3.2.2: "forfaller til betaling etter utløpet av inntektsåret (etterskuddsrenter)"; "kan fradras etter
  hovedregelen i det året det oppstår en ubetinget plikt til å betale rentene"; "Dette er normalt det året rentene
  påløper." 3.2.3: "men som ikke er betalt ved inntektsårets utgang, kan ikke fradragsføres dette året."; "Rentene kommer
  først til fradrag det året de betales." 3.3: "Gjeldsrenter til Lånekassen føres til fradrag det året de betales
  (kontantprinsippet)". The law agrees: https://lovdata.no/dokument/NL/lov/1999-03-26-14/KAPITTEL_14 (Lovdata, § 14-20 last
  amended 2004-11-19): "Renter som er forfalt og ikke betalt i det år rentene er påløpt kommer til fradrag i det år
  betaling skjer." What a lender reports is in the notes only, as L: Skatteetaten's guidance to lenders (undated),
  https://www.skatteetaten.no/en/business-and-organisation/reporting-and-industries/third-part-data/bank-finans-og-forsikring/innskudd-utlan-og-renter-mv/rettledning/
  3.1.16: "Renter som har påløpt i løpet av året". Not found: interest that is added to the debt.
- tax.interest_deduction.loan_fees: "unknown"/? -> text/V, status current.
  Source: ABC R-12, 6.10: "Gebyr mv. som har en nær og direkte tilknytning til låneforholdet anses som rentekostnader";
  "Dette gjelder for eksempel termingebyr." 6.23.1: "Kostnader som beregnes og kreves av långiver ved etablering,
  opprettholdelse og avvikling av låneforhold"; "likestilles med renter." (examples: etableringsgebyr, behandlingsgebyr).
  6.23.2: "Kostnader som betales til andre enn långiver er som utgangspunkt ikke å anse som renter." What a lender reports
  is in the notes only, as L: the guidance above, 3.1.18: "Renter og fradragsberettigede kostnader som likestilles med
  renter rapporteres samlet."
- Seen on the way, data/tax/2027.json not changed: the trigger of that file seems to be met. The acts of 2026-12-18 (nr. 87)
  and 2026-12-21 (nr. 95, https://lovdata.no/dokument/LTI/lov/2026-12-21-95) are on Lovdata. By the summaries of the fetch
  tool, neither changes the amounts in skatteloven §§ 6-32, 6-44, 6-47 and 15-5, and nr. 95 changes § 6-20: "Fradrag kan
  samlet gis med inntil 8 950 kroner", with effect from income year 2027. union_fees_max is still "unknown" there.
