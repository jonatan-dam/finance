// Helpers for the runner tests: a temporary repository with a local bare origin, synthetic task
// files, fake claude/gh/pnpm (./fakes) and an in-process runner with an injected clock, sleep
// and answers. Synthetic data only; private terms come from ../public-check/helpers.mjs.

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECKLISTS, loadChecklists } from "../../scripts/gates.mjs";
import { main } from "../../scripts/task.mjs";
import {
  ALLOWED_EMAIL,
  fakeGitleaks,
  GIT_ENV,
  git,
  makeTermsFile,
  REPO,
} from "../public-check/helpers.mjs";
import { tempDir } from "../public-check/helpers.mjs";

export { git, REPO };
const FAKES = join(dirname(fileURLToPath(import.meta.url)), "fakes");
export const T0 = Date.parse("2026-12-06T12:00:00Z");
export const ROLES = JSON.parse(readFileSync(join(REPO, ".claude", "roles.json"), "utf8"));

/** Synthetic task file text. */
export function taskText({
  id,
  slug,
  type = "feature",
  risk = "money",
  module = "core",
  effort,
  goal,
  allowDeps = false,
}) {
  return [
    "---",
    `id: ${id}`,
    `title: Synthetic ${slug.replace(/-/g, " ")}`,
    `module: ${module}`,
    `type: ${type}`,
    `risk: ${risk}`,
    `spec: src/${module}/SPEC.md#${slug}`,
    ...(effort ? [`effort: ${effort}`] : []),
    `allow_deps: ${allowDeps}`,
    "paths: []",
    "created: 2026-12-06",
    "---",
    "## Goal",
    "",
    goal ?? "Add a synthetic helper for the tests.",
    "",
    "## Acceptance criteria (copied from the approved SPEC section)",
    "",
    "- [ ] the synthetic helper returns an integer",
    "",
    "## Progress / hand-off (written by /end-session)",
    "",
    "Not started.",
    "",
    "## Decisions and assumptions (with labels)",
    "",
    "- none",
    "",
  ].join("\n");
}

/** A repository with roles.json, the given tasks, a SPEC per module, and a bare origin. */
export function makeRunnerRepo(tasks) {
  const dir = tempDir("rn-repo-");
  const put = (rel, text) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.name", "Test Owner"]);
  git(dir, ["config", "user.email", ALLOWED_EMAIL]);
  git(dir, ["config", "commit.gpgsign", "false"]);
  put(".gitignore", ".claude/state/\n.claude/runs/\n.scratch/\n");
  mkdirSync(join(dir, ".claude"), { recursive: true });
  copyFileSync(join(REPO, ".claude", "roles.json"), join(dir, ".claude", "roles.json"));
  mkdirSync(join(dir, dirname(CHECKLISTS)), { recursive: true });
  copyFileSync(join(REPO, CHECKLISTS), join(dir, CHECKLISTS));
  put("docs/STATUS.md", "# Project status\n\nSynthetic.\n");
  put("data/facts.json", '{ "facts": [] }\n');
  put("data/tax/.gitkeep", "");
  for (const t of tasks) {
    put(`docs/tasks/${t.id}-${t.slug}.md`, taskText(t));
    put(`src/${t.module ?? "core"}/SPEC.md`, "# Spec\n\nStatus: draft.\n");
  }
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", "Synthetic start"]);
  const origin = tempDir("rn-origin-");
  git(origin, ["init", "-q", "--bare", "-b", "main"]);
  git(dir, ["remote", "add", "origin", origin]);
  git(dir, ["push", "-q", "-u", "origin", "main"]);
  return { dir, origin };
}

let terms;
/** Environment for the runner: fakes, fake gitleaks, synthetic terms, isolated git. */
export function runnerEnv(work) {
  terms ??= makeTermsFile();
  for (const b of ["claude", "gh", "pnpm", "bwrap"]) chmodSync(join(FAKES, `fake-${b}.mjs`), 0o755);
  const env = { ...process.env, ...GIT_ENV };
  for (const k of Object.keys(env))
    if (/^(FINANCE_|CLAUDE_|FAKE_|ROLES_FILE)/.test(k)) delete env[k];
  return {
    ...env,
    GITLEAKS_BIN: fakeGitleaks(),
    FINANCE_PRIVATE_TERMS: terms,
    CLAUDE_BIN: join(FAKES, "fake-claude.mjs"),
    GH_BIN: join(FAKES, "fake-gh.mjs"),
    PNPM_BIN: join(FAKES, "fake-pnpm.mjs"),
    BWRAP_BIN: join(FAKES, "fake-bwrap.mjs"),
    FINANCE_QUEUE_FILE: join(work, "queue"), // never the real one
    FAKE_LOG: join(work, "calls.jsonl"),
    FAKE_SCRIPT: join(work, "script.json"),
  };
}

