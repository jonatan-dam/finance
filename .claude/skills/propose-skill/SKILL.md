---
name: propose-skill
description: Draft a new project skill when a procedure has been done twice. Writes only a draft in .claude/skill-drafts/ for the owner to approve.
argument-hint: "<skill-name>"
---

# Propose a skill: $ARGUMENTS

You noticed a procedure done twice. Write a **draft** skill for it. You never install, enable or
edit real skills; the owner approves drafts with `pnpm task approve-skill <name>`.

## Rules (read first)

- Write exactly one file: `.claude/skill-drafts/<name>/SKILL.md`. Nothing else, anywhere.
- `<name>`: lower case, hyphens, 2 to 4 words, not the name of an existing skill.
- Generic wording only. The draft is public once approved: nothing about the owner.
- The draft must not weaken any rule: no `--no-verify`, no broad `allowed-tools`, no network
  commands, no writes outside a role's scope, no editing of protected paths.

## Existing skills and drafts

!`ls .claude/skills`

Check existing drafts with Glob on `.claude/skill-drafts/*/SKILL.md`.

## Draft structure (at most 80 lines, key instructions first)

```markdown
---
name: <name>
description: <what it does and when to use it, one sentence, key use first>
disable-model-invocation: true
argument-hint: "<args>"
---

# <Title>

<one paragraph: the goal and the most important rule>

## Steps
1. ...

## Done when
- <observable result, for example a check that passes>
```

Use `disable-model-invocation: true` if the procedure has side effects (commits, data changes).
Use `\$ARGUMENTS` or `\$0` for arguments. Add `allowed-tools` only if the owner asked for it.

## If the write is refused

`.claude/` is a protected path, so a headless session may be unable to write the draft. Then do
not retry or work around it: add one line to your task's Progress section,
`SKILL-PROPOSAL: <name>: <one-line purpose>`, and continue.

## Finish

Tell the user the draft's path, the one-line purpose, and the approve command.
