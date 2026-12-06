// A15: a listed synthetic private term is caught in files, staged content (pre-commit hook),
// commit messages (commit-msg hook), branch names and pushed history (--range and the
// pre-push hook), and stdin PR text. The term text never appears in the output.
import assert from "node:assert/strict";
import { test } from "node:test";
import { scanText } from "../../scripts/public-check.mjs";
import { loadPrivateTerms } from "../../scripts/private-terms.mjs";
import {
  HOOKS,
  commitAll,
  git,
  gitRun,
  gitTry,
  leaksTerm,
  makeRepo,
  makeTermsFile,
  runCheck,
  scanEnv,
  tempDir,
  write,
} from "./helpers.mjs";

const termsFile = makeTermsFile(); // #1 zebrafjord, #2 quillon vettestad, #3 blåbærbanken
const terms = loadPrivateTerms(termsFile);
const env = scanEnv({ terms: termsFile });

/** Assert a failing run that names the location and term number but not the term. */
function assertCaught(r, ...expected) {
  assert.notEqual(r.status, 0, r.out);
  assert.ok(!leaksTerm(r.out), `term leaked into output:\n${r.out}`);
  for (const e of expected) assert.ok(r.out.includes(e), `missing "${e}" in:\n${r.out}`);
}

test("scanText finds single words, multi-word terms, odd case/whitespace, punctuation", () => {
  const hits = (text) =>
    scanText(text, { privateTerms: terms }).map((f) => `${f.line}:${f.detail}`);
  assert.deepEqual(hits("we met at Zebrafjord."), ["1:private term #1"]);
  assert.deepEqual(hits("intro\nQUILLON \t  vettestad wrote"), ["2:private term #2"]);
  assert.deepEqual(hits("Quillon\nVettestad"), ["1:private term #2"]);
  assert.deepEqual(hits("docs/foo-zebrafjord.md"), ["1:private term #1"]);
  assert.deepEqual(hits("task/T001-zebrafjord-fix"), ["1:private term #1"]);
  assert.deepEqual(hits('"(Blåbærbanken)"'), ["1:private term #3"]);
  assert.deepEqual(hits("Ｚｅｂｒａｆｊｏｒｄ"), ["1:private term #1"]);
  assert.deepEqual(hits("zebrafjord zebrafjord"), ["1:private term #1"]); // deduplicated per line
  assert.deepEqual(hits("zebra fjord, quillon alone, vettestad alone"), []);
  for (const f of scanText("zebrafjord", { privateTerms: terms }))
    assert.ok(!leaksTerm(JSON.stringify(f)));
});

test("--tree: term in file content and in a file name", () => {
  const repo = makeRepo();
  write(repo, "notes.md", "first line\nmeeting with Quillon Vettestad today\n");
  write(repo, "docs/foo-zebrafjord.md", "clean content\n");
  const r = runCheck(repo, ["--tree"], { env });
  assertCaught(
    r,
    "notes.md:2 private term #2",
    "[path withheld #1]",
    "path contains private term #1",
  );
});

test("pre-commit hook blocks a staged term", () => {
  const repo = makeRepo({ hooks: true });
  write(repo, "src/import.txt", "ok\nparser for blåbærbanken csv\n");
  git(repo, ["add", "-A"]);
  const r = gitRun(repo, ["commit", "-m", "Add importer"], env);
  assertCaught(r, "src/import.txt:2 private term #3", "FAIL");
  assert.notEqual(gitTry(repo, ["rev-parse", "--verify", "HEAD"]).status, 0, "no commit created");
});

test("commit-msg hook blocks a term in the message", () => {
  const repo = makeRepo({ hooks: true });
  write(repo, "README.md", "clean\n");
  git(repo, ["add", "-A"]);
  const r = gitRun(
    repo,
    ["commit", "-m", "Fix importer\n\nAs discussed with quillon vettestad."],
    env,
  );
  assertCaught(r, "commit-message:3 private term #2");
  assert.notEqual(gitTry(repo, ["rev-parse", "--verify", "HEAD"]).status, 0);
  const ok = gitRun(repo, ["commit", "-m", "Fix importer"], env);
  assert.equal(ok.status, 0, ok.out);
});

test("--range with --branch: term in branch name, history content and message", () => {
  const repo = makeRepo();
  write(repo, "a.txt", "clean\n");
  commitAll(repo, "Initial");
  git(repo, ["checkout", "-q", "-b", "task/T001-zebrafjord-fix"]);
  write(repo, "b.txt", "one\ntwo\nthree zebrafjord\n");
  const sha = commitAll(repo, "Add b");
  assertCaught(
    runCheck(repo, ["--range", "main..HEAD", "--branch", "task/T001-zebrafjord-fix"], { env }),
    "branch:1 private term #1",
    `${sha.slice(0, 10)}:b.txt:3 private term #1`,
  );
  write(repo, "c.txt", "clean\n");
  commitAll(repo, "Mention Blåbærbanken");
  assertCaught(runCheck(repo, ["--range", "HEAD~1..HEAD"], { env }), "message:1 private term #3");
});

test("pre-push hook blocks pushed history and branch names (bare temp remote)", () => {
  const remote = tempDir("pc-remote-");
  git(remote, ["init", "-q", "--bare", "-b", "main"]);
  const repo = makeRepo();
  git(repo, ["remote", "add", "origin", remote]);
  write(repo, "a.txt", "clean\n");
  commitAll(repo, "Initial");
  git(repo, ["config", "core.hooksPath", HOOKS]);

  const clean = gitRun(repo, ["push", "-q", "origin", "main"], env);
  assert.equal(clean.status, 0, clean.out);

  const branchPush = gitRun(
    repo,
    ["push", "origin", "HEAD:refs/heads/task/T001-zebrafjord-fix"],
    env,
  );
  assertCaught(branchPush, "branch:1 private term #1");

  write(repo, "notes.txt", "x\nfrom Quillon Vettestad\n");
  commitAll(repo, "Add notes");
  assertCaught(gitRun(repo, ["push", "origin", "main"], env), "notes.txt:2 private term #2");
  assert.notEqual(
    git(remote, ["rev-parse", "main"]).trim(),
    git(repo, ["rev-parse", "HEAD"]).trim(),
  );
});

test("--stdin: PR title/body text", () => {
  const r = runCheck(tempDir(), ["--stdin", "--label", "pr-body"], {
    env,
    input: "Importer fixes\n\nHandles the BLÅBÆRBANKEN export format.\n",
  });
  assertCaught(r, "pr-body:3 private term #3");
  const ok = runCheck(tempDir(), ["--stdin"], { env, input: "Clean PR text\n" });
  assert.equal(ok.status, 0, ok.out);
});

test("--history: refs, all commits and the tree", () => {
  const repo = makeRepo();
  write(repo, "a.txt", "clean\n");
  commitAll(repo, "Initial");
  git(repo, ["branch", "wip/zebrafjord-notes"]);
  write(repo, "a.txt", "clean again\n");
  commitAll(repo, "Second");
  write(repo, "a.txt", "tree line one\nQuillon Vettestad\n"); // uncommitted: found by the tree part
  assertCaught(
    runCheck(repo, ["--history"], { env }),
    "ref-name:1 private term #1",
    "a.txt:2 private term #2",
  );
  const clean = makeRepo();
  write(clean, "a.txt", "clean\n");
  commitAll(clean, "Initial");
  const ok = runCheck(clean, ["--history"], { env });
  assert.equal(ok.status, 0, ok.out);
});
