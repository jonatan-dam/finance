// The loop (pnpm task auto; scripts/loop.mjs): one task after the other, what is set aside, outages,
// limits, the check before the start, the one queue, and the owner's commands inbox, answer and stop.
// Fake claude, gh, pnpm and bwrap; git is real; time only passes in waits; synthetic data only.

import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { tempDir } from "../public-check/helpers.mjs";
import { branchWith, deadPid, DONE, gateEntry, git, inboxLines, jsonResult } from "./helpers.mjs";
import { makeRunnerRepo, phaseEntry, pnpmDefault, runTask, state, taskText } from "./helpers.mjs";
import { ROLES, T0, writeState } from "./helpers.mjs";

const MIN = 60_000;
const [A, B, C, D] = ["T001", "T002", "T003", "T004"].map((id) => ({
  id,
  slug: `part-${id.at(-1)}`,
  type: "spec-only",
  risk: "normal",
}));
const put = (dir, rel, text) => {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
};
const read = (dir, rel) => readFileSync(join(dir, rel), "utf8");
const DONE_GOAL = "# R\n\n## G1: One\nDone when: a.\nStatus: done\n";

/** A clone that is ready for the loop; `files` are committed too. */
function ready(tasks, files = {}, { hooks = true } = {}) {
  const { dir, origin } = makeRunnerRepo(tasks);
  put(dir, "docs/tasks/README.md", "Synthetic.\n"); // git keeps no empty folder
  for (const [f, text] of Object.entries({ "docs/ROADMAP.md": DONE_GOAL, ...files }))
    put(dir, f, text);
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", "Synthetic documents"]);
  git(dir, ["push", "-q", "origin", "main"]);
  if (hooks) appendFileSync(join(dir, ".git", "config"), "[core]\n\thooksPath = .githooks\n");
  const root = git(dir, ["rev-parse", "--show-toplevel"]).trim();
  const conf = tempDir("rn-conf-");
  const trusted = { projects: { [root]: { hasTrustDialogAccepted: true } } };
  put(conf, ".claude.json", JSON.stringify(trusted));
  const env = { CLAUDE_CONFIG_DIR: conf, FINANCE_QUEUE_FILE: join(conf, "state", "queue") };
  return { dir, origin, root, conf, env };
}
const login = (more = {}) => ({
  match: "^auth status",
  repeat: true,
  stdout: { loggedIn: true, loginExpiresAt: "2027-06-01T00:00:00.000Z", ...more },
});
const spec = (t) => ({ ...phaseEntry(t, "spec"), stdout: jsonResult(DONE) });
/** Sessions of a spec-only task from spec to merge. */
const whole = (t) => [
  spec(t),
  gateEntry(t, "spec"),
  phaseEntry(t, "status"),
  gateEntry(t, "merge"),
];
const merges = (n) =>
  Array.from({ length: n }, () => [
    { match: "^pr view", exit: 1 },
    { match: "^pr create", stdout: "https://example.invalid/o/r/pull/7\n" },
    { match: "^pr merge" },
  ]).flat();
const blocked = (t, why = "synthetic reason") => ({
  match: `-n ${t.id}-spec\\b`,
  stdout: jsonResult(`SESSION-END: blocked - ${why}`),
});
/** Run the loop; it is stopped from the outside in wait number `waits`. */
function loop(
  r,
  { claude = [], gh = [], waits = 1, answers = ["y"], auth = login(), more = [] } = {},
) {
  let n = 0;
  return runTask(r.dir, ["auto", ...more], {
    script: { claude: [auth, ...claude], gh, pnpm: pnpmDefault() },
    answers,
    env: r.env,
    onSleep: () => {
      if (++n >= waits) put(r.dir, ".claude/state/stop", "now\n");
      if (n > waits + 20) throw new Error("the loop does not stop");
    },
  });
}
const cmd = (r, argv, more = {}) => runTask(r.dir, argv, { env: r.env, ...more });
const names = (r) =>
  r.calls
    .filter((c) => c.bin === "claude" && c.argv.includes("-n"))
    .map((c) => c.argv[c.argv.indexOf("-n") + 1]);
