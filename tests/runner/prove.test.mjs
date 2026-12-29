// pnpm test:prove with the real vitest and tsc on a synthetic module: the throwaway
// implementation, faults, the type signal, changed files, and what is refused.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { proveTests, readFaults } from "../../scripts/prove-tests.mjs";
import { commitAll, GIT_ENV, makeRepo, REPO, tempDir } from "../public-check/helpers.mjs";

// Own temp dir: runner tests in parallel processes run proofs too, and one test checks for leftovers.
process.env.TMPDIR = tempDir("pc-prove-");

const STUB =
  'export function half(n: number): number {\n  throw new Error("not implemented " + String(n));\n}\n';
const IMPL = "export function half(n: number): number {\n  return Math.floor(n / 2);\n}\n";
const TESTS = (extra = "") => `import { expect, it } from "vitest";
import { half } from "./index.js";
it("halves", () => { expect(half(4)).toBe(2); });
it("rounds down", () => { expect(half(5)).toBe(2); });
${extra}`;
const TSCONFIG = {
  compilerOptions: {
    target: "es2023",
    module: "nodenext",
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  },
  include: ["src/**/*.ts"],
};

const ESLINT = `import tseslint from "typescript-eslint";
export default [
  { ignores: ["node_modules"] },
  { files: ["**/*.ts"], languageOptions: { parser: tseslint.parser }, rules: { "no-var": "error" } },
];
`;

/** A repository with a base commit and the given later files; returns {dir, base}. */
function project(before, after) {
  const dir = makeRepo();
  put(dir, {
    ".gitignore": "node_modules\n.scratch/\n",
    "package.json": JSON.stringify({ name: "synthetic", private: true, type: "module" }),
    "tsconfig.json": JSON.stringify(TSCONFIG),
    "eslint.config.mjs": ESLINT,
    ...before,
  });
  symlinkSync(join(REPO, "node_modules"), join(dir, "node_modules"));
  const base = commitAll(dir, "base");
  put(dir, after);
  return { dir, base };
}
function put(dir, files) {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
}
const prove = ({ dir, base }) =>
  proveTests({ root: dir, base, env: { ...process.env, ...GIT_ENV } });
const faults = (...f) => ({ ".scratch/broken.json": JSON.stringify(f) });
const ROUND = { name: "rounds up", file: "src/index.ts", find: "Math.floor", replace: "Math.ceil" };
const SIGN = { name: "sign", file: "src/index.ts", find: "n / 2", replace: "-n / 2" };

