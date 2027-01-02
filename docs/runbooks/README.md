# Runbooks

Manual steps that only the owner of an installation can do. They are generic: no personal details,
no real identifiers. Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

The development machine never holds tokens, keys, bank exports, databases or backups. Steps that
involve any of those happen on the production machine only.

| Runbook | When |
|---|---|
| [install-linux.md](install-linux.md) | Installing the app on a Linux machine with systemd, updating it, and before a restore |
| [sb1-personal-client.md](sb1-personal-client.md) | Setting up SpareBank 1's Personlig klient API access, the login and the first import |
| [enable-banking-app.md](enable-banking-app.md) | Setting up an Enable Banking restricted-mode app and linking accounts |
| [consent-renewal.md](consent-renewal.md) | A consent ends soon or has ended |
| [alert-mail.md](alert-mail.md) | Setting up the e-mails that warn the user of the app, and reading what the command says |
| [monthly-loan-balances.md](monthly-loan-balances.md) | Once a month, for each loan; after the end of a year, to compare it with the pre-filled tax return |
| [tax-golden-runs.md](tax-golden-runs.md) | Adding golden tests from Skatteetaten's tax calculator |
| [tax-card-check.md](tax-card-check.md) | A new tax card is published |
| [withholding-tables.md](withholding-tables.md) | After a change of the income year, when the withholding tables are used |
