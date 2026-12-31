---
id: T177
title: "SB1 adapter: fetch accounts, transactions and balances"
module: adapters/sb1
type: feature
risk: security
spec: src/adapters/sb1/SPEC.md#fetching
allow_deps: false
depends_on: [T135, T154, T160]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Build § Fetching of `src/adapters/sb1/SPEC.md` (approved with T160, SF1 to SF12): `createSb1Reader`. Afterwards the adapter can list the accounts that an access covers, and fetch the transactions
and the balance of one account as texts that the caller stores before anything is parsed. It uses the HTTP client and the error types of T135. Nothing calls it yet: `give` for an SB1 bank and
the route in `src/ingest` are tasks of their own.

In scope:
- `createSb1Reader` and the types of § Types of fetching, with the rules of § Requests and answers, § What is stored and § Facts and options of the reader.
- What § Incomplete answers asks of fetching: an answer with errors, or with as many items as the row limit, is stored unchanged, with the row limit that was sent.
- The two approved tests that § Acceptance criteria of fetching names under "Approved tests that change", and no other.
- The comment on `Sb1Config.max_pages` in `src/config/types.ts`: the text of `src/config/SPEC.md` § SB1 route options is copied. Only this comment changes there.
- `src/adapters/sb1/CLAUDE.md` and the lines of the SPEC that say that fetching is not built are brought in line.

Not in this task:
- Parsing and profiles, which is only a draft. Nothing is built from it.
- The function that builds `Sb1ReaderOptions` from facts and config: it belongs to the task of `give`.
- Any change to the login, the tokens and the HTTP client (LT1 to LT12).
- Credit cards and pension agreements: they are counted and not listed.
- Any call to the real API, also not to try something out.

## Acceptance criteria (copied from the approved SPEC section)
From `src/adapters/sb1/SPEC.md` § Acceptance criteria of fetching. The examples G1 to G9 are in § Synthetic examples of fetching there.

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

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done in the implement phase:** the options (`T177: check the options of the reader`), one `GET` (`T177: send one GET with its retries`), the list and the balance (`T177: read a list of accounts and
  the balance to store`), the reader (`T177: createSb1Reader`), and the comment in the config types (`T177: say that max_pages has no effect`).
- **Done in the tests phase:** the types of § Types of fetching, a stub of `createSb1Reader`, and tests for SF1 to SF12 with the examples G1 to G9. Commit: `T177: hand-off tests`. The tests, all in `src/adapters/sb1`:
  - `sb1.reader.options.test.ts`: SF1 (G1, and the last accepted and first refused value of each option).
  - `sb1.reader.requests.test.ts`: SF2 (G2) and SF3 (G3, and the order token, window, link).
  - `sb1.reader.accounts.test.ts`: SF4 (G4, and the rules of each member) and SF5 (G5).
  - `sb1.reader.stored.test.ts`: SF6 (G6), SF7 (G7) and SF8 (G8).
  - `sb1.reader.errors.test.ts`: SF9 (G9, for `listAccounts` and for both parts of `fetchAccount`) and SF10.
  - `sb1.reader.secrets.test.ts`: SF11.
  - `sb1.reader.properties.test.ts`: the five invariants of fetching, and SF2, SF4, SF6, SF7, SF10 and SF11 for generated input.
  - `sb1.reader.types.test.ts`: SF12, the types; the type check decides these.
  - `sb1.reader.wiring.test.ts`: SF12 at run time: only the injected client, no `POST`, the log is optional.
  - `sb1.wiring.test.ts` (approved, changed as the SPEC says): SF12, the names that `index.ts` exports. Its tests on imports, `node:fs`, the global `fetch` and the fixtures cover the new files as they are.
- Proof: 516 tests in 10 files pass with the throwaway implementation. Shown to fail: 504 on the stubs, 2 on 32 deliberate faults, 4 by the type check only. Not checked (names that existed before): 6. Slow
  (over 1 s): none.
- **Next step:** the review and the security pass, then the merge gate.
- **Failing checks:** `pnpm check` stops at `pnpm test` in the AI sandbox: 9 tests of B11 and B14 in `src/actual-sync`, known to fail there only; the other 18153 tests pass. The parts after it were run by
  themselves and pass: `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check`.
- **Files changed in the implement phase:** in `src/adapters/sb1`: `reader-options.ts`, `get-request.ts`, `accounts-answer.ts` and `reader.ts` (new), `json.ts`, `index.ts`, and `token-request.ts` and
  `token-answer.ts` (only the word `export`); `src/config/types.ts` (one comment), `docs/STATUS.md`, this file.