describe("prove-tests", () => {
  test("new code: pass with the throwaway implementation, fail on the stubs", () => {
    const files = { "src/index.ts": STUB, "src/half.test.ts": TESTS() };
    const p = project({ "README.md": "x\n" }, files);
    const none = prove(p);
    assert.match(
      none.why,
      /2 tests do not pass on the existing code \(no throwaway implementation/,
    );
    put(p.dir, { ".scratch/impl/src/index.ts": IMPL });
    const r = prove(p);
    assert.equal(r.why, null);
    assert.match(r.summary, /^Proof: 2 tests in 1 files pass .*: 2 on the stubs, 0 on 0/);
    assert.ok(existsSync(join(p.dir, ".scratch")), "only the runner deletes it");
    assert.ok(!readdirSync(tmpdir()).some((d) => d.startsWith("prove-tests-")));

    assert.match(r.summary, /Slow \(over 1 s\): none\.$/);
    const wait = "await new Promise((done) => setTimeout(done, 1100));";
    const slow = `it("waits", async () => { ${wait} expect(half(4)).toBe(2); });\n`;
    put(p.dir, { "src/half.test.ts": TESTS(slow) });
    assert.match(
      prove(p).summary,
      /Slow \(over 1 s\): src\/half\.test\.ts > .*waits \(1\.\d s\)\.$/,
    );

    const wrong = 'it("wrong", () => { expect(half(5)).toBe(3); });\n';
    put(p.dir, { "src/half.test.ts": TESTS(wrong) });
    assert.match(prove(p).why, /1 tests do not pass with the throwaway .* > wrong/);
  });

  test("existing code: every new test needs a fault that makes it fail", () => {
    const p = project({ "src/index.ts": IMPL }, { "src/half.test.ts": TESTS() });
    assert.match(prove(p).why, /2 tests never fail on the stubs or a fault/);
    put(p.dir, faults(ROUND));
    assert.match(prove(p).why, /1 tests never fail .* > halves$/);
    put(p.dir, faults(ROUND, SIGN));
    const r = prove(p);
    assert.equal(r.why, null);
    assert.match(r.summary, /0 on the stubs, 2 on 2 deliberate faults/);
    const idle = { ...SIGN, name: "idle", find: "half(n", replace: "half( n" };
    put(p.dir, faults(ROUND, SIGN, idle));
    assert.match(prove(p).why, /no test notices these faults: idle/);
    put(p.dir, faults({ ...ROUND, name: "syntax", replace: "((" }));
    assert.match(prove(p).why, /"syntax" stops src\/half\.test\.ts from loading/);
    put(p.dir, faults({ ...ROUND, find: "n" }));
    assert.match(prove(p).why, /must occur exactly once in src\/index\.ts/);
  });

  test("a type-only change: the failing type check is the signal (T036)", () => {
    const type = (q) => `export type Row = { readonly steps${q}: readonly number[] };\n`;
    const body = 'import { expect, it } from "vitest";\nimport type { Row } from "./types.js";\n';
    const read = (e) =>
      `${body}it("reads", () => { const r: Row = { steps: [1] }; expect(${e}).toBe(1); });\n`;
    const p = project(
      { "src/types.ts": type("?"), "src/row.test.ts": read("r.steps?.length") },
      { "src/types.ts": type(""), "src/row.test.ts": read("r.steps.length") },
    );
    assert.match(prove(p).why, /row\.test\.ts \(changed, but none of its tests is shown to fail\)/);
    const opt = { name: "optional", file: "src/types.ts", find: "steps:", replace: "steps?:" };
    put(p.dir, faults({ ...opt, signal: "types" }));
    const r = prove(p);
    assert.equal(r.why, null);
    assert.match(r.summary, /1 by the type check only/);
  });

  test("a changed file: old tests need no proof, new ones do", () => {
    const more = 'it("halves zero", () => { expect(half(0)).toBe(0); });\n';
    const p = project(
      { "src/index.ts": IMPL, "src/half.test.ts": TESTS() },
      { "src/half.test.ts": TESTS(more), ...faults(ROUND) },
    );
    assert.match(prove(p).why, /1 tests never fail .* > halves zero$/);
    put(p.dir, faults({ ...ROUND, name: "off by one", find: "n / 2)", replace: "n / 2) + 1" }));
    assert.equal(prove(p).why, null);
    const one = {
      ...ROUND,
      name: "zero",
      find: "return ",
      replace: "if (n === 0) return 1;\n  return ",
    };
    put(p.dir, faults(one));
    assert.match(prove(p).summary, /Not checked \(names that existed before\): 2\./);
  });

  test("a test that was skipped before is left alone; a new skipped test is refused", () => {
    const skip = (name) => `it.skip("${name}", () => { expect(half(8)).toBe(4); });\n`;
    const p = project(
      { "src/index.ts": IMPL, "src/half.test.ts": TESTS(skip("old")) },
      { "src/half.test.ts": TESTS(`${skip("old")}// changed\n`), ...faults(ROUND) },
    );
    assert.equal(prove(p).why, null);
    put(p.dir, { "src/half.test.ts": TESTS(skip("old") + skip("new")) });
    assert.match(prove(p).why, /1 tests do not pass .* > new \(skipped\)/);
  });

  test("the scratch area may change implementation files only", () => {
    const p = project({ "src/index.ts": IMPL }, { "src/half.test.ts": TESTS() });
    put(p.dir, { ".scratch/impl/src/half.test.ts": "//\n" });
    assert.match(prove(p).why, /may hold implementation files only: src\/half\.test\.ts/);
    for (const file of [
      "tests/helpers/x.ts",
      "src/../scripts/x.ts",
      "src/half.test.ts",
      "src/deployment/x.service",
    ]) {
      put(p.dir, faults({ ...ROUND, file }));
      assert.throws(() => readFaults(p.dir), /only implementation files may be broken/);
    }
    const unit = { ...ROUND, file: "src/deployment/systemd/x.service" };
    put(p.dir, faults(unit));
    assert.deepEqual(readFaults(p.dir), [unit]);
  });

  test("lint and all tests hold with the implementation; a test broken before does not count", () => {
    const list = 'import { expect, it } from "vitest";\nimport * as all from "./index.js";\n';
    const names = (all) =>
      `${list}it("lists", () => { expect(Object.keys(all)).toEqual(${JSON.stringify(all)}); });\n`;
    const A = "export const a = 1;\n";
    const already =
      'import { it } from "vitest";\nit("was red", () => { throw new Error("x"); });\n';
    const before = {
      "src/index.ts": A,
      "src/list.test.ts": names(["a"]),
      "src/red.test.ts": already,
    };
    const files = { "src/index.ts": A + STUB, "src/half.test.ts": TESTS() };
    const p = project(before, { ...files, ".scratch/impl/src/index.ts": A + IMPL });
    const old = prove(p).why; // an approved test in a file that the task did not change
    assert.match(
      old,
      /^1 tests fail with the throwaway .*all tests run: src\/list\.test\.ts > lists$/,
    );

    const q = project({ ...before, "src/list.test.ts": names(["a", "half"]) }, files);
    put(q.dir, { ".scratch/impl/src/index.ts": `${A}${IMPL}export var x = 1;\n` });
    assert.match(
      prove(q).why,
      /^lint fails with the throwaway implementation: src\/index\.ts; .*no-var/,
    );
    put(q.dir, { ".scratch/impl/src/index.ts": A + IMPL });
    assert.equal(prove(q).why, null); // red.test.ts fails on the base commit too
  });
});
