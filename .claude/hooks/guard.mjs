#!/usr/bin/env node
// PreToolUse guard (Edit|Write|NotebookEdit|Bash). Denies, with a reason Claude can act on:
//  1. role sessions writing outside their role's paths (.claude/roles.json) or the repository;
//  2. role sessions writing protected paths. Ad-hoc (no role) sessions are protected by the
//     permission deny rules and the sandbox's denyWrite instead. Secret paths: everyone;
//  3. new content (or a Bash command) with credential-like patterns or private terms. Output
//     names the file, line and term number only. No terms file: fail closed;
//  4. Bash commands that skip or weaken git hooks and scanners (everyone).
// Otherwise it exits 0 silently, leaving the decision to the normal permission flow.

import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { bypassReasons, readOnly, writeTargets } from "./bash.mjs";
import { emit, importRepo, loadRoles, matchList, readInput } from "./lib.mjs";
import { readText, relPath, repoRoot, sessionRole, storedScope, taskFile } from "./lib.mjs";

// Glob lists (see lib.mjs globRe), space-separated to keep them on one screen.
const PROTECTED = (
  ".claude/settings*.json .claude/hooks/** .claude/agents/** .claude/roles* .claude/roles/** " +
  ".claude/skills/** .claude/state/** scripts/** .githooks/** .github/** .gitleaks.toml tools/**"
).split(" ");
const SECRET =
  "**/.env* secrets/** **/*.pem **/*.key **/*.p12 **/*.pfx exports/** backups/** config/instance*".split(
    " ",
  );
const SECRET_NAMES = [".env*", "*.pem", "*.key", "*.p12", "*.pfx"];
const NO_TERMS =
  "Private-terms list missing or empty, so the guard fails closed: no file edits and only " +
  "read-only Bash commands. Ask the owner to run `pnpm private-terms init` and " +
  "`pnpm private-terms add` in their own terminal.";

const input = readInput();
const tool = input.tool_name;
const ti = input.tool_input ?? {};
const root = repoRoot(input);
const deny = (why) => {
  emit({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: `guard: ${why}`,
    },
  });
  process.exit(0);
};

/** Resolve symlinks of the deepest existing ancestor, so links cannot dodge path rules. */
function real(p) {
  const abs = resolve(input.cwd || root, p);
  try {
    return realpathSync(abs);
  } catch {
    const d = dirname(abs);
    return d === abs ? abs : join(real(d), basename(abs));
  }
}
let rootReal = root;
try {
  rootReal = realpathSync(root);
} catch {}

let roles = null;
try {
  roles = loadRoles(root);
} catch {}
const role = sessionRole(input, roles);
if (role && !role.cfg) deny(`unknown role "${role.name}" or unreadable roles.json; fix the config`);

/**
 * Write globs for the role: roles.json plus the task's paths and allow_deps. Those two come from
 * the runner's state, never from the task file: the session may write that file itself.
 */
function roleGlobs() {
  const own = taskFile(root);
  const scope = storedScope(root);
  if (role.cfg.write_from_conflicts) return { globs: scope.conflicts, common: [] };
  const globs = [...(role.cfg.write ?? [])];
  if (role.cfg.write_from_task_paths) globs.push(...scope.paths);
  if (role.cfg.write_if_allow_deps && scope.allow_deps) globs.push(...role.cfg.write_if_allow_deps);
  const common = [...(roles.common_write ?? [])];
  if (own) common.push(relPath(root, own));
  return { globs, common };
}

/** Deny reason for writing path p, or null. */
function pathProblem(p) {
  const abs = resolve(input.cwd || root, p);
  const rel = relPath(rootReal, real(abs)); // where the write lands
  const both = [relPath(root, abs), rel].filter((r) => r !== null); // as written, and resolved
  const names = [basename(abs), basename(real(abs))];
  const secret = both.find((r) => matchList(r, SECRET));
  if (secret || names.some((n) => matchList(n, SECRET_NAMES)))
    return `${secret ?? "that file"} is a secret path; nobody writes it`;
  if (!role) return null;
  const prot = both.find((r) => matchList(r, PROTECTED));
  if (prot) return `${prot} is protected; role sessions never write it`;
  if (rel === null) return `${role.name} may not write outside the repository`;
  const { globs, common } = roleGlobs();
  if (matchList(rel, globs) || matchList(rel, common)) return null;
  return `${role.name} may not write ${rel} (allowed: ${[...globs, ...common].join(", ")})`;
}

const terms = await importRepo(root, "scripts/private-terms.mjs")
  .then((m) => m.loadPrivateTerms())
  .catch((e) => ({ error: e.code ?? "error" }));
const { scanText } = await importRepo(root, "scripts/public-check.mjs");
const hasTerms = !terms.error;
// The repository and home paths are not content: a private term in them (such as a user name)
// must not block every command that uses an absolute path. File content is scanned as is.
const neutral = (s) =>
  [
    [root, "<repo>"],
    [rootReal, "<repo>"],
    [homedir(), "~"],
  ].reduce((t, [from, to]) => (from.length > 1 ? t.split(from).join(to) : t), s);
const what = (h) => (h.check === "private-term" ? h.detail : `${h.check} ${h.detail}`);

let content;
let source;
let lineOffset = 0;
if (tool === "Bash") {
  const cmd = String(ti.command ?? "");
  content = neutral(cmd); // scanned below
  source = "the Bash command";
  const bypass = bypassReasons(cmd);
  if (bypass.length) deny(`skipping git hooks or scanners is not allowed (${bypass.join(", ")})`);
  for (const t of writeTargets(cmd)) {
    const relT = relPath(rootReal, real(t));
    if (hasTerms && relT && scanText(relT, { privateTerms: terms }).length)
      deny("a target path contains a private term");
    const why = pathProblem(t);
    if (why && !why.includes("outside the repository")) deny(why);
  }
  if (!hasTerms && !readOnly(cmd)) deny(`${NO_TERMS} (${terms.error})`);
} else if (tool === "Edit" || tool === "Write" || tool === "NotebookEdit") {
  const p = String(ti.file_path ?? ti.notebook_path ?? "");
  if (!p) deny("no file path");
  const rel = relPath(rootReal, real(p)) ?? neutral(p);
  const pathHits = hasTerms ? scanText(rel, { privateTerms: terms }) : [];
  if (pathHits.length)
    deny(`the file path contains ${pathHits.map(what).join(", ")}; choose a generic name`);
  const why = pathProblem(p);
  if (why) deny(why);
  if (!hasTerms) deny(`${NO_TERMS} (${terms.error})`);
  content = String(
    (tool === "Write" ? ti.content : tool === "Edit" ? ti.new_string : ti.new_source) ?? "",
  );
  source = `file ${rel}`;
  if (tool === "Edit" && ti.old_string) {
    const old = readText(real(p));
    const at = old ? old.indexOf(ti.old_string) : -1;
    if (at > 0) lineOffset = old.slice(0, at).split("\n").length - 1;
  }
} else process.exit(0);

if (hasTerms) {
  const hits = scanText(content, { privateTerms: terms, kind: "repo" });
  if (hits.length) {
    const list = hits.slice(0, 10).map((h) => `${source} line ${h.line + lineOffset}: ${what(h)}`);
    deny(
      `${list.join("; ")}. This repository is public: rephrase generically or use synthetic values.`,
    );
  }
}
process.exit(0);
