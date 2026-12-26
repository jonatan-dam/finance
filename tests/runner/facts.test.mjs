// The fact step without the owner (scripts/facts.mjs): what merges by itself, the second blind check,
// what is kept, and the moments of a check (due, before the spec gate, before a task starts).
// Fake claude, gh, pnpm and bwrap; git is real; synthetic facts only.

import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { agree, changeKind, comparable, parts } from "../../scripts/facts.mjs";
import { gateEntry, ghMerge, git, inboxLines, jsonResult } from "./helpers.mjs";
import { makeRunnerRepo, phaseEntry, runTask, state } from "./helpers.mjs";
import { tempDir } from "../public-check/helpers.mjs";

const T = { id: "T001", slug: "money-helper", type: "feature", risk: "money" };
const FACTS = "data/facts.json";
const TAX = "data/tax/2027.json";
const LOG = "docs/facts-log.md";
const LOG0 = "# Facts log\n\nSynthetic.\n";
const fact = (id, more = {}) => ({
  id,
  value: "1.0",
  unit: "percent",
  status: "current",
  label: "V",
  checked_on: "2026-11-01",
  next_check: "2026-12-01",
  notes: "",
  ...more,
});
const unknown = (id, more = {}) =>
  fact(id, { value: "unknown", status: "unknown", label: "?", next_check: null, ...more });
const later = { checked_on: "2026-12-06", next_check: "2027-03-01" };
const json = (x) => `${JSON.stringify({ _synthetic: true, ...x }, null, 2)}\n`;
const doc = (...facts) => json({ facts });
const tax = (rate, b, next) =>
  json({
    label: "V",
    next_check: next,
    a: { rate: { value: rate, label: "V" } },
    b: [{ value: b, label: "V" }],
  });

