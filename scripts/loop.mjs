// The loop (pnpm task auto): checks due facts, goes on with a task or starts the next one, plans new
// tasks when none is open, and waits when there is nothing to do. It never asks: what needs the
// owner is a line in inbox.log (pnpm task inbox), and the owner's reply is pnpm task answer. One task
// that is set aside does not stop the others; several in a row do. It runs in a clone of its own. A
// marker file outside every checkout names that folder: there is one queue on the machine.
// State: .claude/state/loop.json and .claude/state/stop. Settings: runner.loop in .claude/roles.json.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { moveTo, newestMain } from "./auto.mjs";
import { boxProblem } from "./box.mjs";
import { today } from "./facts.mjs";
import { loadChecklists } from "./gates.mjs";
import { planTasks } from "./new-tasks.mjs";
import * as lib from "./task-lib.mjs";
import { alive, branchHead, context, fail, fetchMain, gh, git, gitOut } from "./task-lib.mjs";
import { inbox, iso, limitMs, loadState, lock, logStop, NO_LOGIN, oneLine } from "./task-lib.mjs";
import { outageWait, publicCheck, readJson, run, saveLeftovers, statePath } from "./task-lib.mjs";
import { steps, Stop, stopIfAsked, tasks, taskState, uniq, update } from "./task-lib.mjs";
import { wait, waitsFor } from "./task-lib.mjs";
import * as runner from "./task.mjs";

// The "task" of an inbox line that is about no task.
const LOOP = { id: "loop" };
const FACTS = { id: "facts" };
const PLAN = { id: "plan" };
const DAY = 86_400_000;
const home = (env) => env.HOME || homedir();

// ---- one queue ------------------------------------------------------------------------------

function queueFile(env) {
  const state = env.XDG_STATE_HOME || join(home(env), ".local", "state");
  return env.FINANCE_QUEUE_FILE || join(state, "finance-runner", "queue");
}
/** The folder that holds the queue, or null. A folder that is gone holds nothing. */
function queueHome(ctx) {
  try {
    const dir = readFileSync(queueFile(ctx.io.env), "utf8").trim();
    return dir && existsSync(join(dir, ".claude", "roles.json")) ? dir : null;
  } catch {
    return null;
  }
}
const THERE = ["status", "inbox", "answer", "stop", "approve", "reject", "unblock"];
const REFUSED = ["next", "plan", "facts", "auto"];
/** The context for a command: in another folder than the queue's, the queue's state or a refusal. */
export function queueContext(ctx, cmd) {
  const dir = queueHome(ctx);
  if (!dir || dir === ctx.root) return ctx;
  if (THERE.includes(cmd)) return context({ ...ctx.io, cwd: dir }, ctx.opts);
  if (REFUSED.includes(cmd))
    throw new Stop(
      2,
      `the queue is in ${dir}; run it there: cd ${dir} && pnpm task ${cmd}\n` +
        `To give the queue up, delete ${queueFile(ctx.io.env)}`,
    );
  return ctx;
}
/** The first start in a folder makes it the queue, after one question. */
async function claimQueue(ctx) {
  if (queueHome(ctx) === ctx.root) return;
  const a = await ctx.io.ask(
    `Make ${ctx.root} the one folder that runs tasks? It must be a clone that nobody works in. [y/N] `,
  );
  if (!/^y(es)?$/i.test((a ?? "").trim())) fail("not started; the queue has no folder yet");
  mkdirSync(dirname(queueFile(ctx.io.env)), { recursive: true });
  writeFileSync(queueFile(ctx.io.env), `${ctx.root}\n`);
}

// ---- state ----------------------------------------------------------------------------------

/** {facts_on, day, started, ci_ok, ci_rerun, login_warned, told, plan_waits, plan_answers} */
function loopState(ctx) {
  const s = readJson(statePath(ctx, "loop.json"), {});
  const now = { told: [], plan_waits: [], plan_answers: {}, ...s };
  return now.day === today(ctx) ? now : { ...now, day: today(ctx), started: [] };
}
function save(ctx, change) {
  mkdirSync(dirname(statePath(ctx, "x")), { recursive: true });
  const s = { ...loopState(ctx), ...change };
  writeFileSync(statePath(ctx, "loop.json"), `${JSON.stringify(s, null, 2)}\n`);
}
/** inbox.log as {at, id, kind, text}. */
function inboxLines(ctx) {
  const p = statePath(ctx, "inbox.log");
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8")
    .split("\n")
    .flatMap((l) => {
      const m = /^(\S+) (\S+) (\S+) (.*)$/.exec(l);
      return m ? [{ at: m[1], id: m[2], kind: m[3], text: m[4] }] : [];
    });
}
const asked = (ctx, id) =>
  inboxLines(ctx).filter((l) => l.id === id && l.kind === "question").length;