const questions = (dir) => inboxLines(dir).filter((l) => / question /.test(l));
const loopJson = (dir) => JSON.parse(read(dir, ".claude/state/loop.json"));

describe("the loop: tasks", () => {
  test("one task after the other, without a question, until pnpm task stop", async () => {
    const r0 = ready([A, B]);
    const r = await loop(r0, { claude: [...whole(A), ...whole(B)], gh: merges(2) });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.asked.length, 1); // only: may this folder be the queue
    assert.equal(read(r0.conf, "state/queue"), `${r0.root}\n`);
    assert.deepEqual([state(r0.dir).T001.phase, state(r0.dir).T002.phase], ["merged", "merged"]);
    assert.ok(names(r).indexOf("T001-gate-merge") < names(r).indexOf("T002-spec"));
    assert.doesNotMatch(r.err, /runner lock/); // held once, for all rounds
    assert.match(r.out, /asks no questions/);
    assert.match(r.out, /nothing to do without you/);
    assert.match(r.out, /stopped, as you asked/);
    assert.deepEqual(questions(r0.dir), []);
    assert.equal(existsSync(join(r0.dir, ".claude/state/stop")), false);
    assert.equal(existsSync(join(r0.dir, ".claude/state/runner.lock")), false);
    const sessions = r.calls.filter((c) => c.bin === "claude" && c.argv.includes("-p"));
    for (const c of sessions) {
      assert.equal(c.argv[c.argv.indexOf("--permission-prompts") + 1], "none");
      assert.equal(c.env.DISABLE_AUTOUPDATER, "1");
    }
  });

  test("a task that is set aside does not stop the next, except one that depends on it", async () => {
    const text = taskText(B).replace("paths: []", "paths: []\ndepends_on: [T001]");
    const r0 = ready([A, B, C], { "docs/tasks/T002-part-2.md": text });
    const r = await loop(r0, { claude: [blocked(A), ...whole(C)], gh: merges(1) });
    assert.equal(r.code, 0, r.err);
    assert.match(state(r0.dir).T001.blocked, /synthetic reason/);
    assert.equal(state(r0.dir).T003.phase, "merged");
    assert.equal(names(r).includes("T002-spec"), false);
    assert.equal(questions(r0.dir).length, 1);
    const one = await cmd(r0, ["next", "--auto", "--id", "T002"]);
    assert.equal(one.code, 2);
    assert.match(one.err, /T002 waits for T001/);
  });

  test("a failure outside the rules sets the task aside with a question", async () => {
    const r0 = ready([A]);
    const bad = { match: "-n T001-spec\\b", stdout: jsonResult("synthetic"), exit: 1 };
    const r = await loop(r0, { claude: [bad, bad, bad, bad] });
    assert.equal(r.code, 0, r.err);
    assert.match(state(r0.dir).T001.blocked, /^waiting for you: T001: spec failed/);
    assert.equal(questions(r0.dir).length, 1);
    assert.match(questions(r0.dir)[0], /Recommended: ok/);
  });

  test("three tasks set aside in a row stop the loop", async () => {
    const r0 = ready([A, B, C, D]);
    const r = await loop(r0, { claude: [A, B, C, D].map((t) => blocked(t)) });
    assert.equal(r.code, 1);
    assert.match(r.err, /3 tasks in a row were set aside/);
    assert.equal(names(r).includes("T004-spec"), false);
    assert.match(questions(r0.dir).at(-1), / loop question the loop has stopped/);
  });
  test("a merged task in between starts that count again", async () => {
    const r0 = ready([A, B, C, D]);
    const claude = [blocked(A), blocked(B), ...whole(C), blocked(D)];
    const r = await loop(r0, { claude, gh: merges(1) });
    assert.equal(r.code, 0, r.err);
  });

  test("a stop request lets the phase finish, and the loop goes on from there later", async () => {
    const r0 = ready([A]);
    const first = spec(A);
    first.actions = [...first.actions, { write: [".claude/state/stop", "now\n"] }];
    const r = await loop(r0, { claude: [first] });
    assert.equal(r.code, 0, r.err);
    assert.equal(state(r0.dir).T001.phase, "[spec]");
    assert.deepEqual(r.sleeps, []);
    const again = await loop(r0, { claude: whole(A).slice(1), gh: merges(1), answers: [] });
    assert.equal(again.code, 0, again.err);
    assert.deepEqual(again.asked, []); // the folder is the queue already
    assert.equal(state(r0.dir).T001.phase, "merged");
  });

  test("a task in progress goes first; changes left by a crash become a patch", async () => {
    const r0 = ready([A, B]);
    branchWith(r0.dir, "task/T002-part-2", { "src/core/SPEC.md": "# Spec\n\n- [ ] x\n" });
    git(r0.dir, ["checkout", "-q", "task/T002-part-2"]);
    put(r0.dir, "src/core/half.ts", "// half a file\n");
    const r = await loop(r0, { claude: [...whole(B), ...whole(A)], gh: merges(2) });
    assert.equal(r.code, 0, r.err);
    assert.equal(names(r)[0], "T002-spec");
    const patch = /they are in (\S+\.patch)/.exec(r.out)[1];
    assert.match(read(r0.dir, patch), /half a file/);
    assert.equal(existsSync(join(r0.dir, "src/core/half.ts")), false);
  });

  test("a task that may add a dependency is never started, and is named once", async () => {
    const r0 = ready([{ ...A, allowDeps: true }]);
    const r = await loop(r0, { waits: 4 });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(names(r), []);
    assert.equal(questions(r0.dir).length, 1);
    assert.match((await cmd(r0, ["inbox"])).out, /T001 .*\n {2}It may add a dependency/);
  });

  test("no daily limit: only plan usage holds the next task back, until its reset", async () => {
    const r0 = ready([A, B]);
    // The state of a version that counted the tasks of a day.
    const started = Array.from({ length: 50 }, (_, n) => `T${900 + n}`);
    put(r0.dir, ".claude/state/loop.json", JSON.stringify({ day: "2026-12-06", started }));
    const { seven_day_max_pct: pct } = ROLES.runner.usage;
    const seven_day = { used_percentage: pct, resets_at: T0 / 1000 + 2 * 3600 };
    const full = { write: [".claude/state/usage.json", JSON.stringify({ seven_day })] };
    const first = whole(A);
    const last = first.at(-1);
    first[first.length - 1] = { ...last, actions: [...(last.actions ?? []), full] };
    const claude = [...first, ...whole(B)];
    // Two hours and the margin in steps of 5 minutes, then the first wait without work.
    const r = await loop(r0, { claude, gh: merges(2), waits: 26 });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, new RegExp(`plan usage seven_day is at ${pct}%; waiting until`));
    assert.match(state(r0.dir).T001.last_run.at, /^2026-12-06T12:0/);
    assert.equal(state(r0.dir).T002.phase, "merged");
    assert.match(state(r0.dir).T002.last_run.at, /^2026-12-06T14:0/); // the same day
  });

  test("--max: it ends after that many tasks, merged or set aside, without waiting", async () => {
    const r0 = ready([A, B, C]);
    const claude = [blocked(A), ...whole(B), ...whole(C)];
    const r = await loop(r0, { claude, gh: merges(2), more: ["--max", "2"] });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /ends after 2 task\(s\)[\s\S]*stopped after 2 task\(s\)/);
    assert.equal(state(r0.dir).T002.phase, "merged");
    assert.equal(names(r).includes("T003-spec"), false);
    assert.deepEqual(r.sleeps, []);
    assert.equal(questions(r0.dir).length, 1); // the task set aside; the end is no question
    assert.equal(existsSync(join(r0.dir, ".claude/state/runner.lock")), false);
    const again = await loop(r0, { claude: whole(C), gh: merges(1), answers: [] });
    assert.equal(again.code, 0, again.err); // the count is per run
    assert.equal(state(r0.dir).T003.phase, "merged");
  });
  test("--max: after the last task no new tasks are planned", async () => {
    const roadmap = "# R\n\n## G1: One\nDone when: a.\n";
    const r0 = ready([A], { "docs/ROADMAP.md": roadmap });
    const r = await loop(r0, { claude: whole(A), gh: merges(1), more: ["--max", "1"] });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /stopped after 1 task/);
    assert.equal(names(r).filter((n) => /^plan-/.test(n)).length, 0);
  });
  test("--max: a task that met an outage is finished first", async () => {
    const r0 = ready([A, B]);
    const lost = { match: "^pr create", exit: 1, stderr: "error connecting to api" };
    const gh = [{ match: "^pr view", exit: 1 }, lost, ...merges(1)];
    const r = await loop(r0, { claude: whole(A), gh, waits: 9, more: ["--max", "1"] });
    assert.equal(r.code, 0, r.err);
    assert.equal(state(r0.dir).T001.phase, "merged");
    assert.match(r.out, /stopped after 1 task/);
    assert.equal(names(r).includes("T002-spec"), false);
  });
  test("--max takes a whole number above 0; anything else is refused", async () => {
    const r0 = ready([A]);
    for (const bad of [["--max"], ["--max", "0"], ["--max", "x"], ["--max", "1.5"]]) {
      const r = await cmd(r0, ["auto", ...bad]);
      assert.equal(r.code, 2, bad.join(" "));
      assert.match(r.err, /unknown option --max/);
    }
  });
});

