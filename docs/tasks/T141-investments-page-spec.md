---
id: T141
title: "Planner web: page that shows the investment overview (spec)"
module: planner-web
type: spec-only
risk: money
spec: src/planner-web/SPEC.md#investments
allow_deps: false
depends_on: [T138]
paths: []
created: 2026-12-28
source: roadmap G12
---
## Goal
Add a section § Investments to `src/planner-web/SPEC.md`: a page in the local server that shows for each fund and in total what was paid in, the value, its day and the gain or loss, and how the
value is divided. Roadmap G12 asks for this page, and ADR 0023 puts it in this server under the rules of ADR 0010 and ADR 0013. All figures come from `readInvestments` and `investmentOverview`
(`src/investments/SPEC.md` § Overview, T138), and the documents from `investmentEntries` of the open store (`src/store/SPEC.md` § Investment entries, T137). This task covers what is shown. The forms
to enter, correct and withdraw entries are a spec of their own. No code.

In scope:
- The routes that show the overview and one fund with its entries that count, their names in the log, the links to and from the list page, and what a path with an unknown fund gives.
- The port for the entries in `PlannerWebDeps`, in the way of the port for scenarios, and what `run.ts` and the demo pass to it. The demo shows invented funds only.
- What the page shows for each fund and in total, with the words for each reason why a figure is not known. A figure that is not known is never shown as 0 or as an empty cell.
- The marks for `without`, `outdated`, later movements and `coveredByOpening`, for a total with values from different days, and for a share below 0.01 %.
- How shares are written, and how the division over funds and groups is shown. Whether bars are used, in the way of § Bars and badges.
- The sentences that a gain is no taxable gain and no yearly return, that the page gives no advice, and that a missing entry makes the figures wrong.
- No funds yet, stored documents that are not valid, a store that gives an error, and sums outside the range of `core`: the text, the status and the log event of each. The planner pages keep working then,
  and the page for investments works without a baseline that can be read.
- The import rules: `src/investments/index.ts` in the SPEC (W1) and in `src/planner-web/CLAUDE.md`, and the approved tests that must change for it, by name.
- At most 12 acceptance criteria, with invariants and synthetic examples.
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built: the page of this section, the forms for entries (spec), the forms, bringing in a file, and
  the runbook. The matching lines in `src/investments/SPEC.md` § Out of scope are brought in line.

Not in this task:
- Code, and any change to how the figures are computed.
- The forms: a new fund, an opening, a purchase, a sale, a payout, a value, a correction, a withdrawal, and a sale in full with its value of 0. The section says only where they will be.
- Bringing in a file, and the largest size of a request body.
- Prices from outside, charts over time, a target for the division, and tax.
- Any change to the access token, the sessions, the security headers or the address on which the page listens.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Showing and entering are two specs, because both together need more than the 12 criteria that one task may have. Showing comes first: the forms return to these pages, and the entries are in the store already
  in the form that the page reads. `src/investments/SPEC.md` § Out of scope has them in one line, which this task splits. [U]
- The page does not need the file of T139 and T140, so it does not wait for them. [V] (`src/investments/SPEC.md` § Out of scope puts the file in a step of its own)
- The new page belongs in this server: no new port, host, secret or dependency. [V] (ADR 0023)
- ADR 0013 does not change. ADR 0023, proposed, adds the page to its list. [V]
- `src/planner-web` formats and computes nothing: a figure that the page needs and `investmentOverview` does not give is a question for `src/investments`, not a sum on the page. [V] (`src/planner-web/CLAUDE.md`)
- The overview reads the stored documents again at each request, and a GET writes nothing. [V] (ADR 0023, `src/planner-web/CLAUDE.md`)
- The page works without scripts. No new script is needed to show the overview. [U]
- An id of a fund may stand in a path, because it tells nothing about the fund. A log line holds the route name only. [V] (`src/investments/SPEC.md` § Entries, `src/planner-web/CLAUDE.md`)
- T132 adds another section to the same SPEC and to the import rules. The two sections do not build on each other; the one that comes last keeps the text of the other. [U]
- The risk is money, because amounts and shares are shown. The page also adds routes to the server, so the SPEC says which checks of ADR 0010 hold for each. The task that builds the page needs the security
  pass that ADR 0023 asks for. [U]
