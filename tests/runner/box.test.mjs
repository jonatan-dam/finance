// The box for checks (scripts/box.mjs). The tests that need a working bwrap are skipped where the
// machine does not allow one (such as inside the AI sandbox); BOX_REQUIRED=1 makes that a failure.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { describe, test } from "node:test";
import { boxed, boxProblem, findCommand } from "../../scripts/box.mjs";
import { REPO, ROLES } from "./helpers.mjs";
import { tempDir } from "../public-check/helpers.mjs";

/** A home folder with synthetic login files and a repository in it. */
function machine() {
  const home = tempDir("box-home-");
  const root = join(home, "code", "repo");
  const put = (p, text = "synthetic") => {
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, text);
  };
  for (const f of [
    ".ssh/id_test",
    ".claude/login.json",
    ".config/gh/hosts.yml",
    "private/terms.txt",
  ])
    put(join(home, f));
  for (const f of ["src/a.txt", ".git/config", ".claude/state/tasks.json", "secrets/s.txt", ".env"])
    put(join(root, f));
  const env = { ...process.env, HOME: home, SECRET_TOKEN: "synthetic", LANG: "C" };
  return { home, root, box: { root, env } };
}
const why = boxProblem(machine().box);
const skip = why && process.env.BOX_REQUIRED !== "1" ? `no box here: ${why}` : false;
const inBox = (box, code) => {
  const c = boxed(box, process.execPath, ["-e", code]);
  return spawnSync(c.bin, c.args, { env: c.env, encoding: "utf8", timeout: 30_000 });
};

describe("box: the command", () => {
  test("no network, no environment, no home folder, only the listed folders", () => {
    const { home, root, box } = machine();
    const c = boxed({ ...box, write: ["/tmp/copy"], extraEnv: { X: "1" } }, "git", ["status"]);
    const line = c.args.join(" ");
    assert.equal(c.bin, "bwrap");
    assert.match(line, /^--unshare-all --die-with-parent --new-session /);
    assert.ok(line.endsWith(`--chdir ${root} -- ${findCommand("git", process.env.PATH)} status`));
    for (const part of [`--tmpfs ${home}`, `--bind ${root} ${root}`, "--bind /tmp/copy /tmp/copy"])
      assert.ok(line.includes(part), part);
    assert.ok(line.includes(`--ro-bind ${root}/.git ${root}/.git`));
    assert.ok(
      line.includes(`--tmpfs ${root}/.claude/state`) && line.includes(`--tmpfs ${root}/secrets`),
    );
    assert.ok(line.includes(`--ro-bind /dev/null ${root}/.env`));
    assert.doesNotMatch(line, /share-net|\.ssh|\/mnt|private/);
    const names = Object.keys(c.env).sort();
    assert.deepEqual(
      names.filter((k) => !/^(CI|TERM|TZ|LC_\w+|NO_COLOR|FORCE_COLOR)$/.test(k)),
      ["HOME", "LANG", "PATH", "TMPDIR", "X"],
    );
  });

  test("a command that does not exist is an error, not a run outside the box", () => {
    assert.throws(() => boxed(machine().box, "no-such-command", []), /was not found/);
    assert.match(boxProblem({ ...machine().box, bwrap: "/no/such/bwrap" }), /ENOENT/);
  });

  test("every step of pnpm check runs in the unattended run too, once", () => {
    const { scripts } = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
    const all = scripts.check.split(" && ").map((s) => s.replace("pnpm -s ", ""));
    const { box_checks: inside, host_checks: outside } = ROLES.runner.auto;
    assert.deepEqual([...inside, ...outside], all);
    assert.deepEqual(outside, ["secrets:scan", "public:check"]);
  });
});

describe("box: what a check can reach", { skip }, () => {
  test("login files, private files and runner state do not exist; the repository does", () => {
    const { home, root, box } = machine();
    const read = (f) =>
      inBox(box, `process.stdout.write(require("fs").readFileSync(${JSON.stringify(f)}, "utf8"))`);
    assert.equal(read(join(root, "src/a.txt")).stdout, "synthetic");
    const hidden = [
      `${home}/.ssh/id_test`,
      `${home}/.claude/login.json`,
      `${home}/.config/gh/hosts.yml`,
      `${home}/private/terms.txt`,
      `${root}/.claude/state/tasks.json`,
      `${root}/secrets/s.txt`,
    ];
    for (const f of hidden) assert.match(read(f).stderr, /ENOENT/, f);
    assert.doesNotMatch(read(`${root}/.env`).stdout, /synthetic/);
    assert.equal(
      inBox(box, "process.stdout.write(String(process.env.SECRET_TOKEN))").stdout,
      "undefined",
    );
  });

  test("the working tree can be written, git's files cannot", () => {
    const { root, box } = machine();
    const write = (f) =>
      inBox(box, `require("fs").writeFileSync(${JSON.stringify(join(root, f))}, "new")`).status;
    assert.equal(write("src/b.txt"), 0);
    assert.notEqual(write(".git/config"), 0);
  });

  test("no way out: not to a server on this machine, not to the internet; its own localhost works", async () => {
    const { box } = machine();
    const connect = (port, host) =>
      `const s = require("net").connect(${port}, "${host}"); s.on("connect", () => process.exit(0)); ` +
      `s.on("error", () => process.exit(3)); setTimeout(() => process.exit(4), 3000);`;
    const server = createServer().listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    try {
      assert.equal(inBox(box, connect(server.address().port, "127.0.0.1")).status, 3);
    } finally {
      server.close();
    }
    assert.notEqual(inBox(box, connect(443, "192.0.2.1")).status, 0);
    const own =
      `const n = require("net"); const s = n.createServer().listen(0, "127.0.0.1", () => ` +
      `n.connect(s.address().port, "127.0.0.1").on("connect", () => process.exit(0)));`;
    assert.equal(inBox(box, own).status, 0);
  });
});
