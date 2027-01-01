---
id: T206
title: "SB1 adapter: divide the window of a cut list, within the quota (spec)"
module: adapters/sb1
type: spec-only
risk: security
spec: src/adapters/sb1/SPEC.md#cut-lists
allow_deps: false
depends_on: [T204]
paths: []
created: 2027-01-01
source: roadmap G10
---
## Goal
Specify how the app gets a complete list when neither a longer period nor another account shows that the first list is whole. Today such a list stays `not-shown`: what arrived is imported, but the imported day stands still, and items that
the bank cut off may never arrive. Roadmap G10 needs it, because such an account is not imported like one at the aggregator. It is the follow-up "divide the window of a cut list" in `src/adapters/sb1/SPEC.md` § Out of scope of cut lists,
which also has notes for this spec. The notes are not approved rules; this spec checks each of them. No code.

The rule above all others stays: **a list never counts as complete when that was not shown.** Not shown means incomplete, with the rules of `src/ingest/SPEC.md` § Incomplete answer.

In scope:
- **When a window is divided**, after the first list, the longer period and the numbers of other accounts (T204), and when not: a close list, an answer with errors, a window that is too short.
- **Parts.** How many, by how many days they overlap, the shortest period that can be divided, and whether a part that is not whole is divided again. Whether the first and last day of a period are included is unknown [?] (fact
  `sb1.personal_client.api.transaction_pages`).
- **Items that arrive, disappear or move to another day between the requests.** What has to be asked for again, what a comparison may use (the id can change over sessions [V], fact `sb1.personal_client.api.transaction_fields`), and a proof or
  a counterexample for each rule. What no request can show is named.
- **Joining.** An item in two parts counts once, look-alikes keep their number, and nothing of the first list is lost.
- **Quota.** One number of requests for all accounts of the bank in a run. Who counts, how the accounts share it so that a later account keeps its first list with all retries, and two runs within an hour. The number comes from the fact
  `sb1.personal_client.api.requests_per_hour` [?], never from a literal. While it is unknown no window is divided, and nothing is refused.
- **Faults in a request for a part**: a refused token, a rate limit, a network error, an answer with errors, an item without a readable day. What arrived first is kept and stays incomplete.
- **What is stored.** The entries that are added to `lists`, and that a text stored before stays valid and gives the same result. The parser works completeness out again from the text alone.
- **Time after a stop signal** (`src/import-command/SPEC.md` § Stop signal on the SB1 route), and whether `TimeoutStopSec=` in `src/deployment/SPEC.md` still fits.
- The approved text and tests that become wrong, each named with its file, with helpers and fixtures.
- Acceptance criteria, with invariants and synthetic examples, divided into code tasks of at most 12 criteria each, and a `Follow-up task:` line for each of them and for the runbook.

Not in this task:
- Code and tests, and the value of the fact. A facts task finds that.
- Looking for the row limit by requests to the bank, and sending `rowLimit`.
- The order of a run, and keeping a number for a later run.
- An item that can never be read, and the first day from which the records are complete (`src/ingest/SPEC.md` § Out of scope of an incomplete answer).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The rules go into § Cut lists of the adapter, and what the route counts into § SB1 route of `src/ingest/SPEC.md`. [U]
- The assumptions A1 and A2 of § Cut lists stay, and the spec says which further ones dividing needs. [U]
- The task waits for T204, because the route then already holds numbers for one run and knows the error of the extra request. [U]
- If the spec phase finds that dividing cannot be shown to be right, or costs more requests than the quota allows, it says so, and the list stays `not-shown`. That is a valid result. [U]
- The fact is still unknown [?]. It holds up neither this spec nor its code; until it has a value, no window is divided. [U]
- The risk is security: the task changes how often the app asks the bank, and the form of stored answers. [U]
- No new dependency, outside host or stored document is expected. If a decision of the owner is needed, the spec phase stops with an `OWNER:` line. [U]
