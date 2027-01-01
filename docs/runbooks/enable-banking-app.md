# Runbook: Enable Banking restricted-mode app

For users of the app who reach their bank through the Enable Banking PSD2 aggregator. Status: draft;
the app can give a consent and import on this route.

## Facts

- Restricted mode is free for accounts you link yourself; production use is limited to evaluation or
  personal use by private individuals [V, terms updated 2026-01-09].
- Requests are signed with the app owner's own RSA key [V].
- Most banks allow about 4 background fetches a day [V]. Consent length per bank [?].
- A "Mock ASPSP" test bank with synthetic data exists [V].

## Never do this on the development machine

Generating or copying the private key, downloading the app's credentials, linking accounts, or storing
session ids. The key is created on the production machine and never leaves it.

## Steps (production machine)

1. Create an account in Enable Banking's control panel and read the current restricted-mode terms.
2. On the production machine, generate the app's RSA key pair (or let the control panel generate it and
   download the private key directly to the production machine) [L: check which options the panel
   offers]. Restrict the private key file to the service user (mode 600).
3. Register the application in restricted mode with the public key. Record the application id in the
   private instance config, not in the repo.
4. Point the instance config's key path at the private key file.
5. Link the accounts: start the authorisation from the app on the production machine and complete the
   bank's login in the browser.
6. Inspect the bank list for the chosen bank: note the maximum consent length and any notes on
   transaction fields. Record these as a bank profile in the private instance config.
7. Optional: link the Mock ASPSP first to check the setup with synthetic data.

## After setup

- The consent end date is stored by the app. An alert before it expires comes only when the mail settings are made and
  `pnpm finance:alert` is started (see [alert-mail.md](alert-mail.md); renewing: `consent-renewal.md`).
- If the key may be exposed, revoke the application in the control panel and start again.
