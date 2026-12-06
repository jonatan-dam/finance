---
name: smoke
description: Runner health check - reply with one line naming role, model and effort.
disable-model-invocation: true
---

Reply with exactly one line and nothing else. Use no tools. No greeting, no explanation.

The line is: SMOKE-OK, a space, the role, a space, the model, a space, the effort.

- role: !`echo "$FINANCE_ROLE"`
  (the text after "role:" above; if it is empty, write `unset`)
- model: the family of the model you run on, in lower case, from your system prompt:
  `opus`, `sonnet`, `haiku` or `fable`
- effort: ${CLAUDE_EFFORT}

Example of the format only: SMOKE-OK implementer opus medium
