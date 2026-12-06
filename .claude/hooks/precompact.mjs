#!/usr/bin/env node
// PreCompact (auto|manual): prints instructions for the compaction summary on stdout.
// Never blocks.

import { readInput } from "./lib.mjs";

try {
  readInput();
} catch {}
const task = process.env.FINANCE_TASK || "none";
const phase = process.env.FINANCE_PHASE || "none";
process.stdout.write(
  [
    "Compaction summary instructions.",
    `Keep: the task id (${task}), the phase (${phase}), the spec section being worked on, every`,
    "decision with its label ([V], [L], [U] or [?]), failing checks with their error lines, the",
    "files changed so far, and the exact next step.",
    "Keep the rule that this repository is public: nothing about the owner goes into it.",
    "Drop: exploration output, file listings and superseded attempts.",
    "",
  ].join("\n"),
);
process.exit(0);
