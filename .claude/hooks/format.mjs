#!/usr/bin/env node
// PostToolUse (Edit|Write): formats the edited .ts/.mjs/.json file with the repository's
// Biome. Failures are ignored; this hook never blocks.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { readInput, relPath, repoRoot } from "./lib.mjs";

try {
  const input = readInput();
  const root = repoRoot(input);
  const file = input.tool_input?.file_path;
  const rel = typeof file === "string" ? relPath(root, file) : null;
  const biome = join(root, "node_modules", ".bin", "biome");
  if (
    rel &&
    /\.(ts|mjs|json)$/.test(rel) &&
    !rel.startsWith("node_modules/") &&
    existsSync(join(root, rel)) &&
    existsSync(biome)
  ) {
    spawnSync(biome, ["format", "--write", rel], { cwd: root, stdio: "ignore", timeout: 20_000 });
  }
} catch {
  // formatting is a convenience
}
process.exit(0);