/** Questions of `id` (facts, plan, loop) since its last answer. */
function openQuestions(ctx, id) {
  const mine = inboxLines(ctx).filter((l) => l.id === id);
  return mine
    .slice(mine.findLastIndex((l) => l.kind === "answered") + 1)
    .filter((l) => l.kind === "question");
}

// ---- before the start -------------------------------------------------------------------------

/** {in, ends (ms or null)} of the Claude login, or null when it cannot be read. */
function login(ctx) {
  const r = run(ctx, ctx.bins.claude, ["auth", "status"]);
  try {
    const s = JSON.parse(r.stdout);
    const ends = s.loginExpiresAt == null ? null : new Date(s.loginExpiresAt).getTime();
    return { in: s.loggedIn === true, ends: Number.isFinite(ends) ? ends : null };
  } catch {
    return null;
  }
}
/** Tasks that a commit "T###: <title>" brought to main, but that the state does not call merged. */
function unknownMerged(ctx) {
  const log = gitOut(ctx, ["log", "--first-parent", "--format=%s", "main"]);
  const done = uniq([...log.matchAll(/^(T\d+): (?!add task\b)/gm)].map((m) => m[1]));
  const state = loadState(ctx);
  const known = new Set(tasks(ctx).map((t) => t.id));
  return done.filter((id) => known.has(id) && state[id]?.phase !== "merged").sort();
}
/** Hosts of fact sources that no WebFetch rule of the project allows. */
function closedHosts(ctx) {
  const rules = readJson(join(ctx.root, ".claude", "settings.json"), {}).permissions?.allow ?? [];
  const open = rules.map((r) => /^WebFetch\(domain:(.+)\)$/.exec(r)?.[1]).filter(Boolean);
  const dir = join(ctx.root, "data", "tax");
  const tax = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".json")) : [];
  const text = ["data/facts.json", ...tax.map((n) => `data/tax/${n}`)]
    .map((f) => join(ctx.root, f))
    .map((p) => (existsSync(p) ? readFileSync(p, "utf8") : ""))
    .join("\n");
  const hosts = uniq([...text.matchAll(/https:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]));
  return hosts.filter((h) => !open.includes(h)).sort();
}

/** What must be in place before the loop starts: {problems, notes}. */
export function checkLoop(ctx) {
  const { env, boxEnv } = ctx.io;
  const problems = [];
  const notes = [];
  const no = (bad, why) => bad && problems.push(why);
  const cfg = (k) => git(ctx, ["config", k]).stdout.trim();
  no(
    git(ctx, ["rev-parse", "--git-path", "hooks"]).stdout.trim() !== ".githooks",
    "the git hooks of .githooks are not on in this clone (docs/ai-workflow.md, The loop)",
  );
  no(!cfg("user.name") || !cfg("user.email"), "git author: set user.name and user.email");
  no(
    !publicCheck(ctx, ["--stdin", "--label", "self-test"], "a harmless line"),
    "the privacy scan does not run (private terms or gitleaks): pnpm private-terms verify",
  );
  const conf = join(env.CLAUDE_CONFIG_DIR || home(env), ".claude.json");
  no(
    readJson(conf, {}).projects?.[ctx.root]?.hasTrustDialogAccepted !== true,
    "this folder is not trusted, so its allow rules are ignored: start claude here once and accept",
  );
  const l = login(ctx);
  no(!l, "claude auth status cannot be read");
  no(
    l && (!l.in || (l.ends !== null && l.ends <= ctx.io.now())),
    "not logged in: claude auth login",
  );
  if (gh(ctx, ["auth", "status"]).status !== 0) problems.push("GitHub: gh auth login");
  else
    no(
      mainRuns(ctx, gitOut(ctx, ["rev-parse", "main"])).status !== 0,
      "gh cannot read the CI runs of main: gh run list --branch main",
    );
  try {
    loadChecklists(ctx.root, ctx.runner.auto.checklist_max);
  } catch (e) {
    problems.push(e.message);
  }
  const box = boxProblem({ bwrap: ctx.bins.bwrap, root: ctx.root, env, extraEnv: boxEnv });
  no(box, `the box for checks does not work here: ${box}`);
  const lost = unknownMerged(ctx);
  no(
    lost.length,
    `the runner state does not know that these tasks are merged: ${lost.join(", ")}. Copy tasks.json, ` +
      "approvals.log and stops.log to .claude/state/ from the folder that ran them",
  );
  const closed = closedHosts(ctx);
  if (closed.length) notes.push(`no allow rule for these sources of facts: ${closed.join(", ")}`);
  if (l?.ends) notes.push(`the Claude login ends at ${iso(l.ends)}`);
  return { problems, notes };
}

