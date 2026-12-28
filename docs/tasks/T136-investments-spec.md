---
id: T136
title: "Investments: decision record, entries, overview and file (spec)"
module: investments
type: spec-only
risk: money
spec: src/investments/SPEC.md#entries
allow_deps: false
depends_on: []
paths: []
created: 2026-12-28
source: roadmap G12
---
## Goal
Write a new ADR in `docs/adr/`, and create `src/investments/SPEC.md` and `src/investments/CLAUDE.md`, for an overview of the funds that the user of the app holds. The user enters
holdings, purchases, sales and current values by hand or from a file, and the module computes for each fund and in total what was paid in, the value, its day, the gain or loss, and how
the value is divided. No module, SPEC or ADR covers investments today, and roadmap G12 asks for both documents first. The module is pure, like the part of `src/loans` for entered balances
(`src/loans/SPEC.md` § Monthly balances): the store part, the command and the page are pieces of their own. No code.

In scope of the ADR (status proposed):
- What the first version is and is not: only what the user enters, no prices fetched, no advice, no orders. How it differs from the optimiser that ADR 0007 keeps out of this repository.
- Where the user enters data and where it is shown: one more page in the local server of ADR 0010 and ADR 0013, whose list of pages does not name investments.
- That entries are only added and are sealed in the store (ADR 0011), so that a correction never deletes or rewrites stored data.

In scope of the SPEC:
- § Entries: what a fund is and how it gets its id and its name, and the kinds of entry: a holding from before the first entry, a purchase, a sale and a current value. For each kind the day, the
  amount in øre with one fixed sign, and whether a number of units is kept. Which amounts, days and texts are refused, and what the app needs to know about today's date for that.
- Corrections: a wrong entry, two values for the same day, an entry for an earlier day than the newest, and a fund that was entered by mistake. Which entry counts then, without deleting a stored one.
- The form of the stored document and how it is checked when it is read. The store keeps it as opaque sealed JSON; T137 builds that part, and the section says what it needs from it.
- § Overview: the exact definition of "paid in" after a sale, of the value and its day, and of the gain or loss, for one fund and in total. Among others a purchase or sale after the day of the
  newest value, a fund without a value, a fund that was sold in full, values from different days in one total, fees, and money that a fund pays out.
- How the value is divided: the share of each fund, and whether the user can put funds in groups. The rounding is named, and the section says whether the shares add up to 100 %.
- What cannot be computed is named with its reason, and is never shown as 0 or left out of a total without a mark.
- § File: one simple format of the app's own, with an example, its limits on size and rows, the way amounts and days are written, and what happens with a row that is wrong, a file that is given twice, and
  a file that has entries that are already stored. Either every row is accepted or none. An error names the row and the rule, and never repeats a value.
- Acceptance criteria in two blocks of at most 12 each: entries and overview (T138), and the file (a later task). With invariants and synthetic examples.
- § Out of scope, with a `Follow-up task:` line for each later piece in the order in which they must be built: the store part (T137), entries and overview (T138), the file, the SPEC of the page
  in `src/planner-web`, the page itself, how a file is brought in, and a runbook for the user of the app.

Not in this task:
- Code, a config field, and the texts, forms and routes of the page.
- Fetching prices or names, reading a statement of a named bank or broker, and any new outside host or port.
- Tax on a gain, tax accounts and deductions for investments, and any fact in `data/`.
- Shares, currencies other than NOK, a yearly return in per cent, and charts over time.
- Recognising purchases in the bank's records, and writing anything to Actual Budget.

## Acceptance criteria (copied from the approved SPEC section)
The full text is in `src/investments/SPEC.md` § Acceptance criteria. This task has no code: T138 meets them.

- [ ] IV1 Exports the three functions, `MAX_AMOUNT_ORE` and the types of § Entries and § Overview with exactly those signatures; imports `core` only.
- [ ] IV2 New entry: IN1 to IN8 give the stated documents with exactly the keys of their type.
- [ ] IV3 Refusals: IN9 to IN20 give the stated error in the order of the table, without anything that was entered.
- [ ] IV4 Which entry counts: IR1 to IR9 give the stated funds, openings, movements and values.
- [ ] IV5 Each stored document of IR10 that is not valid gives exactly `stored-invalid`.
- [ ] IV6 One fund, purchases, sales, payouts and later movements: IO1 to IO7.
- [ ] IV7 One fund with an opening: IO8 to IO12, `coveredByOpening` included.
- [ ] IV8 One fund with something missing: IO13 to IO16 give the stated reasons, and no 0 in place of one.
- [ ] IV9 Total: IT1 to IT5 give the stated sums, `without`, `valueDays` and `outdated`.
- [ ] IV10 Shares and groups: IT1 to IT6; they add up to 10 000 whenever the total value is above 0.
- [ ] IV11 Wrong arguments throw `TypeError` without a value; nothing is mutated.
- [ ] IV12 Property tests check every invariant.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec done, ready for the spec gate (round 2).
- **Done:** ADR 0023 (proposed); `src/investments/SPEC.md` with § Entries, § Overview, 12 criteria, invariants, synthetic examples, out of scope and open questions;
  `src/investments/CLAUDE.md`. The second session split the task, because 24 criteria are more than the runner accepts: § File went out of the SPEC with its criteria,
  invariants and examples, and is a follow-up spec task. Nothing else in the rules changed. All commits: `T136: hand-off spec`.
  The third session repaired the reason of round 1 (S5): the bound "less than 1" on a rounded share holds for a fund only. A group, whose share is the sum of its funds' shares, has a bound of its own,
  in § How the value is divided and in the invariant. No rule, criterion or example changed.
