#!/usr/bin/env node
// SessionEnd: appends one tab-separated line to .claude/state/runs.log:
//   <ISO time> <session_id> <agent_type or FINANCE_ROLE> <FINANCE_TASK> <FINANCE_PHASE> <reason>
// No content, prompts or paths. Never fails the session.

import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { readInput, repoRoot, stateDir } from "./lib.mjs";

const field = (v) => {
  const s = typeof v === "string" ? v.replace(/[^\w.:-]/g, "_").slice(0, 80) : "";
  return s || "-";
};

try {
  const input = readInput();
  const line = [
    new Date().toISOString(),
    field(input.session_id),
    field(input.agent_type || process.env.FINANCE_ROLE),
    field(process.env.FINANCE_TASK),
    field(process.env.FINANCE_PHASE),
    field(input.reason),
  ].join("\t");
  appendFileSync(join(stateDir(repoRoot(input)), "runs.log"), `${line}\n`);
} catch {
  // logging is best effort
}
process.exit(0);