// ---- the loop -------------------------------------------------------------------------------

/** pnpm task auto [--check] [--max <n>]: with --max it ends after work on that many tasks. */
export async function autoLoop(ctx) {
  const { problems, notes } = checkLoop(ctx);
  for (const n of notes) ctx.io.out(`note: ${n}`);
  if (problems.length) fail(`pnpm task auto cannot start:\n- ${problems.join("\n- ")}`);
  if (ctx.opts.check) return ctx.io.out("everything is in place; start it with: pnpm task auto");
  await claimQueue(ctx);
  ctx.opts.auto = true;
  ctx.io.env = { ...ctx.io.env, DISABLE_AUTOUPDATER: "1" };
  const release = lock(ctx);
  ctx.locked = true;
  ctx.loop = { aside: 0, network: 0, idle: null, ran: new Set() };
  const stopFile = statePath(ctx, lib.STOP_FILE);
  rmSync(stopFile, { force: true });
  const { max } = ctx.opts;
  const end = max ? `ends after ${max} task(s), or at` : "goes on until";
  ctx.io.out(
    `This run asks no questions and ${end}: pnpm task stop. What needs you: pnpm task inbox`,
  );
  try {
    for (;;) await round(ctx);
  } catch (e) {
    if (e instanceof Stop && e.code === 0) return ctx.io.out(e.message);
    if (e instanceof Stop && e.code === 3) throw e; // --no-wait
    logStop(ctx, LOOP, "-", "stopped", e.message);
    inbox(ctx, LOOP, "question", `the loop has stopped: ${e.message}`);
    throw e;
  } finally {
    rmSync(stopFile, { force: true });
    release();
  }
}

async function round(ctx) {
  stopIfAsked(ctx);
  loginEnds(ctx);
  toMain(ctx);
  await online(ctx);
  newestMain(ctx);
  await mainIsGreen(ctx);
  await dailyFacts(ctx);
  const task = pick(ctx);
  maxReached(ctx, task);
  if (task) return runOne(ctx, task);
  if (!dayIsFull(ctx) && (await planMore(ctx))) return;
  await idle(ctx);
}

/** With --max: ends the loop when that many tasks were merged or set aside in this run. */
function maxReached(ctx, task) {
  const { ran } = ctx.loop;
  if (!ctx.opts.max || ran.size < ctx.opts.max) return;
  if (task && ran.has(task.id)) return; // not finished: a service was down
  throw new Stop(0, `stopped after ${ran.size} task(s) (--max); what needs you: pnpm task inbox`);
}

/** On main with a clean tree; changes that a stopped session or a crash left become a patch. */
function toMain(ctx) {
  mkdirSync(join(ctx.root, ".claude", "runs"), { recursive: true });
  const name = `leftover-${iso(ctx.io.now()).replace(/[:.]/g, "-")}`;
  const patch = saveLeftovers(ctx, `.claude/runs/${name}.json`);
  if (patch) ctx.io.out(`uncommitted changes were in the way; they are in ${patch}`);
  if (gitOut(ctx, ["branch", "--show-current"]) !== "main") gitOut(ctx, ["checkout", "-q", "main"]);
}

/** Stops when the Claude login has ended; one inbox line some days before. */
function loginEnds(ctx) {
  const l = login(ctx);
  const left = l?.ends ? l.ends - ctx.io.now() : null;
  if (l && (!l.in || (left !== null && left <= 0)))
    throw new Stop(NO_LOGIN, "the Claude login has ended; run: claude auth login");
  if (left === null || left > ctx.runner.loop.login_warn_days * DAY) return;
  if (loopState(ctx).login_warned === l.ends) return;
  save(ctx, { login_warned: l.ends });
  const text = `the Claude login ends at ${iso(l.ends)}. Before then, run: claude auth login`;
  inbox(ctx, LOOP, "question", text);
}

