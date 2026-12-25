---
id: T073
title: "Consent command: stored consent, aggregator options and reading for an import"
module: consent-command
type: feature
risk: security
spec: src/consent-command/SPEC.md#consent-command
allow_deps: false
paths: []
created: 2026-12-25
---
## Goal
Build the first part of `src/consent-command/SPEC.md` that can be merged on its own: the form of the stored document and
its check on read (§ Stored document), `aggregatorOptions` (§ Start of a command) and `readBankConsent` (§ Reading for an
import). The import command needs these two functions, and `give` builds on them. The behaviour was approved in T070 and is
not reopened, except for errors found in the spec phase.

The spec phase splits the follow-up task "give and renew" in § Out of scope, because its 15 criteria are too many for one
task: this task, then giving a first consent (T074), then the renewal. It says which part of CC1 and CC21 belongs to which
task.

Not in this task:
- `runConsentCommand` and everything it does: arguments, secrets, prompts, requests and output.
- The rule "Change" of § Stored document (load, check, change, save): it comes with the first command that writes.
- The import command, and any change to the store, the config or the adapter.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] CC1 (T073's part) `src/consent-command/index.ts` exports exactly `readBankConsent`, `aggregatorOptions` and the type
      `BankConsent`. The module imports only what §Imports and disk allows, and `package.json` has no new dependency.
- [ ] CC3 `aggregatorOptions` gives the options of the table for a valid facts file. The lifetime is the fact when that is
      below 3600, else 3600. Each case of a wrong form gives `fact-invalid` with the fact's id.
- [ ] CC13 `readBankConsent` gives the consent and links as in §Reading for an import, also for an expired consent; `null` and
      `[]` for revision 0 and after a revoke; `stored-invalid` for each broken rule of "Check on read"; and `storage` for a
      damaged blob. Its result holds no session id and no match key.
- [ ] CC21 (T073's part) The examples O1 to O8 and I1 to I10 pass as tests, and every fixture carries `"_synthetic": true`
      where it has a place for it.
- [ ] CC22 For each of its six facts, `aggregatorOptions` gives `fact-unknown` with the fact's id when the value is "unknown"
      and when the facts file does not have the id, and `fact-invalid` when the unit is `days`. With two failing facts, the
      first one in the order of the table is reported. An error has exactly the keys `kind` and `id`, and no part of a value.
- [ ] CC23 `readBankConsent` gives links in the order asked for, one for an id asked for twice, and none for an id without a
      link. It gives `stored-invalid` for each case of "Details of the check" that is not valid, and accepts a `matchKey` of
      null and an instant that occurs twice in `mayBeOpen`. After `close()` it gives `storage`. An error has exactly the key
      `kind`. A wrong `bankId` rejects with `RangeError`. No call changes a row.

The invariants of SPEC § Invariants, "Stored consent, options and reading (T073)", become property tests.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; the SPEC waits at the spec gate.
- **Done:** sorted the criteria of `src/consent-command/SPEC.md` by task, added the details, criteria (CC22, CC23),
  invariants and examples (O1 to O8, I1 to I10) of this task, and split the follow-up tasks in § Out of scope. Commit:
  "T073: hand-off spec".
- **Next step:** the spec gate; then the tests phase writes tests for the criteria above. The test of SR1 in
  `src/secret-refs` stays as it is.
- **Failing checks:** none. Only the public check and the fast check were run; no code changed.
- **Files changed:** `src/consent-command/SPEC.md`, `src/secret-refs/SPEC.md`,
  `docs/tasks/T073-consent-stored-options-read.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The criteria are CC3, CC13 and the part of CC1 about `readBankConsent`, `aggregatorOptions`, the type `BankConsent` and
  the imports. [U]
- `runConsentCommand` and `ConsentCommandIo` are not exported until they are built, so no stub of them is merged. [U]
- "After a revoke" in CC13 is tested with an empty document that is saved through the store, because `revoke` does not
  exist yet. [U]
- Risk is `security`: the stored document holds session ids, and `readBankConsent` must never return one. [L]
- `allow_deps: false`: only the repository's own modules are needed. [L]
- The six facts that `aggregatorOptions` reads are [V] in `data/facts.json` (`base_url` checked 2026-12-12, the other five
  2026-12-24). Tests use synthetic facts files.

Decided in the spec session, unattended:
- The approved criteria CC2 to CC20 are unchanged; they are only sorted under the task that builds them. [V]
- CC1 has one more sentence: which names T073 exports. Without it, T073 could meet CC1 only with a stub. The final list of
  exports is the same. [U]
- SR1 in `src/secret-refs/SPEC.md` said that the first task of this module changes its list of importers. T073 needs no
  secret, so that is now T074. The test of SR1 stays as it is in T073. [U]
- CC22 and CC23 are new. They fill gaps in the approved text and change no rule. The task has 6 criteria, two of them in
  part, so it is not split further. [U]
- A fact id that the file does not have gives `fact-unknown`, not an exception: the facts file is input, and the user then
  sees which id is missing. [U]
- A wrong unit gives `fact-invalid`. The first failing fact in the order of the table is reported. [U]
- The base URL must equal the `origin` of the URL it parses to. This is the approved "origin without a path or trailing
  slash" as one exact check. [U]
- An account id asked for twice gives one link, because ingest refuses two links for one account (`src/ingest/route.ts`). [U]
- The check covers the whole document also when only `current` is used, and a stored `null` with a revision is not valid. [U]
- An empty text as match key is valid: the approved rules forbid empty ids, session ids and uids only, and the adapter never
  gives one. [U]
- Fact labels in the SPEC's open questions now agree with `data/facts.json`; no label in `data/` was changed. [V]
- The lint rule on imports refuses `../adapters/enable-banking/index.js`, although the module rules allow it. The coding
  session turns it off on that line, as `src/ingest/route.ts` does (T068); the lint configuration is not changed. [L]

Follow-ups:
- T074: SR1 and its test, the export test of CC1, and the rest of CC1.
- The task for the renewal: at a bank that allows only one session, a new approval ends the earlier one at once. It settles
  whether the user must be told (SPEC § Open questions).
- The comments of `EbOptions` in the adapter's SPEC and `types.ts` name the longer facts `jwt_claims` and `error_responses`.
  The code reads the shorter facts of the table in § Start of a command. Only the comments are out of date. [V]