- **Next step:** the spec gate. After the merge T137 builds the store part and T138 the entries and the overview. A planning session makes the task for the file; the full draft of
  § File is in the first commit of this branch, 596a747, as long as the branch is kept.
- **Failing checks:** none (`pnpm public:check` passes; no code changed, so no test was run).
- **Files changed:** `docs/adr/0023-investment-overview-entered-data.md`, `src/investments/SPEC.md`, `src/investments/CLAUDE.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The goal needs a new ADR and a new module. [V] (searched in `docs/adr` and `src`; only ADR 0007 has the word, for the optimiser)
- The new ADR adds to ADR 0007, 0010, 0011 and 0013 and changes no line of them. Roadmap G12 itself asks for a page, so one more page in the same server is part of the goal. If the spec phase finds that
  something they decide must change, that is a question for the owner. [U]
- The page belongs in the server of `src/planner-web`, because a second server would need a new listening port, which is reserved for the owner. [U]
- The module is `src/investments`. It may import the index file of `core` only, reads no clock and does no I/O; the caller passes today's date and the stored documents. [U]
- Funds are entered by the user and kept in the store, not in the config: the goal says that holdings are entered, and the name of a fund is private. The id has no meaning, so that it can
  stand anywhere without telling which fund it is. [U]
- A correction is a new entry that counts instead of an older one or withdraws it, as for loan balances. Deleting stored data is reserved for the owner. [U]
- A current value is the amount for the whole holding on a day, as a provider shows it. Then no price per unit is needed. If units are kept, they are decimal strings and never floating point. [U]
- Recommended: gain or loss = value + money received from sales - money paid in for purchases, up to the day of the value. It is no taxable gain, and the page says so. [U]
- A purchase or sale after the day of the newest value makes that value out of date. The result says so, and does not mix the two days without a mark. [U]
- A holding from before the first entry needs an amount paid in. When the user does not know it, the gain is "unknown". [U]
- The file is one that the user makes or fills in. No format of a bank or broker is copied, because none is known from a primary source. [?] No package is needed to read it. [U]
- Names of funds in the SPEC and in the examples are invented, such as "Example fund A". [V] (the hard rules of `CLAUDE.md`)
- The risk is money: the module computes amounts and shares. [V]

Decided in the spec phase, without an interview:
- The lasting decisions are in `docs/adr/0023-investment-overview-entered-data.md` (proposed). It adds one page and its entries to the lists of ADR 0013, as roadmap G12 asks, and changes no line of an accepted
  ADR. [U]
- Four kinds of document: a fund, an opening, a movement and a value. Each has a key, and for each key the document that was added last counts; null withdraws it. A movement needs an id of its own,
  because two equal purchases on one day can both be right. [U]
- A payout is a type of its own next to a sale, although it is computed in the same way: stored entries that do not tell them apart could never be split later. [U]
- No units in this version: nothing is computed from them. [U]
- "Paid in" is never lowered by a sale. What came out is a second amount, `received`. Without units the app has no cost price for what is left. [U]
- A fee is part of the amount of a purchase or a sale. One that is paid apart is entered as a purchase. [U]
- A fund that was sold in full has a value of 0, which the user enters. The app does not guess it. [U]
- A movement on or before the day of the opening is part of it and is not counted twice; its number is shown. [U]
- A fund with a value but no opening and no purchase up to that day has an unknown gain: otherwise the whole value would look like a gain. [U]
- A total adds up what is known and names the funds that are missing, instead of being unknown as a whole. [U]
- Shares are hundredths of a per cent by largest remainder (core `allocateByWeights`), so they add up to 100 %. Groups are optional texts, and a group's share is the sum of its funds' shares. [U]
- A group's share is not rounded on its own: then it could differ from the sum of the shares that the page shows for its funds. So it is only known to be less than 0.01 percentage points from the exact one for
  each of its funds that has a value. [U]
- One amount is at most 1 000 000 000 kroner. It is a technical limit of the app, no fact. [U]
- The task was split: the goal asks for § File and a second block of 12 criteria too, but the runner accepts at most 12 in one task. § Entries and § Overview stay, because T137 and T138 need them
  and nothing in them needs the file. § File is the first follow-up after T138 (`src/investments/SPEC.md` § Out of scope). 12 criteria are left. [U]
- No new fact and no config field. [U]
- The figures of IO1 to IO16 and the shares were computed with a short calculation that is not kept, which repeats the rules of the section and those of `allocateByWeights` [V]. The totals and the examples of the
  other tables were worked out by hand [U].

Proposals for the follow-up spec of the file, which settles them again:
- At most 262 144 bytes and 2 000 rows, as technical limits. Whether 2 000 rows are enough is open. [U]
- The file has `;` between the fields, days as `YYYY-MM-DD` only, a comma or a point for decimals, and no quotes. A thousands separator is refused, because `1.000` can be read in two ways. [U]
- A file never replaces a stored entry. An equal one is skipped, also when the user has corrected or withdrawn it since; a value or an opening that differs from the one that counts makes the file wrong. [U]
- A name in the file that no fund has makes a new fund, so that a first file works without preparation. The caller shows the new funds before it saves. [U]
- Two equal purchases on one day can both be right, so equal rows are counted against the stored ones, and only the rows beyond that number are new. [U]
- Whether spreadsheets keep a day in the form `YYYY-MM-DD` when they write a file with `;` is not known. If not, the row is refused and nothing is read wrongly. [U]
