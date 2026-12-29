# Runbook: SpareBank 1 Personlig klient

For users of the app whose bank offers SpareBank 1's Personlig klient API. Status: draft; the adapter
is not built yet.

## Facts

- A customer registers a personal client on SpareBank 1's developer portal and logs in with OAuth plus
  BankID [V].
- Access token: 10 minutes [V]. Refresh token: 365 days [V] (read 2026-12-29; the tutorials of 2024 said 30).
- Documented APIs: Accounts, Transactions, Transfer [V]. The app never calls Transfer.
- The tokens can also be used to transfer money [L: FAQ of the developer portal]. No scope that only reads is
  documented. While that is so, the fact about the scope stays unknown and the app starts no login.
- Normally 60 requests each hour for each API [L].

## Never do this on the development machine

Registering the client, storing the client secret, logging in, or holding any token. The development
machine never sees these.

## Steps (production machine)

1. On the production machine, open SpareBank 1's developer portal and log in with BankID.
2. Register a personal client. If the form offers a choice, take only reading of accounts and
   transactions; the guide of the portal shows no such choice [L]. Read the agreement first: whether it
   allows automatic calls is [?].
3. Set the redirect URL to the one the app documents for the production host (VPN-only).
4. Store the client id and secret in the production secret store referenced by the instance config.
   Never paste them into a chat, an issue, a commit or a log.
5. Run the app's login command on the production machine; complete BankID in the browser.
6. Confirm the app shows accounts by nickname, then delete any browser history entry that holds a code.

## If a token or the client secret may have leaked

Log in to the developer portal at once and delete the client [L: guide and FAQ of the portal].

## Unknowns

- Sandbox or test environment [?].
- Developer terms on automatic calls, history depth, sign of amounts and debts [?].
- A refresh gives a new refresh token [L], but whether that one has a period of its own is [?]. Until
  known, expect a browser login at least every 365 days; the app should alert before the refresh token
  expires.
