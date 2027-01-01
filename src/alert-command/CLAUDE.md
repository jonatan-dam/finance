# src/alert-command

Purpose: Composition root of the alerts: config, secrets and store; asks the rules of `src/alerts` which alerts are due, sends the new ones in one e-mail
and remembers their keys. T191 is the spec, T192 builds the function, T193 specifies and builds the entry file behind `pnpm finance:alert`.
Read SPEC.md first. Public API: `src/alert-command/index.ts` (nothing else is imported from outside).

## Invariants
- `runAlertCommand` never rejects. Exit codes: 0 nothing new, or sent and saved; 1 refused, clock wrong or an exception, and nothing was sent or saved; 2 a part
  could not be read, the message was not sent, or the list was not saved. An alert is never a reason for 2.
- Which alerts are due, their keys and texts, and how a mail is sent belong to `src/alerts`: never repeat or adjust it here.
- One order of all steps (SPEC § Order of a command). A config without `alerts.mail_server` is refused at the start, also when no alert is due.
- When the list of sent keys cannot be read, nothing is sent and nothing else is read. It is never treated as empty.
- One attempt to send per command. The keys are saved after the sending and only when the list changed: `keysIfSent` only after `sent`, else `keysIfNotSent`.
  Twice is better than never.
- A part that cannot be read gets a line and code 2, and the others still count. It never makes a condition over.
- `now` is read once, after all reading, and is the same for the rules and the mail.
- The output holds only the fixed lines of SPEC § Output, configured bank and account ids, and codes. Never a key, a consent id, an address, host, user
  name, password, amount, day, number of alerts, text of an alert, or text from the mail server or an exception. A refusal never repeats an argument.
- It writes only the list of sent keys; only `openStore` can create or migrate the file. It holds no lock while it sends.
- It contacts only the configured mail server, only through `sendAlertMail` with the injected `connect` and `randomBytes`, unchanged (ADR 0025). No port is opened.
- No stop flag: a signal may end the process at any moment (SPEC § Stop signal and longest time).
- Money is integer øre; never a float for money. No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data, host or credentials. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts` (only types), `src/config/index.ts`, `src/store/index.ts` (`openStore`), `src/secret-refs/index.ts` (only in `start.ts`), and
  besides types only the named values (all of them in SPEC § Imports and disk) of: `src/consent-command/index.ts` (`readBankConsent`), `src/ingest/index.ts` (`storedImportProgress`), `src/reconcile/index.ts`
  (`checkBalances`), `src/facts/index.ts` (`loadData`), `src/tax/index.ts` (`taxCardGap`), `src/alerts/index.ts` (the four rules, `planAlerts`, `sendAlertMail`).
- No package, no `node:` built-in, no global `process`, timer, `fetch`, random source or clock. Only the entry file `main.ts` may import `node:tls` (`connect`),
  `node:crypto` (`randomBytes`), `node:module` and `node:path` and use the global `process`, `import.meta` and the clock; of the app it imports only this module's
  index file, after the start checks. It uses no timer and no `fetch`.
- Nothing imports this module but its entry file and its tests. Nothing imports `main.ts`.

## Entry file `main.ts` (SPEC § Entry file, T193)
- It refuses to start without `--disable-sigusr1` in `process.execArgv`, before anything else (ADR 0017).
- Right after that it refuses to start when `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` is set, whatever the value: one fixed line, before any other file of
  the app is loaded.
- It passes `connect` and `randomBytes` themselves, never a wrapper, and never sets an option of the connection.
- No signal handler: a signal ends the process at once, and at most the same alerts are sent twice.
- A closed stdout or stderr never ends the process or changes the exit code. It ends with `process.exit`, but only after both outputs have taken every line.
- `repoDir` and `dataDir` come from the location of `main.ts`, never from the working directory. It holds no logic of the alerts.
- No test contacts a mail server outside the machine: a host under `invalid`, a start file (`--import`) that sends its lookup to 127.0.0.1, and an authority made at run
  time (SPEC § Acceptance criteria, Entry file). Never add a switch for tests to the program.
- The check by hand (SPEC § Check by hand) with a real mail server is done by the user of the app, never by an AI session.

Test only this module: `pnpm test -- src/alert-command`