function repo(facts, more = {}) {
  const { dir, origin } = makeRunnerRepo([T]);
  for (const [f, text] of Object.entries({ [FACTS]: doc(...facts), [LOG]: LOG0, ...more })) {
    mkdirSync(join(dir, f, ".."), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", "synthetic facts"]);
  git(dir, ["push", "-q", "origin", "main"]);
  return { dir, origin };
}
const USE = { "src/core/use.ts": 'export const id = "x.a";\n' };
const DATE = "facts-2026-12-06";
/** A facts session that leaves these files behind. */
const session = (name, files, entry = `${LOG0}- synthetic entry\n`) => ({
  match: `-n ${name}( |$)`,
  stdout: jsonResult("checked"),
  actions: Object.entries({ ...files, [LOG]: entry }).map((write) => ({ write })),
});
const auto = (dir, claude, args = [], more = {}) =>
  runTask(dir, ["facts", "--auto", ...args], { script: { claude, gh: ghMerge(), ...more } });
const claudes = (r) => r.calls.filter((c) => c.bin === "claude");
const prompts = (r) => claudes(r).map((c) => c.argv.at(-1));
const merged = (r) => r.calls.some((c) => c.bin === "gh" && c.argv[1] === "merge");
/** A file on the branch that was pushed; the facts by id. */
const pushed = (origin, f = FACTS) => {
  const text = git(origin, ["show", `facts/2026-12-06:${f}`]);
  return f === FACTS ? Object.fromEntries(JSON.parse(text).facts.map((x) => [x.id, x])) : text;
};
const factState = (dir) => JSON.parse(readFileSync(join(dir, ".claude/state/facts.json"), "utf8"));
const questions = (dir) => inboxLines(dir).filter((l) => / question /.test(l));

describe("two readings in other words", () => {
  const one = "At most 5 times income, from 2026-01-01.";
  const two = "From 2026-01-01: no more than 5 times income.";
  const words = (value, more = {}) => fact("x.a", { value, unit: null, ...later, ...more });
  test("may be compared by meaning only when numbers and other fields are the same", () => {
    assert.equal(comparable(words(one), words(two)), true);
    for (const [a, b] of [
      [words(one), words(two.replace("5", "6"))],
      [words(one), words(two.replace("5 times", "times"))],
      [words(one), words(two.replace("01-01", "01-02"))],
      [words(one), words(two, { label: "L" })],
      [words(one, { label: "L" }), words(two)],
      [words(one), words(two, { unit: "factor" })],
      [words(one), words(two, { status: "superseded" })],
      [words(one), words("unknown")],
      [words("unknown"), words("not known")],
      [words(1), words("1")],
      [words(one)],
    ])
      assert.equal(comparable(a, b), false, JSON.stringify([a, b]));
  });

  const old = fact("x.a", { value: "At most 4 times income.", unit: null });
  const compare = (answers) => ({
    ...gateEntry({ id: "x" }, "fact", answers),
    match: "-n facts-fact( |$)",
  });
  const run = async (second, reviewer) => {
    const { dir, origin } = repo([old]);
    const r = await auto(dir, [
      session(DATE, { [FACTS]: doc(words(one)) }),
      session(`${DATE}-second`, { [FACTS]: doc(words(second)) }),
      ...reviewer,
    ]);
    assert.equal(r.code, 0, r.err);
    const reviews = claudes(r).filter((c) => c.argv.at(-1) === "/compare-facts facts");
    return { dir, value: pushed(origin)["x.a"].value, reviews };
  };
  test("the same meaning: the first reading is taken and both are listed", async () => {
    const { dir, value, reviews } = await run(two, [compare()]);
    assert.equal(value, one);
    assert.equal(reviews.length, 1);
    assert.match(reviews[0].env.FINANCE_CHECKLIST, /F1 \(blocking/);
    assert.equal(reviews[0].env.FINANCE_PHASE, "gate"); // the stop hook asks no hand-off of it
    for (const t of [one, two]) assert.ok(reviews[0].env.FINANCE_EVIDENCE.includes(`  > ${t}`));
    assert.deepEqual(questions(dir), []);
    const listed = inboxLines(dir).find((l) => /other words/.test(l));
    assert.ok(listed.includes(one) && listed.includes(two));
  });
  test("another meaning, or no usable answer: the old value stays, with a question", async () => {
    const none = { ...compare(), stream: undefined, stdout: jsonResult("I cannot say") };
    for (const reviewer of [[compare({ F4: "no | must against may" })], [none, none]]) {
      const { dir, value } = await run(two, reviewer);
      assert.equal(value, old.value);
      assert.equal(questions(dir).length, 1);
    }
  });
  test("other numbers: no reviewer is asked", async () => {
    const { dir, value, reviews } = await run(two.replace("5", "6"), []);
    assert.equal(value, old.value);
    assert.equal(reviews.length, 0);
    assert.equal(questions(dir).length, 1);
  });
});

describe("what kind of change it is", () => {
  const a = fact("x.a");
  for (const [name, now, kind] of [
    ["nothing", {}, null],
    ["dates and notes", { ...later, notes: "read again" }, "note"],
    ["another source page", { source: { url: "https://example.invalid/" } }, "note"],
    ["a lower label", { label: "L" }, "note"],
    ["a value", { value: "1.1" }, "value"],
    ["a unit", { unit: "factor" }, "value"],
    ["a status", { status: "superseded" }, "value"],
    ["a period", { applies_to: "2026-12-31" }, "value"],
  ])
    test(name, () => assert.equal(changeKind(a, { ...a, ...now }), kind));
  test("a higher label", () =>
    assert.equal(changeKind(fact("x", { label: "L" }), fact("x")), "value"));
  test("agreement needs the same value and a primary source, twice", () => {
    const low = { ...a, label: "L" };
    assert.equal(agree(a, { ...a, ...later }), true);
    for (const [x, y] of [[a, { ...a, value: "1.1" }], [low, low], [a, low], [low, a], [a]])
      assert.equal(agree(x, y), false);
  });
  test("a tax file is judged value by value", () => {
    const p = parts(TAX, JSON.parse(tax("1.0", 2, "2027-06-01")));
    assert.deepEqual([...p.keys()], [`${TAX}#a.rate`, `${TAX}#b.0`, `${TAX}#rest`]);
  });
});

describe("facts --auto on main", () => {
  test("only dates, notes or a lower label: merged after one session, no question", async () => {
    const { dir, origin } = repo([fact("x.a"), fact("x.b")]);
    const now = doc(fact("x.a", later), fact("x.b", { ...later, label: "L" }));
    const r = await auto(dir, [session(DATE, { [FACTS]: now })]);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(prompts(r), ["/reverify-facts x.a x.b"]);
    assert.ok(merged(r));
    assert.deepEqual(r.asked, []);
    assert.equal(pushed(origin)["x.b"].label, "L");
    assert.deepEqual(questions(dir), []);
  });

  test("a changed value merges when a second session reads the same; code that uses it is noted", async () => {
    const { dir, origin } = repo([fact("x.a"), fact("x.b")], USE);
    const now = doc(fact("x.a", { ...later, value: "1.5" }), fact("x.b", later));
    const other = doc(fact("x.a", { value: "1.5", notes: "other words" }), fact("x.b"));
    const r = await auto(dir, [
      session(DATE, { [FACTS]: now }),
      session(`${DATE}-second`, { [FACTS]: other }),
    ]);
    assert.equal(r.code, 0, r.err);
    assert.equal(prompts(r)[1], "/reverify-facts x.a", "only the changed fact again");
    assert.ok(merged(r));
    assert.deepEqual(pushed(origin)["x.a"], fact("x.a", { ...later, value: "1.5" }));
    assert.equal(pushed(origin)["x.b"].next_check, later.next_check);
    assert.deepEqual(factState(dir).changed["x.a"].files, ["src/core/use.ts"]);
    assert.deepEqual(questions(dir), []);
  });

  test("the second session does not see the first answer", async () => {
    const { dir } = repo([fact("x.a")]);
    const first = session(DATE, { [FACTS]: doc(fact("x.a", { value: "1.5" })) });
    // It changes nothing, so what it leaves is what it was given.
    const second = { match: `-n ${DATE}-second`, stdout: jsonResult("checked") };
    const r = await auto(dir, [first, second]);
    assert.equal(r.code, 0, r.err);
    assert.match(questions(dir)[0], /read "1\.5" \[V\], a second check read "1\.0" \[V\]/);
  });

  for (const [name, second] of [
    ["another value", { value: "1.6" }],
    ["the same value without a primary source", { value: "1.5", label: "L" }],
  ])
    test(`second check with ${name}: the old value stays, with one question`, async () => {
      const { dir, origin } = repo([fact("x.a"), fact("x.b")]);
      const now = doc(fact("x.a", { ...later, value: "1.5" }), fact("x.b", later));
      const r = await auto(dir, [
        session(DATE, { [FACTS]: now }),
        session(`${DATE}-second`, { [FACTS]: doc(fact("x.a", second), fact("x.b")) }),
      ]);
      assert.equal(r.code, 0, r.err);
      assert.deepEqual(pushed(origin)["x.a"], fact("x.a"));
      assert.equal(pushed(origin)["x.b"].next_check, later.next_check, "the rest is merged");
      assert.match(pushed(origin, LOG), /synthetic entry\n- x\.a: not confirmed/);
      assert.equal(questions(dir).length, 1);
      assert.match(questions(dir)[0], /fact x\.a: .*Recommended: keep it/);
      assert.deepEqual(factState(dir).changed, {});
      const again = await auto(dir, []);
      assert.deepEqual(
        prompts(again).filter((p) => p.includes("x.a")),
        [],
        "not tried again yet",
      );
    });

  test("a new value that is not from a primary source gets no second session", async () => {
    const { dir } = repo([unknown("x.a")]);
    const now = doc(unknown("x.a", { value: "5", label: "L" }));
    const r = await auto(dir, [session(DATE, { [FACTS]: now })], ["x.a"]);
    assert.equal(r.code, 0, r.err);
    assert.equal(claudes(r).length, 1);
    assert.match(questions(dir)[0], /not from a primary source; the old value "unknown" \[\?\]/);
  });

  test("still unknown: the label stays, and it waits for its next check date", async () => {
    const { dir, origin } = repo([unknown("x.a", { next_check: "2026-12-01" })]);
    const r = await auto(dir, [session(DATE, { [FACTS]: doc(unknown("x.a", later)) })]);
    assert.equal(r.code, 0, r.err);
    assert.equal(pushed(origin)["x.a"].label, "?");
    assert.deepEqual(questions(dir), []);
    assert.deepEqual(factState(dir).tried["x.a"], { at: "2026-12-06", next: "2027-03-01" });
  });

  test("a tax file: a confirmed value is taken, one that is not goes back", async () => {
    const { dir, origin } = repo([], { [TAX]: tax("1.0", 2, "2026-12-01") });
    const r = await auto(dir, [
      session(DATE, { [TAX]: tax("1.5", 3, "2027-06-01") }),
      session(`${DATE}-second`, { [TAX]: tax("1.5", 4, "2027-06-01") }),
    ]);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(prompts(r), [`/reverify-facts ${TAX}`, `/reverify-facts ${TAX}`]);
    assert.equal(pushed(origin, TAX), tax("1.5", 2, "2027-06-01"));
    assert.deepEqual(factState(dir).changed[`${TAX}#a.rate`].files, ["src/tax"]);
  });

  for (const [name, files, entry, why] of [
    ["adds a fact", { [FACTS]: doc(fact("x.a"), fact("x.c")) }, undefined, /added or removed/],
    ["removes a fact", { [FACTS]: doc() }, undefined, /added or removed/],
    ["changes old log entries", {}, "# Empty\n", /changed old entries/],
    ["leaves broken JSON", { [FACTS]: "{" }, undefined, /not valid JSON/],
    ["changes another file", { "src/core/x.ts": "1;\n" }, undefined, /other files: src\/core/],
  ])
    test(`a session that ${name} is refused, with a clean tree`, async () => {
      const { dir } = repo([fact("x.a")]);
      const r = await auto(dir, [session(DATE, files, entry)]);
      assert.equal(r.code, 1);
      assert.match(r.err, why);
      assert.equal(git(dir, ["status", "--porcelain"]), "");
      assert.ok(!merged(r));
    });

  test("a session that makes a commit is refused, and the commit is undone", async () => {
    const { dir } = repo([fact("x.a")]);
    const s = session(DATE, { [FACTS]: doc(fact("x.a", later)) });
    const r = await auto(dir, [{ ...s, actions: [...s.actions, { commit: "synthetic" }] }]);
    assert.equal(r.code, 1);
    assert.match(r.err, /made a commit/);
    assert.equal(git(dir, ["rev-parse", "HEAD"]), git(dir, ["rev-parse", "main"]));
  });

  test("main moves during the checks: merged in, tested again, and only that commit merges", async () => {
    const { dir, origin } = repo([fact("x.a")]);
    let moved = false;
    const onSleep = () => {
      if (moved) return;
      moved = true;
      const other = tempDir("rn-other-");
      git(other, ["clone", "-q", origin, "."]);
      git(other, ["config", "user.name", "Test Owner"]);
      git(other, ["config", "user.email", git(dir, ["config", "user.email"]).trim()]);
      writeFileSync(join(other, "other.txt"), "a\n");
      git(other, ["add", "-A"]);
      git(other, ["commit", "-q", "-m", "synthetic other"]);
      git(other, ["push", "-q", "origin", "main"]);
    };
    const pending = { match: "^pr checks", exit: 8 };
    const [view, create, checks, merge] = ghMerge();
    const script = {
      claude: [session(DATE, { [FACTS]: doc(fact("x.a", later)) })],
      gh: [view, create, pending, pending, checks, merge],
    };
    const r = await runTask(dir, ["facts", "--auto"], { script, onSleep });
    assert.equal(r.code, 0, r.err);
    assert.equal(pushed(origin, "other.txt"), "a\n");
    const merges = r.calls.filter((c) => c.bin === "gh" && c.argv[1] === "merge");
    assert.equal(merges.length, 1);
    const tested = git(origin, ["rev-parse", "facts/2026-12-06"]).trim();
    assert.deepEqual(merges[0].argv.slice(-2), ["--match-head-commit", tested]);
  });

  test("pnpm check fails with the new value: nothing is pushed, main keeps the old one", async () => {
    const { dir } = repo([fact("x.a")]);
    const now = { [FACTS]: doc(fact("x.a", { ...later, value: "1.5" })) };
    const claude = [session(DATE, now), session(`${DATE}-second`, now)];
    const r = await auto(dir, claude, [], { pnpm: [{ match: "test$", exit: 1, repeat: true }] });
    assert.equal(r.code, 0, r.err);
    assert.ok(!r.calls.some((c) => c.bin === "gh" && c.argv[1] === "create"));
    assert.match(questions(dir)[0], /main keeps the old ones/);
    assert.match(readFileSync(join(dir, FACTS), "utf8"), /"1\.0"/);
    assert.deepEqual(factState(dir).changed, {});
  });
});

describe("the fact step of an unattended task", () => {
  const spec = (facts) => ({
    match: "-n T001-spec",
    stdout: jsonResult(),
    actions: [
      { write: ["src/core/SPEC.md", "# Spec\n\n## Acceptance criteria\n\n- [ ] uses x.new\n"] },
      { write: [FACTS, doc(...facts)] },
      { commit: "T001: spec" },
    ],
  });
  const next = (dir, claude) =>
    runTask(dir, ["next", "--auto", "--id", "T001", "--once"], {
      script: { claude, gh: ghMerge() },
    });

  test("an unknown fact that the spec adds is checked on the branch, before the gate", async () => {
    const { dir } = repo([]);
    assert.equal((await next(dir, [spec([unknown("x.new")])])).code, 0);
    const now = { [FACTS]: doc(fact("x.new", later)) };
    const r = await next(dir, [
      session("T001-facts", now),
      session("T001-facts-second", now),
      gateEntry(T, "spec"),
    ]);
    assert.equal(r.code, 0, r.err);
    assert.match(claudes(r)[2].env.FINANCE_EVIDENCE, /fact x\.new .*confirmed by two checks/);
    assert.match(git(dir, ["show", `task/T001-money-helper:${FACTS}`]), /"label": "V"/);
    assert.equal(state(dir).T001.phase, "tests");
  });

  test("an unknown fact on main is checked when the spec cites it, others are not", async () => {
    const old = [unknown("x.new"), unknown("x.other"), unknown("x.new.longer")];
    const { dir } = repo(old);
    await next(dir, [spec(old)]);
    const r = await next(dir, [session("T001-facts", {}), gateEntry(T, "spec")]);
    assert.equal(r.code, 0, r.err);
    assert.equal(prompts(r)[0], "/reverify-facts x.new");
    assert.match(claudes(r)[1].env.FINANCE_EVIDENCE, /fact x\.new .*still unknown/);
  });

  test("two checks that disagree set the task aside; unblock goes on without a new one", async () => {
    const { dir } = repo([]);
    await next(dir, [spec([unknown("x.new")])]);
    const r = await next(dir, [
      session("T001-facts", { [FACTS]: doc(fact("x.new")) }),
      session("T001-facts-second", { [FACTS]: doc(fact("x.new", { value: "2" })) }),
    ]);
    assert.equal(r.code, 1);
    assert.match(state(dir).T001.blocked, /waiting for you: fact x\.new/);
    assert.equal((await runTask(dir, ["unblock", "T001"])).code, 0);
    const on = await next(dir, [gateEntry(T, "spec")]);
    assert.equal(on.code, 0, on.err);
    assert.equal(state(dir).T001.phase, "tests");
  });

  test("a spec session that writes another task's file has to undo that", async () => {
    const { dir } = repo([]);
    const s = spec([]);
    const other = { write: ["docs/tasks/T002-other-part.md", "# x\n"] };
    const again = { match: "-n T001-spec", stdout: jsonResult() };
    const r = await next(dir, [{ ...s, actions: [other, ...s.actions] }, again]);
    assert.equal(r.code, 1);
    assert.match(claudes(r)[1].env.FINANCE_RESTART_WHY, /files of other tasks: .*T002-other-part/);
  });

  test("a spec session that gives a fact a value itself is sent back", async () => {
    const { dir } = repo([unknown("x.new")]);
    await next(dir, [spec([fact("x.new")])]);
    const r = await next(dir, []);
    assert.equal(r.code, 0, r.err);
    assert.equal(state(dir).T001.phase, "spec");
    assert.match(state(dir).T001.why.spec, /x\.new got a value or a higher label/);
  });

  test("an overdue fact that the task relies on is checked on main before it starts", async () => {
    const { dir, origin } = repo([fact("x.a"), fact("x.b")], USE);
    const now = { [FACTS]: doc(fact("x.a", later), fact("x.b")) };
    const r = await next(dir, [session(DATE, now), phaseEntry(T, "spec")]);
    assert.equal(prompts(r)[0], "/reverify-facts x.a", "x.b is due but not used");
    assert.match(claudes(r)[1].argv.join(" "), /-n T001-spec/);
    assert.equal(pushed(origin)["x.a"].next_check, later.next_check);
  });
});
