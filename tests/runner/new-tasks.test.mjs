// New task files (scripts/new-tasks.mjs): the roadmap, the validator (one refused task file per
// rule), and pnpm task plan from the planning session to the merge.
// Fake claude, gh, pnpm and bwrap; git is real; synthetic data only.

import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { overlaps, parseRoadmap, taskProblems } from "../../scripts/new-tasks.mjs";
import { ghMerge, git, inboxLines, jsonResult, makeRunnerRepo, ROLES } from "./helpers.mjs";
import { runTask, state, writeState } from "./helpers.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OLD = { id: "T001", slug: "money-helper", type: "feature", risk: "money" };
const SOURCE = "roadmap G2";
const BODY = "## Goal\n\nA synthetic goal.\n\n## Acceptance criteria\n\n- [ ] x\n";
/** A good task file; `set` replaces or (null) removes front matter lines. */
function file(set = {}, body = BODY) {
  const fm = {
    id: "T002",
    title: "Synthetic task",
    module: "store",
    type: "feature",
    risk: "security",
    spec: "src/store/SPEC.md#part",
    allow_deps: "false",
    paths: "[]",
    created: "2026-12-06",
    source: SOURCE,
    ...set,
  };
  const lines = Object.entries(fm).filter(([, v]) => v !== null);
  return `---\n${lines.map(([k, v]) => `${k}: ${v}`).join("\n")}\n---\n${body}`;
}
const chore = (paths, body) =>
  file(
    { type: "chore", module: "core", risk: "normal", spec: null, paths: `[${paths}]` },
    body ?? BODY,
  );
const problems = (text, name = "T002-new-part.md", more = {}) =>
  taskProblems(name, text, {
    runner: ROLES.runner,
    source: SOURCE,
    ids: ["T001"],
    exists: () => true,
    ...more,
  });

describe("the roadmap", () => {
  test("goals in order, with what closes them", () => {
    const text = "# R\n\n## G1: One\nDone when: a.\nStatus: done\n\n## G2: Two\nDone when: b.\n";
    assert.deepEqual(parseRoadmap(text), [
      { id: "G1", title: "One", doneWhen: "a.", done: true },
      { id: "G2", title: "Two", doneWhen: "b.", done: false },
    ]);
  });
  test("a goal without an end, or a number used twice, is refused", () => {
    assert.throws(() => parseRoadmap("## G1: One\n"), /G1 has no/);
    assert.throws(() => parseRoadmap("## G1: A\nDone when: a\n## G1: B\nDone when: b\n"), /twice/);
  });
  test("the repository's own roadmap can be read", () => {
    assert.ok(parseRoadmap(readFileSync(join(REPO, "docs/ROADMAP.md"), "utf8")).length > 0);
  });
});

