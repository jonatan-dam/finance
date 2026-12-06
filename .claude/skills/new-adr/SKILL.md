---
name: new-adr
description: Write a short architecture decision record in docs/adr/ (context, decision, consequences, status, dated sources). Use when a task makes a lasting design decision.
argument-hint: "\"<title>\""
---

# New ADR: $ARGUMENTS

Write one short ADR in `docs/adr/`. Generic wording only: the decision is about the app, never
about the owner's banks, loans or setup.

## Existing ADRs

!`ls docs/adr`

## Steps

1. The number is the highest four-digit prefix above plus one. The file name is
   `NNNN-<slug>.md`, with a 2 to 5 word lower-case slug from the title.
2. Read one existing ADR to match the style. Check that no existing ADR already covers the
   decision; if one does, propose updating it instead (a superseding ADR, or a status change).
3. Write the file in this structure, at most about 40 lines:

```markdown
# ADR NNNN: <title>

- Status: proposed | accepted | superseded by NNNN
- Date: <today, YYYY-MM-DD>

## Context
<the problem and the forces, 3 to 8 lines>

## Decision
<what we do, as bullets>

## Consequences
<what follows, good and bad, as bullets>

## Sources
- <title, publisher, URL, source date> [V|L|U|?]
```

4. Status is `proposed` unless the owner has approved the decision; a task gate can accept it.
5. Every factual claim in Context or Sources carries a label: [V] primary source, [L] likely,
   [U] unverified, [?] unknown. Never upgrade a label without a dated primary source; for a
   fact you need checked, use `/reverify-facts`.
6. Link the ADR from the task's "Decisions and assumptions" section if a task is active.

Do not commit separately; the session's `/end-session` commits it.