describe("the loop: what is down or ends", () => {
  const down = (text) => ({
    match: "-n T001-spec\\b",
    exit: 1,
    stdout: { ...jsonResult(text), is_error: true },
  });
  test("Claude is down: 5, 15, 60, 60 minutes, and no restart of the phase is used", async () => {
    const r0 = ready([A]);
    const texts = [
      "API Error: 529 Overloaded",
      "API Error: 500 Internal server error",
      "Unable to connect to API",
      "Request timed out",
    ];
    const all = texts.map(down);
    all[0].actions = [{ write: ["src/core/half.ts", "// half\n"] }];
    const r = await cmd(r0, ["next", "--auto", "--id", "T001", "--once"], {
      script: { claude: [...all, spec(A)], pnpm: pnpmDefault() },
    });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(
      r.sleeps,
      [5, 15, 60, 60].map((m) => m * MIN),
    );
    assert.equal(state(r0.dir).T001.phase, "[spec]");
    assert.equal(state(r0.dir).T001.restarts.spec ?? 0, 0);
    assert.equal(existsSync(join(r0.dir, "src/core/half.ts")), false);
  });

  for (const text of [
    "Login expired · Please run /login",
    "API Error: 401 Invalid authentication credentials",
  ])
    test(`the Claude login ended during a session (${text}): exit 4, nothing set aside`, async () => {
      const r0 = ready([A]);
      const r = await loop(r0, { claude: [down(text)] });
      assert.equal(r.code, 4, r.err);
      assert.equal(state(r0.dir).T001.blocked, undefined);
      assert.match(questions(r0.dir).at(-1), /claude auth login/);
    });

  test("the login ends soon: one line in the inbox; when it has ended the loop stops", async () => {
    const r0 = ready([]);
    const auth = login({ loginExpiresAt: "2026-12-06T13:30:00.000Z" });
    const r = await loop(r0, { auth, waits: 99 });
    assert.equal(r.code, 4);
    assert.equal(questions(r0.dir).filter((l) => /ends at 2026-12-06T13:30/.test(l)).length, 1);
    assert.match(r.err, /the Claude login has ended/);
  });
  test("a login that ends after more than three days gives no line", async () => {
    const r0 = ready([]);
    const auth = login({ loginExpiresAt: "2026-12-09T12:10:00.000Z" });
    assert.equal((await loop(r0, { auth })).code, 0);
    assert.deepEqual(questions(r0.dir), []);
  });

  test("GitHub is down: it waits and then goes on with the task", async () => {
    const r0 = ready([A]);
    const off = { match: "^api rate_limit", exit: 1 };
    const r = await loop(r0, { claude: whole(A), gh: [off, off, ...merges(1)], waits: 5 });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /trying again in 5 minutes[\s\S]*trying again in 15 minutes/);
    assert.deepEqual(
      r.sleeps,
      [5, 5, 5, 5, 5].map((m) => m * MIN), // 5; 15 in steps, to see a stop request; idle
    );
    assert.equal(state(r0.dir).T001.phase, "merged");
  });

  test("a network error inside a task is tried again three times, then it is a question", async () => {
    const r0 = ready([A]);
    const lost = { match: "^pr create", exit: 1, stderr: "error connecting to api", repeat: true };
    const gh = [{ match: "^pr view", exit: 1, repeat: true }, lost];
    const r = await loop(r0, { claude: whole(A), gh, waits: 17 });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.calls.filter((c) => c.argv[1] === "create").length, 4);
    assert.match(state(r0.dir).T001.blocked, /error connecting to api/);
    assert.equal(names(r).filter((n) => n === "T001-spec").length, 1);
  });

  test("the GitHub login ended: exit 4", async () => {
    const r0 = ready([A]);
    const gh = [{ match: "^api rate_limit", exit: 1, stderr: "HTTP 401: Bad credentials" }];
    const r = await loop(r0, { gh });
    assert.equal(r.code, 4);
    assert.match(r.err, /gh auth login/);
  });

  const list = (status, end) => ({ match: "^run list", stdout: `71\t${status}\t${end}\n` });
  const reruns = (r) => r.calls.filter((c) => c.argv.join(" ") === "run rerun 71 --failed").length;
  test("CI on main is red: it runs again once, and green goes on", async () => {
    const r0 = ready([A]);
    const red = list("completed", "failure"); // read by the check before the start, and by the loop
    const runs = [red, red, list("in_progress", ""), list("completed", "success")];
    const r = await loop(r0, { claude: whole(A), gh: [...runs, ...merges(1)], waits: 3 });
    assert.equal(r.code, 0, r.err);
    assert.equal(reruns(r), 1);
    assert.equal(state(r0.dir).T001.phase, "merged");
  });
  test("CI on main is still red: everything stops with a question", async () => {
    const r0 = ready([A]);
    const red = { ...list("completed", "failure"), repeat: true };
    const r = await loop(r0, { claude: whole(A), gh: [red], waits: 9 });
    assert.equal(r.code, 1);
    assert.match(r.err, /CI on main is red/);
    assert.equal(reruns(r), 1);
    assert.deepEqual(names(r), []);
    assert.match(questions(r0.dir).at(-1), /CI on main is red/);
  });

  test("CI on main cannot be read: it waits instead of going on", async () => {
    const r0 = ready([A]);
    // the first reading is the check before the start
    const gh = [list("completed", "success"), { match: "^run list", exit: 1 }, ...merges(1)];
    const r = await loop(r0, { claude: whole(A), gh, waits: 2 });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /CI on main cannot be read.*5 minutes/);
    assert.equal(state(r0.dir).T001.phase, "merged");
  });

  test("facts are looked at once a day", async () => {
    const r = await loop(ready([]), { waits: 12 * 12 + 3 });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out.match(/facts: none due/g).length, 2);
  });
});

