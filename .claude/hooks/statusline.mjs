#!/usr/bin/env node
// Status line: `<model> · ctx <N>k/<window>k · 5h <p>% · 7d <q>% · <task>/<phase>`.
// Also saves the numbers for the Stop hook and the runner:
//   .claude/state/session-<session_id>.json  context tokens, window size, used %, timestamp
//   .claude/state/usage.json                 5-hour and 7-day plan usage and reset times
// Never throws; always prints a line.

import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readInput, safeId, stateDir } from "./lib.mjs";

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const k = (v) => (v === null ? "?" : String(Math.round(v / 1000)));
const pct = (v) => (v === null ? "?" : String(Math.round(v)));

let line = "? · ctx ?k/?k · 5h ?% · 7d ?% · -/-";
try {
  const d = readInput();
  const cw = d.context_window ?? {};
  const cu = cw.current_usage ?? {};
  const summed =
    (num(cu.input_tokens) ?? 0) +
    (num(cu.cache_read_input_tokens) ?? 0) +
    (num(cu.cache_creation_input_tokens) ?? 0);
  const tokens = num(cw.total_input_tokens) ?? (cw.current_usage ? summed : null);
  const window = num(cw.context_window_size);
  const used = num(cw.used_percentage);
  const five = d.rate_limits?.five_hour ?? null;
  const seven = d.rate_limits?.seven_day ?? null;
  const model = d.model?.display_name || d.model?.id || "?";
  const task = process.env.FINANCE_TASK || "-";
  const phase = process.env.FINANCE_PHASE || "-";
  line = [
    model,
    `ctx ${k(tokens)}k/${k(window)}k`,
    `5h ${pct(num(five?.used_percentage))}%`,
    `7d ${pct(num(seven?.used_percentage))}%`,
    `${task}/${phase}`,
  ].join(" · ");

  try {
    const root = resolve(
      process.env.CLAUDE_PROJECT_DIR || d.workspace?.project_dir || d.cwd || process.cwd(),
    );
    const dir = stateDir(root);
    const ts = new Date().toISOString();
    if (safeId(d.session_id)) {
      const s = { session_id: d.session_id, tokens, window, used_percentage: used, ts };
      writeFileSync(join(dir, `session-${d.session_id}.json`), `${JSON.stringify(s)}\n`);
    }
    if (five || seven) {
      const w = (x) =>
        x ? { used_percentage: num(x.used_percentage), resets_at: num(x.resets_at) } : null;
      const u = { five_hour: w(five), seven_day: w(seven), ts };
      writeFileSync(join(dir, "usage.json"), `${JSON.stringify(u)}\n`);
    }
  } catch {
    // state is best effort; the line still prints
  }
} catch {
  // keep the fallback line
}
process.stdout.write(`${line}\n`);
