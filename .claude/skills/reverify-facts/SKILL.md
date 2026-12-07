---
name: reverify-facts
description: Re-check public facts (rates, limits, tax values) against primary sources and update data/ and docs/facts-log.md. Use when unsure about a fact, when a fact is due, or for new tax-year values. Argument - a fact id, several ids, a data/tax file, or --due.
context: fork
agent: fact-checker
background: false
argument-hint: "[fact-id ... | data/tax/<year>.json | --due]"
---

Re-verify these facts: $ARGUMENTS

- If the argument is `--due` or empty, check every item in the "Due now" list below.
- If it names a `data/tax/<year>.json` file, check every value in that file.
- Otherwise check the named fact ids in `data/facts.json` or `data/tax/*.json`.

## Due now

!`pnpm facts:due`

## Before you start

If WebFetch is not available in this session, change no file. Reply only:
`No web access in this session; run pnpm task facts <ids> from a terminal.` and stop.

## Steps, for each fact

1. Read the current entry: value, unit, status, label, source, `checked_on`, `next_check`, `trigger`.
2. Find the primary source. Start from the entry's `source.url`; search only with generic
   queries about the public rule, never with personal details.
3. Read the source. Find the exact sentence or table row for this value and its date.
4. Update the entry with Edit:
   - confirmed: keep the value, set `checked_on` to today and a new `next_check`;
   - changed: new value, status and label from the source, `checked_on`, `next_check`;
   - unreachable or unclear: do not guess; status `unknown`, or keep the value with its old
     `checked_on` and say so; never upgrade the label.
5. Append one entry to `docs/facts-log.md` with the quote, URL, source date and result.

Rules: primary sources only; never upgrade a label without a dated primary source read today;
edit only `data/**` and `docs/facts-log.md`; keep the JSON valid and the existing value formats.

## Reply

A table: fact id, old value and label, new value and label, status, source date.
Then `Follow-up tasks:` with one generic task title per changed fact that `src/` or `tests/`
use (Grep for the id), or `Follow-up tasks: none`. The invoking session creates those tasks
with `/new-task` and commits the data changes.