describe("the validator", () => {
  test("accepts a feature, a chore and a tests-only task", () => {
    assert.deepEqual(problems(file()), []);
    assert.deepEqual(problems(chore("src/core/SPEC.md, docs/runbooks/*.md")), []);
    assert.deepEqual(problems(file({ type: "tests-only" })), []);
  });
  test("depends_on: only tasks that exist and come before it", () => {
    const deps = (v, ids) => problems(file({ depends_on: v }), undefined, { ids });
    assert.deepEqual(deps("[T001]", ["T001"]), []);
    assert.deepEqual(deps("[]", ["T001"]), []);
    for (const v of ["[T000]", "[T002]", "[T003]", "[x]", "x"])
      assert.match(deps(v, ["T001"]).join(), /depends_on: ".+" is not the id of an earlier/, v);
  });
  const long = `## Goal\n\ng\n\n## Acceptance criteria\n\n${"- [ ] x\n".repeat(13)}`;
  const missing = { exists: () => false };
  for (const [name, text, why, at, more] of [
    ["a file name in another form", file(), /file name/, "T002_New.md"],
    ["a plan file", file(), /file name/, "T002-new-plan.md"],
    ["another id than the file name", file({ id: "T003" }), /id: must be T002/],
    ["an id in use", file({ id: "T001" }), /already used/, "T001-new-part.md"],
    ["an id below the highest", file(), /above T005/, undefined, { ids: ["T005"] }],
    ["an unknown setting", file({ gates: "none" }), /unknown settings: gates/],
    ["no title", file({ title: null }), /title/],
    ["an unknown type", file({ type: "hotfix" }), /not known/],
    ["an unknown risk", file({ type: "tests-only", risk: "none" }), /risk "none"/],
    ["a module that is no name", file({ module: "../x" }), /not a name/],
    ["a risk below the module's minimum", file({ risk: "normal" }), /risk: normal is too low/],
    ["low risk in a new module", file({ module: "new-part", risk: "normal" }), /too low/],
    ["no source", file({ source: null }), /source: must be "roadmap G2"/],
    ["another goal as source", file({ source: "roadmap G9" }), /source:/],
    ["allow_deps: true", file({ allow_deps: "true" }), /allow_deps/],
    ["no allow_deps", file({ allow_deps: null }), /allow_deps/],
    ["an effort that is not allowed", file({ effort: "max" }), /effort/],
    ["paths: on a feature", file({ paths: "[src/core/a.ts]" }), /only a chore/],
    ["a chore without paths:", chore(""), /must list its files/],
    ["a chore that changes tests", chore("tests/golden/**"), /tests-only/],
    ["a chore on a test file", chore("src/core/a.test.ts"), /tests-only/],
    ["a chore whose folder holds tests", chore("src/core/**"), /tests-only/],
    ["another module's SPEC", file({ spec: "src/core/SPEC.md#a" }), /spec: must be src\/store/],
    ["tests-only without a SPEC", file({ type: "tests-only" }), /not exist/, undefined, missing],
    ["an empty goal", file({}, "## Goal\n\n## Acceptance criteria\n"), /Goal section/],
    ["a chore without criteria", chore("docs/a.md", "## Goal\n\ng\n"), /needs acceptance/],
    ["too many criteria", file({}, long), /13 acceptance criteria/],
  ])
    test(`refuses ${name}`, () => assert.match(problems(text, at, more).join("; "), why));

  for (const p of [
    "vitest.config.ts",
    "eslint.config.mjs",
    "biome.json",
    "tsconfig.json",
    "package.json",
    "pnpm-workspace.yaml",
    "CLAUDE.md",
    "docs/ROADMAP.md",
    "docs/*.md",
    "docs/**",
    "docs/adr/0001-stack.md",
    "data/tax/**",
    "scripts/task.mjs",
    ".claude/roles.json",
    ".github/workflows/ci.yml",
    "tests/runner/a.mjs",
    "**",
    "src/../scripts/a.mjs",
    "/etc/a",
    "src/*/a.ts",
    '"!src/core/a.ts"',
  ])
    test(`refuses paths: ${p}`, () =>
      assert.match(problems(chore(p)).join("; "), /not a file or folder|may not change/));

  test("two globs overlap when one file can match both", () => {
    assert.equal(overlaps("tests/**", "tests/runner/**"), true);
    assert.equal(overlaps("tests/runner/x/*.mjs", "tests/runner/**"), true);
    assert.equal(overlaps("tests/*", "tests/runner/**"), false);
    assert.equal(overlaps("src/core/*.md", "src/**/*.test.ts"), false);
    assert.equal(overlaps("src/core/*.ts", "src/**/*.test.ts"), true);
  });
});

const ROADMAP = [
  "# Roadmap",
  "## G1: One\nDone when: a.\nStatus: done",
  "## G2: Two\nDone when: b.",
  "## G3: Three\nDone when: c.\n",
].join("\n\n");
function repo(phase = "merged") {
  const { dir, origin } = makeRunnerRepo([OLD]);
  writeFileSync(join(dir, "docs/ROADMAP.md"), ROADMAP);
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", "synthetic roadmap"]);
  git(dir, ["push", "-q", "origin", "main"]);
  writeState(dir, { T001: { phase, gates: {}, restarts: {} } });
  return { dir, origin };
}
const NAME = "docs/tasks/T002-new-part.md";
const session = (files, reply) => ({
  match: "-n plan-2026-12-06",
  stdout: jsonResult(reply),
  actions: Object.entries(files).map((write) => ({ write })),
});
const plan = (dir, claude, { argv = ["plan", "--auto"], ...more } = {}) =>
  runTask(dir, argv, { script: { claude, gh: ghMerge() }, ...more });
const claudes = (r) => r.calls.filter((c) => c.bin === "claude");
const prompts = (r) => claudes(r).map((c) => c.argv.at(-1));
const merged = (r) => r.calls.some((c) => c.bin === "gh" && c.argv[1] === "merge");
const inboxHas = (dir, re) => inboxLines(dir).filter((l) => re.test(l)).length;

