# Plan: T177 SB1 adapter: fetch accounts, transactions and balances

Source: `src/adapters/sb1/SPEC.md` § Fetching (SF1 to SF12, G1 to G9) and its approved tests `sb1.reader.*.test.ts` and `sb1.wiring.test.ts`, which are frozen. The types are in `types.ts` already; `createSb1Reader` in
`index.ts` is a stub that throws. The code becomes four new files, each with one job: check the options, send a `GET`, read a list of accounts (pure), and put these together.

## Steps (at most 7)
1. The options: new file `src/adapters/sb1/reader-options.ts`. Done when `pnpm typecheck` passes.
   - One function takes `Sb1ReaderOptions`, copies them first, checks the copy and returns it, so that a later change by the caller has no effect (as `createSb1Login` does). Each failure throws a `RangeError` with a fixed text without any value.
   - `baseUrl`: `URL.parse(text)` (not `new URL`, whose error holds the address) with protocol `https:` and `origin === text`. That also refuses a user name, password, path, query and the standard port.
   - `accept`: `/^[ -~]{1,256}$/`.
   - Both requests: start with one `/` and not two; none of `#`, `\` and white space; no path segment that is `.` or `..`, also when a dot is written as `%2e` or `%2E` (Open questions). The path is what comes before the first `?`; dots in the query are allowed.
   - `accountsRequest`: at most one `?`, no brace. `transactionsRequest`: exactly one `?`, no brace before it; after it each of the three placeholders exactly once, and no brace left when they are taken out; `new URLSearchParams(query).has("rowLimit")` is false.
   - Numbers: `Number.isSafeInteger` and ≥ 1 for `rowLimit` and `requestTimeoutMs`, ≥ 0 for `maxRetries` and `retryBackoffMs`.
2. One `GET` with its retries: new file `src/adapters/sb1/get-request.ts`; the word `export` in `token-request.ts` and `token-answer.ts`. Done when `pnpm typecheck` passes and the tests of the login and tokens still pass.
   - A function takes the context (`http`, `sleep`, `log`, the options), the `op`, the address and the access token. It gives the body of a 2xx answer or an `Sb1ReadError`.
   - The request is built once and used for each attempt: `GET`, headers `accept` and `authorization`, `body` null, `timeoutMs`.
   - Loop from attempt 1: send, log one entry with exactly the four keys, map. Order: no answer gives `network`; 2xx the body; 429 `rate-limited`; 401 `access-refused`; 5xx `server-error`; all else `client-error` with `code: null`. The body of a failed answer is never read.
   - Only `network` and `server-error` are sent again, while `attempt <= maxRetries`, each time after an awaited `sleep(retryBackoffMs)`. `src/adapters/enable-banking/transport.ts` has a loop of the same form to look at; it is not imported.
   - Reuse `retryAfter` and the status constants of `token-request.ts`, and `isToken` of `token-answer.ts`, by adding `export` to them. Nothing else in those two files changes.
3. Reading a list of accounts, pure: new file `src/adapters/sb1/accounts-answer.ts`; a second reader in `src/adapters/sb1/json.ts`. Done when `pnpm typecheck` passes.
   - `readAccountList(body, accountKeyStable)`: `parseJson`, the list `accounts`, then each entry in the order of the SPEC: usable key, a key seen before (`Set`; "shape", also when an entry has no owner), owner, account. Keep the order of the answer.
   - `name`: remove `/[\p{C}\p{Zl}\p{Zp}]/gu`, trim, cut to 40 with `Array.from`, empty gives null. `numberEnd`: remove `/[\s.]/g`, then `/^[A-Za-z0-9]{8,64}$/`, then `slice(-4)`. `currency`: `/^[A-Z]{3}$/`.
   - `incomplete`: `errors` is none of absent, null and an empty list. Compare its form only; never read what it holds.
   - `readBalance(body, accountKey)`: gives the stored text, "json", "shape" or `account-not-listed`. Look only at entries whose `key` equals the account key; `owner` and `errors` do not matter.
   - The numbers must be the text of the answer. Add `parseJsonNumbers` to `json.ts`: `JSON.parse` with a reviver whose third parameter is typed `context?: { readonly source?: string }`, which gives an instance of a small class `JsonNumber` with
     `context.source` for each number. Check with `instanceof`, so that no text or object in an answer can pass for a number. No `Number(...)` and no arithmetic on it.
   - Use `parseJsonNumbers` only in `readBalance`: `isObject` is true for a `JsonNumber`, so in `readAccountList` an `owner` of `7` would count as an owner.
   - A usable account key is one exported check here (`/^[!-~]{1,512}$/`), used for the list and for the link.
4. The reader: new file `src/adapters/sb1/reader.ts`; `src/adapters/sb1/index.ts` exports it. Done when `pnpm test src/adapters/sb1` passes completely.
   - `listAccounts`: the token, the `GET` with `op` "accounts", `readAccountList`.
   - `fetchAccount`: take the values out of the request first; check token, window and link in that order, and give the same error for both parts. Then the transactions, then the balance (`op` "balance"), one after the other and never at the same time.
   - After `access-refused` for the transactions the balance gets the same error without a request; after any other error, also "json", it is asked for.
   - The address of the transactions: replace the three placeholders in one pass (`/\{(account|from|to)\}/g` with a function, not a text, because of `$&`), each value with `encodeURIComponent`, then `&rowLimit=`.
   - The page is `{"rowLimit":` + the limit + `,"answer":` + the body as received + `}`, after `parseJson` says that the body is JSON. The parsed value is dropped.
   - A window day: `/^\d{4}-\d{2}-\d{2}$/` and the same text again from `new Date(ms).toISOString().slice(0, 10)`, as `isoDate` in `src/adapters/enable-banking/parse.ts`. No other module may be imported for it. Compare the two days as texts.
   - `index.ts`: replace the stub and the types it imports for it with `export { createSb1Reader } from "./reader.js";`, and no other new name.
5. The comment on `Sb1Config.max_pages` in `src/config/types.ts`: copy that of `src/config/SPEC.md` § SB1 route options, word for word. Done when the diff of the file is that one line.
   - The comment on `max_pages` of the other route, a few lines below, stays.
6. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - `git diff main -- src/adapters/sb1/token-request.ts src/adapters/sb1/token-answer.ts` shows only added `export` words. `login.ts`, `client.ts` and `http-client.ts` do not change.
   - No error or `RangeError` text in the new files holds a variable.

## Files to touch
- `src/adapters/sb1/reader-options.ts` (new): the check of the options.
- `src/adapters/sb1/get-request.ts` (new): one `GET`, its retries, errors and log.
- `src/adapters/sb1/accounts-answer.ts` (new): the list of accounts and the stored balance.
- `src/adapters/sb1/reader.ts` (new): `createSb1Reader`.
- `src/adapters/sb1/json.ts`: `JsonNumber` and `parseJsonNumbers`.
- `src/adapters/sb1/token-request.ts`, `src/adapters/sb1/token-answer.ts`: `export` on what the reader reuses.
- `src/adapters/sb1/index.ts`: the stub becomes an export.
- `src/config/types.ts`: one comment.
- `docs/tasks/T177-sb1-adapter-fetching.md` and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] SF1 Options: met by steps 1 and 4, checked by `sb1.reader.options.test.ts`.
- [ ] SF2 Requests: met by steps 2 and 4, checked by `sb1.reader.requests.test.ts` and `sb1.reader.properties.test.ts`.
- [ ] SF3 Refused before a request, in the order token, window, link: met by step 4, checked by `sb1.reader.requests.test.ts`.
- [ ] SF4 List of accounts: met by steps 3 and 4, checked by `sb1.reader.accounts.test.ts` and `sb1.reader.properties.test.ts`.
- [ ] SF5 Wrong or incomplete list: met by step 3, checked by `sb1.reader.accounts.test.ts`.
- [ ] SF6 Stored transactions: met by step 4, checked by `sb1.reader.stored.test.ts` and `sb1.reader.properties.test.ts`.
- [ ] SF7 Stored balance: met by step 3, checked by `sb1.reader.stored.test.ts` and `sb1.reader.properties.test.ts`.
- [ ] SF8 No balance: met by steps 3 and 4, checked by `sb1.reader.stored.test.ts`.
- [ ] SF9 Errors of a `GET`: met by step 2, checked by `sb1.reader.errors.test.ts`.
- [ ] SF10 The two parts: met by steps 2 and 4, checked by `sb1.reader.errors.test.ts` and `sb1.reader.properties.test.ts`.
- [ ] SF11 Secrecy: met by steps 2, 3 and 4, checked by `sb1.reader.secrets.test.ts` and `sb1.reader.properties.test.ts`.
- [ ] SF12 Wiring: met by step 4, checked by `sb1.wiring.test.ts`, `sb1.reader.wiring.test.ts` and `sb1.reader.types.test.ts`.

## Risks
- Money: a number of the balance that went through a float would be stored wrong without a sign. `context.source` gives the text as it is written, also for `1500.00`, `-0`, `1e400`, a number of 20 digits and a member that is there twice
  [V] (tried on the Node of this repository on 2026-12-30). The types of TypeScript 6 do not know the third parameter, but accept it when it is optional [V] (tried with the compiler). No cast is needed.
- `JSON.parse` with a reviver throws a `RangeError` for lists nested some thousand levels deep, where a plain `JSON.parse` does not [V] (5000 levels, tried). `parseJsonNumbers` must catch it, as `parseJson` does, so that `fetchAccount`
  never rejects. The balance is then "json", although the body is JSON. Accepted: no real list of accounts looks like that, and nothing wrong is stored [L].
- The goal says that the login, the tokens and the HTTP client do not change. Adding `export` changes no behaviour, and it keeps one rule for a usable token and for `retry-after` instead of two copies [U]. Step 6 checks the diff.
- An approved test refuses number literals that equal a value in `data/`. The spec phase compared the lengths of this section with `data/` [V]; the proof of the tests phase passed too. Write the lengths inside the patterns where that reads well.
- An approved test refuses texts in the code with a name in front of or a digit behind "bank" [V]. The new texts need neither.
- State before the code, run in the plan phase on 2026-12-30: `pnpm typecheck` passes; 504 tests of `src/adapters/sb1` fail on the stub, as they must. Elsewhere only 9 tests fail, all B11 and B14 of `src/actual-sync`, which are known to
  fail in the AI sandbox only [V]. Report them as such.
- `pnpm check` joins its parts with `&&`, so in the sandbox it stops at B11 and B14. Run the parts by themselves (Check commands).
- `docs/STATUS.md` has 60 lines, the most it may have [V]. Change lines, do not add any.

## Open questions
- Is a dot segment written as `%2e` in the path of a request refused too? The SPEC names only `.` and `..`, but `URL` reads the encoded forms the same way [V] (tried). Recommended: refuse them, in any mix of capitals (step 1). No approved test
  covers it, so name it in Progress as built and untested.
- May a `name` end with a space when the cut to 40 falls just after one? The SPEC trims before it cuts. Recommended: keep the order of the SPEC and allow it (step 3).

## Check commands
- `pnpm test <path>` takes a path or the start of one. Leave out the `--`: with it, all test files run.
- After steps 1 to 3: `pnpm typecheck`, and `pnpm test src/adapters/sb1/sb1.tokens src/adapters/sb1/sb1.errors src/adapters/sb1/sb1.invariants`. `pnpm check:fast` can pass only after step 4. After step 4: `pnpm test src/adapters/sb1`.
- Before `/end-session`: every part of `pnpm check`. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm fixtures:check`, `pnpm secrets:scan` and `pnpm public:check` do not depend on each other and can run at the same time.
- The whole of `pnpm test` can run as two parts that together are all tests: `pnpm test src/actual-sync` (10 s, with the 9 known failures) and `pnpm test --exclude 'src/actual-sync/**'` (about 40 s) [V] (timed on 2026-12-30). Then
  `pnpm test:tools` and `pnpm test:golden`.
