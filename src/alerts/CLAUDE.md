# src/alerts

Purpose: Alerts for consent expiry, balance mismatch, tax-card interest gap and an import that fails or stops.
Read SPEC.md first. Public API: `src/alerts/index.ts` (nothing else is imported from outside).

## Invariants
- Alert text carries no balances, amounts or account details; it names the condition and where to look.
- Thresholds (warning days, tax-card gap, days without an import) come from config.
- Each alert is sent once per condition and period, not on every run.
- Pure functions decide which alerts are due: no store, config, clock or network, and `now` is an argument (SPEC §Alert conditions).
- A message holds only the fixed texts of the SPEC and a warning day: never a bank or account id, a date or a code. A key is never
  sent, printed or logged.
- The key of the tax-card gap holds the two interest amounts. An `unknown` gap is no alert, but never treat it as no gap.
- An import that fails or stops is one condition per account, whatever the cause (SPEC §Import that fails or stops). It is over only when
  the import works again: a consent that is missing or has ended, or a value that cannot be read, never makes it over.
- The form of a key is stored data: changing it needs a plan for the keys that are already stored.
- An alert counts as sent only after the sending part has said `sent` and the keys have been saved. Twice is better than never.
- Sending (SPEC §Sending by e-mail, ADR 0025): TLS from the first byte, certificate and host name always checked with the options set in the
  code, nothing written before that check, no STARTTLS, no fallback, one attempt per call. Never add an option or a setting that weakens this.
- `sent` only after the server's 250 to the whole message; everything else is `failed` with a fixed word. The function never rejects.
- Never log or return the password, the user, an address, the host, or anything from the server or an error. `EHLO` and `Message-ID` never
  name the machine.
- No private key or certificate in the repository, also not for tests: a test helper makes them at run time.
- Days left are calendar days in the configured time zone, never a number of hours.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/store/index.ts`, `src/reconcile/index.ts` (only types),
  `src/tax/index.ts` (only types, for SPEC §Tax-card gap).
  The files of SPEC §Alert conditions import only the types of `reconcile`; those of §Tax-card gap only `core` and the types of `tax`;
  those of §Import that fails or stops only the types of `core`. The import progress comes in as an argument, never from `ingest`.
- Only the sending files, `mail-*.ts`, import `node:tls` (`rootCertificates`, `checkServerIdentity` and types) and the types of `node:stream`,
  and only they use `setTimeout`. `connect`, random bytes and `now` come in as arguments. No package.
- Must not import: `facts`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `loans`, `actual-sync`; never another module's internal files.
- `reconcile` and `tax` never import this module. The command that reads config, secrets, consents and store and calls this module is
  `src/alert-command` (specified in T191, built by T192; SPEC §What runs the alerts).
- Network I/O to the configured alert channel only (I/O boundary: ADR 0003).

Test only this module: `pnpm test -- src/alerts`
