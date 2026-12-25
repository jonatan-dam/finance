// Helpers for the hook tests. Hooks are located via HOOKS_DIR (default <repo>/.claude/hooks)
// and the roles config via ROLES_FILE (default <repo>/.claude/roles.json), so the same tests
// run against a staging copy. Every test project is a temporary directory; values that look
// real are generated at runtime by ../public-check/helpers.mjs.

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { GIT_ENV, REPO, git, tempDir } from "../public-check/helpers.mjs";

export { REPO };
export const HOOKS_DIR = process.env.HOOKS_DIR || join(REPO, ".claude", "hooks");
export const ROLES_FILE = process.env.ROLES_FILE || join(REPO, ".claude", "roles.json");

/** Environment for a hook: nothing inherited that changes hook behaviour, plus `extra`. */
export function hookEnv(extra = {}) {
  const env = { ...process.env, ...GIT_ENV, ROLES_FILE };
  for (const k of Object.keys(env)) {
    if (k.startsWith("FINANCE_") || k.startsWith("CLAUDE_")) delete env[k];
  }
  env.FINANCE_PRIVATE_TERMS = join(tempDir("hk-noterms-"), "missing.hashes");
  for (const [k, v] of Object.entries(extra)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return env;
}

/** Run a hook with JSON input. Returns {status, stdout, stderr, json}. */
export function runHook(name, input, env = hookEnv(), cwd = undefined) {
  const r = spawnSync(process.execPath, [join(HOOKS_DIR, name)], {
    input: typeof input === "string" ? input : JSON.stringify(input),
    env,
    cwd,
    encoding: "utf8",
    timeout: 60_000,
  });
  let json = null;
  try {
    json = r.stdout.trim() ? JSON.parse(r.stdout) : null;
  } catch {}
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json };
}

/** Write a file below dir, creating parent directories. Returns the absolute path. */
export function put(dir, rel, content) {
  const p = join(dir, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
  return p;
}

/**
 * A temporary project root: scripts/ and tools/ link to the real repository (the hooks import
 * the scanner from the root), plus docs/STATUS.md. Optionally a git repo with one commit.
 */
export function makeProject({ gitRepo = false } = {}) {
  const dir = tempDir("hk-proj-");
  symlinkSync(join(REPO, "scripts"), join(dir, "scripts"));
  symlinkSync(join(REPO, "tools"), join(dir, "tools"));
  put(dir, "docs/STATUS.md", "# Status\n\nSynthetic status line for tests.\n");
  if (gitRepo) {
    git(dir, ["init", "-q", "-b", "main"]);
    git(dir, ["add", "docs"]);
    git(dir, [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "commit",
      "-q",
      "-m",
      "Initial synthetic commit",
    ]);
  }
  return dir;
}

/** What the runner stores when it starts a task: the scope the guard uses. */
export function storeScope(dir, id, { paths = [], allowDeps = false, conflicts } = {}) {
  const p = join(dir, ".claude/state/tasks.json");
  const all = existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {};
  all[id] = { phase: "implement", scope: { paths, allow_deps: allowDeps, conflicts } };
  return put(dir, ".claude/state/tasks.json", JSON.stringify(all));
}

/** A task file with frontmatter; stored: also the same scope in the runner's state. */
export function taskFile(
  dir,
  id,
  { paths = [], allowDeps = false, body = "## Goal\nSynthetic.\n", stored = true } = {},
) {
  if (stored) storeScope(dir, id, { paths, allowDeps });
  return put(
    dir,
    `docs/tasks/${id}-synthetic.md`,
    `---\nid: ${id}\ntitle: Synthetic\ntype: chore\nallow_deps: ${allowDeps}\npaths:\n${paths.map((p) => `  - ${p}`).join("\n")}\n---\n${body}`,
  );
}

/** A directory with an executable fake `pnpm` that logs its arguments to $PNPM_LOG. */
export function fakePnpm({ exit = 0, lines = 0, extra = "" } = {}) {
  const dir = tempDir("hk-pnpm-");
  writeFileSync(
    join(dir, "pnpm"),
    `#!/bin/sh\necho "$@" >> "$PNPM_LOG"\n${extra}i=1\nwhile [ $i -le ${lines} ]; do echo "check output line $i"; i=$((i+1)); done\nexit ${exit}\n`,
  );
  chmodSync(join(dir, "pnpm"), 0o755);
  return dir;
}
