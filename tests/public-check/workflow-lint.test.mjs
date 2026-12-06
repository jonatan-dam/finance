// A17: GitHub Actions workflow lint. Each of the five rules fails; a compliant workflow passes.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { lintWorkflow } from "../../scripts/public-check.mjs";
import { makeRepo, runCheck, write } from "./helpers.mjs";

const PATH = ".github/workflows/ci.yml";
const pin = () => randomBytes(20).toString("hex");

const compliant =
  () => `# CI for pull requests (comment mentions pull_request_target and runs-on: self-hosted)
name: ci
on:
  push:
    branches: [main]
  pull_request:
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${pin()} # v5
      - uses: "actions/setup-node@${pin()}"
      - uses: ./.github/actions/local
      - uses: docker://alpine@sha256:${randomBytes(32).toString("hex")}
      - name: Show
        run: |
          echo "sha ${"$"}{{ github.sha }}"
          echo "$TITLE"
        env:
          TITLE: ${"$"}{{ github.event.pull_request.title }}
      - run: echo done
`;

const details = (text) => lintWorkflow(PATH, text).map((f) => f.detail);

test("a compliant workflow passes", () => {
  assert.deepEqual(lintWorkflow(PATH, compliant()), []);
});

test("rule 1: pull_request_target / workflow_run triggers", () => {
  const variants = [
    compliant().replace("  pull_request:\n", "  pull_request_target:\n"),
    compliant().replace(
      "on:\n  push:\n    branches: [main]\n  pull_request:\n",
      "on: [push, pull_request_target]\n",
    ),
    compliant().replace(
      "on:\n  push:\n    branches: [main]\n  pull_request:\n",
      "on: workflow_run\n",
    ),
    compliant().replace(
      "on:\n  push:\n    branches: [main]\n  pull_request:\n",
      "on:\n  - push\n  - workflow_run\n",
    ),
    compliant().replace("  pull_request:\n", "  workflow_run:\n    workflows: [build]\n"),
  ];
  for (const v of variants)
    assert.ok(
      details(v).some((d) => d.startsWith("dangerous trigger")),
      v,
    );
});

test("rule 2: uses: must be pinned to a 40-hex SHA", () => {
  for (const ref of [
    "actions/checkout@v5",
    "actions/checkout@main",
    "actions/checkout",
    `actions/checkout@${pin().slice(0, 39)}`,
    "docker://alpine:3",
  ]) {
    const v = compliant().replace(/uses: actions\/checkout@[0-9a-f]{40}/, `uses: ${ref}`);
    assert.deepEqual(details(v), ["uses: not pinned to a 40-hex commit SHA"], ref);
  }
});

test("rule 3: top-level permissions: is required", () => {
  const v = compliant().replace("permissions:\n  contents: read\n", "");
  assert.deepEqual(details(v), ["missing top-level permissions:"]);
  const nested = v.replace(
    "    runs-on: ubuntu-latest\n",
    "    runs-on: ubuntu-latest\n    permissions:\n      contents: read\n",
  );
  assert.deepEqual(details(nested), ["missing top-level permissions:"]);
});

test("rule 4: github.event / github.head_ref inside run:", () => {
  const inline = compliant().replace(
    "- run: echo done",
    `- run: echo "${"$"}{{ github.event.issue.title }}"`,
  );
  assert.deepEqual(details(inline), ["github.event / github.head_ref expression inside run:"]);
  const block = compliant().replace('echo "$TITLE"', `echo "${"$"}{{ github.head_ref }}"`);
  const f = lintWorkflow(PATH, block);
  assert.equal(f.length, 1);
  assert.equal(f[0].line, 20);
  const commented = compliant().replace('echo "$TITLE"', `# ${"$"}{{ github.event.comment.body }}`);
  assert.equal(details(commented).length, 1, "shell comments in run blocks are still interpolated");
});

test("rule 5: self-hosted runners", () => {
  const variants = [
    "runs-on: self-hosted",
    "runs-on: [self-hosted, linux]",
    "runs-on:\n      - self-hosted\n      - linux",
    "runs-on:\n      group: x\n      labels: self-hosted",
  ];
  for (const r of variants) {
    const v = compliant().replace("runs-on: ubuntu-latest", r);
    assert.deepEqual(details(v), ["runs-on uses a self-hosted runner"], r);
  }
});

test("--tree runs the workflow lint on .github/workflows files", () => {
  const repo = makeRepo();
  write(repo, ".github/workflows/ok.yml", compliant());
  write(
    repo,
    ".github/workflows/bad.yaml",
    compliant().replace(/actions\/checkout@[0-9a-f]{40}/, "actions/checkout@v5"),
  );
  const r = runCheck(repo, ["--tree", "--no-private-terms"]);
  assert.equal(r.status, 1);
  assert.match(r.out, /public-check: workflow \.github\/workflows\/bad\.yaml:13 uses: not pinned/);
  assert.ok(!r.out.includes("ok.yml"));
});