/** Why git or GitHub cannot be reached now, or null. */
function offline(ctx) {
  const first = (r) => r.stderr.trim().split("\n")[0];
  const g = git(ctx, ["ls-remote", "origin", "refs/heads/main"]);
  if (g.status !== 0) return `origin cannot be reached: ${first(g)}`;
  const h = gh(ctx, ["api", "rate_limit", "--silent"]);
  if (/HTTP 401|gh auth login/.test(h.stderr))
    throw new Stop(NO_LOGIN, "the GitHub login has ended; run: gh auth login");
  return h.status === 0 ? null : `GitHub cannot be reached: ${first(h)}`;
}
async function online(ctx) {
  for (let n = 0, why; (why = offline(ctx)); n++) await outageWait(ctx, n, why);
}

/** The CI runs of a commit on main, as gh prints them: id, status and conclusion per line. */
function mainRuns(ctx, commit) {
  const jq = ".[] | [.databaseId, .status, .conclusion] | @tsv";
  const args = ["run", "list", "--branch", "main", "--commit", commit];
  return gh(ctx, [...args, "--json", "databaseId,status,conclusion", "--jq", jq]);
}
/** CI on main: a red run is started again once; still red stops the loop. */
async function mainIsGreen(ctx) {
  const head = fetchMain(ctx);
  if (loopState(ctx).ci_ok === head) return;
  const at = head.slice(0, 12);
  const read = async () => {
    let r = mainRuns(ctx, head);
    for (let n = 0; r.status !== 0; r = mainRuns(ctx, head))
      await outageWait(ctx, n++, `CI on main cannot be read: ${r.stderr.trim().split("\n")[0]}`);
    const rows = r.stdout.split("\n").map((l) => l.split("\t"));
    return rows.filter(([id]) => /^\d+$/.test(id));
  };
  const running = (all) => all.some(([, status]) => status !== "completed");
  const red = (all) =>
    all.filter(([, , end]) => /^(?:failure|timed_out|startup_failure)$/.test(end));
  let runs = await read();
  if (red(runs).length && loopState(ctx).ci_rerun !== head) {
    ctx.io.out(`CI on main is red at ${at}; running it again once`);
    for (const [id] of red(runs)) gh(ctx, ["run", "rerun", id, "--failed"]);
    save(ctx, { ci_rerun: head });
    const end = ctx.io.now() + limitMs(ctx, "ci_min");
    do {
      await wait(ctx, 60_000);
      runs = await read();
    } while (running(runs) && ctx.io.now() < end);
  }
  if (red(runs).length)
    throw new Stop(1, `CI on main is red at ${at}, also after running it again. Repair main first`);
  if (runs.length && !running(runs)) save(ctx, { ci_ok: head });
}

const NETWORK =
  /could not resolve host|could not read from remote|unable to access|connection (?:timed out|refused|reset)|network is unreachable|error connecting to|HTTP 5\d\d|TLS handshake|usage limit/i;
/**
 * What a failed step means: throws when the whole loop must end; true when a service was down (the
 * step is tried again after a wait, and does not count as failed); else false.
 */
async function wasOutage(ctx, e) {
  if (e instanceof Stop && [0, 3, NO_LOGIN].includes(e.code)) throw e;
  if (offline(ctx)) return true; // the next round waits until it is back
  const tries = ctx.runner.auto.outage_waits_min.length;
  if (!NETWORK.test(e.message) || ctx.loop.network >= tries) return false;
  await outageWait(ctx, ctx.loop.network++, e.message);
  return true;
}

/** Once a day: the facts whose check date has passed. */
async function dailyFacts(ctx) {
  if (loopState(ctx).facts_on === today(ctx)) return;
  const before = asked(ctx, "facts");
  try {
    await runner.facts(ctx, []);
  } catch (e) {
    if (await wasOutage(ctx, e)) return;
    if (asked(ctx, "facts") === before)
      inbox(ctx, FACTS, "question", `the daily check failed: ${e.message}. It runs again tomorrow`);
  }
  save(ctx, { facts_on: today(ctx) });
  toMain(ctx);
}

