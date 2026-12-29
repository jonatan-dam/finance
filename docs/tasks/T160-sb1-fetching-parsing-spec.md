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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The names, dates, limits and missing items come from the developer portal. [V] or [L], as each fact in `data/facts.json` says (`docs/facts-log.md`, 2026-12-29)
- The default for the booking date is the day the transaction was performed. Asking for the details of every transaction gives a real booking date, but costs one request for
  each item against a small hourly quota. The spec phase checks what this does to an item that is booked on a later day. [U]
- An answer with `errors` is stored and parsed, but marked as incomplete, so that what did arrive is not lost. [U]
- The sign of money out and of a debt is not documented [?]. The SPEC keeps `amount_sign` as a setting of the profile, and the default is checked by hand before the first import.
- Whether an account's key survives a new login is not documented [?], so `accountKeyStable` stays false and the user confirms the links again.
- The risk is security: the answers hold account numbers, balances and data about the holder. The rules for money hold too. [U]
- No new dependency, host, port or secret is needed: the host is the one of the login. [L]

## Before first use
- By the user of the app, with their own access and outside this repository; only the rule is reported, never the data: the sign of money out and of a debt, how far back the
  history goes, whether a long list is cut, whether both days of a window are included, and whether an account's key stays the same after a refresh and after a new login.