describe("the loop: planning", () => {
  const ROADMAP = "# R\n\n## G1: One\nDone when: a.\n\n## G2: Two\nDone when: b.\n";
  const planned = (text) => ({ match: "-n plan-", stdout: jsonResult(text) });

  test("a goal with a task that waits is skipped; the next one is planned", async () => {
    const r0 = ready([A], {
      "docs/ROADMAP.md": ROADMAP,
      "docs/tasks/T001-part-1.md": taskText(A).replace(
        "paths: []",
        "paths: []\nsource: roadmap G1",
      ),
    });
    const claude = [blocked(A), planned("SOURCE-DONE: nothing left")];
    const r = await loop(r0, { claude });
    assert.equal(r.code, 0, r.err);
    const prompts = r.calls.map((c) => c.argv.at(-1)).filter((p) => /plan-goal/.test(p));
    assert.deepEqual(prompts, ["/plan-goal roadmap G2"]);
  });

  test("a goal that needs the owner waits for the answer, which the next session gets", async () => {
    const r0 = ready([], { "docs/ROADMAP.md": ROADMAP.split("## G2")[0] });
    const ask = planned("OWNER: Which order? Recommended: the first");
    const r = await loop(r0, { claude: [ask], waits: 15 });
    assert.equal(r.code, 0, r.err);
    assert.equal(names(r).length, 1); // it does not ask again by itself
    assert.deepEqual(loopJson(r0.dir).plan_waits, ["roadmap G1"]);
    assert.match((await cmd(r0, ["inbox"])).out, /Which order\?/);
    const a = await cmd(r0, ["answer", "plan", "the", "second"]);
    assert.equal(a.code, 0, a.err);
    const s = await loop(r0, { claude: [planned("SOURCE-DONE: nothing left")], answers: [] });
    assert.equal(s.code, 0, s.err);
    const plan = s.calls.find((c) => c.argv.at(-1) === "/plan-goal roadmap G1");
    assert.match(plan.env.FINANCE_RESTART_WHY, /the owner answered: the second/);
    assert.match((await cmd(r0, ["inbox"])).out, /^No questions for you/);
  });
});