const dayIsFull = (ctx) => loopState(ctx).started.length >= ctx.runner.loop.tasks_per_day;
/** The task to go on with: one in progress, else the first that may start today; else null. */
export function pick(ctx) {
  const state = loadState(ctx);
  const free = (t) => state[t.id]?.phase !== "merged" && !state[t.id]?.blocked;
  const open = tasks(ctx).filter((t) => free(t) && !waitsFor(t, state).length);
  const { told } = loopState(ctx);
  const own = open.filter((t) => t.allowDeps && !told.includes(t.id));
  for (const t of own)
    inbox(ctx, t, "question", "it may add a dependency, which is yours to decide");
  if (own.length) save(ctx, { told: [...told, ...own.map((t) => t.id)] });
  const mine = open.filter((t) => !t.allowDeps);
  const going = mine.find((t) => branchHead(ctx, t.branch));
  return going ?? (dayIsFull(ctx) ? null : (mine[0] ?? null));
}

/** One task until it is merged or set aside. */
async function runOne(ctx, task) {
  ctx.loop.ran.add(task.id);
  const { started } = loopState(ctx);
  if (!started.includes(task.id) && !branchHead(ctx, task.branch))
    save(ctx, { started: [...started, task.id] });
  const before = asked(ctx, task.id);
  const blocked = () => taskState(ctx, task).blocked;
  try {
    await runner.next({ ...ctx, opts: { ...ctx.opts, id: task.id } });
    ctx.loop.aside = 0;
    ctx.loop.network = 0;
  } catch (e) {
    if (e instanceof Stop && [0, 3, NO_LOGIN].includes(e.code)) throw e;
    if (!blocked() && (await wasOutage(ctx, e))) return;
    const why = oneLine(e.message, 1000);
    if (!blocked())
      update(ctx, task, (t) => {
        t.blocked = `waiting for you: ${why}`;
      });
    if (asked(ctx, task.id) === before)
      inbox(ctx, task, "question", `${why}. Recommended: ok, which tries again from this phase`);
    ctx.io.err(`${task.id} is set aside: ${why}`);
    ctx.loop.network = 0;
    if (++ctx.loop.aside >= ctx.runner.loop.set_aside_max)
      throw new Stop(
        1,
        `${ctx.loop.aside} tasks in a row were set aside; is something else wrong?`,
      );
  }
}

/** Plan new tasks for a source without open tasks. True when something was done. */
async function planMore(ctx) {
  const { plan_waits: skip, plan_answers: answers } = loopState(ctx);
  const before = asked(ctx, "plan");
  let source = null;
  const onSource = (s) => {
    source = s;
  };
  try {
    const made = await planTasks(ctx, { skip, onSource, told: (s) => answers[s] ?? null });
    if (made) save(ctx, { plan_answers: { ...answers, [source]: undefined } });
    return made;
  } catch (e) {
    if (await wasOutage(ctx, e)) return true;
    if (!source) throw e;
    save(ctx, { plan_waits: uniq([...skip, source]) });
    if (asked(ctx, "plan") === before)
      inbox(ctx, PLAN, "question", `${e.message}. Recommended: ok, which plans ${source} again`);
    ctx.io.err(`plan: ${source} waits for you: ${oneLine(e.message, 300)}`);
    toMain(ctx);
    return true;
  }
}

/** Nothing to do: look often for a stop, an answer or a new day; a full round once an hour. */
async function idle(ctx) {
  const now = () => JSON.stringify([today(ctx), loopState(ctx).plan_waits]);
  const was = now();
  const why = dayIsFull(ctx) ? "today's tasks are done" : "nothing to do without you";
  if (ctx.loop.idle !== why) ctx.io.out(`${why}; waiting (pnpm task inbox, pnpm task stop)`);
  ctx.loop.idle = why;
  const { idle_min: every } = ctx.runner.loop;
  for (let n = 0; n < Math.ceil(60 / every) && now() === was && !pick(ctx); n++)
    await wait(ctx, every * 60_000);
  if (pick(ctx)) ctx.loop.idle = null;
}

// ---- the owner's side -------------------------------------------------------------------------

