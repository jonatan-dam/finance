# Runbook: SpareBank 1 Personlig klient

For users of the app whose bank offers SpareBank 1's Personlig klient API (banks with the adapter `sb1`). Status: the
app can log in, import and check on this route. Do the checks by hand (§ Checks by hand) before first use.

## Before you start

The login and the import read public facts from `data/facts.json`. The facts are listed in
`src/consent-command/SPEC.md` § Options of the login and § Options of the reader. None of the needed facts is unknown
(2027-01-01).

When a fact that only this route needs is unknown or has a wrong form:

- `give` refuses with `fact <id>: <unknown or invalid>` before it shows an address, with exit code 1.
- The import writes one line for the bank with the first such id and sends nothing for that bank. It shows the accounts
  of the bank as `skipped, bank-problem` and ends with exit code 2. The other banks are imported.

No setting replaces a fact: it changes only in a facts task, with a dated public source.

The fact `sb1.personal_client.api.login_scope` is `none` [L]: the login takes no scope. This does not mean read-only:
the access is not read-only at the bank; only the app is. The tokens can also be used to transfer money (§ Facts),
and the app never calls Transfer. So protect the client secret and the store accordingly, and see
§ If a token or the client secret may have leaked.

## Facts

- A customer registers a personal client on SpareBank 1's developer portal and logs in with OAuth plus BankID [L].
- Access token: 10 minutes [V]. Refresh token: 365 days [V].
- Documented APIs: Accounts, Transactions, Transfer [V]. The app never calls Transfer.
- The tokens can also be used to transfer money [L: FAQ of the developer portal].
- Normally 60 requests each hour for each API [L].
- Whether there is a sandbox or test environment is unknown [?].

## Never do this on the development machine

Registering the client, storing the client secret, logging in, or holding any token. The development
machine never sees these.

## The secret

The file that `banks[].credentials_ref` names (`secret:<name>` is the file `<name>`) lies in the directory of
`FINANCE_SECRETS_DIR`, outside the repository. It has two lines: the client id, and then the client secret. There is
no third line. Other users have no access to it, the group cannot write to it, and it is not a symbolic link
(`src/secret-refs/SPEC.md` § Rules).

Never paste the two values into a chat, an issue, a commit or a log.

## Register and log in (production machine)

1. Open SpareBank 1's developer portal and log in with BankID.
2. Register a personal client. If the form offers a choice, take only reading of accounts and
   transactions; the guide of the portal shows no such choice [L]. Read the agreement first: whether it
   allows automatic calls is [?].
3. Set the redirect URL to the one the app documents for the production host (VPN-only).
4. Store the client id and secret as in § The secret.
5. In the config, set `adapters.sb1` with `redirect_url` (the same text as in the portal), `max_retries`,
   `retry_backoff_ms`, `max_pages` and `request_timeout_ms`. Set `banks[].bank_key` for the bank: the login address
   has a parameter that names it [L] (fact `sb1.personal_client.api.bank_parameter`).
   A `max_retries` of at least 2 is advised; § The first import says why.
6. In a terminal, run `pnpm finance:consent give <bank>`.
7. Open the shown address in a browser and log in with BankID.
8. Paste the address of the page that the bank sends you back to. The paste is not shown. Paste it nowhere else.
9. Answer which account of the bank belongs to which configured account, read the overview and confirm. When a link
   has changed, the command asks for the word `yes`: give it only when the change is meant.
10. Run `pnpm finance:consent status`: it shows until when the access is usable, and each account.
11. Delete the browser history entry that holds the code.

Before the first question, `give` can say that the list of the bank has:

| Line | Meaning |
|---|---|
| `<n> accounts in another currency` | not in NOK, or without a currency; this route does not import them |
| `<n> accounts without an id` | they cannot be asked for |
| `<n> accounts that this route cannot import, such as credit cards` | entries without an owner [V]; an ordinary account that the bank lists without one is counted here too |
| `the bank reported errors with the list of accounts; an account can be missing` | to keep the links that are in use, stop or skip every account, and try again later |

## The first import

Do this before the import is scheduled.

1. Set `ingest.fetch.overlap_days` to at least 1 and at least the match window
   (`profiles.<id>.pending_match.window_days`, else `ingest.pending_match_window_days`). With less, the bank is not
   imported. `ingest.pending_stale_after_days` or more is advised (`src/ingest/SPEC.md` § Overlap).
2. Write a profile of the bank's own now, without `balance_check`: the values of the default profile in
   `dedup_fields`, `amount_sign` and `booking_date_field`, and `balance_type`. Changing the first three after the
   first import can store items twice (`src/reconcile/SPEC.md` § Settings, under § Balance check on the SB1 route).
