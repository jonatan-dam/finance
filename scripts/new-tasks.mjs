// New task files (pnpm task plan). When no task is open, a planning session writes the next 1 to 3
// task files for the first unfinished goal of docs/ROADMAP.md, or for a changed fact that code uses.
// The runner, not the session, checks every file: a task can never give itself more access, a lower
// risk or a source that the owner did not approve. The files go to main in one PR; the settings the
// runner accepted are stored then, so a later change of them stops the task (checkScope).
// .claude/state/plan.json: goals that a session found finished. Only the owner edits the roadmap.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { frontmatter, matchList } from "../.claude/hooks/lib.mjs";
import * as auto from "./auto.mjs";
import { factState, saveFactState, today } from "./facts.mjs";
import * as lib from "./task-lib.mjs";
import { dirtyFiles, fail, git, gitOut, inbox, loadState, lock, nul } from "./task-lib.mjs";
import { oneLine, preflight, publicCheck, readJson, statePath, tasks, uniq } from "./task-lib.mjs";
import { update } from "./task-lib.mjs";
import * as runner from "./task.mjs";

const ROADMAP = "docs/ROADMAP.md";
const FOR_PLAN = { id: "plan" }; // the "task" of an inbox line about planning
const KEYS = ["id", "title", "module", "type", "risk", "spec", "effort", "allow_deps", "paths"];
const ALL_KEYS = [...KEYS, "created", "source", "depends_on"];

