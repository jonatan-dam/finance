// Scanner modes: author emails (A16), fail-closed private terms (A18), forbidden paths,
// fixtures, non-regular files, size limit, gitleaks handling, JSON output and usage errors.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { existsSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkAuthorEmails, checkFixture, checkPaths } from "../../scripts/public-check.mjs";
import {
  ALLOWED_EMAIL,
  commitAll,
  fakeGitleaks,
  git,
  makeRepo,
  makeTermsFile,
  runCheck,
  scanEnv,
  tempDir,
  write,
} from "./helpers.mjs";

const termsEnv = scanEnv({ terms: makeTermsFile() });
const NT = "--no-private-terms";

test("A16: non-allowed author or committer email fails --range; allowed passes", () => {
  const repo = makeRepo();
  write(repo, "a.txt", "clean\n");
  commitAll(repo, "Initial");
  assert.equal(runCheck(repo, ["--range", "HEAD", NT]).status, 0);

  write(repo, "b.txt", "clean\n");
  const sha = commitAll(repo, "Second", { GIT_AUTHOR_EMAIL: "someone@example.com" });
  const r = runCheck(repo, ["--range", "HEAD", NT]);
  assert.equal(r.status, 1);
  assert.ok(
    r.out.includes(`author commit ${sha.slice(0, 10)} author email not allowed (so***m)`),
    r.out,
  );
  assert.ok(!r.out.includes("someone@example.com"));
  assert.equal(runCheck(repo, ["--range", "HEAD~1", NT]).status, 0);

  const unit = checkAuthorEmails([
    { sha: "a".repeat(40), authorEmail: ALLOWED_EMAIL, committerEmail: "noreply@github.com" },
    {
      sha: "b".repeat(40),
      authorEmail: "49699333+dependabot[bot]@users.noreply.github.com",
      committerEmail: ALLOWED_EMAIL,
    },
    { sha: "c".repeat(40), authorEmail: ALLOWED_EMAIL, committerEmail: "other@example.com" },
  ]);
  assert.deepEqual(
    unit.map((f) => `${f.source} ${f.detail}`),
    ["commit cccccccccc committer email not allowed (ot***m)"],
  );
});

test("--staged fails when git user.email is not an allowed author", () => {
  const repo = makeRepo();
  git(repo, ["config", "user.email", "someone@example.com"]);
  write(repo, "a.txt", "clean\n");
  git(repo, ["add", "-A"]);
  const r = runCheck(repo, ["--staged", NT]);
  assert.equal(r.status, 1);
  assert.match(r.out, /not an allowed author email/);
});

test("A18: missing or empty terms file fails closed; --no-private-terms skips", () => {
  const repo = makeRepo();
  write(repo, "a.txt", "clean\n");
  git(repo, ["add", "-A"]);
  const msg = write(tempDir(), "MSG", "Clean message\n");
  for (const args of [["--staged"], ["--message", msg], ["--tree"]]) {
    const r = runCheck(repo, args); // scanEnv() points FINANCE_PRIVATE_TERMS at a missing file
    assert.equal(r.status, 1, args.join(" "));
    assert.match(
      r.out,
      /private-terms: private terms file missing: .*pnpm private-terms init.*Failing closed/,
    );
    assert.equal(runCheck(repo, [...args, "--no-private-terms"]).status, 0);
  }
  const empty = write(
    tempDir(),
    "empty.hashes",
    `# finance private-terms v1\nsalt ${"0f".repeat(32)}\n`,
  );
  const r = runCheck(repo, ["--staged"], { env: scanEnv({ terms: empty }) });
  assert.equal(r.status, 1);
  assert.match(r.out, /private terms file has no terms.*Failing closed/);
  assert.equal(runCheck(repo, ["--staged"], { env: termsEnv }).status, 0);
});

test('fixtures must carry "_synthetic": true', () => {
  assert.deepEqual(checkFixture("fixtures/a.json", '{"_synthetic": true, "rows": []}'), []);
  assert.equal(checkFixture("fixtures/a.json", '{"rows": []}').length, 1);
  assert.equal(checkFixture("pkg/fixtures/deep/b.json", '{"_synthetic": "yes"}').length, 1);
  assert.equal(checkFixture("fixtures/c.json", "not json").length, 1);
  assert.deepEqual(checkFixture("src/config.json", "{}"), []);
  const repo = makeRepo();
  write(repo, "fixtures/ok.json", '{"_synthetic": true}\n');
  write(repo, "fixtures/bad.json", '{"rows": []}\n');
  const r = runCheck(repo, ["--tree", NT]);
  assert.equal(r.status, 1);
  assert.match(r.out, /fixture fixtures\/bad\.json fixture lacks top-level "_synthetic": true/);
  assert.ok(!r.out.includes("fixtures/ok.json"));
});

