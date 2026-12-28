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
T141 writes no code. The task that builds § Investments of `src/planner-web/SPEC.md` meets these criteria. J1 to J9 are examples there, and the approved tests that must change are named there.

- [ ] W116 `index.ts` also exports the type `InvestmentEntryRepository`, with exactly the shape of store's, and nothing else new. The import rules of § Investments hold. From `core` nothing more than W1 allows is
      imported.
- [ ] W117 Routes: each case of J8 gives the stated status, route and event. Each answer has the security headers, and a 401 has no name, amount or day in it.
- [ ] W118 Independence: over every route, `add` is never called, and `list` is called once for each request that reaches the handler of `investments` or `investment-fund`, and for no other. With a `list` that
      fails, the list page and the compare page are as before. With each baseline error, and with `scenarios` that fail, both investment pages are as before and log no `baseline-error`. A document added between
      two requests is on the second page.
- [ ] W119 Overview: J1 and J2 give the stated texts of the total and of each fund, in the stated order, and each name is a link to its page.
- [ ] W120 Not known: for each row of the table of reasons, a fund or total with that reason has exactly the stated text, in each place where the figure stands (J1 to J7).
- [ ] W121 Marks: each mark of a fund and of the total is there exactly under its condition and with the stated text, for 1 and for 2 movements (J1 to J7). A fund without a mark has `None` in the table of funds.
- [ ] W122 Shares: J1 to J5 give the stated texts and widths by fund and by group. An element has a bar exactly when its share is known. "By group" is not there when no fund has a group. The drawing is as stated,
      `.bar.share` has the colour `--scenario`, and no element has a `style` attribute.
- [ ] W123 Fund page: J6 and J7 give the stated figures, marks and tables, with the stated text in place of an empty table, and "How it counts" for each movement and value. The figures equal those of the
      overview page for the same fund.
- [ ] W124 Nothing to show: no funds, `list` with each kind of `RepositoryError`, `stored-invalid`, and a `RangeError` from `investmentOverview` (J9) give the stated status, event, text and parts on both pages.
      A `RangeError` that `list` rejects with gives 500 `internal-error`.
- [ ] W125 Text and markup: the three notes are on both pages. A name and a group with `<>&"'` appear only as entities, in the title too. Each `data-figure` and `data-mark` path is there at most once, each table
      is in its own `div.table-scroll`, W16 holds, and neither page has a `script`. The list page has the link to `/investments`. No log entry holds an id, a name, an amount or a day.
- [ ] W126 Start and demo: with `runPlannerWeb`, entries that were added to the store before the start are on the page. In a demo run, `/investments` shows three funds with the amounts of J1, no entry has a day
      after 2025-12-31, and the demo's own directory has no copy of the third file. An error of `openStore` or of `add` in the demo gives `finance: store: <kind>`, the result 1 and an empty `tempRoot`.
- [ ] W127 Property tests (fast-check) check every invariant marked T141 in § Invariants, over lists of 0 to 40 documents for 1 to 5 funds, with corrections, withdrawals and groups.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done, waits for the spec gate again (round 1 said no on S5 and S6, both repaired).
- **Repaired after round 1:** S5: the invariant on bar widths asks for 100 % by group only when at least one fund has a group, in line with W122 and J4. S6: § Used from other modules names the exception
  for `demo.ts` to "Only `run.ts` imports store", and the import rules of § Investments say that they amend that line too. No criterion changed, so the list above is still the same.
- **Done:** `src/planner-web/SPEC.md` has § Investments: the port, two routes, the answer for each error, the texts for figures, reasons and marks, both pages, shares and bars, and the demo; W116 to W127,
  invariants, examples J1 to J9 and the approved tests that must change; § Purpose, § Local server, W1, § Config options, § Out of scope and § Open questions in line. The rules in `src/planner-web/CLAUDE.md`
  and § Out of scope of `src/investments/SPEC.md` too. Commit: `T141: hand-off spec`.
- **Next step:** the spec gate. Then a task for "Planner web: the page for the investment overview", which meets W116 to W127.
- **Failing checks:** none known. `pnpm public:check` passes. Types, lint and tests were not run: no code changed. The examples were worked out by hand from the rules, and no program checked them.
- **Files changed:** `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md`, `src/investments/SPEC.md`, `docs/STATUS.md`, this file.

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

Decided in the spec phase, without an interview:
- 12 criteria, so the task is not split further. [U]
- Two pages: `/investments` with the total, the funds and the division, and `/investments/funds/<fund id>` with one fund and its entries that count. An id may be a word such as `new`, so funds get a path of
  their own and later forms cannot collide with them. [U]
- The port has the full shape of store's `InvestmentEntryRepository`, `add` included, as the port for scenarios has. The forms need it soon, and a test shows that these pages never call it. [U]
- Amounts are shown with øre, so that the sums can be followed. A gain has its sign, and no colour depends on it. [U]
- Days are shown as `YYYY-MM-DD`, as they are stored and as the file has them. [U]
- Each reason has its own text that starts with "Unknown", apart from the share when the total value is zero, which is known not to exist. [U]
- Bars show the shares, by fund and by group, each from 0 to 100 %. The width is the share itself, so nothing is rounded a second time. [U]
- The division by group is left out when no fund has a group. [U]
- The marks "part of the opening holding" and "after the day of the value" of a movement follow from `coveredByOpening` and `later.count` and the order by day. The page compares no days itself. [V] (read in
  `src/investments/overview.ts`)
- Entries that cannot be read, or that are not valid, give 500, because the page has nothing else to show. That differs from an unreadable scenario, which gets 200 since it can still be deleted. Sums out of range
  give 200, as the planner's do, and the page still leads to the entries. [U]
- `stored-invalid` gets its own log event, `investments-error`, so that the log tells it apart from a store that fails. [U]
- An unknown and a withdrawn fund both give the page for 404. [U]
- The demo puts its invented entries in its own temporary store before the page starts, so `demo.ts` may import `src/store/index.ts`. The other way, a demo option in `run.ts`, would put code that adds entries into
  the start of the real page. It writes only to the store it has just made. [U]
- The texts of the pages are the proposals of this spec; the user of the app has not seen them. [U]

Before first use (a check by hand, which stops no work): "Manual check for T141" in `src/planner-web/SPEC.md`, once the page is built.
