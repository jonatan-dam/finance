# src/planner-web

Purpose: Local planner page (ADR 0007, ADR 0010): server-rendered HTML forms on loopback to list scenarios, build them from changes, edit budget values and compare with the baseline.
Read SPEC.md first. Public API: `src/planner-web/index.ts` (nothing else is imported from outside).

## Invariants
- Listens on 127.0.0.1 only. Never another address, never outbound network.
- Request pipeline order: Host allow-list, route, session, body, CSRF, handler. Never skip or reorder a check.
- Every response carries the security headers in SPEC.md, error pages included.
- No script in any page: no `<script>`, no inline style, no event attributes, no outside URL. CSP stays strict.
- Every text from the baseline, scenarios or requests is HTML-escaped.
- GET never writes. Writes go through the injected `ScenarioRepository` with a revision check. The baseline is never written.
- All numbers come from `src/planner`; this module formats and parses strings only. No money arithmetic here.
- Logs hold only method, route name, status and event. Never a path, query, header, body, id, label, amount or token.
- `startServer` makes no response of its own: every response, 413 and a missing Host included, comes from the handler.
- `referrer-policy` stays `same-origin`; with `no-referrer` browsers send `origin: null` and every form fails [L].
- A broken baseline or change never blocks repairs: rename, duplicate, delete, removing and moving changes.
- The access token goes only to `announce`. Tokens, session ids and CSRF tokens are compared in constant time.
- Results are estimates for planning, not advice; the compare page says so.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id. Protocol limits live in `limits.ts`.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/planner/index.ts`; `src/facts/index.ts`, `src/tax/index.ts`, `src/store/index.ts` only in `main.ts` (added by a follow-up task) and in tests.
- Node built-ins: `node:http` only in `server.ts`; `node:crypto`. No `node:fs`, `node:net`, `node:https`, `node:child_process`, no global `fetch`.
- Must not import: `loans`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `actual-sync`, `alerts`; never another module's internal files.
- Disk only through store; never writes to Actual Budget or real transactions.

Test only this module: `pnpm test -- src/planner-web`