describe("pnpm task plan", () => {
  test("the first unfinished goal: checked files in one PR, their settings stored", async () => {
    const { dir, origin } = repo();
    const two = { [NAME]: file(), "docs/tasks/T003-next-part.md": file({ id: "T003" }) };
    const r = await plan(dir, [session(two)]);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.asked, []);
    assert.deepEqual(prompts(r), ["/plan-goal roadmap G2"]);
    assert.equal(claudes(r)[0].env.FINANCE_ROLE, "goal-planner");
    assert.ok(merged(r));
    assert.match(git(origin, ["show", `plan/2026-12-06:${NAME}`]), /source: roadmap G2/);
    const scope = { type: "feature", risk: "security", paths: [], allow_deps: false };
    assert.deepEqual([state(dir).T002.scope, state(dir).T003.scope], [scope, scope]);
    assert.equal(inboxHas(dir, / decided T00[23] was made/), 2);
  });

  test("a refused file is gone, and the next session is told why", async () => {
    const { dir } = repo();
    const r = await plan(dir, [
      session({ [NAME]: file({ allow_deps: "true" }) }),
      session({ [NAME]: file() }),
    ]);
    assert.equal(r.code, 0, r.err);
    assert.match(claudes(r)[1].env.FINANCE_RESTART_WHY, /T002-new-part\.md: allow_deps/);
    assert.ok(merged(r));
  });

  const four = [2, 3, 4, 5].map((n) => [`docs/tasks/T00${n}-a-b.md`, file({ id: `T00${n}` })]);
  for (const [name, files, why] of [
    ["an existing task", { "docs/tasks/T001-money-helper.md": file() }, /only new files/],
    ["another file", { [NAME]: file(), "docs/STATUS.md": "x\n" }, /STATUS\.md: only new/],
    ["four files", Object.fromEntries(four), /4 files/],
    ["a number twice", { [NAME]: file(), "docs/tasks/T002-other.md": file() }, /already used/],
    ["nothing", {}, /no task file/],
  ])
    test(`${name}, three times: nothing is merged and there is one question`, async () => {
      const { dir } = repo();
      const r = await plan(
        dir,
        [1, 2, 3].map(() => session(files)),
      );
      assert.equal(r.code, 1);
      assert.match(r.err, why);
      assert.equal(claudes(r).length, 3);
      assert.ok(!merged(r));
      assert.equal(git(dir, ["status", "--porcelain"]), "");
      assert.equal(inboxHas(dir, / question /), 1);
    });

  test("a finished goal is recorded, the next one is taken, and nothing is invented", async () => {
    const { dir } = repo();
    const done = (what) => session({}, `SOURCE-DONE: ${what}`);
    const r = await plan(dir, [done("two is met"), done("three is met")]);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(prompts(r), ["/plan-goal roadmap G2", "/plan-goal roadmap G3"]);
    assert.match(r.out, /every goal in docs\/ROADMAP\.md is done/);
    assert.equal(inboxHas(dir, /decided roadmap G2 needs no more tasks: two is met/), 1);
    assert.equal(claudes(await plan(dir, [])).length, 0);
  });

  test("a question for the owner stops the planning", async () => {
    const { dir } = repo();
    const r = await plan(dir, [session({}, "OWNER: A new host? Recommended: no.")]);
    assert.equal(r.code, 1);
    assert.equal(inboxHas(dir, /question roadmap G2: A new host\?/), 1);
  });

  test("a changed fact that code uses comes before the roadmap, once", async () => {
    const { dir } = repo();
    const p = join(dir, ".claude/state/facts.json");
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, JSON.stringify({ changed: { "x.a": { at: "2026-12-06", files: [] } } }));
    const r = await plan(dir, [session({ [NAME]: file({ source: "fact x.a" }) })]);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(prompts(r), ["/plan-goal fact x.a"]);
    assert.deepEqual(JSON.parse(readFileSync(p, "utf8")).changed, {});
  });

  test("nothing is planned while a task is open", async () => {
    const { dir } = repo("implement");
    const r = await plan(dir, []);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /still open \(T001\)/);
  });

  test("without --auto the owner is asked before the merge", async () => {
    const { dir } = repo();
    const r = await plan(dir, [session({ [NAME]: file() })], {
      argv: ["plan"],
      answers: ["y", "y"],
    });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.asked.length, 2);
    assert.ok(merged(r));
  });

  test("a task file that changes its settings after it was accepted stops the task", async () => {
    const { dir } = repo();
    await plan(dir, [session({ [NAME]: file() })]);
    writeFileSync(join(dir, NAME), file({ risk: "money" }));
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-q", "-m", "synthetic change"]);
    const r = await runTask(dir, ["next", "--id", "T002", "--once"]);
    assert.equal(r.code, 1);
    assert.match(r.err, /changes its own settings: risk: security -> money/);
  });
});
