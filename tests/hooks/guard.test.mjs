// A5: the PreToolUse guard: role write rules, protected and secret paths, credential patterns
// and private terms in new content, git-hook bypass attempts, and failing closed without the
// private-terms list. Terms are synthetic and must never appear in the output.

import assert from "node:assert/strict";
import { readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { genAccount, genJwt, leaksTerm, makeTermsFile, tempDir } from "../public-check/helpers.mjs";
import {
  hookEnv,
  makeProject,
  put,
  ROLES_FILE,
  runHook,
  storeScope,
  taskFile,
} from "./helpers.mjs";

const TERMS = makeTermsFile();
const P = makeProject();
taskFile(P, "T900", { paths: ["docs/runbooks/synthetic.md", "src/util/**", "scripts/**"] });
taskFile(P, "T901");
put(P, "docs/tasks/T900-plan.md", "# plan\n");
const DEPS = makeProject();
taskFile(DEPS, "T902", { allowDeps: true });

function guard(tool, toolInput, { role, agentType, task = "T900", root = P, terms = TERMS } = {}) {
  const env = hookEnv({
    CLAUDE_PROJECT_DIR: root,
    FINANCE_PRIVATE_TERMS: terms,
    FINANCE_ROLE: role,
    FINANCE_TASK: task,
  });
  const input = {
    hook_event_name: "PreToolUse",
    session_id: "s",
    cwd: root,
    tool_name: tool,
    tool_input: toolInput,
  };
  if (agentType) input.agent_type = agentType;
  const r = runHook("guard.mjs", input, env);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!leaksTerm(r.stdout + r.stderr), "a private term leaked into the output");
  if (!r.stdout.trim()) return null;
  assert.equal(r.json.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(r.json.hookSpecificOutput.permissionDecision, "deny");
  return r.json.hookSpecificOutput.permissionDecisionReason;
}
const write = (rel, opts, content = "export const x = 1;\n") =>
  guard(
    "Write",
    { file_path: rel.startsWith("/") ? rel : join(opts?.root ?? P, rel), content },
    opts,
  );
const allowed = (rel, opts) =>
  assert.equal(
    write(rel, opts),
    null,
    `${opts?.role ?? opts?.agentType}: ${rel} should be allowed`,
  );
const denied = (rel, opts, re = /may not write|protected|secret/) => {
  const why = write(rel, opts);
  assert.ok(why, `${opts?.role ?? opts?.agentType ?? "ad-hoc"}: ${rel} should be denied`);
  assert.match(why, re);
};

describe("role write rules", () => {
  test("implementer", () => {
    const o = { role: "implementer" };
    for (const p of [
      "src/core/money.ts",
      "config/example.json",
      "docs/STATUS.md",
      "docs/tasks/T900-synthetic.md",
    ])
      allowed(p, o);
    for (const p of [
      "src/core/money.test.ts",
      "src/core/SPEC.md",
      "src/core/CLAUDE.md",
      "tests/a.test.mjs",
      "docs/tasks/T901-synthetic.md",
      "docs/tasks/T900-plan.md",
      "pnpm-lock.yaml",
      ".scratch/impl/src/core/money.ts",
      "README.md",
    ])
      denied(p, o);
    allowed("package.json", o); // new scripts only: the runner checks the change
    denied(join(tempDir("hk-out-"), "x.ts"), o, /outside the repository/);
    allowed("package.json", { role: "implementer", task: "T902", root: DEPS });
    allowed("pnpm-lock.yaml", { role: "implementer", task: "T902", root: DEPS });
  });
  test("test-writer", () => {
    const o = { role: "test-writer" };
    for (const p of [
      "src/core/money.test.ts",
      "tests/golden/x.json",
      "fixtures/a.json",
      "src/core/index.ts",
      "src/core/types.ts",
      ".scratch/impl/src/core/money.ts",
    ])
      allowed(p, o);
    for (const p of ["src/core/money.ts", "src/core/SPEC.md", "config/example.json"]) denied(p, o);
  });
  test("planner", () => {
    allowed("docs/tasks/T900-plan.md", { role: "planner" });
    denied("src/core/money.ts", { role: "planner" });
  });
  test("spec-writer", () => {
    const o = { role: "spec-writer" };
    for (const p of [
      "src/core/SPEC.md",
      "src/ingest/CLAUDE.md",
      "docs/adr/0009-synthetic.md",
      "docs/tasks/T903-new.md",
      "data/facts.json",
    ])
      allowed(p, o);
    for (const p of ["src/core/money.ts", "data/tax/2026.json"]) denied(p, o);
  });
  test("mechanic: only the task's paths", () => {
    const o = { role: "mechanic" };
    for (const p of ["docs/runbooks/synthetic.md", "src/util/a/b.ts", "docs/STATUS.md"])
      allowed(p, o);
    for (const p of ["src/core/money.ts", "docs/runbooks/other.md"]) denied(p, o);
    denied("scripts/task.mjs", o, /protected/); // listed in paths:, still protected
    denied("docs/runbooks/synthetic.md", { role: "mechanic", task: "T901" }); // other task
  });
  test("paths and allow_deps come from the runner's state, not from the task file", () => {
    const root = makeProject();
    const o = { role: "mechanic", task: "T903", root };
    taskFile(root, "T903", { paths: ["vitest.config.ts"], allowDeps: true, stored: false });
    denied("vitest.config.ts", o); // nothing stored: nothing extra
    storeScope(root, "T903", { paths: ["docs/a.md"] });
    denied("vitest.config.ts", o); // the file was edited after the runner stored the scope
    allowed("docs/a.md", o);
    denied("pnpm-lock.yaml", { ...o, role: "implementer" });
    storeScope(root, "T903", { allowDeps: true });
    allowed("pnpm-lock.yaml", { ...o, role: "implementer" });
    denied(".claude/state/tasks.json", o, /protected/);
  });
  test("resolver: only the files that the runner stored as conflicting", () => {
    const root = makeProject();
    const o = { role: "resolver", task: "T904", root };
    taskFile(root, "T904", { paths: ["docs/a.md"] });
    denied("src/core/a.ts", o); // no conflict is open
    storeScope(root, "T904", {
      paths: ["docs/a.md"],
      conflicts: ["src/core/a.ts", "scripts/x.mjs"],
    });
    allowed("src/core/a.ts", o);
    for (const p of ["src/core/b.ts", "docs/a.md", "docs/STATUS.md", "docs/tasks/T904-x.md"])
      denied(p, o);
    denied("scripts/x.mjs", o, /protected/);
    denied("src/core/a.ts", { ...o, role: "planner" });
  });
  test("agent_type wins when it names a role; other agent types fall back to FINANCE_ROLE", () => {
    allowed("src/core/money.test.ts", { role: "implementer", agentType: "test-writer" });
    denied("src/core/money.test.ts", { role: "implementer", agentType: "Explore" });
    allowed("data/tax/2026.json", { role: "implementer", agentType: "fact-checker" });
    denied("src/core/money.ts", { agentType: "fact-checker" });
  });
  test("unknown role fails closed; ad-hoc sessions have no role limits", () => {
    denied("src/core/money.ts", { role: "intruder" }, /unknown role/);
    for (const p of ["README.md", ".claude/hooks/x.mjs", "scripts/x.mjs"]) allowed(p, {});
  });
});

describe("protected and secret paths", () => {
  test("protected for every role session", () => {
    for (const p of [
      ".claude/settings.json",
      ".claude/settings.local.json",
      ".claude/hooks/guard.mjs",
      ".claude/agents/a.md",
      ".claude/roles.json",
      ".claude/roles/implementer.md",
      ".claude/skills/x/SKILL.md",
      ".claude/skills/gate-check/checklists.json",
      ".claude/state/tasks.json",
      "scripts/public-check.mjs",
      ".githooks/pre-commit",
      ".github/workflows/ci.yml",
      ".gitleaks.toml",
      "tools/patterns.mjs",
    ])
      denied(p, { role: "spec-writer" }, /protected/);
  });
  test("no role can change a checklist, the reviewer or the runner's decisions", () => {
    const files = ["skills/gate-check/checklists.json", "skills/gate-check/SKILL.md"];
    files.push("agents/gate-reviewer.md", "state/tasks.json", "state/approvals.log", "roles.json");
    for (const role of Object.keys(JSON.parse(readFileSync(ROLES_FILE, "utf8")).roles))
      for (const f of files) denied(`.claude/${f}`, { role }, /protected/);
  });
  test("secret paths for everyone", () => {
    for (const p of [
      ".env",
      ".env.local",
      "src/.env",
      "secrets/a.txt",
      "config/instance.json",
      "keys/a.pem",
      "a.key",
      "b.p12",
      "c.pfx",
      "exports/x.csv",
      "backups/db.sqlite",
    ])
      denied(p, {}, /secret/);
    denied(join(tempDir("hk-out-"), "id.pem"), {}, /secret/);
  });
  test("Bash writes to protected or secret paths", () => {
    const bash = (command, opts) => guard("Bash", { command }, opts);
    assert.match(bash("echo x > .claude/settings.json", { role: "implementer" }), /protected/);
    assert.match(
      bash("cp /dev/null scripts/x.mjs && echo ok", { role: "implementer" }),
      /protected/,
    );
    assert.match(bash("sed -i s/a/b/ .githooks/pre-commit", { role: "mechanic" }), /protected/);
    assert.match(bash("cp example .env", {}), /secret/);
    assert.equal(bash("pnpm -s test > /dev/null 2>&1", { role: "implementer" }), null);
    assert.equal(bash("echo hi > /tmp/hk-scratch.txt", { role: "implementer" }), null);
  });
});

describe("content checks", () => {
  test("credential-like patterns are denied with a redacted value", () => {
    const acct = genAccount();
    const why = write("src/core/a.ts", {}, `// synthetic\nconst a = "${acct}";\n`);
    assert.match(why, /file src\/core\/a\.ts line 2: (account-number|national-id)/);
    assert.ok(!why.includes(acct));
    assert.match(write("src/core/b.ts", {}, `const t = "${genJwt()}";`), /jwt/);
  });
  test("private terms: number and line only, never the term", () => {
    const why = write("docs/STATUS.md", {}, "one\ntwo with Quillon Vettestad\n");
    assert.match(why, /line 2: private term #2/);
    const edit = guard("Edit", {
      file_path: join(P, "docs/STATUS.md"),
      old_string: "Synthetic status",
      new_string: "Blåbærbanken status",
    });
    assert.match(edit, /line 3: private term #3/);
    assert.match(guard("Bash", { command: "echo zebrafjord" }), /private term #1/);
    assert.match(
      guard("NotebookEdit", { notebook_path: join(P, "n.ipynb"), new_source: "zebrafjord" }),
      /private term #1/,
    );
    assert.match(write("docs/zebrafjord.md", {}), /path contains private term #1/);
  });
  test("clean content passes", () => {
    assert.equal(write("src/core/c.ts", {}, "export const ORE_PER_KRONE = 100n;\n"), null);
    assert.equal(guard("Bash", { command: "pnpm -s test" }), null);
  });
  test("a term in the repository's own absolute path is not content", () => {
    // The project directory name contains synthetic term #1 (like a user name in /home/<name>).
    const root = join(tempDir("hk-zebrafjord-"), "repo");
    put(root, "docs/STATUS.md", "x\n");
    const P2 = makeProject();
    for (const d of ["scripts", "tools"]) symlinkSync(join(P2, d), join(root, d));
    const o = { root, role: "implementer" };
    assert.equal(
      guard("Bash", { command: `ls ${root}/src && cat ${root}/docs/STATUS.md` }, o),
      null,
    );
    assert.equal(write(join(root, "src/core/a.ts"), o), null);
    assert.match(guard("Bash", { command: `echo zebrafjord > ${root}/src/a.ts` }, o), /term #1/);
    assert.match(write(join(root, "src/a.ts"), o, `// ${root}\n`), /line 1: private term #1/);
  });
});

describe("git hook bypass attempts (everyone)", () => {
  const bypass = [
    "git commit --no-verify -m x",
    "git commit --no-veri -m x",
    "git push --no-verify",
    "git commit -n -m x",
    "git commit -nm x",
    "git commit -anm x",
    "git commit -a -m x -n",
    "git add . && git commit -qn -m x",
    "git -c core.hooksPath=/dev/null commit -m x",
    "git -c user.name=x commit -m x",
    "git config core.hooksPath /tmp",
    "git config CORE.HOOKSPATH x",
    "GITLEAKS_BIN=/bin/true git commit -m x",
    "export FINANCE_PRIVATE_TERMS=/tmp/x",
    "ROLES_FILE=/tmp/r.json node a.mjs",
    "HOOKS_DIR=/tmp pnpm test",
    "SKIP=gitleaks git commit -m x",
    "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=x git commit -m y",
  ];
  for (const command of bypass) {
    test(command, () => {
      for (const role of [undefined, "implementer"]) {
        assert.match(guard("Bash", { command }, { role }) ?? "", /skipping git hooks/, command);
      }
    });
  }
  test("ordinary git commands pass", () => {
    for (const command of [
      'git commit -m "fix -n handling"',
      "git commit -mn",
      "git log -n 5",
      "git commit -m x",
      "git status",
    ])
      assert.equal(guard("Bash", { command }), null, command);
  });
});

describe("fails closed without private terms", () => {
  const empty = join(tempDir("hk-empty-"), "terms.hashes");
  writeFileSync(empty, `# finance private-terms v1\nsalt ${"ab".repeat(32)}\n`);
  for (const [label, terms] of [
    ["missing file", join(tempDir("hk-none-"), "missing")],
    ["empty list", empty],
  ]) {
    test(label, () => {
      const o = { terms };
      assert.match(write("src/core/a.ts", o), /pnpm private-terms/);
      assert.match(
        guard(
          "Edit",
          { file_path: join(P, "docs/STATUS.md"), old_string: "a", new_string: "b" },
          o,
        ),
        /fails closed/,
      );
      assert.match(
        guard("NotebookEdit", { notebook_path: join(P, "n.ipynb"), new_source: "x" }, o),
        /fails closed/,
      );
      for (const command of [
        "pnpm test",
        "node -e 1",
        "ls > out.txt",
        "git commit -m x",
        "echo $(rm -rf src)",
      ])
        assert.match(guard("Bash", { command }, o) ?? "", /fails closed/, command);
      for (const command of [
        "git status",
        "git log --oneline -5",
        "ls src | head",
        "cat docs/STATUS.md 2>/dev/null",
      ])
        assert.equal(guard("Bash", { command }, o), null, command);
    });
  }
});
