---
id: T160
title: "SB1 adapter: fetching and parsing (spec)"
module: adapters/sb1
type: spec-only
risk: security
spec: src/adapters/sb1/SPEC.md#draft-fetching-and-parsing
allow_deps: false
depends_on: [T135, T154, T155, T156]
paths: []
created: 2026-12-29
source: roadmap G10
---
## Goal
Turn § Draft: fetching and parsing in `src/adapters/sb1/SPEC.md` into a section that can be approved and built: how the adapter lists accounts, fetches the
transactions and the balance of one account, and parses the stored answers. The facts it waited for were read from the developer portal on 2026-12-29;
§ What the checked facts settle has the real names of the API and seven rules that the draft must change or add. Roadmap G10 asks for an approved SPEC first. No code.

In scope:
- Every `‹name›` of the draft is replaced by the real name, and § What the checked facts settle is worked in and then removed. What is still [?] keeps its label.
- The balance: read from the answer that lists the accounts, so `balanceRequest` and its template go. Which part of that answer may be stored: only the entry of the
  account that was asked for, without the data about its holder.
- Incomplete answers: what an entry in `errors`, a missing account and a possible cut by `rowLimit` give, for the caller and for what is stored. Such an answer never
  counts as complete, and never makes a stored item vanish.
- The dates: the list has the day a transaction was performed and the interest date, and no booking date. The section picks what `bookingDate` and the default
  `booking_date_field` are, and says what that means for deduplication and for `src/ingest`.
- The default profile and `SB1_UNSTABLE_FIELDS`: `transaction_id` is not persistent and stays out of `dedup_fields`. Whether another field may be used needs a checked fact.
- Amounts and currency that the API marks as optional, and a currency other than NOK. An amount is never guessed and never a floating-point value.
- Credit cards and pension agreements: which kinds of account are listed, and what is refused, since their key does not work in every request.
- How many requests a fetch of one account needs, so that the route in `src/ingest` can stay within `sb1.personal_client.api.request_limits`.
- The closed list of requests: `POST` to `tokenUrl`, and `GET` for the accounts and the transactions. No transfer, and no other `POST`.
- `src/adapters/sb1/CLAUDE.md` is brought in line.
- Acceptance criteria with invariants and synthetic examples, at most 12 for each task that builds them. If fetching and parsing need more, the SPEC divides them over two
  follow-up tasks. § Out of scope keeps a `Follow-up task:` line for each later piece, in the order in which they must be built.

Not in this task:
- Code, and any change to the login, the tokens and the HTTP client (LT1 to LT12). Whether the exchange must send `state` is a task of its own after the first login by hand.
- The value of `sb1.personal_client.api.login_scope`: it stays unknown by decision of the owner, so no login starts. That does not hold up this SPEC, because its tests use
  invented answers.
- `give` for an SB1 bank, the route in `src/ingest`, the import command and the balance check.
- Transfers of any kind.

## Acceptance criteria (copied from the approved SPEC section)
From `src/adapters/sb1/SPEC.md` § Fetching and parsing, which has the full rules and the examples G1 to G9 and P1 to P9. They are built by two follow-up tasks.

Fetching (first follow-up task):
- [ ] SF1 **Options.** `createSb1Reader` throws a `RangeError` for each option of G1, with a text that holds none of the options, and accepts the setup.
- [ ] SF2 **Requests.** `listAccounts` sends exactly the request of G2, and `fetchAccount` exactly the two of G2 in that order: method, address, headers, `body` null
      and `timeoutMs`. An account key with `&`, `=`, `/`, `{from}` and `$&` comes back unchanged from the query.
- [ ] SF3 **Refused before a request.** Each case of G3 gives the named error, for both parts in `fetchAccount`, and no request is sent. When several apply, the
      order is token, window, link.
- [ ] SF4 **List of accounts.** `listAccounts` gives the accounts and counts of G4, with `matchKey` null, or equal to `accountKey` when `accountKeyStable` is true.
- [ ] SF5 **Wrong or incomplete list.** Each body of G5 gives the named error, or the accounts with the named `incomplete`.
- [ ] SF6 **Stored transactions.** `pages` has exactly the one text of G6, with the body unchanged, also for a body with `errors`, with `rowLimit` items or more, and
      without a list `transactions`. A body that is not JSON gives "json". The result has the `accountId` and `window` of the request.
