# Runbook: SpareBank 1 Personlig klient

For users of the app whose bank offers SpareBank 1's Personlig klient API. Status: draft; the adapter
is not built yet.

## Facts

- A customer registers a personal client on SpareBank 1's developer portal and logs in with OAuth plus
  BankID [V].
- Access token: 10 minutes [V]. Refresh token: 30 days [V] (an older page said 6 months [U]).
- Documented APIs: Accounts, Transactions, Transfer [V]. The app uses read-only scopes only.

## Never do this on the development machine

Registering the client, storing the client secret, logging in, or holding any token. The development
machine never sees these.

## Steps (production machine)

1. On the production machine, open SpareBank 1's developer portal and log in with BankID.
2. Register a personal client. Choose the narrowest read-only access offered (accounts and
   transactions). Do not enable transfers.
3. Set the redirect URL to the one the app documents for the production host (VPN-only).
4. Store the client id and secret in the production secret store referenced by the instance config.
   Never paste them into a chat, an issue, a commit or a log.
5. Run the app's login command on the production machine; complete BankID in the browser.
6. Confirm the app shows accounts by nickname, then delete any browser history entry that holds a code.

## Unknowns

- Sandbox or test environment [?].
- Rate limits, developer terms, history depth [?].
- Whether the refresh token renews on use or ends after a fixed period [?]. Until known, expect a
  browser login at least every 30 days; the app should alert before the refresh token expires.