3. In `accounts` of the config, put the account with the most transactions first among the accounts of its bank.
   The app compares a list only with the answers for accounts that came before it in the same run; the text on
   `not-shown` below says when this helps.
   Moving an account in the list loses nothing, because stored data is found by account id. The order counts within
   one bank only.
4. Run `pnpm finance:import`.
5. Run it again at once: each account of the bank says `skipped, not-due`, and this route gives exit code 0.

`incomplete` after the counts of an account means that transactions can be missing. The reasons are:

- `errors`: the bank reported errors.
- `not-shown`: the list was not shown to be whole.
- `skipped`: an item could not be read.

`errors` and `not-shown` never come together. With each reason, what arrived is stored, the imported day does not move,
the exit code is 2, and a later fetch tries again. When the first complete answer comes on a later day than the first
import, set what `src/ingest/SPEC.md` § Incomplete answer, "What it means for the readers", says.

`not-shown` does not say that an item is known to be missing. To show that a list is whole, the app can ask once more,
for a longer period. When that answer has more items than the first list, the first list is whole. A list
with all its items within three days in a row is also whole when an earlier account of the bank got an answer with
more items in the same run. This helps no other list. Both ways rest on an assumption:
the bank has one limit for all lists of a run, whatever the account [U]. If this is wrong, a list with all its items
within three days in a row can count as complete although it was cut. An empty list without errors counts as whole.

Some accounts can still stay `not-shown`, when the longer period has no more items than the list:

- the only account of a bank;
- one that no busier account of the bank comes before;
- one whose items are spread over more than three days in a row, whatever the order.

Each such fetch gives exit code 2, and the
alert "import stopped" can follow although nothing is missing (when alerts are set up, [alert-mail.md](alert-mail.md)).
This holds for `not-shown` only; look into `errors`, `skipped` and any other line.

`not-shown` can also be a real cut. When it stays on an account with many items, compare the days of the window with
the bank by hand. If an item is missing, stop the schedule, and report the rule only, never a real value.

When the bank answers the extra request with 429 (too many requests), the account itself keeps what arrived, with
`not-shown`. The later accounts of the bank that would have been asked for
are not asked for in that run and show `rate-limited`. They are tried again after the pause, at a later sync time.

The extra request takes the place of a retry that was not needed. So an `adapters.sb1.max_retries` of at least 2
leaves room for one retry and the extra request. With 1, one retry is enough to leave the list `not-shown`.

## The balance check

The result is `unknown` until `balance_check` is set in the profile. The default profile has none, because it is not
stated which balance is the booked one, whether a balance includes pending items, or which sign a debt has [?] (fact
`sb1.personal_client.api.balance_fields`). Look at this by hand first, outside this repository:

1. The sign of money out has been checked (§ Checks by hand). A wrong `amount_sign` together with a wrong `sign`
   gives `equal`, so `equal` alone does not prove the signs.
2. The profile is the bank's own and has `balance_type` (`"balance"` is recommended [U]).
3. When the first complete answer came on a later day than the first import, `accounts[].balance_check_from` is set.
4. An account with money in it shows it as a positive balance [L], which is `owed_negative`. What an account that
   owes money shows is unknown [?]; look the first time it happens.
5. Trial: set `balance_check` to `{ "includes_pending": false, "sign": "owed_negative" }`. It holds for every account
   of the bank. After each import run `pnpm finance:check --show-amounts` in a terminal, over days with at least one
   expense, one payment in, and one item that is first pending and booked on a later day. During the trial a
   `mismatch` gives exit code 2, and it says nothing about the records yet.
6. Decide:

| Seen | Then |
|---|---|
| `equal` on all days, also while an item was pending | keep the settings |
| a gap of twice each change | `sign` or `amount_sign` is wrong: check the sign again |
| a gap of a pending item that goes away when it is booked | try the other `balance_type`, or set `includes_pending: true` |
| a gap of a booked item that goes away later | rare: keep the settings. Often: take `balance_check` out |
| a gap that stays | see `src/reconcile/SPEC.md` § When the balance and the list differ |

## A new login

A new login is needed at the end that `pnpm finance:consent status` shows (`usable until …`, `expired on …`), or
earlier when the bank refuses the access. Whether a refresh gives a new period is unknown [?] (fact
`sb1.personal_client.refresh_rolls_forward`), so the app counts from the last login. An alert before the end comes
only when the mail settings are made and `pnpm finance:alert` is started ([alert-mail.md](alert-mail.md)); the end is
always shown by `status`.