- [ ] SF7 **Stored balance.** `body` is exactly the text of G7. With markers in every other member of the entry, in its `owner`, in another account and beside the
      list, the result holds no marker.
- [ ] SF8 **No balance.** Each answer of G8 gives the named error for the balance, and the transactions stay `ok`.
- [ ] SF9 **Errors of a `GET`.** Each answer of G9 gives the named result, for `listAccounts` and for both parts of `fetchAccount`, with the named number of requests
      and calls of `sleep`. The `code` of `client-error` is null also for a body with an `error` of `OAuthErrorCode`.
- [ ] SF10 **The two parts.** After `access-refused` for the transactions no second request is sent, and the balance has the same error. After every other error of
      G9 the balance is still asked for. For any answers, `fetchAccount` sends at most `maxRetries` + 1 requests to each of the two addresses, and `listAccounts` as
      many in all.
- [ ] SF11 **Secrecy.** With markers as access token, account key, account id, and in every field and header of an answer, no error holds a marker, and each log
      entry has exactly the four keys of `Sb1LogEntry` and holds none. There is one entry per request; `op` is "accounts" for `listAccounts`, and "transactions" and
      "balance" for the two parts of `fetchAccount`; `attempt` counts from 1 for each part.
- [ ] SF12 **Wiring.** `index.ts` also exports `createSb1Reader` and the types of § Types of fetching, and no other new name. The rules of LT12 on imports, `node:fs`
      and the global `fetch` hold for the new files. No request is a `POST`. Every fixture carries `"_synthetic": true`.

Parsing and profiles (second follow-up task):
- [ ] SP1 **Shape.** Each stored text of P1 gives the named `invalid-response`. An empty list gives an empty batch with `incomplete` and `skipped` empty.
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
- [ ] SP8 **Batch.** `window`, `accountId` and `rawRef` are those passed in, the transactions are in the order of the answer, and every item of the answer is either a
      transaction or in `skipped`. The same input gives a deep-equal result, and the input is not changed.
- [ ] SP9 **Balance.** `parseBalance` gives the results of P8. `amount_sign` changes none of them.
- [ ] SP10 **Profiles.** `checkBank` gives the results of P9, the first error in the order of § Profiles, and exactly the default profile for `profile: null`.
- [ ] SP11 **Secrecy and wiring.** With markers in every text of a stored answer, no error and no entry of `skipped` holds one. `index.ts` also exports the names of
      § Types of parsing and profiles, and no other new name. The rules of LT12 on imports hold for the new files. Every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** the draft in `src/adapters/sb1/SPEC.md` is now § Fetching and parsing, with types, rules, criteria (SF1 to SF12, SP1 to SP11), invariants and synthetic examples;
  § What the checked facts settle is worked in and removed. The follow-up list there is in build order. Three new [?] facts. Commit: "T160: hand-off spec".
- **Next step:** the spec gate. After the merge: a task for the first follow-up line, "SB1 adapter: fetching", then "SB1 adapter: parsing and profiles".
- **Failing checks:** none that this task causes. In the AI sandbox `pnpm test` has 9 failing tests in `src/actual-sync` (B11 and B14), which `docs/STATUS.md` lists as failing there only.
  Passed: the tests of `src/adapters/sb1`, `src/facts` and the SB1 part of `src/consent-command`, and the checks of fixtures, secrets and public text. Types and lint were not
  run, because no code changed.
- **Files changed:** `src/adapters/sb1/SPEC.md`, `src/adapters/sb1/CLAUDE.md`, `src/consent-command/SPEC.md`, `src/ingest/SPEC.md`, `data/facts.json`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The names, dates, limits and missing items come from the developer portal. [V] or [L], as each fact in `data/facts.json` says (`docs/facts-log.md`, 2026-12-29)
- The default for the booking date is the day the transaction was performed. Asking for the details of every transaction gives a real booking date, but costs one request for
  each item against a small hourly quota. The spec phase checks what this does to an item that is booked on a later day. [U]