describe("before the start", () => {
  const check = (r, { env, claude = [login()], gh = [] } = {}) =>
    cmd(r, ["auto", "--check"], { script: { claude, gh }, env: { ...r.env, ...env } });
  test("everything in place", async () => {
    const url = "https://closed.example.invalid/a";
    const facts = `{ "_synthetic": true, "facts": [{ "id": "x", "source": "${url}" }] }\n`;
    const r0 = ready([A], { "data/facts.json": facts });
    const r = await check(r0);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /no allow rule for these sources of facts: closed\.example\.invalid/);
    assert.match(r.out, /login ends at 2027-06-01/);
    assert.match(r.out, /everything is in place/);
    assert.equal(existsSync(r0.env.FINANCE_QUEUE_FILE), false);
  });
  const merged = (r) => git(r.dir, ["commit", "-q", "--allow-empty", "-m", "T001: A part (#3)"]);
  const ended = login({ loginExpiresAt: "2026-12-01T00:00:00.000Z" });
  const none = () => {};
  for (const [name, change, more, why] of [
    ["an author", (r) => git(r.dir, ["config", "user.name", ""]), {}, /git author/],
    ["private terms", none, { env: { FINANCE_PRIVATE_TERMS: "/nonexistent" } }, /privacy scan/],
    ["trust", (r) => put(r.conf, ".claude.json", "{}"), {}, /not trusted/],
    ["a login", none, { claude: [login({ loggedIn: false })] }, /not logged in/],
    ["a login that still works", none, { claude: [ended] }, /not logged in/],
    ["claude", none, { claude: [] }, /cannot be read/],
    ["gh", none, { gh: [{ match: "^auth status", exit: 1 }] }, /gh auth login/],
    ["CI runs that can be read", none, { gh: [{ match: "^run list", exit: 1 }] }, /CI runs/],
    ["the box", none, { env: { BWRAP_BIN: "/nonexistent/bwrap" } }, /the box for checks/],
    ["the state of a merged task", merged, {}, /merged: T001/],
  ])
    test(`refused without ${name}`, async () => {
      const r0 = ready([A]);
      change(r0);
      const r = await check(r0, more);
      assert.equal(r.code, 1, r.out);
      assert.match(r.err, why);
      assert.equal(r.err.split("\n- ").length, 2, r.err); // this problem and no other
    });
  test("refused without the project's git hooks", async () => {
    const r = await check(ready([A], {}, { hooks: false }));
    assert.equal(r.code, 1);
    assert.match(r.err, /git hooks/);
  });
  test("a merged task that the state knows, and a commit that only adds a task, are fine", async () => {
    const r0 = ready([A, B]);
    merged(r0);
    git(r0.dir, ["commit", "-q", "--allow-empty", "-m", "T002: add task (#4)"]);
    writeState(r0.dir, { T001: { phase: "merged", gates: {}, restarts: {} } });
    assert.equal((await check(r0)).code, 0);
  });
  test("the first start asks whether this folder is the queue; no means no", async () => {
    const r0 = ready([A]);
    const r = await loop(r0, { answers: ["n"] });
    assert.equal(r.code, 1);
    assert.equal(existsSync(r0.env.FINANCE_QUEUE_FILE), false);
    assert.deepEqual(names(r), []);
  });
});

