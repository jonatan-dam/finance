# Plan: T163 Alerts: send a message by e-mail

"SPEC" is `src/alerts/SPEC.md` § Sending by e-mail. The code is split so that only one file touches the connection and the timers; the other files are pure and never see the `MailIo.connect` function.

## Steps (at most 7)
1. Types: `src/alerts/mail-types.ts` (new), `src/alerts/types.ts`, `src/alerts/index.ts`. Done when `pnpm typecheck` passes and `src/alerts/import-alerts.test.ts` is green again.
   - Move the six mail types, with their comments, out of `types.ts`, together with the two `import type` lines for `node:tls` and `node:stream`. `mail-types.ts` takes `AlertMessage` from `./types.js`; `types.ts` never imports a
     `mail-*.ts` file, since the test of IA1 follows its imports.
   - `index.ts` re-exports the types from `./mail-types.js`. The stub of the function stays until step 5.
2. Input: `src/alerts/mail-input.ts` (new). Done when the type check and lint pass; its tests can only turn green in step 5.
   - `checkedMail(mail, randomBytes)` gives a `CheckedMail` of plain strings and numbers, or `null`. One `try` around all of it, without reading the error, gives `null`. It is synchronous and runs before the first `await`.
   - Read every property once into a local value, copy the lines, and check the copies. Only the copies leave this function: no reference to `mail`, its `Date` or the array of bytes.
   - Check `typeof` before a pattern, and `Array.isArray` for the lines, because `RegExp.test` turns other values into text. Patterns cover the whole text, without the flag `m`.
   - DNS name: split at the dots and check each label. For an address, check the domain with `A-Z` turned into lower case letter by letter, not with `toLowerCase()` on the whole text, which makes a `k` of U+212A. `src/config/schema.ts` has
     the same rules, but does not export them, and EM1 allows no import from it: write them again here.
   - Password: no control character, `isWellFormed()`, and `Buffer.byteLength` of user and password together at most 370.
   - `now`: a copy, accepted when its time is at least 0 and its UTC year at most 9999, written so that `NaN` is refused.
   - Call `randomBytes(16)` once, after the other checks. Require the length 16 and keep the hex text.
3. Message: `src/alerts/mail-message.ts` (new). Done when it gives the text of M1 for the values of the examples, by reading it against SPEC § The message.
   - `messageText(checked)`: the nine headers, an empty line, the lines with one more `.` where they start with one, and `.`; CRLF after each.
   - The date is `toUTCString()` with `GMT` at the end replaced by `+0000`.
4. Answers and conversation: `src/alerts/mail-answers.ts`, `src/alerts/mail-conversation.ts` (new, both pure). Done when the type check and lint pass.
   - Reader: takes a piece as `latin1` text and gives "not complete", `protocol`, or an answer with its code, the texts of its lines and whether more bytes followed in the piece. It looks for the LF only in the new piece, so that pieces of one
     byte stay cheap. It checks each line once its LF is there (CR before it, form, same code) and stops at the last line of the answer.
   - The text of a line can hold any byte, also a CR: use `[\s\S]*`, not `.`.
   - Conversation: a generator that yields turns `{ write, accepted, reason, last }` and gets the texts of an accepted answer back. It follows the table of SPEC § Conversation, and ends with `no-login-method` or with "taken". `write` is `null`
     for the greeting, and `last` is true only for the message.
   - Login methods: only lines after the first, split at spaces, compared in upper case, collected over all `AUTH` lines. `PLAIN` before `LOGIN`.
5. Connection: `src/alerts/mail-send.ts` (new) with `sendAlertMail`; `src/alerts/index.ts` re-exports it and loses the stub. Done when all tests in `src/alerts` pass.
   - States: connecting, securing, talking, goodbye, over. An `error`, `end` or `close` gives `network`, `tls`, `network`, `sent` and nothing, in that order. The listener takes no error argument.
   - Start the timer of `SEND_LIMIT_MS`, then call `io.connect` once with the seven options in a `try`. Attach all listeners in the same turn, and never remove the one for `error`.
   - Data: in goodbye, any bytes give `sent`. Else count first. Before `secureConnect` only keep the bytes, and no longer once there are more than `MAX_ANSWER_BYTES`.
   - `secureConnect`: when `authorized` is false, `tls`. Then, with too many bytes, `protocol`. Else read the kept bytes, joined, as one piece. This is the only way into talking, and only talking writes.
   - After a complete answer: `protocol` when more bytes followed and the turn is not `last`; then the code; then the next turn, each in one `write`.
   - After "taken": stop the first timer, start the one of `GOODBYE_LIMIT_MS`, write `QUIT`.
   - One function ends the call: state over, both timers cleared, `destroy()`, then resolve. It does nothing the second time.
