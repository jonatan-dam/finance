---
id: T179
title: "SB1 adapter: parsing and profiles (spec)"
module: adapters/sb1
type: spec-only
risk: money
spec: src/adapters/sb1/SPEC.md#draft-parsing-and-profiles
allow_deps: false
depends_on: [T160]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Turn § Draft: parsing and profiles in `src/adapters/sb1/SPEC.md` into a section that can be approved and built. It says how the stored answers of § Fetching become the shared types of `src/core/SPEC.md`
§ Adapter output types: `parseTransactions`, `parseBalance`, and `checkBank` for the profile of a bank. Roadmap G10 asks for an approved SPEC, and the route in `src/ingest` needs this part. No code.

In scope:
- Each rule of the draft is checked against § Fetching, the facts `sb1.personal_client.*` in `data/facts.json`, and the approved rules of `src/core`, `src/ingest` and `src/config`, and changed where they do
  not fit. The word "draft" then goes, here and in `src/adapters/sb1/CLAUDE.md`.
- Amounts: read from the text of the answer into øre, never through a floating-point value. An item that cannot be read with certainty is skipped and named, never guessed.
- Incomplete answers: how the parser says that an answer has errors, may have been cut or has skipped items, by the binding rules of § Incomplete answers.
- The day of a transaction, the default profile, the fields that a profile may name, and the ids that it may not name.
- The proposed criteria SP1 to SP11 with their invariants and the examples P1 to P9: checked, changed where needed, and made the acceptance criteria of the follow-up code task, at most 12.
- The approved tests that the code task may change are named, and § Out of scope keeps a `Follow-up task:` line for each later piece, in the order in which they must be built.

Not in this task:
- Code, and any change to § Fetching (SF1 to SF12) or to the login (LT1 to LT12).
- The route in `src/ingest`, the import command and the balance check. What they must do with an incomplete answer stays in their own follow-up lines.
- Credit cards, accounts and purchases in another currency than NOK, and currency conversion.
- A value for a fact that is still unknown. What is [?] keeps its label.

## Acceptance criteria (copied from the approved SPEC section)
From `src/adapters/sb1/SPEC.md` § Parsing and profiles, which has the full rules and the examples P1 to P9. They are built by the follow-up task "SB1 adapter: parsing and
profiles".

- [ ] SP1 **Shape.** Each stored text of P1 gives the named `invalid-response`. An empty list gives an empty batch with `incomplete` and `skipped` empty. For any texts
      `parseTransactions` and `parseBalance` give a result and never throw.
- [ ] SP2 **Status.** The items of P2 give `booked`, `pending` or a skipped item with the reason "status".
- [ ] SP3 **Amount and sign.** The amounts of P3 give the named øre or a skipped item with the reason "amount". With `amount_sign` "debit_positive" each sign is
      turned around, and zero is `0` with both, never `-0`.
- [ ] SP4 **Currency.** The items of P4 give a transaction or a skipped item with the reason "currency".
- [ ] SP5 **Dates.** The dates of P5 give the named day in `transactionDate`, in `fields.transaction_date`, and in `bookingDate` for a booked item (null for a pending
      one), or a skipped item with the reason "date". An `interestDate` of the same values gives `value_date` or null, and never a skipped item. The result is the
      same with every `TZ` of the process.
- [ ] SP6 **Fields and description.** `fields` of P6 are exactly those named, with the keys of `SB1_FIELDS` in that order, and `description` is the text named. No value
      of `id` or `nonUniqueId` is anywhere in the result.
- [ ] SP7 **Incomplete.** The answers of P7 give the named `incomplete`, in the order of the type, and `batch.pendingComplete` is true only when `incomplete` is empty
      and `rules.pendingComplete` is true. An item with several faults is skipped once, with the first reason in the order status, amount, currency, date.
- [ ] SP8 **Batch.** `window`, `accountId` and `rawRef` are those passed in, the transactions are in the order of the answer, also one whose day is outside the window,
      and every item of the answer is either a transaction or in `skipped`. The same input gives a deep-equal result, and the input is not changed.
- [ ] SP9 **Balance.** `parseBalance` gives the results of P8, with the `accountId` and `rawRef` passed in. `amount_sign` changes none of them.
- [ ] SP10 **Profiles.** `checkBank` gives the results of P9, the first error in the order of § Profiles, and exactly the default profile for `profile: null`. The
      profiles that were passed in are not changed.
