# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase

Setup done: guards, skeleton, toolchain, Claude Code layer, task runner (`pnpm task`), CI,
acceptance tests (evidence in `docs/tooling.md`), the settings lock (approved), and the workflow
write-up (`docs/ai-workflow.md`). Last step, run by the owner: the public gate (full-history scan,
visibility, security settings, `main` ruleset). No application code yet; next is `pnpm task smoke`.

## Current task

None (setup).

## Next 3 tasks

1. T001 core: Money as integer øre; decide `bigint` or safe integer (updates ADR 0002).
2. T002 config: instance-config schema, `config/example.json`, facts loaders with zod.
3. T003 tax: 2026 withholding with golden tests from Skatteetaten's text-format tables.

## Waiting on the owner

- Gate approvals for each task phase: spec, tests, plan, merge.
- The public gate (G4): full-history scan and manual review passed (A19); the owner pushes `main`,
  makes the repository public, applies the security settings and the `main` ruleset, then reads
  back (A20). A20's result is recorded later through a pull request.
- Dependabot alert #1 (2026-12-07): `minimatch` 11.0.9, transitive dev dependency, low,
  GHSA-3924-r96c-gp9w, patched in 11.0.10 (published 2026-11-30T19:39:16Z [V], 7 days old from
  2026-12-07T19:39:16Z). Owner: approve a lockfile-only update after that time, or accept the
  alert. Details in `docs/tooling.md`.
- First CI run on `main` failed: the full-history scan flags Dependabot's `Signed-off-by` trailer.
  Owner: apply the proposed `tools/patterns.mjs` allowlist change (locked path).
- The toolchain stays on TypeScript 6.0.x until typescript-eslint supports 7 [L]. The Dependabot
  `ignore` entry for that major version is missing; owner: add it to `.github/dependabot.yml`
  (locked path) and close Dependabot PR #1.

## Assumptions to watch

- 2027 tax values in `data/tax/2027.json` are a proposal [V] with budget-deal changes [L]; the vote is
  reported for 2026-12-14 [U].
- Trekktabell 2027 is not yet published [V].
- Reuse terms of Skatteetaten's text-format withholding tables are unknown [?]; they are fetched, never
  committed.

## Upcoming fact triggers

| Date | Trigger | Facts |
|---|---|---|
| 2026-12-15 | 2027 rates after the budget vote | `tax.2027.vote_date`, `data/tax/2027.json` |
| Weekly in December | Trekktabell 2027 published | `tax.trekktabell.2027_available` |
| Mid-December | 2027 tax card published | `tax.card.2027.delivery` |
| 2027-01-05 | Next Actual Budget release check | `actual.release.latest` |
| 2027-01-15 | Student-loan floating rate re-check | `lanekassen.floating_rate.*` |

Run `pnpm facts:due` (once T002 lands) for the authoritative list.

## Last updated

2026-12-07