6. Read the new files against SPEC § Connection, § Limits and § Secrecy. Done when each of these holds.
   - The seven options are written out, none comes from the input or the environment except host and port, and `checkServerIdentity` and `rootCertificates` are passed on unchanged (the list as a copy).
   - No path writes before the check, no value of the input, the server or an error is in a result or a thrown error, and nothing is logged.
   - The comments at the top of the files name the SPEC section, and the comment in `types.ts` about moving the types is gone.
7. Full check: all files. Done when `pnpm check` passes, apart from B11 and B14 in the AI sandbox.

## Files to touch
- `src/alerts/mail-types.ts`, `mail-input.ts`, `mail-message.ts`, `mail-answers.ts`, `mail-conversation.ts`, `mail-send.ts`: new, as above
- `src/alerts/types.ts`: the mail types and the two `node:` imports leave
- `src/alerts/index.ts`: re-exports; the stub and its lint comment leave
- `docs/STATUS.md` and the task file: by `/end-session`

## Acceptance criteria
- [ ] EM1 exports, types and imports: met by steps 1 and 5, checked by `src/alerts/alert-conditions.exports.test.ts`, and by `src/alerts/import-alerts.test.ts` for the files of the other rules
- [ ] EM2 input V1 to V10, and changes after the call: met by steps 2 and 5, checked by `src/alerts/send-mail.input.test.ts`
- [ ] EM3 one call of `connect` with the seven options: met by step 5, checked by `src/alerts/send-mail.connection.test.ts`
- [ ] EM4 nothing written before the check: met by step 5, checked by `src/alerts/send-mail.connection.test.ts`
- [ ] EM5 the real check of the certificate: met by step 5, checked by `src/alerts/send-mail.tls.test.ts`
- [ ] EM6 conversations C1 to C3: met by steps 4 and 5, checked by `src/alerts/send-mail.conversation.test.ts`
- [ ] EM7 messages M1 to M4: met by steps 2 and 3, checked by `src/alerts/send-mail.conversation.test.ts`
- [ ] EM8 refusals F1 to F13 and every other code: met by steps 4 and 5, checked by `src/alerts/send-mail.answers.test.ts`
- [ ] EM9 form of answers N1 to N10: met by steps 4 and 5, checked by `src/alerts/send-mail.answers.test.ts`
- [ ] EM10 broken and silent connections: met by step 5, checked by `src/alerts/send-mail.ends.test.ts`
- [ ] EM11 after `QUIT`, and what is left: met by step 5, checked by `src/alerts/send-mail.ends.test.ts`
- [ ] EM12 secrecy: met by steps 5 and 6, checked by `src/alerts/send-mail.secrecy.test.ts`
- [ ] The five invariants of § Invariants › Sending by e-mail: met by steps 2 to 5, checked by `src/alerts/send-mail.properties.test.ts`

## Risks
- The tests for sending stay red until step 5, because they all go through `sendAlertMail`. `pnpm check:fast` after steps 1 to 4 therefore shows only whether the types hold and no other test breaks. [V] (run on 2027-01-01: 224 tests of the
  module fail on the stubs, among them one in `import-alerts.test.ts`, for the reason in step 1)
- The exports test refuses some names anywhere in the code, also as the name of a method or property: `process`, `globalThis`, `performance`, `setInterval`, `setImmediate`, and in `mail-*.ts` also `crypto` and `AbortSignal`. `mail-*.ts` may
  import only `node:tls`, `node:stream` and the module's own files, so not `src/core` and not `node:buffer`; the global `Buffer` is fine. [V] (read in the test)
- An exception in a listener would end the process. Mitigation: the listeners call only the pure reader and generator, which do not throw, and the one function that ends the call.
- Real servers can behave differently from the scripts of the tests [L]. No test contacts one; H1 to H5 stay under "Before first use" in the task file.
- ADR 0025 is still proposed. The code follows it and the merged SPEC, and changes neither; accepting it is for the owner.
- No new dependency, setting, fact or listening port. The function has no caller yet, so nothing contacts an outside host after this task.

## Open questions
1. In steps 1 to 6 of the conversation, one piece holds a complete answer that refuses and then more bytes: `protocol` or the reason of the step? Recommended [U]: `protocol`, since the rule on more bytes has only step 7 as its exception. No test
   covers it. Both end the attempt without a write.
2. More than 65_536 bytes arrive before `secureConnect`: `protocol` at once or after the check of the certificate? Recommended [U]: after the check, since these bytes are looked at only then; when the check fails, the result is `tls`. The tests
   accept both.
3. Several pieces arrive before `secureConnect`, and the first ends with a complete greeting: do the later ones count as more bytes in the same piece? Recommended [U]: yes, the kept bytes are joined and read as one piece, so the result is
   `protocol`. A server has nothing more to say before the first command. No test covers it.

## Check commands
- pnpm check:fast after each step; pnpm check before /end-session
- For this module only: `pnpm exec vitest run src/alerts` (about 2 s). `pnpm test -- src/alerts` ran every test file when tried on 2027-01-01 (about 53 s). [V]
