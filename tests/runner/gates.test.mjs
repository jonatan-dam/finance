// The fixed checklists (scripts/gates.mjs): shape, reading the answers, and what they mean.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { checklistProblem, checklistText, judge, loadChecklists } from "../../scripts/gates.mjs";
import { ownerLines, readAnswers } from "../../scripts/gates.mjs";
import { REPO, ROLES } from "./helpers.mjs";
import { tempDir } from "../public-check/helpers.mjs";

const MAX = ROLES.runner.auto.checklist_max;
const LISTS = loadChecklists(REPO, MAX);
const item = (id, weight = "blocking", to = ["spec"]) => ({
  id,
  question: "Is it so?",
  evidence: "a line",
  weight,
  to,
});
const three = [item("A1"), item("A2", "blocking", ["tests", "spec"]), item("A3", "minor")];
const good = "VERDICT: PASS\nA1 | yes | x.md:1\nA2 | yes | x.md:2\nA3 | yes | x.md:3";

describe("checklists", () => {
  test("the project's lists: the sizes the owner saw, and at most ten items", () => {
    const sizes = Object.entries(LISTS).filter(([k]) => k !== "$comment");
    assert.deepEqual(
      sizes.map(([k, v]) => [k, v.length]),
      [
        ["spec", 10],
        ["tests", 9],
        ["plan", 8],
        ["merge", 8],
        ["dispute", 2],
        ["fact", 4],
      ],
    );
    assert.equal(MAX, 10);
  });

  test("blocking are only the items whose no means wrong work or a decision for the owner", () => {
    const minor = (k) => LISTS[k].filter((i) => i.weight === "minor").map((i) => i.id);
    assert.deepEqual(minor("spec"), []);
    assert.deepEqual(minor("tests"), ["T3", "T4", "T5"]);
    assert.deepEqual(minor("plan"), ["P6", "P7", "P8"]);
    assert.deepEqual(minor("merge"), ["M6", "M7", "M8"]);
  });

  test("a list with more than ten items, or an item that cannot be judged, is refused", () => {
    const wide = Array.from({ length: 11 }, (_, i) => item(`Z${i + 1}`));
    assert.match(
      checklistProblem({ ...LISTS, spec: wide }, MAX),
      /spec checklist has 11 items \(at most 10\)/,
    );
    assert.equal(checklistProblem({ ...LISTS, spec: wide.slice(0, 10) }, MAX), null);
    const bad = (change) =>
      checklistProblem({ ...LISTS, spec: [{ ...item("Z1"), ...change }] }, MAX);
    assert.match(bad({ weight: "maybe" }), /weight must be blocking or minor/);
    assert.match(bad({ to: ["nowhere"] }), /"to" must name/);
    assert.match(bad({ to: [] }), /"to" must name/);
    assert.match(bad({ question: "It is so" }), /no question/);
    assert.match(bad({ evidence: "" }), /no evidence/);
    assert.match(bad({ id: "T1" }), /used twice/);
    assert.match(
      checklistProblem({ ...LISTS, merge: [] }, MAX),
      /merge checklist is missing or empty/,
    );
    assert.throws(() => loadChecklists(tempDir("no-lists-"), MAX), /cannot be read/);
  });

  test("the reviewer sees every item with its evidence, weight and targets", () => {
    const text = checklistText(LISTS.plan);
    for (const i of LISTS.plan) assert.ok(text.includes(i.question) && text.includes(i.evidence));
    assert.match(text, /^P5 \(blocking; a no goes to: tests or spec or plan\)/m);
  });
});

describe("answers", () => {
  test("all yes with evidence passes", () => {
    const j = judge(three, good, "PASS");
    assert.deepEqual([j.pass, j.unusable, j.reasons, j.minor], [true, false, [], []]);
  });

  test("one blocking no is BLOCK, whatever the verdict line says", () => {
    const j = judge(three, good.replace("A2 | yes | x.md:2", "A2 | no | x.md:9 is wrong"), "PASS");
    assert.equal(j.pass, false);
    assert.deepEqual(j.to, ["tests"]);
    assert.match(j.reasons[0], /^A2 \(Is it so\?\) No: x\.md:9 is wrong$/);
  });

  test("a yes without evidence, and an item without an answer, count as no", () => {
    for (const nothing of ["", " ", "none", "n/a", "-", "Yes.", "No evidence"]) {
      const j = judge(three, good.replace("x.md:1", nothing), "PASS");
      assert.equal(j.pass, false, nothing);
      assert.match(j.reasons[0], /^A1 .*without evidence/);
    }
    const j = judge(three, good.replace(/^A1.*\n/m, ""), "PASS");
    assert.match(j.reasons[0], /^A1 .*no answer/);
  });

  test("a minor no never blocks", () => {
    const j = judge(three, good.replace("A3 | yes", "A3 | no"), "PASS");
    assert.equal(j.pass, true);
    assert.match(j.minor[0], /^A3 /);
  });

  test("a target counts only if the item lists it; the first one is the default", () => {
    const to = (a) => judge(three, good.replace("A2 | yes", `A2 | ${a}`), "BLOCK").to;
    assert.deepEqual([to("no:spec"), to("no"), to("no:owner")], [["spec"], ["tests"], ["tests"]]);
  });

  test("two answers for one item: the no wins; list marks and code marks are read", () => {
    const a = readAnswers(three, `${good}\n- \`A1 | no | second look\``);
    assert.deepEqual([a[0].yes, a[0].evidence], [false, "second look"]);
  });

  test("unusable: no answers at all, or BLOCK without a blocking no", () => {
    assert.equal(judge(three, "VERDICT: PASS\nLooks good.", "PASS").unusable, true);
    assert.equal(judge(three, good, "BLOCK").unusable, true);
    assert.equal(judge(three, good, null).unusable, true);
  });

  test("a question for the owner stops the gate, from a line or from an owner item", () => {
    const line = judge(three, `${good}\nOWNER: Allow a new host? Recommended: no`, "PASS");
    assert.deepEqual([line.pass, line.unusable], [false, false]);
    assert.deepEqual(line.owner, ["Allow a new host? Recommended: no"]);
    const own = [item("A1", "blocking", ["owner"]), item("A2"), item("A3")];
    const j = judge(own, good.replace("A1 | yes | x.md:1", "A1 | no | new port"), "BLOCK");
    assert.deepEqual([j.to, j.owner.length], [[], 1]);
    assert.deepEqual(ownerLines("text OWNER: no\n- OWNER: yes?\nOWNER:"), ["yes?"]);
  });
});