- **Files changed in the tests phase:** `src/adapters/sb1/index.ts`, `src/adapters/sb1/types.ts`, the ten test files above, `tests/helpers/sb1-reader.ts`, `fixtures/adapters/sb1/fetching.json`, `docs/STATUS.md`, this file.
- SPEC-QUESTION: Is an encoded dot segment (`%2e%2e`) in the path of `accountsRequest` or `transactionsRequest` refused too? The SPEC names only `.` and `..`, but `URL` reads the encoded forms the same way. No test covers it. Recommended: refuse them, in any mix of capitals.
- SPEC-QUESTION: May a `name` end with a space when the cut to 40 code points falls just after one? The SPEC trims before it cuts. No test covers it. Recommended: keep the order of the SPEC and allow it.
Follow-up task: SB1 adapter: bring the SPEC or the code in line on a balance answer that is valid JSON but nested too deeply to read (the code gives "json"; `src/adapters/sb1/SPEC.md` § Fetching gives "json" only for a body that is not JSON). Recommended: say it in the SPEC.

## Decisions and assumptions (with labels)
- The section is approved and has 12 criteria, SF1 to SF12. The spec phase copies them and does not add any. [V] (read in `src/adapters/sb1/SPEC.md`)
- No fact has to be checked before this is built: the tests use invented options and answers. The facts that are still [?], `sb1.personal_client.api.row_limit` among them, stop the use and not
  the building. [V] (read in § Facts and options of the reader)
- The SPEC says that the `paths` of this task name `src/config/types.ts`. The runner accepts `paths:` only for a chore, so the list is empty and the file is named in the goal; the roles of a
  feature may write it. The spec phase corrects that remark in the SPEC. [V] (read in `scripts/new-tasks.mjs` and `.claude/roles.json`)
- The risk is security: the reader handles access tokens, and the answers hold account numbers, balances and data about the holder. [U]
- No new dependency, host, port or secret is needed: the host comes from a fact that is already checked, and the HTTP client is there. [V] (read in `data/facts.json` and the SPEC)

Decided in the spec phase, in an unattended run; each choice is the recommended option:
- The section was compared with the code and tests of T135 and the facts: the types, the log entry and the error types fit, and no rule, criterion or example changes. 12 criteria, so no split. [V] (read on
  2026-12-30; nothing was run)
- Of the lengths that `TECHNICAL` in `sb1.invariants.test.ts` may grow by, none is needed today: 4 is in it already, and 8, 40, 64, 256 and 512 are not values in `data/`. So that test should not have to
  change. [V] (compared with `data/facts.json` and `data/tax/` on 2026-12-30)
- Each number of the stored balance must be the text of the answer (SF7), which a plain `JSON.parse` loses. How the text is read is for the plan. [U]
- The role of the implement phase may not write a SPEC or `CLAUDE.md`, so their lines already say "built by T177". They are true once this task is merged. [V] (read in `.claude/roles.json`)
- Two places outside this module still say that fetching, or the adapter, is not built: `src/consent-command/SPEC.md` § The commands for an SB1 bank (`give`), which the spec phase of T178 changes, and the
  first lines of `docs/runbooks/sb1-personal-client.md`, which belong to the follow-up task for the runbook. [U]

Decided in the tests phase, in an unattended run; each choice is the recommended option:
- The titles of the two tests under "LT12 exports" changed with their lists, because "exactly the three functions" and "exactly the names of § Adapter interface" would be wrong with the new names. No other
  approved test changed, and `TECHNICAL` in `sb1.invariants.test.ts` did not have to grow. [V] (all tests ran with the proof)
- The accounts are expected in the order of the answer, as in G4; the SPEC does not say so in words. [U]
- With `retryBackoffMs` of any value, `sleep` is called before each new request and waited for. [V] (read in § Requests and answers, Errors of a `GET`)
- `rowLimit` without a value counts as a parameter `rowLimit` in `transactionsRequest`, so it is refused. [U]

Decided in the plan phase, in an unattended run; each choice is the recommended option:
- The text of a number in the balance comes from `JSON.parse` with a reviver and its `context.source`. No own parser and no dependency. [V] (tried on the Node of this repository on 2026-12-30)
- A list of accounts that is nested some thousand levels deep gives "json" for the balance, because the reviver cannot read it. Nothing wrong is stored. [L]
- `token-request.ts` and `token-answer.ts` get the word `export` on what the reader reuses (the check of a token, `retry-after`, the statuses). Their behaviour does not change, so LT1 to LT12 stay as they are. [U]
- Both SPEC-QUESTIONs above are in the plan's Open questions, with the same recommended answers. [U]

Decided in the implement phase, in an unattended run:
- An encoded dot segment (`%2e`, in any mix of capitals) in the path of a request is refused, and a `name` may end with a space after the cut to 40, as the plan recommends. Both are built and untested. [U]
- A day of the window is checked by comparing its whole UTC time text, not the first characters of it as the plan describes: the number for that cut has the same value as a fact in `data/`, which an
  approved test refuses. The rule is the same. [L]

## Before first use
- By the user of the app, with their own access and outside this repository, as § Open questions of fetching says; only the rule is reported, never the data. Nothing is fetched while the fact
  `sb1.personal_client.api.row_limit` is unknown.
