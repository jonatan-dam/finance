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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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
