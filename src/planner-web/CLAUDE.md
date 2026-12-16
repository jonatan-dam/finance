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
- Startup (`run.ts`) fails closed. The access link goes to stdout only on a terminal, else to the private
  link file, and only once the server listens. stdout gets nothing but links.
- Startup messages name rules, kinds and secret names only, never a config or secret value.
- The demo never reads the instance's environment variables and writes only in its own temporary directory.
- Results are estimates for planning, not advice; the compare page says so.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id. Protocol limits live in `limits.ts`.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/planner/index.ts`; `src/facts/index.ts`, `src/tax/index.ts`, `src/store/index.ts`, `src/secret-refs/index.ts` only in `run.ts` and in tests.
- Node built-ins: `node:http` only in `server.ts`; `node:crypto`; `node:fs` only in `demo.ts`; those of the entry files `main.ts` and `demo-main.ts` are listed in SPEC W1. No `node:net`, `node:https`, `node:child_process`, no global `fetch`.
- Must not import: `loans`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `actual-sync`, `alerts`; never another module's internal files.
- Disk only through store, apart from `demo.ts` in its own temporary directory; never writes to Actual Budget or real transactions.

Test only this module: `pnpm test -- src/planner-web`
