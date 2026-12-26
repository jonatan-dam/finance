// Small additions to an accepted ADR in an unattended run (scripts/auto.mjs adrAddition): what passes
// without the owner and is listed in the inbox, and what still waits for the owner.
// Fake claude, gh, pnpm and bwrap; git is real; synthetic data only.

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { adrAddition } from "../../scripts/auto.mjs";
import { branchWith, gateEntry, ghMerge, git, inboxLines, makeRunnerRepo } from "./helpers.mjs";
import { phaseEntry, pnpmDefault, runTask, state, writeState } from "./helpers.mjs";

const ADR = `# ADR 0001: Synthetic

- Status: accepted (2026-12-01, owner)
- Date: 2026-12-01

## Context

One.

## Decision

Two.

## Consequences

- Three.
- Four.

## Sources

None.
`;
const after = (line, more) => ADR.replace(line, `${line}\n${more}`);

describe("what counts as a small addition", () => {
  test("lines added to the context, the consequences or the sources", () => {
    assert.deepEqual(adrAddition(ADR, after("- Three.", "- Added."), 3), ["- Added."]);
    assert.deepEqual(adrAddition(ADR, after("One.", "\nMore.\n"), 3), ["More."]);
    assert.deepEqual(adrAddition(ADR, `${ADR}- Read again.\n`, 3), ["- Read again."]);
  });
  for (const [name, now] of [
    ["nothing", ADR],
    ["a changed line", ADR.replace("- Three.", "- Five.")],
    ["a changed last line", ADR.replace("None.", "Some.")],
    ["a removed line", ADR.replace("- Three.\n", "")],
    ["lines in another order", ADR.replace("- Three.\n- Four.", "- Four.\n- Three.")],
    ["a line in the decision", after("Two.", "And more.")],
    ["a line before the first section", after("- Date: 2026-12-01", "- Superseded by ADR 0002")],
    ["a new section", `${ADR}\n## Decision 2\n\nOther.\n`],
    ["a heading inside a section", after("One.", "### Decided later")],
    ["a status line further down", after("- Four.", "- Status: replaced")],
    ["too many lines", after("- Three.", "- a\n- b\n- c\n- d")],
    ["a deleted file", ""],
  ])
    test(`not: ${name}`, () => assert.equal(adrAddition(ADR, now, 3), null));
});

describe("in a run", () => {
  const T = { id: "T001", slug: "money-helper", type: "spec-only", risk: "normal" };
  const FILE = "docs/adr/0001-synthetic.md";
  /** The task at its spec gate, with this ADR on main and that one on the branch. */
  function at(was, now) {
    const { dir } = makeRunnerRepo([T]);
    mkdirSync(join(dir, "docs/adr"), { recursive: true });
    writeFileSync(join(dir, FILE), was);
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-q", "-m", "Synthetic ADR"]);
    git(dir, ["push", "-q", "origin", "main"]);
    branchWith(dir, "task/T001-money-helper", { [FILE]: now });
    writeState(dir, { T001: { phase: "[spec]", gates: {}, restarts: {} } });
    return dir;
  }
  const claude = [gateEntry(T, "spec"), phaseEntry(T, "status"), gateEntry(T, "merge")];
  const run = (dir) =>
    runTask(dir, ["next", "--auto", "--id", "T001"], {
      script: { claude, gh: ghMerge(), pnpm: pnpmDefault() },
    });

  test("a small addition merges; the reviewer is told, and the inbox lists it", async () => {
    const dir = at(ADR, after("- Three.", "- Added."));
    const r = await run(dir);
    assert.equal(r.code, 0, r.err);
    assert.equal(state(dir).T001.phase, "merged");
    const gate = r.calls.find((c) => c.argv.includes("T001-gate-merge"));
    assert.match(gate.env.FINANCE_EVIDENCE, /small addition to an accepted ADR.*0001.*- Added\./);
    const listed = inboxLines(dir).filter((l) => /decided added to an accepted ADR/.test(l));
    assert.equal(listed.length, 1);
    assert.match(listed[0], /0001-synthetic\.md: - Added\./);
  });
  test("a changed decision waits for the owner", async () => {
    const dir = at(ADR, ADR.replace("Two.", "Not two."));
    const r = await run(dir);
    assert.equal(r.code, 1);
    assert.match(state(dir).T001.blocked, /0001-synthetic\.md.*These files are yours/);
  });
  test("an ADR that is only proposed may change", async () => {
    const draft = ADR.replace("accepted (2026-12-01, owner)", "proposed");
    const dir = at(draft, draft.replace("Two.", "Not two."));
    assert.equal((await run(dir)).code, 0);
    assert.deepEqual(
      inboxLines(dir).filter((l) => /accepted ADR/.test(l)),
      [],
    );
  });
});