test("forbidden paths", () => {
  const bad = [
    "config/instance.json",
    "config/instance-home/x.yaml",
    "notes.private.md",
    ".env",
    "app/.env.local",
    "secrets/key.txt",
    "a/exports/x.csv",
    "backups/db.tar",
    ".cache/x",
    "data.sqlite",
    "db/x.sqlite3",
    "CLAUDE.local.md",
    ".claude/settings.local.json",
    ".claude/state/run.json",
    ".claude/runs/1.log",
    ".claude/.cc-writes/x",
    "node_modules/pkg/index.js",
    "data/Trekktabell-2026.txt",
    "tabell.csv",
    "x/TREKK.zip",
  ];
  for (const p of bad) assert.equal(checkPaths([p]).length, 1, p);
  const good = [
    "fixtures/demo.sqlite",
    "src/env.ts",
    "docs/tabell.md",
    "config/example.json",
    ".claude/settings.json",
    "pnpm-lock.yaml",
  ];
  assert.deepEqual(checkPaths(good, new Map([["pnpm-lock.yaml", 9e6]])), []);
  assert.equal(checkPaths(["big.bin"], new Map([["big.bin", 600 * 1024]]))[0].check, "size");

  const repo = makeRepo();
  write(repo, "app/.env.production", "X=1\n");
  write(repo, "big.txt", "a".repeat(600 * 1024));
  const r = runCheck(repo, ["--tree", NT]);
  assert.equal(r.status, 1);
  assert.match(r.out, /path app\/\.env\.production forbidden path \(\.env file\)/);
  assert.match(r.out, /size big\.txt file larger than 512 KiB/);
});

test("--tree skips symlinks, FIFOs and other non-regular files", () => {
  const repo = makeRepo();
  write(repo, "a.txt", "clean\n");
  symlinkSync("/dev/null", join(repo, ".bashrc")); // like the sandbox's /dev/null mounts
  execFileSync("mkfifo", [join(repo, "pipe")]); // reading this would block forever
  const r = runCheck(repo, ["--tree", NT]);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /PASS \(tree\)/);
});

test("pattern hits are redacted in output; --json and --quiet", () => {
  const repo = makeRepo();
  const ip = [10, randomInt(1, 250), randomInt(1, 250), 7].join(".");
  write(repo, "hosts.txt", `\nserver ${ip}\n`);
  const r = runCheck(repo, ["--tree", NT]);
  assert.equal(r.status, 1);
  assert.match(r.out, /public-check: ipv4 hosts\.txt:2 value 10\*\*\*7 \(column 8\)/);
  assert.ok(!r.out.includes(ip));
  const j = runCheck(repo, ["--tree", "--json", NT]);
  const parsed = JSON.parse(j.out);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.findings[0].check, "ipv4");
  const clean = makeRepo();
  write(clean, "a.txt", "ok\n");
  assert.equal(runCheck(clean, ["--tree", "--quiet", NT]).out.trim(), "");
});

test("gitleaks: missing binary and a reported leak both fail closed", () => {
  const repo = makeRepo();
  write(repo, "a.txt", "clean\n");
  const missing = runCheck(repo, ["--tree", NT], {
    env: scanEnv({ gitleaks: join(tempDir(), "nope") }),
  });
  assert.equal(missing.status, 1);
  assert.match(missing.out, /public-check: gitleaks: binary not found \(failing closed\)/);
  const leak = runCheck(repo, ["--tree", NT], { env: scanEnv({ gitleaks: fakeGitleaks(true) }) });
  assert.equal(leak.status, 1);
  assert.match(leak.out, /gitleaks: exit 1\n[\s\S]*REDACTED/);
});

const realGitleaks = join(homedir(), ".local", "bin", "gitleaks");
test("real gitleaks catches a generated AWS-style key and redacts it", {
  skip: !existsSync(realGitleaks),
}, () => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const key = "AKIA" + Array.from({ length: 16 }, () => alphabet[randomInt(32)]).join("");
  const repo = makeRepo();
  write(repo, "deploy/settings.ini", `[aws]\nregion = eu-north-1\naws_access_key_id = ${key}\n`);
  const r = runCheck(repo, ["--tree", NT], { env: scanEnv({ gitleaks: realGitleaks }) });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /gitleaks deploy\/settings\.ini:3 aws-access-token/);
  assert.ok(!r.out.includes(key.slice(4)), "key must be redacted");

  commitAll(repo, "Add settings");
  const range = runCheck(repo, ["--range", "HEAD", NT], {
    env: scanEnv({ gitleaks: realGitleaks }),
  });
  assert.match(
    range.out,
    /gitleaks deploy\/settings\.ini:3 aws-access-token in commit [0-9a-f]{10}/,
  );
  assert.ok(!range.out.includes(key.slice(4)));
});

test("usage errors exit 2", () => {
  const dir = tempDir();
  assert.equal(runCheck(dir, ["--tree", "--staged"]).status, 2);
  assert.equal(runCheck(dir, ["--bogus"]).status, 2);
  assert.equal(runCheck(dir, ["--message"]).status, 2);
  assert.equal(runCheck(dir, ["--tree", "--branch", "x"]).status, 2);
});
