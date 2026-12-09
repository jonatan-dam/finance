#!/usr/bin/env node
// PostToolUse: the turn budget of a headless runner session. The runner passes its --max-turns
// value as FINANCE_MAX_TURNS. From runner.turn_warn_margin turns before that limit, every tool
// call adds a hand-off nudge. It counts tool calls, which run ahead of turns (parallel calls), so
// it warns early, never late. Silent without FINANCE_MAX_TURNS (interactive and ad-hoc sessions).

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { emit, loadRoles, readInput, readText, repoRoot, safeId, stateDir } from "./lib.mjs";

const max = Number(process.env.FINANCE_MAX_TURNS);
const input = readInput();
if (!Number.isInteger(max) || max <= 0 || !safeId(input.session_id)) process.exit(0);
const root = repoRoot(input);
let margin = 10;
try {
  const m = loadRoles(root).runner?.turn_warn_margin;
  if (Number.isInteger(m) && m >= 0) margin = m;
} catch {}
const file = join(stateDir(root), `turns-${input.session_id}.json`);
let n = 0;
try {
  n = Number(JSON.parse(readText(file) ?? "{}").n) || 0;
} catch {}
n += 1;
writeFileSync(file, `${JSON.stringify({ n })}\n`);
if (n < max - margin) process.exit(0);
const review = ["review", "security"].includes(process.env.FINANCE_PHASE ?? "");
const what = review
  ? "Write your reply now: the VERDICT line, the findings you have, and what you could not check."
  : "Finish or undo the current step, commit what passes, then run /end-session now. A fresh session continues from your hand-off.";
emit({
  hookSpecificOutput: {
    hookEventName: "PostToolUse",
    additionalContext: `Turn budget: about ${n} of ${max} turns used. ${what}`,
  },
});