/**
 * Run the runner in-process. script: {claude, gh, pnpm} entries for the fakes; answers: lines
 * for the prompts (null = end of input). Returns {code, out, err, asked, sleeps, calls, clock}.
 */
export async function runTask(dir, argv, options = {}) {
  const { script = {}, answers = [], now = T0, env = {}, onSleep } = options; // onSleep: runs in each wait
  const work = tempDir("rn-work-");
  writeFileSync(join(work, "script.json"), JSON.stringify(script));
  const out = [];
  const err = [];
  const asked = [];
  const sleeps = [];
  const clock = { t: now };
  const all = { ...runnerEnv(work), ...env };
  const io = {
    cwd: dir,
    env: all,
    boxEnv: { FAKE_LOG: all.FAKE_LOG, FAKE_SCRIPT: all.FAKE_SCRIPT },
    now: () => clock.t,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock.t += ms;
      onSleep?.();
    },
    ask: async (q) => {
      asked.push(q);
      return answers.length ? answers.shift() : null;
    },
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    stdio: "ignore",
    childStderr: "ignore",
  };
  const code = await main(argv, io);
  const log = join(work, "calls.jsonl");
  const calls = existsSync(log)
    ? readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];
  return { code, out: out.join("\n"), err: err.join("\n"), asked, sleeps, calls, clock };
}

/** Runner state of the temp repository. */
export const state = (dir) =>
  JSON.parse(readFileSync(join(dir, ".claude/state/tasks.json"), "utf8"));
export const writeState = (dir, s) => {
  mkdirSync(join(dir, ".claude/state"), { recursive: true });
  writeFileSync(join(dir, ".claude/state/tasks.json"), JSON.stringify(s));
};
export const approvals = (dir) =>
  existsSync(join(dir, ".claude/state/approvals.log"))
    ? readFileSync(join(dir, ".claude/state/approvals.log"), "utf8").trim().split("\n")
    : [];

/** Create the task branch from main with files committed; returns its head and checks out main. */
export function branchWith(dir, branch, files, message = "synthetic work") {
  git(dir, ["checkout", "-q", "-b", branch, "main"]);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", message]);
  const head = git(dir, ["rev-parse", "HEAD"]).trim();
  git(dir, ["checkout", "-q", "main"]);
  return head;
}

/** A dead pid (a process that has exited). */
export const deadPid = () => spawnSync(process.execPath, ["-e", "0"]).pid;

// ---- scripted phase sessions ------------------------------------------------------------------

export const DONE = "SESSION-END: done\nHANDOFF-COMPLETE synthetic";
export const PARTIAL = (why) => `SESSION-END: partial - ${why}\nHANDOFF-COMPLETE synthetic`;
const ok = (result = DONE) => ({
  type: "result",
  subtype: "success",
  is_error: false,
  result,
  session_id: "synthetic",
});
export const jsonResult = ok;
/** stream-json lines of a review whose forked skill replies `text`. */
export const verdictStream = (text, final = "Review finished.") => [
  { type: "system", subtype: "init", session_id: "synthetic" },
  {
    type: "user",
    parent_tool_use_id: "forked-command-synthetic",
    message: { role: "user", content: [{ type: "text", text: "Review task (skill content)" }] },
  },
  {
    type: "assistant",
    parent_tool_use_id: "forked-command-synthetic",
    message: { role: "assistant", content: [{ type: "text", text }] },
  },
  { ...ok(final) },
];