The import asks for it with one of two lines:

- `<bank>: a new login is needed: finance:consent give <bank>`: do steps 6 to 11 of § Register and log in.
- `<bank>: a new login is needed: finance:consent revoke --forget <bank>, then give <bank>`: what is stored cannot be
  used. Run the first command, then the steps above.

Finish a login once it has started: whether it ends the earlier one is unknown [?]. Afterwards run
`pnpm finance:import` and `pnpm finance:check`.

Before a `revoke` that comes after the counted end, run `pnpm finance:consent status --check`. It refreshes, also
after that end, and so shows whether the access still works.

## Ending the access

1. Run `pnpm finance:consent status --check` to see whether the access works.
2. Delete the client in the developer portal [L] (fact `sb1.personal_client.api.revocation`).
3. Run `pnpm finance:consent revoke <bank>`.

`revoke` only takes the access out of use in the app. The app cannot end it at the bank.

## If a token or the client secret may have leaked

Log in to the developer portal at once and delete the client [L: guide and FAQ of the portal].

## Checks by hand

For the user of the app, with their own access. Only the rule is reported, never the data, and never in this
repository. A fact changes only in a facts task, with a dated public source.
Send no request by hand with a token.

First the two main questions:

- Are pending items delivered (`sb1.personal_client.pending_transactions`)? Answered after some days.
- Can the access be renewed without a login (`sb1.personal_client.refresh_rolls_forward`)? Answered at a renewal.

The ids in brackets start with `sb1.personal_client.`.

### Before the login

- In the agreement: are automatic calls without the user allowed, and is the quota counted for each client
  (`api.request_limits`)?

### At the first login

- If the exchange is refused, look first at the field `state` (`api.login_request`). Sending it needs a code task.
- Is an ordinary account counted as one that cannot be imported (`api.account_fields`)?
- Does the line about errors with the list come although only credit cards are concerned?

### Before the first import

- **First of all, the sign of money out** (`api.amount_format`), and then that of a debt in a balance
  (`api.balance_fields`). No command shows an amount of an answer, so look in the portal or ask the bank. If the rule
  cannot be found, it is unknown [?]: wait, or treat the first import as a trial. For a trial, run
  `pnpm finance:backup` first, and neither push nor schedule until the trial of the balance check is right. If the
  sign was wrong, move the store away, run `pnpm finance:restore <backup>` (`src/backup-command/SPEC.md` § Restore
  command), correct `amount_sign` in the profile and follow the next steps that the restore shows. A new login may be
  needed [L].
- Does an account keep its key after a refresh (`api.account_id_stable`)? Each import refreshes, so
  `account-not-listed` or `client-error` right after a login shows a change. Then log in and link again, and do not
  schedule.
- What is `nonUniqueId`, and does it stay the same (`api.non_unique_id`)?
- In which currency is `amount` for a purchase in another one, and can an amount come with an exponent
  (`api.amount_format`)?
- How far back does the history go, and are both days of a window included (`api.transaction_pages`)?
- Does the key of a credit card work for transactions (`api.card_transactions`)? Cards stay left out until then.

### After some days

- Do pending items come, and all of them? Which other values does `bookingStatus` have (`pending_transactions`)?
- Does `date` change at the booking or later, and how long does a purchase take to be listed and booked? Then adjust
  `overlap_days` and the match window.
- Do answers always carry `errors` about credit cards only, so that each is `incomplete`?
- The trial of § The balance check (`api.balance_fields`).
- Compare one month of a busy account with the bank, where the line of the account had no `incomplete`: is an item
  missing? After the first push the items can be seen in Actual; no command of the app lists them. A missing item means
  that the assumption about the limit does not hold [U]. Do the same for an account with few items whose line had no
  `incomplete`: an item missing there can mean that the accounts have limits of their own [U]. In both cases, stop the
  schedule, and report the rule only. One month without a gap does not prove the assumption.
- Only if it happens: `rate-limited` (`api.request_limits`), and whether `busy` after a crash lasts too long; it lasts
  at most 11 minutes [U].

### At a renewal

- After the counted end, does `status --check` show that the access still works (`refresh_rolls_forward`)?
- Did the new login end the earlier one (`api.new_login_effect`)? Never use a replaced token again on purpose.
- Do the accounts keep their keys after a new login (`api.account_id_stable`)?
- Only if it happens: does the old refresh token work after a lost answer (`api.token_answer`)? A store from a backup
  can need a new login [L].
- How is the access ended at the bank (`api.revocation`)?