describe("one queue", () => {
  /** A queue folder with a question, and another clone. */
  function two() {
    const r0 = ready([A]);
    const other = join(tempDir("rn-other-"), "work");
    git(r0.dir, ["clone", "-q", r0.origin, other]);
    put(r0.conf, "state/queue", `${r0.root}\n`);
    const t = { phase: "spec", gates: {}, restarts: {}, blocked: "waiting for you: Which?" };
    writeState(r0.dir, { T001: t });
    return { ...r0, other: { dir: other, env: r0.env } };
  }
  test("status, inbox and answer in another folder use the queue's state", async () => {
    const q = two();
    assert.match((await cmd(q.other, ["status"])).out, /BLOCKED spec/);
    assert.match((await cmd(q.other, ["inbox"])).out, /Which\?/);
    const a = await cmd(q.other, ["answer", "T001", "ok"]);
    assert.equal(a.code, 0, a.err);
    assert.equal(state(q.dir).T001.blocked, undefined);
    assert.equal(existsSync(join(q.other.dir, ".claude/state")), false);
  });
  test("what runs tasks is refused there, with the place of the queue", async () => {
    const q = two();
    for (const argv of [["next"], ["plan"], ["facts"], ["auto"], ["auto", "--check"]]) {
      const r = await cmd(q.other, argv);
      assert.equal(r.code, 2, argv.join(" "));
      assert.ok(r.err.includes(`cd ${q.root} && pnpm task ${argv[0]}`), r.err);
    }
    assert.equal((await cmd(q, ["next", "--dry-run"])).code, 0);
  });
  test("a queue folder that is gone holds nothing", async () => {
    const q = two();
    put(q.conf, "state/queue", "/nonexistent/folder\n");
    assert.equal((await cmd(q.other, ["next", "--dry-run"])).code, 0);
  });
});