/** One fake-claude entry doing the work of a phase for task t (module core by default). */
export function phaseEntry(t, phase) {
  const mod = t.module ?? "core";
  const match = `-n ${t.id}-${phase}\\b`;
  const c = (msg) => ({ commit: `${t.id}: ${msg}` });
  switch (phase) {
    case "spec":
      return {
        match,
        actions: [
          { write: [`src/${mod}/SPEC.md`, "# Spec\n\n## Acceptance criteria\n\n- [ ] x\n"] },
          c("spec"),
        ],
      };
    case "tests":
      return {
        match,
        stdout: ok(),
        actions: [
          { write: [`src/${mod}/helper.test.ts`, "// synthetic failing test\n"] },
          c("tests"),
          { write: [`.scratch/impl/src/${mod}/helper.ts`, "export const x = 1;\n"] },
        ],
      };
    case "plan":
      return {
        match,
        stdout: ok(),
        actions: [
          {
            write: [
              `docs/tasks/${t.id}-plan.md`,
              "# Plan\n\n## Steps\n1. a\n2. b\n\n## Open questions\n- one?\n",
            ],
          },
          c("plan"),
        ],
      };
    case "implement":
      return {
        match,
        stdout: ok(),
        actions: [{ append: [`src/${mod}/helper.ts`, "export const x = 1;\n"] }, c("implement")],
      };
    case "review":
    case "security":
      return { match, stream: verdictStream("VERDICT: PASS\n- none") };
    case "status":
      return {
        match,
        stdout: ok(),
        actions: [
          { append: ["docs/STATUS.md", `\n${t.id} ready for merge.\n`] },
          c("hand-off status"),
        ],
      };
    default:
      throw new Error(phase);
  }
}

const LISTS = loadChecklists(REPO, ROLES.runner.auto.checklist_max);
/**
 * The gate reviewer's reply for one checklist: yes with evidence for each item, except `answers`
 * ({<item>: "no | why"}, or null for no line). `extra`: more lines.
 */
export function gateEntry(t, gate, answers = {}, extra = "") {
  const lines = LISTS[gate].flatMap(({ id }) => {
    const a =
      answers[id] === undefined ? "yes | src/core/SPEC.md:3, synthetic evidence" : answers[id];
    return a === null ? [] : [`${id} | ${a}`];
  });
  const block = LISTS[gate].some((i) => i.weight === "blocking" && /^no/.test(answers[i.id] ?? ""));
  const text = [`VERDICT: ${block ? "BLOCK" : "PASS"}`, ...lines, extra].filter(Boolean).join("\n");
  return { match: `-n ${t.id}-gate-${gate}\\b`, stream: verdictStream(text) };
}
export const inboxLines = (dir) =>
  existsSync(join(dir, ".claude/state/inbox.log"))
    ? readFileSync(join(dir, ".claude/state/inbox.log"), "utf8").trim().split("\n")
    : [];

/** gh entries for a clean merge: no PR yet, create prints a URL, checks and merge pass. */
export const ghMerge = () => [
  { match: "^pr view", exit: 1 },
  { match: "^pr create", stdout: "https://example.invalid/o/r/pull/7\n" },
  { match: "^pr checks" },
  { match: "^pr merge" },
];
/** A vitest JSON report: {file: {test name: passed}}. */
export const vitestReport = (files) => ({
  testResults: Object.entries(files).map(([name, tests]) => ({
    name,
    assertionResults: Object.entries(tests).map(([fullName, ok]) => ({
      fullName,
      status: ok ? "passed" : "failed",
    })),
  })),
});
/** One fake vitest run of `file` with the given results. */
export const vitestRun = (file, tests) => ({
  match: "vitest run",
  actions: [{ write: ["prove-report.json", JSON.stringify(vitestReport({ [file]: tests }))] }],
});
/** The fake vitest run of all tests (no file argument), as often as it is asked for. */
export const vitestAll = (files = { "src/core/other.test.ts": { holds: true } }) => ({
  match: "vitest run --reporter=json --outputFile=\\S+$",
  repeat: true,
  actions: [{ write: ["prove-report.json", JSON.stringify(vitestReport(files))] }],
});
/** pnpm entries: the new test fails on the stubs and passes after; the rest exits 0. */
export const pnpmDefault = (file = "src/core/helper.test.ts") => [
  vitestAll(),
  vitestRun(file, { adds: false }),
  vitestRun(file, { adds: true }),
];