const HEADS = {
  decided: "Decided without you",
  "by-hand": "Checks by hand, before first use",
  "follow-up": "Follow-ups",
  loosened: "Approved criteria or tests that were changed",
};
/** pnpm task inbox [--all]: open questions, then the last 7 days (--all: everything). */
export function inboxCmd(ctx) {
  const out = (s) => ctx.io.out(s);
  const state = loadState(ctx);
  const left = tasks(ctx).filter((t) => state[t.id]?.phase !== "merged");
  const waiting = left.filter((t) => state[t.id]?.blocked);
  const own = left.filter((t) => loopState(ctx).told.includes(t.id));
  const open = [FACTS, PLAN, LOOP].flatMap(({ id }) => openQuestions(ctx, id));
  out(waiting.length + own.length + open.length ? "== Questions for you" : "No questions for you");
  for (const t of waiting) {
    out(`${t.id} ${t.title}\n  ${state[t.id].blocked.replace(/^waiting for you: /, "")}`);
    out(`  -> pnpm task answer ${t.id} ok (the recommended answer), or your own text for ok`);
  }
  for (const t of own)
    out(
      `${t.id} ${t.title}\n  It may add a dependency, which is yours to decide.\n` +
        `  -> pnpm task stop; then in the queue's folder: pnpm task next --id ${t.id}`,
    );
  for (const l of open) out(`${l.id} (${l.at.slice(0, 10)})\n  ${l.text}`);
  for (const id of uniq(open.map((l) => l.id))) out(`  -> pnpm task answer ${id} ok`);
  const since = ctx.opts.all ? "" : iso(ctx.io.now() - 7 * DAY);
  for (const [kind, head] of Object.entries(HEADS)) {
    const all = inboxLines(ctx).filter((l) => l.kind === kind);
    const shown = kind === "by-hand" ? all : all.filter((l) => l.at >= since);
    if (all.length) out(`\n== ${head}`);
    for (const l of shown) out(`${l.at.slice(0, 10)} ${l.id}: ${l.text}`);
    if (shown.length < all.length)
      out(`(${all.length - shown.length} older: pnpm task inbox --all)`);
  }
}

/** pnpm task answer <T###|facts|plan|loop> ok, or a text that the next session gets. */
export function answerCmd(ctx, [id, ...words]) {
  const text = words.join(" ").trim();
  if (!id || !text) throw new Stop(2, lib.USAGE);
  const ok = /^ok\.?$/i.test(text);
  if (!ok && !publicCheck(ctx, ["--stdin", "--label", "answer"], text))
    fail("the answer failed public-check and may end up in a public file; write it generically");
  const done = (what) => {
    inbox(ctx, { id }, "answered", text);
    ctx.io.out(`${id}: ${what}`);
  };
  if (id === "facts" || id === "loop") {
    if (!openQuestions(ctx, id).length) throw new Stop(2, `no open question about ${id}`);
    if (!ok)
      throw new Stop(2, `${id} takes only ok. To decide on a fact: pnpm task facts <fact-id>`);
    return done(id === "facts" ? "the old values stay" : "noted; to start again: pnpm task auto");
  }
  if (id === "plan") {
    const s = loopState(ctx);
    if (!s.plan_waits.length) throw new Stop(2, "no goal waits for you");
    const told = ok ? [] : s.plan_waits.map((x) => [x, `the owner answered: ${text}`]);
    const answers = { ...s.plan_answers, ...Object.fromEntries(told) };
    save(ctx, { plan_waits: [], plan_answers: answers });
    return done("the goals that waited are planned again");
  }
  const task = tasks(ctx).find((t) => t.id === id);
  const why = task && taskState(ctx, task).blocked;
  if (!why) throw new Stop(2, `${id} has no open question`);
  runner.unblock(ctx, [id]);
  if (!ok) {
    const { phase } = taskState(ctx, task);
    const gate = lib.gateName(phase);
    const told = `the owner answered "${oneLine(text, 600)}" to: ${oneLine(why, 300)}`;
    if (gate) moveTo(ctx, task, lib.rejectTarget(steps(ctx, task), gate), told);
    else
      update(ctx, task, (t) => {
        t.why = { ...t.why, [phase]: told };
      });
  }
  done(ok ? "goes on with the recommended answer" : "the next session gets your answer");
}

/** pnpm task stop: the loop ends after the phase that runs now. */
export function stopCmd(ctx) {
  const held = readJson(statePath(ctx, "runner.lock"), {});
  if (!alive(held.pid)) return ctx.io.out("nothing runs, so there is nothing to stop");
  writeFileSync(statePath(ctx, lib.STOP_FILE), `${iso(ctx.io.now())}\n`);
  ctx.io.out("it stops after the phase that runs now; to start again: pnpm task auto");
}