describe("the owner's commands", () => {
  const waits = (phase, more = {}) => {
    const r0 = ready([A]);
    const t = { phase, gates: {}, restarts: { spec: 2 }, blocked: "waiting for you: Which one?" };
    writeState(r0.dir, { T001: { ...t, ...more } });
    return r0;
  };
  test("answer ok goes on with the recommended answer, which is not asked again", async () => {
    const r0 = waits("spec", { auto: { waiting: ["Which one?"], rounds: { x: 2 } } });
    const r = await cmd(r0, ["answer", "T001", "ok"]);
    assert.equal(r.code, 0, r.err);
    const t = state(r0.dir).T001;
    assert.deepEqual([t.blocked, t.why, t.restarts], [undefined, undefined, {}]);
    assert.deepEqual(t.auto.asked, ["Which one?"]);
    assert.match(inboxLines(r0.dir).at(-1), /T001 answered ok$/);
  });
  test("an own answer goes to the next session; at a gate the work is done again", async () => {
    for (const phase of ["spec", "[spec]"]) {
      const r0 = waits(phase);
      const r = await cmd(r0, ["answer", "T001", "take", "the", "second"]);
      assert.equal(r.code, 0, r.err);
      const t = state(r0.dir).T001;
      assert.equal(t.phase, "spec");
      assert.match(t.why.spec, /the owner answered "take the second" to: .*Which one\?/);
    }
  });
  test("refused: no question, no text, and text that the privacy scan stops", async () => {
    const r0 = waits("spec");
    for (const id of ["T009", "facts", "loop", "plan"])
      assert.equal((await cmd(r0, ["answer", id, "ok"])).code, 2, id);
    assert.equal((await cmd(r0, ["answer", "T001"])).code, 2);
    const env = { ...r0.env, FINANCE_PRIVATE_TERMS: "/nonexistent" };
    assert.equal((await cmd(r0, ["answer", "T001", "some text"], { env })).code, 1);
    assert.match(state(r0.dir).T001.blocked, /Which one/);
  });
  test("the inbox: open questions, then what was decided; old lines only with --all", async () => {
    const r0 = ready([A]);
    const lines = [
      ["2026-11-01", "facts question an answered one"],
      ["2026-11-02", "facts answered ok"],
      ["2026-11-03", "T001 decided an old one"],
      ["2026-11-03", "T001 by-hand look at the page"],
      ["2026-12-05", "facts question fact x.a: which value?"],
      ["2026-12-05", "T001 decided a new one"],
    ].map(([day, rest]) => `${day}T10:00:00.000Z ${rest}\n`);
    put(r0.dir, ".claude/state/inbox.log", lines.join(""));
    const r = await cmd(r0, ["inbox"]);
    assert.match(r.out, /fact x\.a: which value\?[\s\S]*pnpm task answer facts ok/);
    assert.match(r.out, /a new one[\s\S]*1 older[\s\S]*look at the page/);
    assert.doesNotMatch(r.out, /an answered one|an old one/);
    assert.match((await cmd(r0, ["inbox", "--all"])).out, /an old one/);
    assert.equal((await cmd(r0, ["answer", "facts", "my own value"])).code, 2);
    assert.equal((await cmd(r0, ["answer", "facts", "ok"])).code, 0);
    assert.match((await cmd(r0, ["inbox"])).out, /^No questions for you/);
  });
  test("stop: only when something runs", async () => {
    const r0 = ready([A]);
    const lock = (pid) => put(r0.dir, ".claude/state/runner.lock", JSON.stringify({ pid }));
    lock(deadPid());
    assert.match((await cmd(r0, ["stop"])).out, /nothing runs/);
    assert.equal(existsSync(join(r0.dir, ".claude/state/stop")), false);
    lock(process.pid);
    assert.match((await cmd(r0, ["stop"])).out, /stops after the phase/);
    assert.equal(existsSync(join(r0.dir, ".claude/state/stop")), true);
  });
  test("the first line of a run says whether it asks questions", async () => {
    const script = { claude: [spec(A)] };
    const a = await cmd(ready([A]), ["next", "--once", "--auto", "--id", "T001"], { script });
    assert.match(a.out.split("\n")[0], /asks no questions/);
    const b = await cmd(ready([A]), ["next", "--once"], { script });
    assert.match(b.out.split("\n")[0], /asks you at every gate/);
  });
});
