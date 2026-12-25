// Shared helpers for the Claude Code hooks in this directory (Node built-ins only).
// Hooks run with the owner's full privileges outside the sandbox: no network, and no reads
// outside the repository except the hook input and the private-terms hashes file.
// Repository modules are imported relative to the repository ROOT (not to this file), so the
// hooks behave the same from .claude/hooks/ and from a staging copy.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Hook input from stdin as an object ({} when empty or not JSON). */
export function readInput() {
  try {
    const v = JSON.parse(readFileSync(0, "utf8"));
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

/** Repository root: $CLAUDE_PROJECT_DIR, else the git top level of the input cwd, else cwd. */
export function repoRoot(input = {}) {
  if (process.env.CLAUDE_PROJECT_DIR) return resolve(process.env.CLAUDE_PROJECT_DIR);
  const cwd = typeof input.cwd === "string" && input.cwd ? input.cwd : process.cwd();
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : resolve(cwd);
}

/** Import a repository module by its root-relative path. */
export const importRepo = (root, rel) => import(pathToFileURL(join(root, rel)).href);

/** `.claude/state` under the root, created if missing. */
export function stateDir(root) {
  const dir = join(root, ".claude", "state");
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Safe for use in a file name (session ids are UUID-like). */
export const safeId = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(s);

/** FINANCE_TASK if it looks like a task id (T012), else null. */
export function taskId() {
  const t = process.env.FINANCE_TASK ?? "";
  return /^T\d{1,6}$/.test(t) ? t : null;
}

/** Path of the task's own file docs/tasks/<id>-*.md (never the -plan.md file), or null. */
export function taskFile(root, id = taskId()) {
  if (!id) return null;
  const dir = join(root, "docs", "tasks");
  let names = [];
  try {
    names = readdirSync(dir);
  } catch {
    return null;
  }
  const name = names
    .sort()
    .find((n) => n.startsWith(`${id}-`) && n.endsWith(".md") && !n.endsWith("-plan.md"));
  return name ? join(dir, name) : null;
}

/**
 * What the runner stored when it started the task (.claude/state/tasks.json, "scope"): {paths,
 * allow_deps, conflicts}. conflicts: the files of an open merge conflict, for the resolver role.
 * Without a stored scope a session gets nothing extra (fail closed).
 */
export function storedScope(root, id = taskId()) {
  let scope = null;
  try {
    const all = JSON.parse(readFileSync(join(root, ".claude", "state", "tasks.json"), "utf8"));
    if (id && Object.hasOwn(all, id)) scope = all[id].scope;
  } catch {}
  const strings = (a) => (Array.isArray(a) ? a.filter((p) => typeof p === "string") : []);
  return {
    paths: strings(scope?.paths),
    allow_deps: scope?.allow_deps === true,
    conflicts: strings(scope?.conflicts),
  };
}

/** Minimal frontmatter reader: scalars, inline [a, b] lists and "- item" block lists. */
export function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text ?? "");
  const out = {};
  let key = null;
  for (const raw of m ? m[1].split(/\r?\n/) : []) {
    const line = raw.replace(/\s+#.*$/, "");
    const item = /^\s+-\s+(.+)$/.exec(line);
    if (item && key && Array.isArray(out[key])) {
      out[key].push(unquote(item[1]));
      continue;
    }
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    key = kv[1];
    const v = kv[2].trim();
    if (v === "") out[key] = [];
    else if (v.startsWith("[") && v.endsWith("]"))
      out[key] = v.slice(1, -1).split(",").map(unquote).filter(Boolean);
    else out[key] = unquote(v);
  }
  return out;
}
const unquote = (s) => s.trim().replace(/^(["'])(.*)\1$/, "$2");

/** Roles config: $ROLES_FILE (tests only) or <root>/.claude/roles.json. Throws if unreadable. */
export function loadRoles(root) {
  return JSON.parse(
    readFileSync(process.env.ROLES_FILE || join(root, ".claude", "roles.json"), "utf8"),
  );
}

/**
 * The session's role: agent_type if it names a role (or a write-limited subagent), else
 * FINANCE_ROLE, else null (an ad-hoc session).
 * @returns {{name: string, cfg: object|null}|null} cfg null = unknown role (fail closed)
 */
export function sessionRole(input, roles) {
  const all = { ...(roles?.roles ?? {}), ...(roles?.subagents ?? {}) };
  const at = input.agent_type;
  if (typeof at === "string" && Object.hasOwn(all, at)) return { name: at, cfg: all[at] };
  const env = process.env.FINANCE_ROLE;
  if (env) return { name: env, cfg: Object.hasOwn(all, env) ? all[env] : null };
  return null;
}

/** Glob -> RegExp over "/"-separated relative paths: **, *, ? and literal characters. */
export function globRe(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      i++;
      if (glob[i + 1] === "/") {
        i++;
        re += "(?:.*/)?";
      } else re += ".*";
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** True if rel matches a positive glob of the list and no "!"-negated one. */
export function matchList(rel, globs = []) {
  const pos = globs.filter((g) => !g.startsWith("!"));
  const neg = globs.filter((g) => g.startsWith("!")).map((g) => g.slice(1));
  return pos.some((g) => globRe(g).test(rel)) && !neg.some((g) => globRe(g).test(rel));
}

/** Path relative to root with "/" separators; null when outside the root. */
export function relPath(root, p) {
  const r = relative(root, resolve(root, p)).split("\\").join("/");
  return r === "" || r.startsWith("../") || r === ".." || isAbsolute(r) ? null : r;
}

/** Read a text file, or null. */
export function readText(p) {
  try {
    return existsSync(p) ? readFileSync(p, "utf8") : null;
  } catch {
    return null;
  }
}

/** Print one JSON object on stdout. */
export const emit = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);

/** Context budget in tokens: at SOFT finish the step and hand off; at HARD stop and hand off. */
export const SOFT = 120_000;
export const HARD = 160_000;
