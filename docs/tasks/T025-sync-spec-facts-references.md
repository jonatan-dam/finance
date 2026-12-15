---
id: T025
title: Sync SPEC status lines and facts references after T023-T024
module: core
type: chore
risk: normal
allow_deps: false
paths:
  - src/core/SPEC.md
  - src/ingest/SPEC.md
  - src/facts/SPEC.md
  - src/facts/due.ts
  - src/adapters/enable-banking/SPEC.md
  - docs/adr/0009-deterministic-dedup-keys.md
  - docs/STATUS.md
created: 2026-12-15
---
## Goal

T023 and T024 are merged, but status lines still call their amendments drafts, the facts SPEC still
declares its own `IsoDate`, and two files name a removed script. Bring that text in line with the
merged code, and state in the ingest SPEC what "already stored" means in step 2.1. Documentation and
one code comment only: no behaviour, interface, test or acceptance-criterion changes.

## Acceptance criteria

- [ ] Before changing a line, confirm in `git log` that T023 (#59) and T024 (#60) merged. If one did
      not, leave its lines and record it under Decisions with `[U]`.
- [ ] Status lines say approved at the task's spec gate and merged, with the PR number, and no longer
      say "draft, awaiting spec gate":
  - `src/core/SPEC.md`: Adapter output types (T023, PR #59); "Dates and Result: not yet specified"
    stays;
  - `src/adapters/enable-banking/SPEC.md`: T023 amendment (PR #59);
  - `src/ingest/SPEC.md`: T024 amendment (PR #60); "Schedule is still TBD" stays;
  - `docs/adr/0009-deterministic-dedup-keys.md`: the T024 amendment part of the `- Status:` line only.
- [ ] `src/facts/SPEC.md` § Fact schema no longer declares `IsoDate`: the code block imports it from
      `../core/index.js` and shows the re-export `export type { IsoDate } from "../core/index.js";`,
      as `src/facts/index.ts` does. The comment "Replaced by core's date type when that lands" is gone.
- [ ] `src/core/SPEC.md` § Adapter output types, "Re-exports" list: one new entry says that
      `src/facts/index.ts` re-exports `IsoDate` from core and `src/facts` keeps no declaration of its
      own. Criteria C1–C7 keep their wording.
- [ ] `src/facts/SPEC.md` and `src/facts/due.ts` no longer name `scripts/facts-due.mjs`
      (`grep -rn "facts-due" src` finds nothing). They refer to `pnpm facts:due`, which runs
      `src/facts/due-main.ts`; the output format that the runner and CI parse is still described.
      Text in § facts:due, Out of scope and Open questions that calls the switch a future chore, or
      the old script "current", is updated to match (done in PR #13). The open question about the
      Oslo or UTC date stays open.
- [ ] In `src/facts/due.ts` only the header comment changes.
- [ ] `src/ingest/SPEC.md` § Dedup, step 2.1: states that "already stored" means a stored record whose
      `bookedKey` equals the booked key; a record's `id` is not compared. This is the current
      behaviour of `src/ingest/plan.ts`, which does not change.
- [ ] `docs/STATUS.md`: the items this task settles are removed (the core, enable-banking and ingest
      status lines under "Waiting on the owner", and the removed-script open item). The file stays at
      most 60 lines.
- [ ] `pnpm check` passes, and no test file changes.
- [ ] Nothing under `scripts/`, `.github/` or `.claude/` changes (owner-only).

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan done; ready for the plan gate.
- **Done:** plan written (`T025: hand-off plan`). Merges of #13, #59 and #60 confirmed in `git log`.
- **Next step:** after the plan gate, the mechanic follows `docs/tasks/T025-plan.md` from step 1.
- **Failing checks:** none known; `pnpm check` was not run in the plan phase (documents only).
- **Files changed:** `docs/tasks/T025-plan.md`, `docs/tasks/T025-sync-spec-facts-references.md`,
  `docs/STATUS.md`.
- **Open questions:** none that block the work. The plan's Risks name one possible follow-up: the
  facts SPEC question on how the entry runs under Node looks settled, but is outside this task.

## Decisions and assumptions (with labels)

- Scope given by the owner on 2026-12-15: core and ingest status lines, facts' `IsoDate`, the removed
  script's name, and step 2.1 [V].
- Step 2.1 keeps the current behaviour (`bookedKey` only): the difference matters only for hand-built
  stored sets. This closes the SPEC-QUESTION left open in T024 [V, `src/ingest/plan.ts` 2026-12-15].
- The enable-banking status line and the ADR 0009 status line were not named in the scope. They are
  included because they carry the same stale "draft" wording for T023 and T024 [L].
- Each amendment passed its spec gate before its tests were written, inferred from the merge [L].
- PR numbers are from `git log` on 2026-12-15: #13, #59, #60 [V].
- `module: core` is nominal, as in T022; `paths:` lists every file the mechanic may touch [L].
- Step 2.1 is in the ingest SPEC under § Pending to booked, not § Dedup; it is the only step 2.1, so
  the edit goes there [V, `src/ingest/SPEC.md` 2026-12-15].
- Mentions of the old script in `docs/tasks/T002-plan.md` are history and stay unchanged [L].