/** The goals in order: "## G1: title", a "Done when:" line, and "Status: done" when finished. */
export function parseRoadmap(text) {
  const goals = [];
  for (const part of text.split(/^(?=## )/m)) {
    const m = /^## (G\d+): (.+)$/m.exec(part);
    if (!m) continue;
    const [, id, title] = m;
    goals.push({
      id,
      title: title.trim(),
      doneWhen: /^Done when: (.+)$/m.exec(part)?.[1] ?? "",
      done: /^Status: done\b/m.test(part),
    });
  }
  const bad = goals.find((g, i) => !g.doneWhen || goals.findIndex((x) => x.id === g.id) !== i);
  if (bad) throw new Error(`${ROADMAP}: ${bad.id} has no "Done when:" line or is there twice`);
  return goals;
}

// ---- the validator -------------------------------------------------------------------------

/** The forms a path in paths: may have: a file, dir/*, dir/*.ext, dir/** or dir/**\/*.ext. */
const PATH = /^(?:[\w.-]+\/)+(?:[\w.-]+|(?:\*\*\/)?\*(?:\.[\w.]+)?|\*\*)$/;
const dirOf = (glob) => glob.replace(/[^/]*[*?].*$/, "");
const extOf = (glob) => /\*(\.[\w.]+)$/.exec(glob)?.[1] ?? "";

/** Can a file match both globs? `path` has one of the forms above. */
export function overlaps(path, glob) {
  const wild = (g) => g.includes("*");
  if (!wild(path)) return matchList(path, [glob]);
  if (!wild(glob)) return matchList(glob, [path]);
  const [a, b] = [extOf(path), extOf(glob)];
  if (a && b && !a.endsWith(b) && !b.endsWith(a)) return false;
  return (
    dirOf(path).startsWith(dirOf(glob)) ||
    (path.includes("**") && dirOf(glob).startsWith(dirOf(path)))
  );
}

/**
 * Why a new task file is refused, one line per broken rule ([] = accepted).
 * k: {runner, source (what this planning session works on), ids (numbers in use), exists(path)}.
 */
export function taskProblems(name, text, k) {
  const { new_tasks: rules, phases, owner_only_globs, frozen_test_globs, auto: a } = k.runner;
  const fm = frontmatter(text);
  const task = lib.parseTask(name, text);
  const scope = lib.taskScope(text);
  const out = [];
  const no = (bad, why) => bad && out.push(why);

  const id = /^(T\d{3,})-[a-z0-9]+(?:-[a-z0-9]+){0,5}\.md$/.exec(name)?.[1];
  no(!id || name.endsWith("-plan.md"), "the file name must be T###-two-to-five-words.md");
  no(id && fm.id !== id, `id: must be ${id}, as in the file name`);
  no(id && k.ids.includes(id), `${id} is already used`);
  const max = Math.max(0, ...k.ids.map((x) => Number(x.slice(1))));
  no(id && Number(id.slice(1)) <= max, `the id must be above T${String(max).padStart(3, "0")}`);
  const odd = Object.keys(fm).filter((x) => !ALL_KEYS.includes(x));
  no(odd.length, `unknown settings: ${odd.join(", ")}`);
  no(!task.title, "title: is missing");
  for (const d of task.dependsOn)
    no(!k.ids.includes(d), `depends_on: "${d}" is not the id of an earlier task`);

  const known = phases[`${task.type}:${task.risk}`] ?? phases[`${task.type}:*`];
  no(!known, `type "${task.type}" with risk "${task.risk}" is not known`);
  no(!["money", "security", "normal"].includes(task.risk), `risk "${task.risk}" is not known`);
  no(
    !/^[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)?$/.test(task.module),
    `module "${task.module}" is not a name`,
  );
  no(
    task.risk === "normal" && !rules.normal_risk_modules.includes(task.module),
    `risk: normal is too low for ${task.module}: money, or security`,
  );
  no(fm.source !== k.source, `source: must be "${k.source}"`);
  no(
    fm.allow_deps !== "false",
    "allow_deps: must be false; a new dependency is the owner's decision",
  );
  no(
    fm.effort !== undefined && !rules.efforts.includes(fm.effort),
    `effort "${fm.effort}" is not allowed`,
  );

  no(fm.paths !== undefined && !Array.isArray(fm.paths), "paths: must be a list");
  const locked = [...owner_only_globs, ...a.owner_globs, ...rules.locked_paths].filter(
    (g) => !g.startsWith("!"),
  );
  for (const p of scope.paths) {
    const inside = PATH.test(p) && !p.split("/").some((x) => x === "." || x === "..");
    if (!inside || !matchList(p, rules.path_roots)) {
      out.push(`paths: "${p}" is not a file or folder under ${rules.path_roots.join(", ")}`);
      continue;
    }
    const hit = locked.find((g) => overlaps(p, g));
    no(hit, `paths: "${p}" includes ${hit}, which a task may not change`);
    const test = task.type === "chore" && frozen_test_globs.find((g) => overlaps(p, g));
    no(
      test,
      `paths: "${p}" includes tests (${test}); a task that changes tests has type: tests-only`,
    );
  }
  no(task.type === "chore" && !scope.paths.length, "a chore must list its files in paths:");
  no(task.type !== "chore" && scope.paths.length, "only a chore has paths:");

  const spec = task.spec.split("#")[0];
  const specced = task.type !== "chore";
  no(
    specced && spec !== `src/${task.module}/SPEC.md`,
    `spec: must be src/${task.module}/SPEC.md#<part>`,
  );
  no(task.type === "tests-only" && !k.exists(spec), `${spec} does not exist`);
  no(!task.goal, "the Goal section is empty");
  const n = [...task.acceptance.matchAll(/^\s*[-*] \[ \] /gm)].length;
  no((task.type === "chore" || task.type === "tests-only") && !n, "it needs acceptance criteria");
  no(n > a.criteria_max, `it has ${n} acceptance criteria (at most ${a.criteria_max})`);
  return out;
}

// ---- the planning session ------------------------------------------------------------------

const planState = (ctx) => ({ done: {}, ...readJson(statePath(ctx, "plan.json"), {}) });

/** What to plan for: a changed fact that code uses, else the first unfinished goal, else null. */
export function nextSource(ctx, skip = []) {
  const [fact] = Object.keys(factState(ctx).changed).filter((f) => !skip.includes(`fact ${f}`));
  if (fact) return { source: `fact ${fact}`, fact };
  const p = join(ctx.root, ROADMAP);
  if (!existsSync(p)) fail(`${ROADMAP} is missing`);
  const { done } = planState(ctx);
  const goal = parseRoadmap(readFileSync(p, "utf8")).find(
    (g) => !g.done && !done[g.id] && !skip.includes(`roadmap ${g.id}`),
  );
  return goal ? { source: `roadmap ${goal.id}`, goal } : null;
}

/** Why the session's result is refused, or null. files: what it changed. */
function resultProblem(ctx, files, source, r, head) {
  if (gitOut(ctx, ["rev-parse", "HEAD"]) !== head) return "the session made a commit";
  if (r.isError) return `the session ended with an error (${r.subtype ?? `exit ${r.code}`})`;
  const max = ctx.runner.new_tasks.max;
  if (!files.length) return "no task file was written, and the reply has no SOURCE-DONE line";
  if (files.length > max) return `${files.length} files were written (at most ${max} task files)`;
  const names = nul(gitOut(ctx, ["ls-tree", "--name-only", "-z", "HEAD", "docs/tasks/"], true));
  const out = [];
  const ids = uniq(names.map((f) => /\/(T\d+)-/.exec(f)?.[1]).filter(Boolean));
  for (const f of files.sort()) {
    if (
      !/^docs\/tasks\/T[^/]+\.md$/.test(f) ||
      names.includes(f) ||
      !existsSync(join(ctx.root, f))
    ) {
      out.push(`${f}: only new files docs/tasks/T###-*.md may be written`);
      continue;
    }
    const name = f.slice("docs/tasks/".length);
    const exists = (p) => existsSync(join(ctx.root, p));
    const text = readFileSync(join(ctx.root, f), "utf8");
    const k = { runner: ctx.runner, source, ids: [...ids], exists };
    out.push(...taskProblems(name, text, k).map((why) => `${name}: ${why}`));
    ids.push(/^(T\d+)/.exec(name)?.[1] ?? "T0");
  }
  return out.join("; ") || null;
}

/** Sessions until the runner accepts the files: {files}, or {done: reason} for a finished source. */
async function planSession(ctx, { source }, branch, told = null) {
  const cfg = ctx.roles.roles["goal-planner"];
  const args = lib.claudeArgs({
    agent: cfg.agent,
    roleFile: ".claude/roles/goal-planner.md",
    name: branch.replace("/", "-"),
    effort: cfg.effort,
    headless: true,
    unattended: true,
    maxTurns: cfg.maxTurns,
    permissionMode: cfg.permissionMode,
    prompt: `/plan-goal ${source}`,
  });
  const head = gitOut(ctx, ["rev-parse", "HEAD"]);
  const base = { FINANCE_TASK: "", FINANCE_PHASE: "goal", FINANCE_ROLE: "goal-planner" };
  let why = told;
  for (let n = 0; n <= ctx.runner.auto.rounds_max; n++) {
    ctx.io.out(`plan: ${source} -> planning session${n ? " (again)" : ""}`);
    const s = { args, env: { ...base, FINANCE_AUTO: "1" } };
    const r = await auto.autoSession(ctx, s, { why }, branch.replace("/", "-"));
    const files = dirtyFiles(ctx);
    const ask = /^OWNER: (.+)$/m.exec(r.text ?? "")?.[1];
    const done = /^SOURCE-DONE: (.+)$/m.exec(r.text ?? "")?.[1];
    const clean = !files.length && gitOut(ctx, ["rev-parse", "HEAD"]) === head && !r.isError;
    if (clean && ask) {
      inbox(ctx, FOR_PLAN, "question", `${source}: ${ask}`);
      fail(`plan: ${source} waits for you: ${oneLine(ask)}`);
    }
    if (clean && done) return { done: oneLine(done) };
    why = resultProblem(ctx, files, source, r, head);
    if (!why) return { files };
    lib.saveLeftovers(ctx, r.log);
    gitOut(ctx, ["reset", "-q", "--hard", head]);
    ctx.io.out(`plan: refused: ${why}`);
    why = oneLine(`the runner refused your task files, and they are gone: ${why}`, 1000);
  }
  inbox(ctx, FOR_PLAN, "question", `no usable task files for ${source}. Last reason: ${why}`);
  return fail(`plan: no usable task files for ${source}: ${why}`);
}

/**
 * Write the next task files and bring them to main; with --auto without a question. True when there
 * are new tasks. The loop may plan while tasks wait for the owner: o.skip has the sources that wait,
 * o.told(source) the owner's answer for one, and o.onSource(source) hears what is planned.
 */
export async function planTasks(ctx, o = {}) {
  const release = lock(ctx);
  try {
    const dirty = dirtyFiles(ctx);
    if (dirty.length) fail(`the working tree is not clean: ${dirty.join(", ")}`);
    if (ctx.opts.auto) auto.openBox(ctx);
    gitOut(ctx, ["checkout", "-q", "main"]);
    auto.newestMain(ctx);
    const state = loadState(ctx);
    const open = tasks(ctx).filter((t) => state[t.id]?.phase !== "merged");
    if (open.length && !ctx.loop)
      return void ctx.io.out(`plan: tasks are still open (${open.map((t) => t.id).join(", ")})`);
    const skip = [...(o.skip ?? []), ...open.map((t) => t.source)];
    for (let next; (next = nextSource(ctx, skip)); ) {
      o.onSource?.(next.source);
      const branch = runner.unusedBranch(ctx, `plan/${today(ctx)}`);
      preflight(ctx, branch);
      const res = await planSession(ctx, next, branch, o.told?.(next.source));
      if (res.files) {
        await landTasks(ctx, next, branch, res.files);
        return true;
      }
      gitOut(ctx, ["checkout", "-q", "main"]);
      gitOut(ctx, ["branch", "-q", "-D", branch]);
      settled(ctx, next);
      inbox(ctx, FOR_PLAN, "decided", `${next.source} needs no more tasks: ${res.done}`);
      ctx.io.out(`plan: ${next.source} is done: ${res.done}`);
    }
    if (!ctx.loop) ctx.io.out(`plan: every goal in ${ROADMAP} is done; add a goal to go on`);
    return false;
  } finally {
    release();
  }
}

/** The source needs no more planning: a finished goal, or a fact whose tasks are made. */
function settled(ctx, { goal, fact }) {
  if (fact) {
    const s = factState(ctx);
    delete s.changed[fact];
    return saveFactState(ctx, s);
  }
  const s = planState(ctx);
  s.done[goal.id] = today(ctx);
  writeFileSync(statePath(ctx, "plan.json"), `${JSON.stringify(s, null, 2)}\n`);
}

async function landTasks(ctx, next, branch, files) {
  gitOut(ctx, ["add", "--", ...files]);
  if (!publicCheck(ctx, ["--staged"])) fail("public-check failed on the new task files");
  const made = tasks(ctx).filter((t) => files.includes(t.file));
  const ids = made.map((t) => t.id).join(", ");
  gitOut(ctx, ["commit", "-q", "-m", `${ids}: add task${made.length > 1 ? "s" : ""}`]);
  const list = made.map((t) => `- ${t.id}: ${t.title} (${t.type}, ${t.risk})`).join("\n");
  const m = {
    label: branch,
    branch,
    module: "docs",
    title: `${ids}: add task${made.length > 1 ? "s" : ""}`,
    body: `New tasks for ${next.source}.\n\n${list}\n`,
  };
  const scopes = made.map((t) => [t, lib.taskScope(git(ctx, ["show", `HEAD:${t.file}`]).stdout)]);
  if (ctx.opts.auto) {
    const why = await auto.shipDocs(ctx, m);
    if (why) fail(`plan: ${why} with the new task files; nothing was merged (branch ${branch})`);
  } else await runner.mergeFlow(ctx, m);
  for (const [t, scope] of scopes) {
    update(ctx, t, (st) => {
      st.scope = scope;
    });
    inbox(ctx, FOR_PLAN, "decided", `${t.id} was made for ${next.source}: ${t.title}`);
  }
  if (next.fact) settled(ctx, next);
}