- An answer with `errors` is stored and parsed, but marked as incomplete, so that what did arrive is not lost. [U]
- The sign of money out and of a debt is not documented [?]. The SPEC keeps `amount_sign` as a setting of the profile, and the default is checked by hand before the first import.
- Whether an account's key survives a new login is not documented [?], so `accountKeyStable` stays false and the user confirms the links again.
- The risk is security: the answers hold account numbers, balances and data about the holder. The rules for money hold too. [U]
- No new dependency, host, port or secret is needed: the host is the one of the login. [L]

Decided in the spec phase, without an interview:
- 23 criteria, divided over two follow-up tasks, as the goal asks when there are more than 12: fetching (SF1 to SF12) and parsing with profiles (SP1 to SP11). Each can be
  tested and merged on its own. `give` needs only the first. [U]
- The section keeps the anchor `draft-fetching-and-parsing`, because this task file names it, and gets `fetching-and-parsing` beside it. [U]
- `bookingDate` is the day the transaction was performed, and `transaction_date` is the only `booking_date_field` that this route accepts. The API selects by that day [V], so
  only that day is whole within a window, which the keys of ingest need. An item booked on a later day is matched to its pending version by the approved rules of ingest, as
  long as the window still covers it; the SPEC says what `overlap_days` must cover. [U]
- Days are counted in `Europe/Oslo` and not in `sync.timezone`: the API counts in Norwegian time [V]. Another zone would move midnight to the day before. [U]
- Default `dedup_fields` are day and amount, without the description that the draft had. Equal items of a day are numbered, so the sum stays right when a text changes; with
  the text in the key a changed text would store the item twice. The price is that an item can carry the text of another one of the same day and amount. [U]
- `transaction_id` and `non_unique_id` are left out of `fields` altogether, not only out of `dedup_fields`: an id that changes would give an event for every item at each
  fetch. [U]
- The fields of the other party have the names of the other route (`creditor_*`, `debtor_*`), by the sign of the amount, because the payment detection of the loans reads those
  names. [U]
- An item that cannot be read with certainty (status, amount, currency or date) is skipped and named, and the answer is then incomplete. It does not refuse the whole answer, as
  the draft and the other route do: one odd item would otherwise stop the account for as long as the window covers it. Nothing is guessed. [U]
- An incomplete answer is imported, and the caller must not move the imported day. That needs a change in `src/ingest`, which the spec of its route makes. While it lasts, the
  approved alert "import stopped" tells the user. [U]
- The reader always sends a `rowLimit` of its own, from a new fact, and a list with that many items counts as cut. The default of the API is unknown [?], so without this a cut
  could not be seen. While the fact is unknown, nothing is fetched. [U]
- The stored answer with transactions is the body unchanged, inside a small wrapper with the row limit that was sent, so that a later change of the option cannot hide a cut. The
  stored balance has three members of one entry and nothing else. [U]
- Balances are named `balance` and `availableBalance`, as in the API, and not "booked": whether `balance` is the booked one is unknown. [?]
- Credit cards and pension agreements are recognised by the missing `owner` [V], counted, and not listed. Whether a card's key works for transactions is unknown [?], and an empty
  list would look like a card without purchases. A follow-up spec brings cards once the fact is checked. [U]
- `max_pages` in the config has no effect on this route. It stays required, because taking it out would make existing configs invalid. [U]
- The setup errors have the field `bank` and not `bankId`: an approved test of this module refuses names that look like BankID. [V] (read in `sb1.invariants.test.ts`)
- Three new facts with the label [?]: `sb1.personal_client.api.row_limit`, `.card_transactions` and `.non_unique_id`. None holds up building; the first one holds up fetching. [U]
- Small edits outside the module bring other specs in line: `src/consent-command/SPEC.md` and `src/ingest/SPEC.md` no longer call this part a draft. No rule or criterion changes
  there. [U]

## Before first use
- By the user of the app, with their own access and outside this repository; only the rule is reported, never the data: the sign of money out and of a debt, how far back the
  history goes, whether a long list is cut, whether both days of a window are included, and whether an account's key stays the same after a refresh and after a new login.
- In the same way: which `rowLimit` the API accepts and applies (fact `sb1.personal_client.api.row_limit`; nothing is fetched before it is known), whether a credit card's key works
  for transactions, whether `date` or a description changes when an item is booked or later, how long a purchase takes to be listed and booked (for `overlap_days`), and whether
  an ordinary account's answer has `errors` about credit cards.