- [ ] SP11 **Secrecy and wiring.** With markers in every text of a stored answer, no error and no entry of `skipped` holds one. `index.ts` also exports the names of
      § Types of parsing and profiles, and no other new name. The rules of LT12 on imports, `node:fs` and the global `fetch` hold for the new files. Every fixture
      carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done, waiting for the spec gate.
- **Done:** § Parsing and profiles in `src/adapters/sb1/SPEC.md`, with SP1 to SP11, the invariants, the examples P1 to P9 and the approved tests that the code task may
  change. Text in other files that called it a draft is brought in line. Commit: "T179: hand-off spec".
- **Next step:** the spec gate. After the merge: a task "SB1 adapter: parsing and profiles" for the code, then the spec of the route in `src/ingest`.
- **Failing checks:** `pnpm test`: 9 tests of B11 and B14 in `src/actual-sync`, known to fail in the AI sandbox only; the other 18294 pass. `pnpm public:check` and `pnpm secrets:scan` pass.
  Types, lint and the format check were not run, because only text changed.
- **Files changed:** `src/adapters/sb1/SPEC.md`, `src/adapters/sb1/CLAUDE.md`, `src/ingest/SPEC.md`, `src/import-command/SPEC.md`, `src/consent-command/SPEC.md`, `src/loans/SPEC.md`,
  `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- No fact has to be checked before this part is specified or built. [V] (read in § Fact of the parser) The open ones each have a safe result: the sign of an amount is a setting of the profile, a second currency
  makes an item skipped, and the ids of the bank are not used.
- It needs only the types and the stored texts of § Fetching, which are approved, so it does not wait for the code of T177. [V] (read in § Out of scope)
- When T177 has been merged first, the spec phase keeps its changes to the SPEC and to `CLAUDE.md`. [U]
- The choices of the draft stand in the task file of T160 as proposals. The recommended answer to each is to keep it, unless the check finds a rule that it breaks. [U]
- The risk is money: this part decides the amount, the sign and the day of every transaction on this route. The rules for secrecy hold too, because the answers hold personal data. [U]
- No new dependency is needed. [L]

Decided in the spec phase, in an unattended run; each choice is the recommended option:
- 11 criteria, so no split. The choices of the draft are kept, except for the points below. [U]
- Changed: `stable_id_field` is refused whatever it names. The draft allowed each name of `SB1_FIELDS`. With such a field ingest gives pending items with the same value one key and books
  on it without looking at the amount, so two purchases could become one. [V] (read in `src/ingest/SPEC.md` § Keys and § Pending to booked) That refusal is the safe result is a choice. [U]
- Added: an item without `currencyCode` but with a `currencyAmount` is skipped as "currency". The draft did not mention `currencyAmount`, which the fact
  `sb1.personal_client.api.amount_format` names, and would have read `amount` as NOK. [U]
- Added: a stored text that is nested too deeply to read gives "json", and the parsers never throw. `JSON.parse` with a reviver fails at 5000 levels, and without one it reads 100 000.
  [V] (tried on Node.js 26.13.1 on 2026-12-30) § Fetching has the same question about its balance answer; that stays a follow-up of T177, because this task does not change it.
- Added to the table of days: `date` that becomes an earlier day when an item is booked, and an item outside the window. Both follow from the rules of ingest. [V] (read in
  `src/ingest/SPEC.md` § Pending to booked)
- The day of a transaction, the zone `Europe/Oslo`, the default `dedup_fields` (day and amount), and skipping one unclear item instead of refusing the answer stay as in the draft. No approved
  rule of core, ingest or config was found that they break. [U]
- An incomplete batch does not keep the promise in the comment on `FetchBatch` in `src/core`. § Incomplete answers already allows its import; the follow-up line of the ingest route now names
  that comment too. [U]
- In § Fetching only three references to the draft have a new name. No rule, criterion or example of it changes. The old anchor stays, because this file names it. [U]
- No new fact is needed: each open question has a fact already, or is checked by hand. [U]

## Before first use
- By the user of the app, with their own access and outside this repository, before the first import: the points of § Open questions of parsing, the sign of money out first. Only the rule is reported,
  never the data.
